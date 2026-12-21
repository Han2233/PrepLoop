import { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import {
  adaptiveQuestionPrompt,
  followUpPrompt,
  questionPrompt,
  sessionQuestionPrompt,
  sessionFollowUpPrompt,
} from './prompts';
import {
  followUpSchema,
  isConciseQuestion,
  mainQuestionSchema,
  repeatedMainQuestion,
  type InterviewMaterials,
  type InterviewDecision,
} from './schema';

export function askMainQuestion(
  materials: InterviewMaterials,
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
) {
  const prompt = materials.session
    ? sessionQuestionPrompt
    : materials.practice
      ? adaptiveQuestionPrompt
      : questionPrompt;
  return generate({
    purpose: 'interview.question',
    prompt: materials.personalAngles?.length
      ? {
          ...prompt,
          id: prompt.id + '.personal',
          version: prompt.version + '-1',
          template:
            prompt.template +
            '\npersonalAngles 是私人面经中与本轮相符的可选考点问法。自行核实问题前提，只用它启发提问。不能作为经历证据、答案或题库模板。题意重复时另选与 focus 相符的角度。',
        }
      : prompt,
    schema: mainQuestionSchema(materials),
    example: {
      question: '围绕本轮考点向候选人提出的一个完整问题。',
      basis: null,
      questionTemplateId: null,
      targetCriterionIds: [],
    },
    offlineOutput: () => {
      const template = materials.templates.find(
        (t) =>
          !materials.history.some((turn) => turn.question === t.prompt) &&
          !repeatedMainQuestion(materials, t.prompt) &&
          (!materials.practice || isConciseQuestion(t.prompt)),
      );
      const focus = materials.focus;
      const subject = Array.from(focus.replace(/[?？]/gu, '')).slice(0, 40).join('');
      const session = materials.session;
      const alternatives =
        session?.round === 'hr'
          ? [
              (
                {
                  motivation: '这份工作中，最吸引你的是什么？',
                  collaboration: '能讲一次你和同伴意见不一致时，你是怎么沟通的吗？',
                  adaptation: '上次进入一个不熟悉的环境时，你是怎么适应的？',
                  expectations: '对下一份工作的团队氛围，你最看重什么？',
                  reflection: '有没有一条反馈让你改变了自己的工作习惯？',
                  experience: '哪段经历让你觉得自己适合这份工作？',
                } as Record<string, string>
              )[session.angle]!,
              '关于「' + subject + '」这部分工作，你最期待从团队里学到什么？',
              '如果接触「' + subject + '」时遇到困难，你会怎么向同事求助？',
              '「' + subject + '」这类工作与你的下一步职业打算有什么关系？',
            ]
          : [
              ...(session?.round === 'manager'
                ? ['在「' + subject + '」这类任务里，你会主动承担哪一步？']
                : []),
              ...(/[?？]$/.test(focus) ? [focus] : []),
              '你会怎样向同事解释「' + focus + '」的关键原理？',
              '遇到「' + focus + '」时，哪个条件会改变你的判断？',
              '在「' + focus + '」里，你会用什么反例验证一个常见结论？',
              '如果实际行为和预期不同，你会怎样定位「' + focus + '」的问题？',
              '要为刚入职的同事解释「' + focus + '」，你会先澄清哪个概念？',
              '如果只能验证一项事实，你会怎样检查「' + focus + '」的一个关键假设？',
              '在「' + focus + '」中，哪些信号能帮你及早发现方案失效？',
              '考察「' + focus + '」时，什么条件下最直接的做法不再可靠？',
              '如何为「' + focus + '」设计一个能排除常见误判的小实验？',
              '在「' + focus + '」的任务中，有哪些信息只能用来缩小范围？',
            ];
      const fresh = alternatives.find(
        (item) =>
          !repeatedMainQuestion(materials, item) &&
          (!materials.practice || isConciseQuestion(item)),
      );
      return {
        question: template?.prompt ?? fresh ?? '这个考点最容易忽略的一个条件是什么？',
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
    prompt: materials.session ? sessionFollowUpPrompt : followUpPrompt,
    schema: followUpSchema(materials),
    example: next,
    offlineOutput: (): InterviewDecision => {
      const latest = materials.history.at(-1);
      if (!latest?.answer || latest.followUpIndex > 0) return next;
      const quote = Array.from(latest.answer.trim()).slice(0, 50).join('');
      const quotedQuestion = '你提到「' + quote + '」，你会如何验证这个判断？';
      const question =
        materials.session?.round === 'hr'
          ? '当时是什么让你这么想的？'
          : isConciseQuestion(quotedQuestion)
            ? quotedQuestion
            : '你会如何验证刚才的判断？';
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
