import { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import { followUpPrompt, questionPrompt } from './prompts';
import {
  followUpSchema,
  mainQuestionSchema,
  type InterviewMaterials,
  type InterviewDecision,
} from './schema';

export function askMainQuestion(
  materials: InterviewMaterials,
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
) {
  return generate({
    purpose: 'interview.question',
    prompt: materials.personalAngles?.length
      ? {
          ...questionPrompt,
          id: questionPrompt.id + '.personal',
          version: questionPrompt.version + '-1',
          template:
            questionPrompt.template +
            '\npersonalAngles 是私人面经中与本轮相符的可选考点问法。自行核实问题前提，只用它启发提问。不能作为经历证据、答案或题库模板。题意重复时另选与 focus 相符的角度。',
        }
      : questionPrompt,
    schema: mainQuestionSchema(materials),
    example: {
      question: '围绕本轮考点向候选人提出的一个完整问题。',
      basis: null,
      questionTemplateId: null,
      targetCriterionIds: [],
    },
    offlineOutput: () => {
      const template = materials.templates.find(
        (t) => !materials.history.some((turn) => turn.question === t.prompt),
      );
      return {
        question: template?.prompt ?? '你会怎样向同事解释「' + materials.focus + '」的关键原理？',
        questionTemplateId: template?.questionTemplateId ?? null,
        basis: null,
        targetCriterionIds: [],
      };
    },
    messages: [{ role: 'user', content: JSON.stringify(materials) }],
    ctx,
    signal,
  });
}

export function decideFollowUp(
  materials: InterviewMaterials,
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
) {
  const next: InterviewDecision = {
    decision: 'next_question',
    targetCriterionIds: [],
    rationale: '转入下一项考察方向。',
  };
  return generate({
    purpose: 'interview.follow_up',
    prompt: followUpPrompt,
    schema: followUpSchema(materials),
    example: next,
    offlineOutput: (): InterviewDecision => {
      const latest = materials.history.at(-1);
      if (!latest?.answer || latest.followUpIndex > 0) return next;
      const quote = Array.from(latest.answer.trim()).slice(0, 50).join('');
      const question = '你提到「' + quote + '」，你会如何验证这个判断？';
      if (materials.history.some((turn) => turn.question === question)) return next;
      return {
        decision: 'follow_up',
        question,
        answerQuote: quote,
        targetCriterionIds: [],
        rationale: '澄清回答中的判断依据。',
      };
    },
    messages: [{ role: 'user', content: JSON.stringify(materials) }],
    ctx,
    signal,
  });
}
