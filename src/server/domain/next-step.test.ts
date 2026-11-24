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

  it('moves past a finished lesson to the review or a new interview', () => {
    const finished = reading(4, '2026-11-24T10:00Z', true);
    expect(
      chooseNextStep({ lastLesson: finished, latestReview: review('2026-11-23T10:00Z') }),
    ).toMatchObject({ kind: 'view_review' });
    expect(chooseNextStep({ lastLesson: finished })).toEqual({ kind: 'start_interview' });
  });
});
