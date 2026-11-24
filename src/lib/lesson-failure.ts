/**
 * How a failed lesson job should be explained. Quality failures restart from a fresh draft; every
 * other interruption keeps the saved steps and continues from the last checkpoint.
 */
export type LessonFailureKind = 'quality' | 'inputs_changed' | 'source_missing' | 'service';

export function lessonFailureKind(code: string | null | undefined): LessonFailureKind {
  if (code === 'lesson_quality_review') return 'quality';
  if (code === 'lesson_inputs_changed') return 'inputs_changed';
  if (code === 'lesson_source_missing' || code === 'lesson_invalid_input') return 'source_missing';
  return 'service';
}

export const lessonFailureCopy = {
  quality: {
    step: '审课未通过',
    reason:
      '修改两轮后，审课仍认为这节课没有讲到全部路线要求，所以没有发布。重新生成会从新的初稿开始。',
    action: '重新生成',
  },
  inputs_changed: {
    step: '短课生成失败',
    reason: '课程资料已更新，请重新生成。',
    action: '重新生成',
  },
  source_missing: {
    step: '短课生成失败',
    reason: '这节课依据的路线或复盘已不可用，暂时无法生成。',
    action: '重新生成',
  },
  service: {
    step: '生成中断',
    reason: '生成过程中服务没有正常返回，已完成的步骤都已保存。继续生成会从中断处接着做。',
    action: '继续生成',
  },
} satisfies Record<LessonFailureKind, { step: string; reason: string; action: string }>;
