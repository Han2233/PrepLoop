import { expect, it, vi } from 'vitest';
import type { ReviewProposal } from '../../agents/reviewer/schema';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { loadRoleConfig } from '../../content/load-role-config';
import { loadKnowledgeCards } from '../../content/load-knowledge-cards';
import { publicCards } from '../../domain/public-bank';
import { runReview, type ReviewInput } from './index';

const role = await loadRoleConfig('backend');
const cards = await loadKnowledgeCards(role);
const skillId = 'backend.database.transactions';
const revisionId = 'revision-one';
const text = '  🧩 我会先提交扣减。加分失败时，第一次提交也会回滚。';
const quote = '加分失败时，第一次提交也会回滚。';
const question = '两个账户的积分转移要分别扣减和增加。第二步失败时，事务会怎样？';
const input: ReviewInput = {
  roleId: role.roleId,
  roleConfigVersion: role.version,
  rubricVersion: role.rubricVersion,
  qaItemId: 'target',
  revisionId,
  resume: { id: 'resume-v1', text: '合成资料' },
  jobDescription: null,
  skillIds: [skillId],
  questionUtteranceIds: ['q'],
  answerUtteranceIds: ['a'],
  utterances: [
    { revisionId, utteranceId: 'earlier', speakerRole: 'candidate', text: quote },
    { revisionId, utteranceId: 'q', speakerRole: 'interviewer', text: question },
    {
      revisionId,
      utteranceId: 'a',
      speakerRole: 'candidate',
      text,
      timingPrecision: 'chunk',
      mediaAssetId: 'clip',
      startMs: 1000,
      endMs: 2500,
    },
  ],
};
const passageId = cards.find((card) => card.skills.includes(skillId))!.passages[0]!.passageId;
const proposal: ReviewProposal = {
  skillId,
  criterionId: skillId + '.outcome',
  issueType: 'knowledge_gap',
  mistakenQuote: quote,
  claim: '回答认为已提交的第一次写入也会回滚。',
  evidence: [{ utteranceId: 'a', quote }],
  passageIds: [passageId],
  suggestion: '分别列出两次提交的结果。',
};
const keep = { draftId: 1, verdict: 'keep', reason: '引文支持该判断。' };
it('can verify a knowledge gap using the versioned public source with no matching legacy card', async () => {
  const pinnedCard = publicCards.find((card) => card.id === 'software.transaction-boundary')!;
  const pinnedId = 'card.backend.bank-software-transaction-boundary#p1';
  const fake = new FakeLLM({
    'review.generate': [
      { content: JSON.stringify({ findings: [{ ...proposal, passageIds: [pinnedId] }] }) },
    ],
    'review.verify': [{ content: JSON.stringify({ decisions: [keep] }) }],
  });
  const result = await runReview(
    input,
    role,
    [],
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
    { checkMaterialEvidence: true, pinnedCard },
  );
  expect(result.verified[0]).toMatchObject({
    verdict: 'keep',
    validationErrors: [],
    finding: { references: [{ passageId: pinnedId, cardVersion: String(pinnedCard.version) }] },
  });
});

function exercise(
  findings: ReviewProposal[],
  decisions: unknown[],
  source = input,
  sourceCards = cards,
  boundary?: unknown,
  locate?: unknown,
) {
  const fake = new FakeLLM({
    'review.generate': [{ content: JSON.stringify({ findings }) }],
    'review.verify': [
      ...(boundary ? [{ content: JSON.stringify(boundary) }] : []),
      { content: JSON.stringify({ decisions }) },
      ...(locate ? [{ content: JSON.stringify(locate) }] : []),
    ],
  });
  const complete = vi.spyOn(fake, 'complete');
  const recordCall = vi.fn();
  const result = runReview(
    source,
    role,
    sourceCards,
    { evalRunId: 'unit', recordCall },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
    { checkMaterialEvidence: boundary !== undefined },
  );
  return { result, complete, recordCall };
}

it('uses two independent calls, pinned inputs, exact UTF-16 offsets and stored audio boundaries', async () => {
  const { result, complete, recordCall } = exercise([proposal], [keep]);
  const report = await result;
  const start = text.indexOf(quote);
  expect(start).not.toBe(Array.from(text.slice(0, start)).length);
  expect(report.verified[0]).toMatchObject({
    verdict: 'keep',
    validationErrors: [],
    nextAction: { type: 'learn', instruction: proposal.suggestion },
    finding: {
      evidence: [
        {
          revisionId,
          utteranceId: 'a',
          quote,
          charStart: start,
          charEnd: start + quote.length,
          audio: { mediaAssetId: 'clip', precision: 'chunk', startMs: 1000, endMs: 2500 },
        },
      ],
      references: [
        {
          passageId,
          cardVersion: report.retrieval.hits.find((h) => h.passageId === passageId)!.cardVersion,
        },
      ],
    },
  });
  expect(report.retrieval.query).toBe(question + '\n' + text);
  expect(report.source).toMatchObject({
    qaItemId: 'target',
    revisionId,
    resumeId: 'resume-v1',
    rubricVersion: role.rubricVersion,
  });
  expect(report.calls.map((c) => c.purpose)).toEqual(['review.generate', 'review.verify']);
  expect(report.calls[1]!.promptRef).not.toBe(report.calls[0]!.promptRef);
  expect(report.calls[0]!.params).toEqual(report.calls[1]!.params);
  expect(recordCall).toHaveBeenCalledTimes(2);
  expect(complete.mock.calls[1]![0].messages[0]!.content).toContain('draftId');
});

it('keeps bad drafts for audit and blocks a verifier that tries to retain invalid citations', async () => {
  const broken = {
    ...proposal,
    criterionId: 'missing',
    passageIds: ['not-in-snapshot'],
    evidence: [
      { utteranceId: 'missing', quote },
      { utteranceId: 'q', quote: question },
      { utteranceId: 'earlier', quote },
      { utteranceId: 'a', quote: '不存在的原话' },
    ],
  };
  const report = await exercise([broken], [keep]).result;
  expect(report.draft[0]).toMatchObject({
    proposal: broken,
    finding: null,
    validationErrors: expect.arrayContaining([
      'criterion_not_in_rubric_scope',
      'evidence[0]:unknown_utterance',
      'evidence[1]:not_candidate',
      'missing_target_answer_evidence',
      'evidence[3]:quote_not_found',
      'passageIds[0]:not_retrieved',
    ]),
  });
  expect(report.verified[0]).toMatchObject({
    verdict: 'insufficient_evidence',
    decision: { verdict: 'keep' },
    finding: null,
    nextAction: null,
  });
});

it('allows a related candidate quote alongside evidence from the target answer', async () => {
  const twoQuotes = {
    ...proposal,
    evidence: [...proposal.evidence, { utteranceId: 'earlier', quote }],
  };
  const report = await exercise([twoQuotes], [keep]).result;
  expect(report.verified[0]?.finding?.evidence.map((span) => span.utteranceId)).toEqual([
    'a',
    'earlier',
  ]);
});
it('validates the entire replacement and routes the revised issue rather than the draft', async () => {
  const revised = {
    ...proposal,
    issueType: 'unclear_expression' as const,
    claim: '请区分两次提交的边界。',
    suggestion: '按先后顺序重述。',
  };
  const broken = { ...proposal, skillId: 'wrong-skill' };
  const report = await exercise(
    [broken, proposal],
    [
      { ...keep, draftId: 2, verdict: 'revise', replacement: broken },
      { ...keep, verdict: 'revise', replacement: revised },
    ],
  ).result;
  expect(report.findings).toEqual([
    { issueType: revised.issueType, claim: revised.claim, suggestion: revised.suggestion },
  ]);
  expect(report.draft[0]?.validationErrors).toContain('criterion_skill_mismatch');
  expect(report.verified[0]).toMatchObject({
    draftId: 1,
    verdict: 'revise',
    finding: { claim: revised.claim },
    nextAction: { type: 're_answer' },
  });
  expect(report.verified[1]).toMatchObject({
    draftId: 2,
    verdict: 'insufficient_evidence',
    finding: null,
    nextAction: null,
  });
});

it.each(['withdraw', 'insufficient_evidence'])(
  'keeps the %s rationale without creating an action',
  async (verdict) => {
    const report = await exercise(
      [proposal],
      [{ ...keep, verdict, reason: '当前材料不支持这个推论。' }],
    ).result;
    expect(report.draft[0]?.finding?.claim).toBe(proposal.claim);
    expect(report.verified[0]).toMatchObject({
      verdict,
      reason: '当前材料不支持这个推论。',
      finding: null,
      nextAction: null,
    });
  },
);
it('rejects an ambiguous quote and never invents precise audio timing', async () => {
  const source = {
    ...input,
    utterances: input.utterances.map((u) =>
      u.utteranceId === 'a' ? { ...u, text: quote + quote, timingPrecision: 'none' as const } : u,
    ),
  };
  const positive = {
    ...proposal,
    issueType: null,
    suggestion: null,
    evidence: [{ utteranceId: 'a', quote: quote + quote }],
    claim: '回答明确说出了自己的提交顺序。',
  };
  const report = await exercise([proposal, positive], [keep, { ...keep, draftId: 2 }], source)
    .result;
  expect(report.verified[0]?.validationErrors).toContain('evidence[0]:ambiguous_quote');
  expect(report.verified[1]).toMatchObject({
    verdict: 'keep',
    finding: { issueType: null, evidence: [{ audio: null, charStart: 0 }] },
    nextAction: null,
  });
});
it.each([[], [keep, keep], [{ ...keep, draftId: 2 }]])(
  'fails incomplete or mismatched verifier coverage (%#)',
  async (...decisions) => {
    await expect(exercise([proposal], decisions).result).rejects.toThrow('exactly once');
  },
);
it('rejects the wrong rubric or revision before sending dialogue to the model', async () => {
  for (const source of [
    { ...input, rubricVersion: 'old' },
    { ...input, utterances: input.utterances.map((u) => ({ ...u, revisionId: 'other' })) },
  ]) {
    const { result, complete } = exercise([], [], source);
    await expect(result).rejects.toThrow();
    expect(complete).not.toHaveBeenCalled();
  }
});
it('skips an unanswered question or unconfirmed speaker without generating judgments', async () => {
  for (const source of [
    { ...input, answerUtteranceIds: [] },
    {
      ...input,
      utterances: input.utterances.map((u) =>
        u.utteranceId === 'a' ? { ...u, speakerRole: 'unknown' as const } : u,
      ),
    },
  ]) {
    const { result, complete } = exercise([], [], source);
    expect(await result).toMatchObject({
      status: 'no_candidate_answer',
      draft: [],
      verified: [],
      calls: [],
    });
    expect(complete).not.toHaveBeenCalled();
  }
});

it('grounds follow-up feedback in the new question and permits a different skill from the main topic', async () => {
  const nextQuestion = '请求超时后怎样让客户端取回先前的处理结果？';
  const nextAnswer = '我会用原请求标识再查一次。';
  const followUp = {
    ...input,
    followUpIndex: 1,
    utterances: [
      { revisionId, utteranceId: 'prior-q', speakerRole: 'interviewer' as const, text: question },
      { revisionId, utteranceId: 'prior-a', speakerRole: 'candidate' as const, text },
      { revisionId, utteranceId: 'q', speakerRole: 'interviewer' as const, text: nextQuestion },
      { revisionId, utteranceId: 'a', speakerRole: 'candidate' as const, text: nextAnswer },
    ],
  };
  const newSkill = 'backend.api.idempotency';
  const finding = {
    ...proposal,
    skillId: newSkill,
    criterionId: newSkill + '.result',
    questionQuote: '怎样让客户端取回先前的处理结果',
    claim: '回答说明可用原请求标识查询同一操作的结果。',
    issueType: null,
    evidence: [{ utteranceId: 'a', quote: nextAnswer }],
    passageIds: [],
    suggestion: null,
  };
  const inherited = { ...proposal, evidence: finding.evidence, questionQuote: question };
  const { result, complete } = exercise(
    [finding, inherited],
    [keep, { ...keep, draftId: 2 }],
    followUp,
  );
  const report = await result;
  expect(report.verified[0]).toMatchObject({
    verdict: 'keep',
    finding: { skillId: newSkill, questionQuote: finding.questionQuote, questionUtteranceId: 'q' },
  });
  expect(report.verified[1]).toMatchObject({
    verdict: 'insufficient_evidence',
    finding: null,
    nextAction: null,
    validationErrors: expect.arrayContaining(['question_quote_not_in_target']),
  });
  expect(report.retrieval.skillIds).toEqual([]);
  expect(JSON.parse(complete.mock.calls[0]![0].messages[0]!.content)).toMatchObject({
    followUpIndex: 1,
  });
  expect(JSON.parse(complete.mock.calls[1]![0].messages[0]!.content).materials).toMatchObject({
    followUpIndex: 1,
  });
  const missing = { ...finding, questionQuote: undefined };
  const invalidRevision = await exercise(
    [finding],
    [{ ...keep, verdict: 'revise', replacement: missing }],
    followUp,
  ).result;
  expect(invalidRevision.verified[0]).toMatchObject({
    finding: null,
    nextAction: null,
    validationErrors: ['question_quote_not_in_target'],
  });
});

it('requires a cited incorrect assertion from the current answer for a follow-up knowledge error', async () => {
  const followUp = { ...input, followUpIndex: 1 };
  const anchored = { ...proposal, questionQuote: question, mistakenQuote: undefined };
  const documented = { ...anchored, mistakenQuote: quote };
  const unsupported = { ...anchored, mistakenQuote: '无依据的说法' };
  const report = await exercise(
    [anchored, unsupported, documented],
    [keep, { ...keep, draftId: 2 }, { ...keep, draftId: 3 }],
    followUp,
  ).result;
  expect(report.verified.slice(0, 2).map((item) => item.validationErrors)).toEqual([
    ['missing_cited_incorrect_statement'],
    ['missing_cited_incorrect_statement'],
  ]);
  expect(report.verified.slice(0, 2).map((item) => item.nextAction)).toEqual([null, null]);
  expect(report.verified[2]).toMatchObject({
    verdict: 'keep',
    finding: { mistakenQuote: quote },
    nextAction: { type: 'learn' },
  });
  const main = await exercise([{ ...proposal, mistakenQuote: '没有引用的说法' }], [keep]).result;
  expect(main.verified[0]?.validationErrors).toContain('missing_cited_incorrect_statement');
});

const demonstration = {
  premise: '两次独立提交，初始余额各为十。',
  steps: '第一笔扣一并提交，余额为九；第二笔加一后单独回滚。',
  result: '前一笔保持九，后一笔恢复十，故两边没有同时恢复。',
};
const derived = { ...proposal, passageIds: [], questionQuote: question, demonstration };
const replay = '重算两笔的归属：第一次提交后为九和十，回滚第二笔只撤销加一。';

it('accepts a self-contained demonstration only after independent replay and archives its origin', async () => {
  for (const decision of [
    { ...keep, replay },
    { ...keep, verdict: 'revise', replacement: derived, replay },
  ]) {
    const report = await exercise([derived], [decision], input, []).result;
    expect(report.verified[0]).toMatchObject({
      finding: { demonstration, mistakenQuote: quote, references: [] },
      decision: { replay },
      nextAction: { type: 'learn' },
    });
  }
});
it('withholds unsupported or unconfirmed demonstrations even when the verifier votes keep', async () => {
  for (const [candidate, decision, error] of [
    [derived, keep, 'missing_independent_replay'],
    [{ ...derived, demonstration: undefined }, { ...keep, replay }, 'missing_knowledge_reference'],
    [
      { ...derived, questionQuote: 'other question' },
      { ...keep, replay },
      'question_quote_not_in_target',
    ],
    [
      { ...derived, mistakenQuote: undefined },
      { ...keep, replay },
      'missing_cited_incorrect_statement',
    ],
    [{ ...derived, passageIds: ['invented'] }, { ...keep, replay }, 'passageIds[0]:not_retrieved'],
    [
      { ...derived, issueType: 'unclear_expression' as const },
      keep,
      'demonstration_issue_mismatch',
    ],
  ] as const) {
    const report = await exercise(
      [{ ...candidate, passageIds: [...candidate.passageIds] }],
      [decision],
      input,
      [],
    ).result;
    expect(report.verified[0]).toMatchObject({
      verdict: 'insufficient_evidence',
      finding: null,
      nextAction: null,
      validationErrors: expect.arrayContaining([error]),
    });
  }
});
it('does not inherit a replay when a replacement introduces a new demonstration', async () => {
  const report = await exercise([proposal], [{ ...keep, verdict: 'revise', replacement: derived }])
    .result;
  expect(report.verified[0]).toMatchObject({
    verdict: 'insufficient_evidence',
    finding: null,
    validationErrors: ['missing_independent_replay'],
  });
});

const allocation = {
  ...input,
  utterances: [
    {
      revisionId,
      utteranceId: 'q',
      speakerRole: 'interviewer' as const,
      text: '配额是80小时，已用59小时。还有多少小时可用？',
    },
    { revisionId, utteranceId: 'a', speakerRole: 'candidate' as const, text: '还可以用1小时。' },
  ],
};
const praise = {
  skillId,
  criterionId: proposal.criterionId,
  issueType: null,
  claim: '正确算出了剩余额度。',
  evidence: [{ utteranceId: 'a', quote: '还可以用1小时。' }],
  passageIds: [],
  suggestion: null,
};

it('does not let an unverified numerical claim become demonstrated skill', async () => {
  const report = await exercise([praise], [keep], allocation).result;
  expect(report.verified[0]).toMatchObject({
    finding: null,
    verdict: 'insufficient_evidence',
    nextAction: null,
    validationErrors: ['missing_quantity_check'],
  });
  expect(report.findings).toEqual([]);
});

it('checks the final numerical decision against the question and the quoted answer', async () => {
  const check = { left: '80', operator: '-', right: '59', stated: '1' };
  for (const [quantityCheck, error] of [
    [check, 'contradictory_quantity_check'],
    [{ ...check, stated: '21' }, 'unanchored_quantity_check'],
    [{ ...check, right: '79' }, 'unanchored_quantity_check'],
  ] as const) {
    for (const decision of [
      { ...keep, quantityCheck },
      { ...keep, quantityCheck, verdict: 'revise', replacement: praise },
    ]) {
      const review = await exercise([praise], [decision], allocation).result;
      expect(review.verified[0]).toMatchObject({
        verdict: 'insufficient_evidence',
        validationErrors: [error],
        finding: null,
        nextAction: null,
      });
    }
  }
});

it('accepts exact decimals, leaves non-arithmetic evidence alone and never divides by zero', async () => {
  const source = {
    ...allocation,
    utterances: allocation.utterances.map((u) => ({
      ...u,
      text: u.utteranceId === 'q' ? '从0开始，加0.1再加0.2，结果是多少？' : '共0.3。',
    })),
  };
  const finding = { ...praise, evidence: [{ utteranceId: 'a', quote: '共0.3。' }] };
  for (const quantityCheck of [
    { left: '0.1', operator: '+', right: '0.2', stated: '0.3' },
    { notApplicable: '仅评价步骤顺序。' },
  ]) {
    const review = await exercise([finding], [{ ...keep, quantityCheck }], source).result;
    expect(review.verified[0]?.verdict).toBe('keep');
  }
  const invalid = await exercise(
    [finding],
    [{ ...keep, quantityCheck: { left: '0.1', operator: '/', right: '0', stated: '0.3' } }],
    source,
  ).result;
  expect(invalid.verified[0]?.validationErrors).toEqual(['undefined_quantity_check']);
});

it('cannot cut a result out of a larger quantity to justify a knowledge gap', async () => {
  const statement = '1小时。';
  const source = {
    ...allocation,
    utterances: allocation.utterances.map((u) =>
      u.utteranceId === 'a' ? { ...u, text: '还可以用21小时。' } : u,
    ),
  };
  const wrong = {
    ...proposal,
    mistakenQuote: statement,
    questionQuote: '配额是80小时，已用59小时',
    demonstration: { premise: '配额是80小时', steps: '减去59小时', result: '还剩21小时' },
    passageIds: [],
    evidence: [{ utteranceId: 'a', quote: statement }],
    claim: '剩余时间计算错误。',
  };
  const report = await exercise(
    [wrong],
    [
      {
        ...keep,
        replay: '80-59=21',
        quantityCheck: { left: '80', operator: '-', right: '59', stated: '1' },
      },
    ],
    source,
  ).result;
  expect(report.verified[0]).toMatchObject({
    finding: null,
    validationErrors: ['unanchored_quantity_check'],
  });
});

it('reads spoken half units without taking a partial number or changing the evidence', async () => {
  const quantityCheck = { left: '15', operator: '/', right: '6', stated: '2.5' };
  for (const [answer, quote, valid] of [
    ['要两个半小时。', '两个半小时', true],
    ['要２小时半。', '２小时半', true],
    ['要十二个半小时。', '二个半小时', false],
    ['要2小时半。', '2小时', false],
  ] as const) {
    const source = {
      ...allocation,
      utterances: allocation.utterances.map((u) => ({
        ...u,
        text: u.utteranceId === 'q' ? '路长15公里，时速6公里。要多久？' : answer,
      })),
    };
    const finding = { ...praise, evidence: [{ utteranceId: 'a', quote }] };
    const report = await exercise([finding], [{ ...keep, quantityCheck }], source).result;
    if (valid) {
      expect(report.verified[0]?.finding?.evidence[0]?.quote).toBe(quote);
    } else {
      expect(report.verified[0]?.validationErrors).toEqual(['unanchored_quantity_check']);
    }
  }
});

it('checks only what was visible before grading and withholds unsupported feedback', async () => {
  const material = '计划处理 120 件，系统只显示批次已开始。';
  const boundary = {
    observable: [{ quote: '计划处理 120 件', meaning: '目标处理量' }],
    unknown: '没有批次完成记录，不能确认实际完成量。',
  };
  const { result, complete } = exercise(
    [proposal],
    [{ ...keep, evidenceCheck: { relation: 'undetermined' } }],
    { ...input, questionMaterial: material },
    cards,
    boundary,
  );
  const report = await result;
  expect(complete.mock.calls[0]![0].messages[0]!.content).toContain(material);
  expect(complete.mock.calls[0]![0].messages[0]!.content).not.toContain(quote);
  expect(complete.mock.calls[0]![0].messages[0]!.content).not.toContain('合成资料');
  expect(complete.mock.calls[1]![0].messages[0]!.content).toContain(boundary.unknown);
  expect(report.verified[0]).toMatchObject({
    verdict: 'insufficient_evidence',
    finding: null,
    nextAction: null,
  });
  expect(report.calls.map(({ purpose }) => purpose)).toEqual([
    'review.verify',
    'review.generate',
    'review.verify',
  ]);
});

it('accepts a scoped decision with a literal material citation', async () => {
  const material = '扣减已经提交，此后才开始加分。';
  const { result } = exercise(
    [proposal],
    [{ ...keep, evidenceCheck: { relation: 'supported', materialQuote: '扣减已经提交' } }],
    { ...input, questionMaterial: material },
    cards,
    { observable: [{ quote: '扣减已经提交', meaning: '已提交第一步' }], unknown: null },
  );
  expect((await result).verified[0]).toMatchObject({ verdict: 'keep', validationErrors: [] });
});

it('repairs only a broken literal citation and records both checks without altering the verdict', async () => {
  const material = '第一次扣减 已提交。加分失败。';
  const wrong = '第一次扣减已提交';
  const actual = '第一次扣减 已提交';
  const { result, complete } = exercise(
    [proposal],
    [{ ...keep, evidenceCheck: { relation: 'supported', materialQuote: wrong } }],
    { ...input, questionMaterial: material },
    cards,
    { observable: [{ quote: actual, meaning: '首次扣减已生效' }], unknown: null },
    { citations: [{ draftId: 1, materialQuote: actual }] },
  );
  const report = await result;
  expect(complete).toHaveBeenCalledTimes(4);
  expect(report.calls.at(-1)?.promptRef).toContain('review.locate_material');
  const locateInput = complete.mock.calls[3]![0].messages[0]!.content;
  expect(locateInput).toContain(proposal.claim);
  expect(locateInput).not.toContain(quote);
  expect(locateInput).not.toContain(wrong);
  expect(locateInput).not.toContain('合成资料');
  expect(report.verified[0]).toMatchObject({
    verdict: 'keep',
    validationErrors: [],
    decision: {
      originalMaterialQuote: wrong,
      evidenceCheck: { relation: 'supported', materialQuote: actual },
    },
  });
});

it.each([{ ids: [2] }, { ids: [1, 1] }, { ids: [1, 2] }])(
  'withholds a citation repair with mismatched ids $ids',
  async ({ ids }) => {
    const materialQuote = '第一次扣减 已提交';
    const { result } = exercise(
      [proposal],
      [{ ...keep, evidenceCheck: { relation: 'supported', materialQuote: '第一次扣减已提交' } }],
      { ...input, questionMaterial: materialQuote + '。加分失败。' },
      cards,
      { observable: [{ quote: materialQuote, meaning: '首次扣减已生效' }], unknown: null },
      { citations: ids.map((draftId) => ({ draftId, materialQuote })) },
    );
    expect((await result).verified[0]).toMatchObject({
      verdict: 'insufficient_evidence',
      finding: null,
      validationErrors: ['invalid_material_evidence'],
    });
  },
);

it('withholds feedback citing a nonexistent piece of material', async () => {
  const { result } = exercise(
    [proposal],
    [{ ...keep, evidenceCheck: { relation: 'supported', materialQuote: '已经提交' } }],
    { ...input, questionMaterial: '只有处理计划。' },
    cards,
    { observable: [], unknown: '没有完成记录。' },
  );
  expect((await result).verified[0]).toMatchObject({
    verdict: 'insufficient_evidence',
    finding: null,
    validationErrors: ['invalid_material_evidence'],
  });
});

it('does not credit a reconstruction to a candidate who gave only the result', async () => {
  const response = '还可以用21小时。';
  const assess = async (claim: string, text = response, revise = false) => {
    const source = {
      ...allocation,
      utterances: [allocation.utterances[0]!, { ...allocation.utterances[1]!, text }],
    };
    const finding = { ...praise, claim, evidence: [{ utteranceId: 'a', quote: response }] };
    const decision = {
      ...keep,
      quantityCheck: { notApplicable: '无需另算。' },
      ...(revise && { verdict: 'revise', replacement: finding }),
    };
    return (await exercise([finding], [decision], source, cards, null).result).verified[0]!;
  };
  const falseAttribution = '候选人按题设核算了余额：80－59＝21小时。';
  for (const revise of [false, true]) {
    expect(await assess(falseAttribution, response, revise)).toMatchObject({
      verdict: 'insufficient_evidence',
      validationErrors: ['unsupported_derivation'],
      finding: null,
      nextAction: null,
    });
  }
  expect((await assess(falseAttribution, '80减去59，' + response)).verdict).toBe('keep');
  expect((await assess('候选人算出了21小时。复核说明：80－59＝21。')).verdict).toBe('keep');
  expect((await assess('候选人给出的剩余时间为21小时。')).verdict).toBe('keep');
});

it('resumes from each durable product stage with the original calls and checks verification coverage again', async () => {
  const fake = new FakeLLM({
    'review.generate': [{ content: JSON.stringify({ findings: [proposal] }) }],
    'review.verify': [
      { content: JSON.stringify({ observable: [], unknown: null }) },
      {
        content: JSON.stringify({
          decisions: [{ ...keep, evidenceCheck: { relation: 'candidate_only' } }],
        }),
      },
      {
        content: JSON.stringify({
          decisions: [{ draftId: 1, verdict: 'withdraw', reason: '证据不足。' }],
        }),
      },
    ],
  });
  const { generateStructured } = createModelAdapter(fake, 'fake');
  const calls = vi.fn();
  const source = { ...input, questionMaterial: '先保存扣减，再追加积分。' };
  let previous: unknown;
  let stop = true;
  const resume = () =>
    runReview(
      source,
      role,
      cards,
      { evalRunId: 'unit', recordCall: calls },
      undefined,
      generateStructured,
      {
        checkMaterialEvidence: true,
        progress: {
          reviewId: 'report',
          ownerId: 'owner',
          provider: 'fake',
          model: 'fake',
          previous,
          save: async (value) => {
            previous = structuredClone(value);
            if (stop) throw new Error('worker stopped');
          },
        },
      },
    );
  for (let i = 1; i <= 3; i++) {
    await expect(resume()).rejects.toThrow('worker stopped');
    expect(calls).toHaveBeenCalledTimes(i);
  }
  stop = false;
  const result = await resume();
  expect(calls).toHaveBeenCalledTimes(3);
  expect(result.calls.map((c) => c.invocationId)).toEqual(
    calls.mock.calls.map(([c]) => c.invocationId),
  );
  expect(result.verified[0]?.verdict).toBe('keep');
  // A syntactically valid but incomplete verification must never release the draft.
  if (!previous || typeof previous !== 'object') throw new Error('missing progress');
  const broken = structuredClone(previous);
  if (!('verification' in broken)) throw new Error('missing verification');
  Object.assign(broken.verification as object, { output: { decisions: [] } });
  previous = broken;
  const corrected = await resume();
  expect(calls).toHaveBeenCalledTimes(4);
  expect(corrected.verified[0]?.verdict).toBe('withdraw');
  expect(corrected.findings).toEqual([]);
});

it('discards stale product stages for a different input, source, rubric, model or owner and keeps evaluation independent', async () => {
  const { generateStructured } = createModelAdapter(new FakeLLM(), 'fake');
  const calls = vi.fn();
  const source = { ...input, questionMaterial: '样本 A 与样本 B' };
  const identity = { reviewId: 'review', ownerId: 'user', provider: 'fake', model: 'fake' };
  let previous: unknown;
  const run = (qa: ReviewInput = source, scope = identity, config = role, product = true) =>
    runReview(
      qa,
      config,
      cards,
      { evalRunId: 'test', recordCall: calls },
      undefined,
      generateStructured,
      {
        checkMaterialEvidence: product,
        progress: {
          ...scope,
          previous,
          save: async (value) => {
            previous = value;
          },
        },
      },
    );
  await run();
  expect(calls).toHaveBeenCalledTimes(3);
  const original = previous;
  const changed = [
    () => run({ ...source, questionMaterial: '样本 A 与样本 C' }),
    () => run({ ...source, resume: { id: 'updated', text: '合成资料' } }),
    ...['a', 'q'].map(
      (id) => () =>
        run({
          ...source,
          utterances: source.utterances.map((u) =>
            u.utteranceId === id ? { ...u, text: u.text + '。' } : u,
          ),
        }),
    ),
    () => run(source, { ...identity, model: 'another' }),
    () => run(source, { ...identity, provider: 'another' }),
    () => run(source, { ...identity, ownerId: 'another' }),
    () => run(source, { ...identity, reviewId: 'another' }),
    () =>
      run(source, identity, {
        ...role,
        criteria: role.criteria.map((c) => ({ ...c, description: c.description + '。' })),
      }),
  ];
  for (const rerun of changed) {
    previous = original;
    calls.mockClear();
    await rerun();
    expect(calls).toHaveBeenCalledTimes(3);
  }
  previous = original;
  calls.mockClear();
  await run(source, identity, role, false);
  expect(calls).toHaveBeenCalledTimes(2);
  expect(previous).toBe(original);
});

it('consolidates exact citations and suppresses duplicate actions only after separate verdicts', async () => {
  const other = { ...proposal, claim: '另一条独立的判断。' };
  const repeated = {
    ...proposal,
    evidence: [...proposal.evidence, ...proposal.evidence],
    passageIds: [passageId, passageId],
  };
  const fake = new FakeLLM({
    'review.generate': [{ content: JSON.stringify({ findings: [repeated, proposal, other] }) }],
    'review.verify': [
      {
        content: JSON.stringify({
          decisions: [keep, { ...keep, draftId: 2 }, { ...keep, draftId: 3 }],
        }),
      },
    ],
  });
  const result = await runReview(
    input,
    role,
    cards,
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
    { checkMaterialEvidence: true },
  );
  expect(result.draft.map(({ proposal }) => proposal)).toEqual([proposal, proposal, other]);
  expect(result.verified.map(({ verdict }) => verdict)).toEqual(['keep', 'withdraw', 'keep']);
  expect(result.verified[1]).toMatchObject({
    decision: { verdict: 'keep' },
    finding: null,
    nextAction: null,
  });
  expect(result.findings.map((f) => f.claim)).toEqual([proposal.claim, other.claim]);
  const baseline = await exercise([repeated, proposal], [keep, { ...keep, draftId: 2 }]).result;
  expect(baseline.draft.map(({ proposal }) => proposal)).toEqual([repeated, proposal]);
});

it.each([
  null,
  { criterionId: proposal.criterionId, questionQuote: '未出现的要求' },
  { criterionId: proposal.criterionId, questionQuote: '？' },
  { criterionId: 'unrelated', questionQuote: question },
])(
  'withdraws non-red-flag historical findings with an ungrounded selected target %j',
  async (selectedTarget) => {
    const nonRedFlag: ReviewProposal = {
      ...proposal,
      issueType: 'unclear_expression',
      mistakenQuote: undefined,
      passageIds: [],
      claim: '回答没有明确区分两次提交。',
      suggestion: '先分两步说明提交结果。',
    };
    const fake = new FakeLLM({
      'review.generate': [
        { content: JSON.stringify({ findings: [{ ...nonRedFlag, questionQuote: question }] }) },
      ],
      'review.verify': [{ content: JSON.stringify({ selectedTarget, decisions: [keep] }) }],
    });
    const calls = vi.spyOn(fake, 'complete');
    const result = await runReview(
      input,
      role,
      cards,
      { evalRunId: 'unit', recordCall: vi.fn() },
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
      { checkMaterialEvidence: true, reviewScopeMode: 'match_question' },
    );
    expect(calls).toHaveBeenCalledTimes(2);
    expect(result.verified[0]).toMatchObject({
      verdict: 'withdraw',
      finding: null,
      nextAction: null,
    });
  },
);

it('does not censor genuine red flags in product mode even when outside selectedTarget', async () => {
  const alternate = role.criteria.find(
    (c) => c.skillId === skillId && c.criterionId !== proposal.criterionId && !c.deprecated,
  )!;
  const matched = { ...proposal, questionQuote: question };
  const selectedTarget = { criterionId: proposal.criterionId, questionQuote: question };
  const fake = new FakeLLM({
    'review.generate': [{ content: JSON.stringify({ findings: [matched] }) }],
    'review.verify': [
      { content: JSON.stringify({ observable: [], unknown: null }) },
      {
        content: JSON.stringify({
          selectedTarget,
          decisions: [
            {
              ...keep,
              verdict: 'revise',
              replacement: { ...matched, criterionId: alternate.criterionId },
              evidenceCheck: { relation: 'candidate_only' },
            },
          ],
        }),
      },
    ],
  });
  let previous: unknown;
  const calls = vi.spyOn(fake, 'complete');
  const run = () =>
    runReview(
      { ...input, questionMaterial: '两个账号。' },
      role,
      cards,
      { evalRunId: 'unit', recordCall: vi.fn() },
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
      {
        checkMaterialEvidence: true,
        reviewScopeMode: 'match_question',
        progress: {
          provider: 'fake',
          model: 'fake',
          ownerId: 'o',
          reviewId: 'r',
          previous,
          save: async (value) => {
            previous = value;
          },
        },
      },
    );
  for (let i = 0; i < 2; i++) {
    const result = await run();
    expect(result.verified[0]).toMatchObject({
      verdict: 'revise',
      finding: {
        criterionId: alternate.criterionId,
        issueType: 'knowledge_gap',
        suggestion: proposal.suggestion,
      },
      nextAction: { type: 'learn', instruction: proposal.suggestion },
    });
  }
  expect(calls).toHaveBeenCalledTimes(3);
});

it('emits deterministic offline coachInsight in product mode with fast params while preserving eval params', async () => {
  const productFake = new FakeLLM();
  const productSpy = vi.spyOn(productFake, 'complete');
  const productResult = await runReview(
    {
      ...input,
      utterances: [
        { revisionId, utteranceId: 'q', speakerRole: 'interviewer', text: question },
        {
          revisionId,
          utteranceId: 'a',
          speakerRole: 'candidate',
          text: '我们团队日活两千没遇到过这种并发冲突，我们一般直接走默认配置。',
          timingPrecision: 'chunk',
          mediaAssetId: 'clip',
          startMs: 1000,
          endMs: 2500,
        },
      ],
    },
    role,
    cards,
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(productFake, 'fake').generateStructured,
    { checkMaterialEvidence: true },
  );
  expect(productResult.status).toBe('reviewed');
  if (productResult.status !== 'reviewed') throw new Error('Expected reviewed status');
  expect(productResult.coachInsight).toMatchObject({
    qaItemId: 'target',
    barSignal: { verdict: 'no_hire', targetLevel: 'mid' },
    deliveryCheck: { starComplete: false, ownership: 'mostly_we' },
    strongRewrite: {
      outline: expect.arrayContaining([expect.any(String)]),
      spokenScript: expect.any(String),
      deltaNote: expect.any(String),
    },
  });
  expect(productSpy.mock.calls.every(([req]) => req.params.thinking === 'disabled')).toBe(true);
  expect(productSpy.mock.calls.every(([req]) => req.params.maxTokens <= 6144)).toBe(true);

  const evalFake = new FakeLLM();
  const evalSpy = vi.spyOn(evalFake, 'complete');
  const evalResult = await runReview(
    input,
    role,
    cards,
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(evalFake, 'fake').generateStructured,
  );
  expect(evalResult.status).toBe('reviewed');
  if (evalResult.status !== 'reviewed') throw new Error('Expected reviewed status');
  expect('coachInsight' in evalResult ? evalResult.coachInsight : undefined).toBeUndefined();
  expect(
    evalSpy.mock.calls.every(
      ([req]) => req.params.thinking === 'enabled' && req.params.reasoningEffort === 'high',
    ),
  ).toBe(true);
});
