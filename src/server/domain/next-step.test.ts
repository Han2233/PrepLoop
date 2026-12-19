import { describe, expect, it } from 'vitest';
import { chooseNextStep } from './next-step';

const reading = (step: number, readAt: string, finished = false) => ({
  lessonId: 'lesson',
  title: '缓存删除失败的补偿',
  position: { stepId: 'step-' + step, step, total: 4, finished },
  readAt: new Date(readAt),
});
const review = (at: string) => ({ reviewId: 'review', interviewAt: new Date(at) });

describe('chooseNextStep', () => {
  it('starts an interview when nothing has been recorded yet', () => {
    expect(chooseNextStep({})).toEqual({ kind: 'start_interview' });
  });

  it('continues an interview in progress before anything else', () => {
    expect(
      chooseNextStep({
        activeInterview: { id: 'iv', source: 'retake' },
        lastLesson: reading(2, '2026-11-24T10:00Z'),
        latestReview: review('2026-11-23T10:00Z'),
      }),
    ).toEqual({ kind: 'continue_interview', interviewId: 'iv', retake: true });
  });

  it('continues a lesson read after the latest reviewed interview', () => {
    expect(
      chooseNextStep({
        lastLesson: reading(3, '2026-11-24T10:00Z'),
        latestReview: review('2026-11-23T10:00Z'),
      }),
    ).toMatchObject({ kind: 'continue_lesson', lessonId: 'lesson', position: { step: 3 } });
    expect(chooseNextStep({ lastLesson: reading(1, '2026-11-24T10:00Z') })).toMatchObject({
      kind: 'continue_lesson',
    });
  });

  it('opens a review that is newer than the last lesson reading', () => {
    expect(
      chooseNextStep({
        lastLesson: reading(3, '2026-11-22T10:00Z'),
        latestReview: review('2026-11-23T10:00Z'),
      }),
    ).toEqual({
      kind: 'view_review',
      reviewId: 'review',
      interviewAt: new Date('2026-11-23T10:00Z'),
    });
  });

  it('does not confuse opening the optional practice tab with completing a lesson', () => {
    const practice = reading(4, '2026-11-24T10:00Z', true);
    expect(chooseNextStep({ lastLesson: practice })).toMatchObject({ kind: 'continue_lesson' });
  });
  it('keeps the pending report accessible instead of pointing at an older one', () => {
    const task = {
      kind: 'session_task',
      interviewId: 'i',
      state: 'reviewing',
      uploaded: false,
      label: '正在复盘',
      pending: true,
    } as const;
    expect(chooseNextStep({ task, latestReview: review('2026-11-23T10:00Z') })).toEqual(task);
  });
});

it('offers practice on the completed course before older unfinished reading or feedback', () => {
  const completedLesson = {
    lessonId: 'done',
    title: '缓存重试',
    completedAt: new Date('2026-11-25T10:00Z'),
  };
  const records = {
    completedLesson,
    lastLesson: reading(2, '2026-11-23T10:00Z'),
    latestReview: review('2026-11-24T10:00Z'),
  };
  expect(chooseNextStep(records)).toEqual({
    kind: 'practice_lesson',
    lessonId: 'done',
    title: '缓存重试',
  });
  expect(chooseNextStep({ ...records, latestReview: review('2026-11-26T10:00Z') })).toMatchObject({
    kind: 'view_review',
  });
  expect(chooseNextStep({ ...records, lastLesson: reading(1, '2026-11-26T10:00Z') })).toMatchObject(
    { kind: 'continue_lesson' },
  );
});
