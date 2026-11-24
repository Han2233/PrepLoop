import { describe, expect, it } from 'vitest';
import { goalRemainder, intakeDocumentStatus, minPastedDocumentChars } from './intake-documents';

const resume = '张三，三年 Java 后端开发，负责订单服务的缓存与数据库改造。'.repeat(3);
const jd = '岗位职责：设计高并发订单系统；任职要求：熟悉 Redis 与 MySQL。'.repeat(3);
const goal = '下周面试后端开发，想练缓存。\n' + resume + '\n' + jd;
const pasted = (text: string) => ({ text, sourceAssetId: null });

describe('intakeDocumentStatus', () => {
  it('asks to confirm excerpts copied from the goal and leaves attachments alone', () => {
    expect(
      intakeDocumentStatus({
        goal,
        excerpts: { resume, job_description: null },
        current: {
          resume: pasted(resume),
          job_description: { text: jd, sourceAssetId: 'asset' },
        },
      }),
    ).toEqual({
      states: { resume: 'from_goal', job_description: 'provided' },
      goalMayContain: true,
      needsReview: true,
    });
  });

  it('flags an empty extraction when the goal is long enough to hold a document', () => {
    expect(
      intakeDocumentStatus({
        goal,
        excerpts: { resume: null, job_description: null },
        current: { resume: null, job_description: null },
      }),
    ).toEqual({
      states: { resume: 'missing', job_description: 'missing' },
      goalMayContain: true,
      needsReview: true,
    });
  });

  it('stays quiet for a short goal or once the learner saved their own versions', () => {
    expect(
      intakeDocumentStatus({
        goal: '准备后端开发面试',
        excerpts: { resume: null, job_description: null },
        current: { resume: null, job_description: null },
      }).needsReview,
    ).toBe(false);
    expect(
      intakeDocumentStatus({
        goal,
        excerpts: { resume, job_description: jd },
        current: { resume: pasted(resume + '补充'), job_description: pasted(jd + '补充') },
      }),
    ).toEqual({
      states: { resume: 'provided', job_description: 'provided' },
      goalMayContain: false,
      needsReview: false,
    });
  });
});

it('removes saved excerpts from the goal before measuring what is left', () => {
  expect(goalRemainder(goal, [resume, jd])).toBe('下周面试后端开发，想练缓存。');
  expect(goalRemainder(goal, [null, null])).toBe(goal);
  expect(goalRemainder(goal, [resume]).length).toBeGreaterThanOrEqual(minPastedDocumentChars);
});
