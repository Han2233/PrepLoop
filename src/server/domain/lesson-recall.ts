import { createHash } from 'node:crypto';
import { lessonSchema, type Lesson, type LessonSource } from '../../lib/lesson';

export function practiceIntent(lesson: boolean | null, account: boolean | null) {
  if (lesson !== null) return { enabled: lesson, source: 'lesson' as const };
  if (account !== null) return { enabled: account, source: 'account' as const };
  return { enabled: false, source: 'unspecified' as const };
}

type Published = {
  ownerId: string;
  id: string;
  projectId: string;
  idempotencyKey: string;
  roleConfigVersion: string;
  skillId: string;
  content: Lesson;
  source: LessonSource;
};

// Re-read the original lesson, never the current route or a client-provided rubric.
export function practiceDigest(course: Published) {
  return createHash('sha256')
    .update(
      JSON.stringify(
        [
          'practice-v1',
          course.ownerId,
          course.projectId,
          course.id,
          course.roleConfigVersion,
          course.idempotencyKey,
          course.skillId,
          course.source,
          lessonSchema.parse(course.content),
        ],
        (_key, value: unknown) => {
          // JSONB and Zod return object keys in different orders. Keep ordered lists intact.
          if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
          return Object.fromEntries(
            Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
          );
        },
      ),
    )
    .digest('hex');
}

const dependsOnContext =
  /(?:上[述面文图表]|下[图表]|如图|前[文题]|刚才|(?:你|您|我们)刚(?:刚)?[^，。？！\n]{1,16}的|(?:你|您|我们)(?:上次|之前|前面)?(?:说|讲|给出|提出|提到|描述|提过|提及|讨论|选择|选|列出)(?:过|到)?的|(?:沿用|按|根据|继续用)(?:你|您)的|\b(?:you (?:just )?(?:mentioned|described|proposed)|the (?:earlier|above|previous) (?:example|diagram|table|question|case))\b|这段(?:代码|材料|对话|经历)|该(?:案例|图|表格|项目)|按图|见附件|见上|见下|资料\s*\[\d+\])/iu;
const solution = /(?:参考答案|正确答案|答案\s*[为是：:]|标准解答|题目解析|评分标准|参考解析)/u;
const personal =
  /(?:\b[\w.-]+@[\w.-]+\.\w+\b|\b1[3-9]\d{9}\b|\bsk-[\w-]{12,}|(?:密码|密钥|token)\s*[:=：])/iu;

// A closed-book recall is an ungraded replay. Reject obvious dependencies, embedded
// solutions and personal identifiers. This screen cannot prove semantic correctness.
export function recallTask(course: Published, unavailable = false) {
  const { content, skillId, source } = course;
  if (
    unavailable ||
    skillId !== content.skillId ||
    (source.kind === 'skill' && source.skillId !== skillId)
  )
    return { reason: 'inactive' as const };
  if (!content.target) return { reason: 'missing' as const };
  const { exercise, criteria } = content.target;
  if (personal.test([exercise, ...criteria].join('\n'))) return { reason: 'sensitive' as const };
  if (solution.test(exercise)) return { reason: 'revealed' as const };
  if (
    exercise.trim().length < 6 ||
    exercise.length > 2400 ||
    dependsOnContext.test(exercise) ||
    !criteria.some((c) => c.trim().length && c.trim() !== exercise.trim())
  )
    return { reason: 'context' as const };
  return { prompt: exercise, criteria };
}

export function recallFeedback(criteria: string[]) {
  return (
    '对照原题，检查自己的回答是否说清了这些要点。\n' +
    criteria.map((criterion, i) => i + 1 + '. ' + criterion).join('\n')
  );
}
