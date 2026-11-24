import type { JobStatus } from './job-status';

/** What the lesson page may know about a generation job: booleans and counts, never draft text. */
export type LessonGenerationSnapshot = {
  status: JobStatus;
  step: string;
  hasPlan: boolean;
  usesPublicSources: boolean;
  hasSourceSelection: boolean;
  revisions: number;
  checkedPractice: boolean;
};

export type LessonGenerationStageId =
  'queued' | 'plan' | 'sources' | 'writing' | 'review' | 'practice' | 'publish';
export type LessonGenerationStageState = 'done' | 'current' | 'stopped' | 'pending';
export type LessonGenerationStage = {
  id: LessonGenerationStageId;
  label: string;
  state: LessonGenerationStageState;
};
export type LessonGenerationProgress = {
  stages: LessonGenerationStage[];
  current: LessonGenerationStageId | null;
  /** One sentence about what is happening now, or why it stopped. */
  activity: string;
};

const labels: Record<LessonGenerationStageId, string> = {
  queued: '排队',
  plan: '确定学习目标',
  sources: '挑选资料',
  writing: '编写讲解和图示',
  review: '审课',
  practice: '检查选做题',
  publish: '发布',
};

function currentStage(s: LessonGenerationSnapshot): LessonGenerationStageId | null {
  if (s.status === 'queued') return 'queued';
  if (s.status === 'succeeded' || s.step === 'saved') return null;
  switch (s.step) {
    case 'generating':
      if (!s.hasPlan) return 'plan';
      return s.usesPublicSources && !s.hasSourceSelection ? 'sources' : 'writing';
    case 'auditing':
    case 'revising':
    case 'review_failed':
      return 'review';
    case 'checking_practice':
      return 'practice';
    case 'publishing':
      return 'publish';
    default:
      return 'plan';
  }
}

function activity(s: LessonGenerationSnapshot, current: LessonGenerationStageId | null) {
  if (current === null) return '短课已生成。';
  const stopped = s.status === 'failed' || s.status === 'cancelled';
  if (stopped) return `在“${labels[current]}”这一步停了下来，已完成的步骤都已保存。`;
  switch (current) {
    case 'queued':
      return s.step === 'start'
        ? '前面还有其他任务，轮到这节课就会开始。'
        : '刚才中断了，正在排队从中断处继续。';
    case 'plan':
      return '正在想清楚这节课要你学会做哪个判断。';
    case 'sources':
      return '正在从岗位资料里挑出能讲清这个判断的段落。';
    case 'writing':
      return '正在按学习目标写讲解，并配上图示。这一步通常最久。';
    case 'review':
      if (s.step === 'revising')
        return `正在按审课意见修改（第 ${s.revisions + 1} 轮，最多两轮）。`;
      return s.revisions > 0
        ? '修改完成，正在复审。'
        : '另一位老师正在逐项核对路线要求有没有讲清。';
    case 'practice':
      return '正在核对选做题和解法是否与讲解一致。';
    case 'publish':
      return '正在保存课程，马上就好。';
  }
}

export function lessonGenerationProgress(s: LessonGenerationSnapshot): LessonGenerationProgress {
  const current = currentStage(s);
  const ids: LessonGenerationStageId[] = [
    ...(s.status === 'queued' ? (['queued'] as const) : []),
    'plan',
    ...(s.usesPublicSources ? (['sources'] as const) : []),
    'writing',
    'review',
    // The practice check only runs when the lesson keeps an independent question.
    ...(s.checkedPractice || current === 'practice' ? (['practice'] as const) : []),
    'publish',
  ];
  const at = current === null ? ids.length : ids.indexOf(current);
  const stopped = s.status === 'failed' || s.status === 'cancelled';
  return {
    current,
    activity: activity(s, current),
    stages: ids.map((id, i) => ({
      id,
      label: labels[id],
      state: i < at ? 'done' : i > at ? 'pending' : stopped ? 'stopped' : 'current',
    })),
  };
}

/** Median of earlier successful runs, so the wait can be framed by the learner's own history. */
export function typicalDuration(durationsMs: number[]) {
  const sorted = durationsMs.filter((ms) => Number.isFinite(ms) && ms > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  return { minutes: Math.max(1, Math.round(median / 60000)), samples: sorted.length };
}

export function formatElapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes > 0 ? `${minutes} 分 ${String(rest).padStart(2, '0')} 秒` : `${rest} 秒`;
}
