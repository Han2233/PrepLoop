import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { defaultInterviewSettings as settings, interviewPreview } from '@/lib/interviews';
import { TodayPlan, scenarioParts, todayPlan } from './today-plan';

it('offers distinct 5 / 15 / 30 minute modes without silently falling back on long mocks', () => {
  expect(todayPlan(5, false, settings).action).toBe('quick');
  expect(todayPlan(15, false, settings).action).toBe('learn');
  expect(todayPlan(15, true, settings).action).toBe('quick');
  expect(todayPlan(30, false, settings)).toMatchObject({ action: 'mock', exceedsBudget: false });
  expect(todayPlan(30, false, { mainQuestionCount: 10, maxFollowUps: 5 })).toEqual({
    action: 'mock',
    estimate: 80,
    exceedsBudget: true,
  });
});
it('shows the question budget before starting, including the no-follow-up case', () => {
  expect(interviewPreview(settings)).toContain('3 道主问题 · 每题最多追问 2 次 · 约 9–15 分钟');
  expect(interviewPreview({ mainQuestionCount: 1, maxFollowUps: 0 })).toBe(
    '1 道主问题 · 不追问 · 约 3 分钟',
  );
});

it('starts with the lesson, then moves to the same question after remediation', () => {
  expect(todayPlan(15, false, settings)).toMatchObject({
    action: 'learn',
    path: ['看短课', '答一题', '看复盘'],
  });
  expect(todayPlan(5, false, settings)).toMatchObject({
    action: 'quick',
    path: ['1 道主问题', '答完看复盘'],
  });
  expect(todayPlan(15, true, settings, true).action).toBe('retake');
  expect(todayPlan(30, true, { mainQuestionCount: 10, maxFollowUps: 5 }, true)).toEqual({
    action: 'mock',
    estimate: 80,
    exceedsBudget: true,
  });
});

it('keeps scenario tiles faithful to a short question with no extra events or answer hints', () => {
  const question = '数据库改价后删缓存失败，第 3 分钟重试删除成功。第 4 分钟读到的是哪个价格？';
  const parts = scenarioParts(question);
  expect(parts).toHaveLength(3);
  expect(parts?.join('')).toBe(question);
  expect(scenarioParts('下单超时，怎么避免创建重复订单？')).toEqual([
    '下单超时，',
    '怎么避免创建重复订单？',
  ]);
  expect(scenarioParts('怎么避免创建重复订单？')).toBeNull();
  expect(scenarioParts('这件事情，可能要分两部分讲。')).toBeNull();
  expect(scenarioParts('如何区分 A、B 和 C？如何核验？')).toBeNull();
});

it.each(['删缓存失败后重试', '同一笔订单的重试'])(
  'keeps %s visible when offering a full mock',
  (title) => {
    const html = renderToStaticMarkup(
      <TodayPlan
        title={title}
        initialMinutes={30}
        settings={settings}
        studied={false}
        quick={null}
        lesson={null}
        replay={null}
        alternative={null}
        interview="去模拟面试"
      />,
    );
    expect(html).toContain(title);
    expect(html).toContain('综合模拟');
    expect(html).toContain('去模拟面试');
  },
);

it('displays actual estimated duration on 30-minute mock when saved settings exceed 25 minutes and uses container queries for scenario tiles', () => {
  const html = renderToStaticMarkup(
    <TodayPlan
      title="订单超时重试"
      exercise="下单超时，怎么避免创建重复订单？"
      initialMinutes={30}
      settings={{ mainQuestionCount: 6, maxFollowUps: 2 }}
      studied={false}
      quick={null}
      lesson={null}
      replay={null}
      alternative={null}
      interview="去模拟面试"
    />,
  );
  expect(html).toContain('综合模拟');
  expect(html).toContain('约 18–30 分钟');
  expect(html).toContain('最长约 30 分钟');
  expect(html).toContain('@container');
  expect(html).toContain('@[480px]:flex-row');
  expect(html).not.toContain('max-[500px]');
});
