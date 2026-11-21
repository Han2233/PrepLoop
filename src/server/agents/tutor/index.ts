import { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import { lessonDiagramRenderer } from '../../domain/lesson-diagram';
import { lessonPrompt } from './prompts';
import { tutorSchema, type LessonDraft } from './schema';

export interface LessonMaterials {
  role: string;
  skill: string;
  criteria: string[];
  requirements: string[];
  passages: { number: number; title: string; text: string }[];
  feedback: { question: string; claim: string; quotes: string[]; instruction: string } | null;
}

function example(haveSources: boolean): LessonDraft {
  const question = {
    kind: 'short_answer' as const,
    prompt: '哪个观测能帮你区分这两种解释？',
    answer: '比较输入与输出的同一字段。',
    explanation: '先找到状态首次变化的位置，再检查该步的条件。',
  };
  return {
    title: '定位一次状态变化',
    objectives: ['能沿着记录找到第一个分歧点。'],
    steps: [
      {
        title: '比较相邻状态',
        body: '把一次输入与它的输出并排，检查字段变化。',
        narration: '沿箭头看同一个字段。',
        sourceNumbers: haveSources ? [1] : [],
        diagram: {
          kind: 'mermaid',
          code: 'flowchart TD\nA["输入记录"]\nB["输出记录"]\nA --> B',
          caption: '沿箭头比较状态。',
        },
      },
      {
        title: '换一个条件',
        body: '假设字段已经在输入里缺失，尝试解释下一步该检查哪里。',
        narration: '先判断哪一步还有可检查的证据。',
        sourceNumbers: [],
        check: question,
      },
    ],
    practice: [question],
  };
}
export async function generateLesson(
  materials: LessonMaterials,
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
) {
  const sample = example(materials.passages.length > 0);
  return generate({
    purpose: 'lesson.generate',
    prompt: lessonPrompt,
    schema: tutorSchema(materials.passages.length, await lessonDiagramRenderer()),
    example: sample,
    offlineOutput: () => ({
      ...sample,
      title: materials.skill + '练习',
      steps: sample.steps.map((step, i) =>
        i
          ? step
          : { ...step, body: materials.passages[0]?.text ?? materials.criteria[0] ?? step.body },
      ),
    }),
    messages: [{ role: 'user', content: JSON.stringify(materials) }],
    ctx,
    signal,
  });
}
