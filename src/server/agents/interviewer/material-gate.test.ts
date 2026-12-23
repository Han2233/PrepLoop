import { expect, it, vi } from 'vitest';
import { createModelAdapter } from '../../ai/model';
import { FakeLLM } from '../../ai/fake';
import { askMainQuestion } from './index';

it('does not expose a generated task when independent material verification is unavailable', async () => {
  const fake = new FakeLLM({
    'interview.question': [
      {
        content: JSON.stringify({
          question: '看这份记录，你能确认送达了吗？',
          material: '供应单：预计周三送达。',
          basis: null,
          questionTemplateId: null,
          targetCriterionIds: [],
        }),
      },
    ],
    'interview.check_material': [{ fail: true }],
  });
  const issues = vi.fn();
  await expect(
    askMainQuestion(
      {
        roleName: '供应链运营',
        focus: '履约核实',
        session: { round: 'professional', angle: 'practice' },
        round: { number: 2, total: 4 },
        documents: { resume: '', job_description: '' },
        history: [],
        criteria: [],
        templates: [],
        rules: [],
        materialOpportunity: true,
      },
      { evalRunId: 'unit', recordCall: vi.fn(), onInterviewIssue: issues },
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
    ),
  ).rejects.toMatchObject({ code: 'invalid_schema' });
  expect(issues).toHaveBeenCalledWith('material_unverified');
});
