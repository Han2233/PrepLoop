export type LessonFailureKind =
  'timeout' | 'quality' | 'inputs_changed' | 'source_missing' | 'service';

export function lessonFailureKind(code: string | null | undefined): LessonFailureKind {
  if (code === 'lesson_timeout') return 'timeout';
  if (code === 'lesson_quality_review') return 'quality';
  if (code === 'lesson_inputs_changed') return 'inputs_changed';
  if (code === 'lesson_source_missing' || code === 'lesson_invalid_input') return 'source_missing';
  return 'service';
}

export const lessonFailureCopy = {
  timeout: {
    step: '生成超时',
    reason:
      '本次生成已达到 6 分钟上限。点“继续生成”后会从上次保存的进度继续，未保存的部分会重新处理。每次最多运行 6 分钟。',
    action: '继续生成',
  },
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
    reason: '服务中断了。继续生成会复用已保存的进度，未保存的部分可能需要重做。',
    action: '继续生成',
  },
} satisfies Record<LessonFailureKind, { step: string; reason: string; action: string }>;
