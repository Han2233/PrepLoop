import { readdirSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { publicBankSchema, type PublicCard } from '../src/server/domain/public-card';
import { publicCards } from '../src/server/domain/public-bank';
import { flagPublicCard } from '../src/server/services/card-feedback';
import { runInterviewBank } from './interview-bank';

const card: PublicCard = {
  id: 'product.activation',
  version: 1,
  family: 'product',
  title: '用户激活目标',
  terms: ['激活指标', '首次价值', 'activation'],
  foundation: '怎样定义首次价值？',
  experience: '你当时用什么行为判断用户已激活？',
  extension: '如果同一个首次价值动作在老用户中很常见，还适合沿用吗？',
  scenario: '协作文档产品要区分粗略注册和真正激活，你会采用什么激活事件？',
  knowledge: '把产品提供的具体价值转成可观察的行为，事先定义观察窗口和用户分组。',
  criteria: ['能区分注册和完成产品核心流程', '解释所选事件与用户价值的联系'],
  branches: [
    { when: '只写注册率', ask: '注册之后什么行为说明用户开始获得价值？' },
    { when: '只写留存', ask: '在留存结果出来前能看到什么行为信号？' },
  ],
  pitfall: '短期转化与长期保留的相关性需要核对。',
  sourceUrl: 'https://example.test/product-guide',
  sourceTitle: 'Review Fixture',
  sourceVersion: '1',
  license: 'project-original',
};
const sample = (sessionId: string, sourceGroup: string, url: string) => ({
  sessionId,
  sourceGroup,
  url,
  date: '2026-12-21',
  scope: '只记录激活指标这一考点',
  basis: 'public-reference',
  stage: 'campus',
  round: 'professional',
});

describe('public interview bank maintenance', () => {
  let directory: string;
  let paths: { bank: string; ledger: string };
  let inputFile: string;
  const today = '2026-12-23';

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'preploop-public-bank-'));
    paths = {
      bank: join(directory, 'bank.json'),
      ledger: join(directory, 'private', 'ledger.json'),
    };
    inputFile = join(directory, 'proposal.json');
    writeFileSync(paths.bank, '[]');
  });
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  function run(...args: string[]) {
    return runInterviewBank(args, paths, today);
  }
  function submit(value: unknown) {
    writeFileSync(inputFile, JSON.stringify(value));
    return run('submit', inputFile) as { proposalId: string; eligible?: boolean };
  }
  function active() {
    return publicBankSchema.parse(JSON.parse(readFileSync(paths.bank, 'utf8')));
  }

  it('imports only anonymous public flags and keeps resolved cases closed on re-import', async () => {
    const { id, version } = publicCards[0]!;
    writeFileSync(paths.bank, JSON.stringify(publicCards));
    const flag = { id, version, category: 'answer' };
    const folder = join(directory, 'card-feedback');
    expect(await flagPublicCard({ ...flag, version: version + 1 }, directory)).toBe(false);
    expect(await flagPublicCard({ ...flag, answer: 'sensitive' }, directory)).toBe(false);
    expect(await flagPublicCard({ ...flag, id: '../private' }, directory)).toBe(false);
    expect(existsSync(folder)).toBe(false);
    expect(
      await Promise.all([flagPublicCard(flag, directory), flagPublicCard(flag, directory)]),
    ).toEqual([true, true]);
    const names = readdirSync(folder);
    expect(names).toHaveLength(1);
    expect(readFileSync(join(folder, names[0]!), 'utf8')).toBe('');
    writeFileSync(join(folder, 'private.txt'), 'not public');
    expect(run('collect', folder)).toMatchObject({ added: 1 });
    expect(run('report')).toMatchObject({ feedback: [{ ...flag, status: 'pending' }] });
    run('resolve', '0', 'checked');
    expect(run('collect', folder)).toMatchObject({ added: 0 });
    expect(run('report')).toMatchObject({ feedback: [{ ...flag, status: 'reviewed' }] });
  });

  it('ignores mirror links and syndicated sources and accumulates independent evidence', () => {
    const base = sample('a', 'author-a', 'https://www.nowcoder.com/feed/main/detail/fixture');
    const draft = {
      action: 'upsert',
      card,
      samples: [
        base,
        sample(
          'b',
          'author-b',
          'https://api-cdn.nowcoder.com/feed/main/detail/fixture?sourceSSR=users',
        ),
        sample('c', 'author-a', 'https://example.test/c'),
        sample('a', 'author-c', 'https://example.test/repost'),
      ],
    };
    const first = submit(draft);
    expect(first.eligible).toBe(false);
    expect(() => run('review', first.proposalId, 'approve', 'reviewer', 'checked')).toThrow(
      'independent sessions',
    );
    expect(active()).toEqual([]);
    const updated = submit({
      ...draft,
      samples: [sample('d', 'author-d', 'https://example.test/d')],
    });
    expect(updated).toMatchObject({
      proposalId: first.proposalId,
      eligible: true,
      independentSessions: 2,
    });
    expect(() => run('publish', first.proposalId)).toThrow('human approval');
    run('review', first.proposalId, 'approve', 'reviewer', '权利和专业依据已核对');
    run('publish', first.proposalId);
    expect(active()).toEqual([card]);
    expect(run('publish', first.proposalId)).toMatchObject({ status: 'published', date: today });
    expect(() => run('review', first.proposalId, 'return', 'reviewer', '回退')).toThrow(
      'cannot be edited',
    );
    expect(Object.keys(active()[0]!)).not.toContain('samples');
    expect(run('report')).toMatchObject({ activeCards: 1, observedSessions: 2 });
  });

  it('batch imports independent public sources, connects evidence to active cards and stages leads', () => {
    writeFileSync(paths.bank, JSON.stringify([card]));
    const topicId = 'product.first-session';
    const title = '首个会话的价值定义';
    const a = sample('session-a', 'post-a', 'https://www.nowcoder.com/discuss/m1');
    const mirror = sample(
      'session-b',
      'post-b',
      'https://api-cdn.nowcoder.com/discuss/m1?sourceSSR=dynamic',
    );
    const independent = sample('session-c', 'post-c', 'https://example.test/c');
    const importFile = join(directory, 'posts.json');
    const importEntries = (entries: unknown[]) => {
      writeFileSync(importFile, JSON.stringify({ entries }));
      return run('ingest', importFile);
    };

    const firstPass = [
      { topicId: card.id, title: card.title, sample: a },
      { topicId, title, sample: a },
      { topicId, title, sample: mirror },
    ];
    expect(importEntries(firstPass)).toMatchObject({ added: 2, duplicates: 1 });
    expect(run('report')).toMatchObject({
      evidenceByCard: [{ id: card.id, independentSessions: 1 }],
      leads: [{ id: topicId, status: 'collecting', independentSessions: 1 }],
    });

    const previous = readFileSync(paths.ledger, 'utf8');
    expect(importEntries(firstPass)).toMatchObject({ added: 0, duplicates: 3 });
    expect(readFileSync(paths.ledger, 'utf8')).toBe(previous);
    expect(() =>
      importEntries([
        { topicId, title, sample: independent },
        { topicId, title: '同一编号被误用', sample: a },
      ]),
    ).toThrow('title');
    expect(readFileSync(paths.ledger, 'utf8')).toBe(previous);

    importEntries([{ topicId, title, sample: independent }]);
    expect(run('report')).toMatchObject({
      leads: [{ id: topicId, status: 'ready_to_draft', independentSessions: 2 }],
      coverageByFamily: expect.arrayContaining([
        expect.objectContaining({ family: 'product', activeCards: 1, readyToDraft: 1 }),
        expect.objectContaining({ family: 'data', activeCards: 0 }),
      ]),
    });
    const newCard = {
      ...card,
      id: 'product.first-value',
      title,
      foundation: '怎样判断用户在第一场拿到的价值？',
    };
    const candidate = submit({ action: 'upsert', card: newCard, samples: [], leadIds: [topicId] });
    expect(candidate.eligible).toBe(true);
    expect(active()).toEqual([card]);
    expect(run('report')).toMatchObject({
      leads: [{ id: topicId, status: 'linked', relatedCardId: newCard.id }],
      reviewQueue: [{ proposalId: candidate.proposalId }],
    });
    const later = sample('session-d', 'post-d', 'https://example.test/d');
    importEntries([{ topicId, title, sample: later }]);
    expect(run('show', candidate.proposalId)).toMatchObject({
      proposal: { samples: [a, independent, later] },
    });
    run('review', candidate.proposalId, 'approve', 'maintainer', '已查阅原始来源');
    run('publish', candidate.proposalId);
    expect(active()).toEqual([card, newCard]);
    expect(run('report')).toMatchObject({
      evidenceByCard: expect.arrayContaining([
        expect.objectContaining({ id: newCard.id, independentSessions: 3 }),
      ]),
    });
  });

  it('links a same-ID lead to a later proposal and respects original source and session aliases', () => {
    const leadCard = { ...card, title: '改善激活目标定义' };
    const a = sample('session-a', 'post-a', 'https://example.test/a');
    const sameRound = sample('session-a', 'post-b', 'https://example.test/b');
    const syndicated = sample('session-c', 'post-a', 'https://example.test/c');
    const independent = sample('session-d', 'post-d', 'https://example.test/d');
    writeFileSync(
      inputFile,
      JSON.stringify({
        entries: [a, sameRound, syndicated, independent].map((sample) => ({
          sample,
          title: leadCard.title,
          topicId: leadCard.id,
        })),
      }),
    );
    expect(run('ingest', inputFile)).toMatchObject({ added: 2, duplicates: 2 });
    expect(run('lead', leadCard.id)).toMatchObject({
      samples: [a, independent],
      relatedCardId: null,
    });

    const candidate = submit({ action: 'upsert', card: leadCard, samples: [] });
    expect(candidate.eligible).toBe(true);
    expect(run('lead', leadCard.id)).toMatchObject({ relatedCardId: leadCard.id });
    expect(run('show', candidate.proposalId)).toMatchObject({
      proposal: { samples: [a, independent], leadIds: [leadCard.id] },
    });
    expect(active()).toEqual([]);
  });

  it('rejects unsupported families, private fields and cross-role links and ranks unresolved feedback', () => {
    writeFileSync(paths.bank, JSON.stringify([card]));
    const evidence = sample('session-a', 'post-a', 'https://example.test/a');
    const intake = (row: unknown) => {
      writeFileSync(inputFile, JSON.stringify({ entries: [row] }));
      run('ingest', inputFile);
    };
    expect(() =>
      intake({ topicId: 'finance.example', title: '不支持', sample: evidence }),
    ).toThrow();
    expect(() =>
      intake({
        topicId: 'product.fixture',
        title: '试用',
        sample: { ...evidence, answer: 'private' },
      }),
    ).toThrow();
    expect(existsSync(paths.ledger)).toBe(false);
    intake({ topicId: 'ai.fixture', title: '向量检索边界', sample: evidence });
    expect(() => submit({ action: 'upsert', card, samples: [], leadIds: ['ai.fixture'] })).toThrow(
      'same role',
    );
    run('feedback', card.id, '1', 'duplicate');
    run('feedback', card.id, '1', 'answer');
    expect(run('report')).toMatchObject({
      feedbackQueue: [
        { category: 'answer', indices: [1] },
        { category: 'duplicate', indices: [0] },
      ],
    });
    run('resolve', '1', '核对过了');
    expect(run('report')).toMatchObject({ feedbackQueue: [{ category: 'duplicate' }] });
  });

  it('adds evidence for the same card and preserves its identity on versioned updates', () => {
    writeFileSync(paths.bank, JSON.stringify([card]));
    const extra = sample('x', 'source-x', 'https://example.test/x');
    expect(submit({ action: 'upsert', card, samples: [extra] })).toMatchObject({
      action: 'evidence',
      id: card.id,
      independentSessions: 1,
    });
    expect(() =>
      submit({ action: 'upsert', card: { ...card, id: 'product.same-topic' }, samples: [] }),
    ).toThrow(card.id);
    const v2 = { ...card, title: '产品激活口径', version: 2 };
    expect(() => submit({ action: 'upsert', card: { ...v2, version: 3 }, samples: [] })).toThrow(
      'by one',
    );
    const change = submit({
      action: 'upsert',
      card: v2,
      samples: [],
      duty: {
        url: 'https://example.test/jd',
        date: today,
        scope: '岗位要求制定激活指标',
        basis: 'public-reference',
      },
    });
    run('review', change.proposalId, 'return', 'reviewer', '请补核对');
    expect(() => run('publish', change.proposalId)).toThrow('human approval');
    expect(
      submit({
        action: 'upsert',
        card: v2,
        samples: [],
        duty: {
          url: 'https://example.test/jd',
          date: today,
          scope: '岗位要求制定激活指标',
          basis: 'public-reference',
        },
      }),
    ).toMatchObject({ proposalId: change.proposalId, eligible: true });
    run('review', change.proposalId, 'approve', 'reviewer', '核对已完成');
    run('publish', change.proposalId);
    expect(active()).toEqual([v2]);
    expect(run('show', change.proposalId)).toMatchObject({ previous: card, status: 'published' });
    expect(run('report', '2026-12-24')).toMatchObject({ proposals: [] });
  });

  it('preserves withdrawal history, supports feedback review and requires a new version to restore', () => {
    writeFileSync(paths.bank, JSON.stringify([card]));
    expect(run('feedback', card.id, '1', 'answer')).toMatchObject({ index: 0, status: 'pending' });
    const { proposalId } = submit({
      action: 'withdraw',
      id: card.id,
      version: 1,
      reason: '解释需要更新',
    });
    expect(() => run('publish', proposalId)).toThrow('human approval');
    run('review', proposalId, 'approve', 'reviewer', '核对原解释');
    run('publish', proposalId);
    expect(active()).toEqual([]);
    expect(run('show', proposalId)).toMatchObject({ previous: card, status: 'published' });
    expect(run('resolve', '0', '确定需要撤回')).toMatchObject({ status: 'reviewed' });
    expect(() => submit({ action: 'upsert', card, samples: [] })).toThrow('by one');
    expect(submit({ action: 'upsert', card: { ...card, version: 2 }, samples: [] })).toMatchObject({
      eligible: false,
    });
  });

  it('rejects out-of-scope or private content fields and records permission for reuse', () => {
    expect(() =>
      submit({ action: 'upsert', card: { ...card, family: 'finance' }, samples: [] }),
    ).toThrow();
    expect(() => submit({ action: 'upsert', card, samples: [], resume: 'private' })).toThrow();
    expect(() =>
      submit({ action: 'upsert', card: { ...card, license: 'authorized' }, samples: [] }),
    ).toThrow('permission');
    expect(existsSync(paths.ledger)).toBe(false);
  });

  it('rejects a stale approval and recovers after the reviewed snapshot was written', () => {
    const { proposalId } = submit({
      action: 'upsert',
      card,
      samples: [
        sample('a', 'source-a', 'https://example.test/a'),
        sample('b', 'source-b', 'https://example.test/b'),
      ],
    });
    run('review', proposalId, 'approve', 'reviewer', '核对过');
    writeFileSync(
      paths.bank,
      JSON.stringify([{ ...card, knowledge: '别人先发布了不同的知识说明。' }]),
    );
    expect(() => run('publish', proposalId)).toThrow('Active card changed');
    writeFileSync(paths.bank, JSON.stringify([card]));
    expect(run('publish', proposalId)).toMatchObject({ status: 'published' });
  });
});
