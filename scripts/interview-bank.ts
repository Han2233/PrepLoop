import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  cardFlag,
  publicBankSchema,
  publicBankUrl,
  publicCardId,
  publicCardSchema,
  type PublicCard,
} from '../src/server/domain/public-card';

const note = z.string().trim().min(1).max(280);
const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/);
const signal = z
  .strictObject({
    url: publicBankUrl,
    date: z.iso.date(),
    scope: note,
    basis: z.enum(['public-reference', 'permission']),
    permissionRef: note.optional(),
  })
  .refine((value) => value.basis === 'public-reference' || Boolean(value.permissionRef), {
    message: 'Record the permission reference for an authorized source.',
  });
const sample = signal.safeExtend({
  sessionId: identifier,
  sourceGroup: identifier,
  stage: z.enum(['internship', 'campus', 'experienced', 'unknown']),
  round: z.enum(['professional', 'combined', 'manager', 'hr', 'unknown']),
});

const proposal = z.discriminatedUnion('action', [
  z
    .strictObject({
      action: z.literal('upsert'),
      card: publicCardSchema,
      samples: z.array(sample),
      duty: signal.optional(),
      permission: note.optional(),
    })
    .refine((value) => value.card.license === 'project-original' || Boolean(value.permission), {
      message: 'Record permission for the proposed card before submitting it.',
    }),
  z.strictObject({
    action: z.literal('withdraw'),
    id: publicCardId,
    version: z.number().int().positive(),
    reason: note,
  }),
]);
type Proposal = z.infer<typeof proposal>;
type Sample = z.infer<typeof sample>;
const recordSchema = z.strictObject({
  id: identifier,
  proposal,
  status: z.enum(['pending', 'approved', 'returned', 'published']),
  reviewer: identifier.optional(),
  reviewNote: note.optional(),
  previous: publicCardSchema.nullable(),
  publishedAt: z.iso.date().optional(),
});
const ledgerSchema = z.strictObject({
  records: z.array(recordSchema),
  samples: z.record(publicCardId, z.array(sample)),
  feedback: z.array(
    z.strictObject({
      id: publicCardId,
      version: z.number().int().positive(),
      category: z.enum(['off-topic', 'duplicate', 'answer']),
      date: z.iso.date(),
      status: z.enum(['pending', 'reviewed']),
      resolution: note.optional(),
    }),
  ),
});
type RecordEntry = z.infer<typeof recordSchema>;
type Ledger = z.infer<typeof ledgerSchema>;
const emptyLedger: Ledger = { records: [], samples: {}, feedback: [] };

function canonicalUrl(url: string) {
  const parsed = new URL(url);
  parsed.hash = '';
  for (const key of [...parsed.searchParams.keys()]) {
    if (/^(utm_.*|sourceSSR|urlSource|toCommentId)$/i.test(key)) parsed.searchParams.delete(key);
  }
  parsed.searchParams.sort();
  if (parsed.hostname === 'api-cdn.nowcoder.com') parsed.hostname = 'www.nowcoder.com';
  return parsed.href.replace(/\/$/, '');
}

function mergeSamples(earlier: Sample[], incoming: Sample[]) {
  const samples = [...earlier];
  for (const incomingSample of incoming) {
    if (
      !samples.some(
        (record) =>
          record.sessionId === incomingSample.sessionId ||
          record.sourceGroup === incomingSample.sourceGroup ||
          canonicalUrl(record.url) === canonicalUrl(incomingSample.url),
      )
    )
      samples.push(incomingSample);
  }
  return samples;
}

function sameContent(left: PublicCard, right: PublicCard) {
  const { version: _left, ...a } = left;
  const { version: _right, ...b } = right;
  return isDeepStrictEqual(a, b);
}

function sameTopic(left: PublicCard, right: PublicCard) {
  const normalize = (text: string) =>
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\p{P}\s]/gu, '');
  return (
    left.family === right.family &&
    (normalize(left.title) === normalize(right.title) ||
      normalize(left.foundation) === normalize(right.foundation))
  );
}

function cardId(value: Proposal) {
  return value.action === 'upsert' ? value.card.id : value.id;
}

function eligible(entry: RecordEntry) {
  return (
    entry.proposal.action === 'withdraw' ||
    entry.proposal.samples.length >= 2 ||
    Boolean(entry.proposal.duty)
  );
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function readLedger(path: string): Ledger {
  try {
    return ledgerSchema.parse(readJson(path));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return structuredClone(emptyLedger);
  }
}

function writeJson(path: string, data: unknown) {
  const tmp = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    renameSync(tmp, path);
  } finally {
    try {
      unlinkSync(tmp);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}

function findRecord(ledger: Ledger, id: string | undefined) {
  const entry = ledger.records.find((item) => item.id === id);
  if (!entry) throw new Error('Unknown proposal ID.');
  return entry;
}

function stage(input: unknown, bank: PublicCard[], ledger: Ledger) {
  const value = proposal.parse(input);
  const id = cardId(value);
  const current = bank.find((card) => card.id === id) ?? null;
  const prior = ledger.records.filter((entry) => cardId(entry.proposal) === id);
  if (value.action === 'upsert') {
    const candidateCards = ledger.records.flatMap(({ proposal, status }) =>
      proposal.action === 'upsert' && (status === 'pending' || status === 'approved')
        ? [proposal.card]
        : [],
    );
    const duplicate = [...bank, ...candidateCards].find(
      (card) => card.id !== id && sameTopic(card, value.card),
    );
    if (duplicate)
      throw new Error('Submit the evidence against the existing card ' + duplicate.id + '.');
    const samples = mergeSamples(ledger.samples[id] ?? [], value.samples);
    if (current && sameContent(current, value.card)) {
      ledger.samples[id] = samples;
      return { action: 'evidence', id, independentSessions: samples.length };
    }
    const lastRelease = Math.max(
      0,
      ...prior
        .filter((entry) => entry.status === 'published')
        .map(({ proposal }) =>
          proposal.action === 'upsert' ? proposal.card.version : proposal.version,
        ),
    );
    if (value.card.version !== Math.max(current?.version ?? 0, lastRelease) + 1) {
      throw new Error('Advance the version of the stable card ID by one.');
    }
    value.samples = samples;
  } else if (current?.version !== value.version) {
    throw new Error('Withdrawal must reference the active card version.');
  }
  // A content edit always needs a new review. Evidence can extend a pending submission.
  const open = prior.find((entry) => entry.status === 'approved' || entry.status === 'pending');
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({ ...value, samples: undefined }))
    .digest('hex')
    .slice(0, 16);
  const duplicate = prior.find((entry) => entry.id === fingerprint);
  if (open?.id === fingerprint && open.proposal.action === 'upsert' && value.action === 'upsert') {
    open.proposal.samples = mergeSamples(open.proposal.samples, value.samples);
    return {
      proposalId: open.id,
      eligible: eligible(open),
      independentSessions: open.proposal.samples.length,
    };
  }
  if (open) throw new Error('Return the existing proposal before replacing it.');
  if (duplicate?.status === 'returned') {
    duplicate.proposal = value;
    duplicate.previous = current;
    duplicate.status = 'pending';
    delete duplicate.reviewer;
    delete duplicate.reviewNote;
    return { proposalId: duplicate.id, eligible: eligible(duplicate) };
  }
  const entry: RecordEntry = {
    id: fingerprint,
    proposal: value,
    status: 'pending',
    previous: current,
  };
  ledger.records.push(entry);
  return { proposalId: entry.id, eligible: eligible(entry) };
}

function summary(bank: PublicCard[], ledger: Ledger, since?: string) {
  const start = since === undefined ? undefined : z.iso.date().parse(since);
  const proposals = ledger.records
    .filter((entry) => !start || entry.status !== 'published' || (entry.publishedAt ?? '') >= start)
    .map((entry) => {
      const value = entry.proposal;
      const id = cardId(value);
      const evidence = value.action === 'upsert' ? value.samples : (ledger.samples[id] ?? []);
      return {
        proposalId: entry.id,
        cardId: id,
        action: value.action,
        status: entry.status,
        fromVersion: entry.previous?.version ?? null,
        toVersion: value.action === 'upsert' ? value.card.version : null,
        changedFields:
          value.action === 'upsert'
            ? Object.entries(value.card)
                .filter(
                  ([key, item]) =>
                    !isDeepStrictEqual(item, entry.previous?.[key as keyof PublicCard]),
                )
                .map(([key]) => key)
            : [],
        eligible: eligible(entry),
        stale:
          entry.status !== 'published' &&
          !isDeepStrictEqual(bank.find((card) => card.id === id) ?? null, entry.previous),
        independentSessions: evidence.length,
        sourceSites: [
          ...new Set(evidence.map((item) => new URL(canonicalUrl(item.url)).hostname)),
        ].sort(),
        firstObserved: evidence.map((item) => item.date).sort()[0] ?? null,
        lastObserved:
          evidence
            .map((item) => item.date)
            .sort()
            .at(-1) ?? null,
        reviewer: entry.reviewer,
        note: entry.reviewNote ?? (value.action === 'withdraw' ? value.reason : undefined),
        publishedAt: entry.publishedAt,
      };
    });
  const observed = mergeSamples([], Object.values(ledger.samples).flat());
  return {
    activeCards: bank.length,
    observedSessions: observed.length,
    evidenceByCard: Object.entries(ledger.samples)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, items]) => ({
        id,
        independentSessions: items.length,
        allObservedSessions: observed.length,
      })),
    proposals,
    feedback: ledger.feedback.map((item, index) => ({ index, ...item })),
  };
}

function isKnownVersion(bank: PublicCard[], ledger: Ledger, id: string, version: number) {
  return (
    bank.some((card) => card.id === id && card.version === version) ||
    ledger.records.some((entry) => entry.previous?.id === id && entry.previous.version === version)
  );
}

export function runInterviewBank(
  args: string[],
  paths: { bank: string; ledger: string },
  today: string,
): unknown {
  const [command, ...rest] = args;
  const commands: Record<string, number> = {
    report: 1,
    submit: 1,
    review: 4,
    publish: 1,
    collect: 1,
    feedback: 3,
    resolve: 2,
    show: 1,
  };
  if (
    !command ||
    !Object.hasOwn(commands, command) ||
    (command === 'report' ? rest.length > 1 : rest.length !== commands[command])
  ) {
    throw new Error(
      'Use report [YYYY-MM-DD], submit FILE, show ID, review ID approve|return REVIEWER NOTE, publish ID, collect DIRECTORY, feedback CARD VERSION CATEGORY, or resolve INDEX NOTE.',
    );
  }
  const [first, second, third, fourth] = rest;
  if (command === 'report' || command === 'show') {
    const ledger = readLedger(paths.ledger);
    return command === 'report'
      ? summary(publicBankSchema.parse(readJson(paths.bank)), ledger, first)
      : findRecord(ledger, first);
  }
  // A single checkout can only edit its candidate ledger and publish one snapshot at a time.
  const date = z.iso.date().parse(today);
  mkdirSync(dirname(paths.ledger), { recursive: true });
  const lockPath = paths.ledger + '.lock';
  const lock = openSync(lockPath, 'wx', 0o600);
  try {
    const ledger = readLedger(paths.ledger);
    const bank = publicBankSchema.parse(readJson(paths.bank));
    let result: unknown;
    switch (command) {
      case 'submit':
        result = stage(readJson(first!), bank, ledger);
        break;
      case 'review': {
        const entry = findRecord(ledger, first);
        if (entry.status === 'published') throw new Error('Published decisions cannot be edited.');
        if (second !== 'approve' && second !== 'return')
          throw new Error('Choose approve or return.');
        if (second === 'approve' && !eligible(entry))
          throw new Error('Add two independent sessions or a documented core role requirement.');
        entry.reviewer = identifier.parse(third);
        entry.reviewNote = note.parse(fourth);
        entry.status = second === 'approve' ? 'approved' : 'returned';
        result = entry;
        break;
      }
      case 'publish': {
        const entry = findRecord(ledger, first);
        if (entry.status === 'published')
          return { status: 'published', proposalId: entry.id, date: entry.publishedAt };
        if (entry.status !== 'approved' || !eligible(entry))
          throw new Error('A human approval is required.');
        const { proposal: change } = entry;
        const id = cardId(change);
        const current = bank.find((card) => card.id === id) ?? null;
        const target = change.action === 'upsert' ? change.card : null;
        // If the snapshot write succeeded before an interruption, only finish the receipt.
        if (!isDeepStrictEqual(current, target)) {
          if (!isDeepStrictEqual(current, entry.previous))
            throw new Error('Active card changed. Return and re-submit the proposal.');
          const others = bank.filter((card) => card.id !== id);
          if (target && others.some((card) => sameTopic(card, target)))
            throw new Error('An active card already covers this topic.');
          const next = target
            ? current
              ? bank.map((card) => (card.id === id ? target : card))
              : [...bank, target]
            : others;
          writeJson(paths.bank, publicBankSchema.parse(next));
        }
        entry.status = 'published';
        entry.publishedAt = date;
        if (change.action === 'upsert')
          ledger.samples[id] = mergeSamples(ledger.samples[id] ?? [], change.samples);
        result = { status: 'published', proposalId: entry.id, date };
        break;
      }
      case 'collect': {
        let added = 0;
        const seen = new Set(
          ledger.feedback.map((row) => [row.date, row.id, row.version, row.category].join('_')),
        );
        for (const file of readdirSync(first!, { withFileTypes: true })) {
          if (!file.isFile() || !file.name.endsWith('.flag')) continue;
          const name = file.name.slice(0, -5);
          const parts = name.split('_');
          if (parts.length !== 4 || seen.has(name)) continue;
          const [day, id, version, category] = parts;
          const flag = cardFlag
            .extend({ date: z.iso.date() })
            .safeParse({ date: day, id, version: Number(version), category });
          if (!flag.success || String(flag.data.version) !== version) continue;
          if (!isKnownVersion(bank, ledger, flag.data.id, flag.data.version)) continue;
          ledger.feedback.push({ ...flag.data, status: 'pending' });
          seen.add(name);
          added++;
        }
        result = { added };
        break;
      }
      case 'feedback': {
        const version = z.coerce.number().int().positive().parse(second);
        const category = z.enum(['off-topic', 'duplicate', 'answer']).parse(third);
        const id = publicCardId.parse(first);
        if (!isKnownVersion(bank, ledger, id, version))
          throw new Error('Feedback must reference a known public card version.');
        ledger.feedback.push({ id, version, date, category, status: 'pending' });
        result = { index: ledger.feedback.length - 1, status: 'pending' };
        break;
      }
      case 'resolve': {
        const index = z.coerce.number().int().nonnegative().parse(first);
        const item = ledger.feedback[index];
        if (!item || item.status !== 'pending') throw new Error('Unknown pending feedback.');
        item.resolution = note.parse(second);
        item.status = 'reviewed';
        result = item;
        break;
      }
    }
    writeJson(paths.ledger, ledgerSchema.parse(ledger));
    return result;
  } finally {
    closeSync(lock);
    unlinkSync(lockPath);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  try {
    const result = runInterviewBank(
      process.argv.slice(2),
      {
        bank: join(root, 'content/interview-bank.json'),
        ledger: join(root, '.data/interview-bank/ledger.json'),
      },
      new Date().toISOString().slice(0, 10),
    );
    console.info(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
