import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { mainQuestionSchema } from '../agents/interviewer/schema';
import { materialForTurn, materialOpportunity } from './interview-material';
import type { InterviewState, InterviewTurn } from './interview-state';

const material = '方案甲保留预约\n方案乙释放预约';
const draft = {
  question: '看这两条记录，哪个方案会先释放预约？',
  basis: null,
  questionTemplateId: null,
  targetCriterionIds: [],
  material,
};
const state: InterviewState = {
  plan: [
    { focus: '工作经历', skillIds: [], angle: 'experience' },
    { focus: '排期调整', skillIds: [], angle: 'practice' },
    { focus: '需求澄清', skillIds: [], angle: 'diagnosis' },
  ],
  status: 'asking',
  roleId: 'scheduling',
  roleVersion: '1',
  rubricVersion: '1',
  questionsVersion: '1',
  mainIndex: 1,
  followUpIndex: 0,
  maxFollowUps: 2,
  session: { round: 'combined', minutes: 30 },
  turns: [],
};
const main: InterviewTurn = {
  ...draft,
  seq: 2,
  parentSeq: null,
  mainIndex: 1,
  followUpIndex: 0,
  call: null,
  answer: null,
  decision: null,
};

describe('practical material', () => {
  it('allows material on a relevant work task until one has been used', () => {
    expect(materialOpportunity(state)).toBe(true);
    expect(materialOpportunity({ ...state, mainIndex: 0 })).toBe(false);
    expect(materialOpportunity({ ...state, mainIndex: 2 })).toBe(true);
    expect(materialOpportunity({ ...state, mainIndex: 2, turns: [main] })).toBe(false);
    expect(materialOpportunity({ ...state, session: { round: 'professional', minutes: 15 } })).toBe(
      false,
    );
    expect(materialOpportunity({ ...state, session: { round: 'hr', minutes: 30 } })).toBe(false);
  });

  it('passes the same material to a related follow-up, and leaves other questions alone', () => {
    const frozen = { ...state, turns: [main] };
    expect(materialForTurn(frozen, main)).toBe(material);
    expect(materialForTurn(frozen, { ...main, seq: 3, parentSeq: 2, material: undefined })).toBe(
      material,
    );
    expect(materialForTurn(frozen, { ...main, seq: 4, material: undefined })).toBeUndefined();
  });

  it('checks model output against the material slot and its public question', () => {
    const inputs = {
      roleName: '活动排期',
      focus: '排期调整',
      round: { number: 2, total: 3 },
      documents: { resume: '', job_description: '' },
      history: [],
      criteria: [],
      templates: [],
      rules: [],
    };
    expect(mainQuestionSchema(inputs).safeParse(draft).success).toBe(false);
    const ordinary = z.toJSONSchema(mainQuestionSchema(inputs), { io: 'input' });
    expect(ordinary.properties).not.toHaveProperty('material');
    const check = mainQuestionSchema({ ...inputs, materialOpportunity: true });
    expect(check.safeParse(draft).success).toBe(true);
    expect(check.safeParse({ ...draft, material: 'a'.repeat(651) }).success).toBe(false);
    expect(
      check.safeParse({
        ...draft,
        material: undefined,
        question: '看这份材料，哪个方案会先释放预约？',
      }).success,
    ).toBe(false);
    expect(check.safeParse({ ...draft, question: '你怎么和同事沟通？' }).success).toBe(false);
  });
});
