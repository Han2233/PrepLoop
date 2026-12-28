import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { LessonV2Meta } from '@/lib/lesson-v2';
import { DrillCardView } from './drill-card-view';

const v2: LessonV2Meta = {
  version: 2,
  format: 'drill_card',
  pitch60s: '先给结论与核心目标，再讲两个关键取舍依据，最后用结果指标收口。',
  interviewTraps: [
    {
      trapQuestion: '如果上线后指标没有明显提升，怎么判断是不是方案本身的问题？',
      weakAnswer: '那就继续观察一段时间。',
      strongAnswer: '先拆分曝光、触达与转化漏斗，排查执行偏差后再判断是否回滚或换假设。',
      why: '面试官想看到归因拆解和止损机制。',
    },
  ],
  speakBackDrill: {
    prompt: '用 60 秒说明你会如何向业务方汇报一次未达预期的实验结果。',
    keySignals: ['先给客观数据结论', '拆解原因与边界', '给出下一步动作'],
    sampleStrongAnswer:
      '先同步核心指标变化，再指出是流量样本不足还是方案假设不成立，最后给出下一步验证计划。',
  },
};

it('renders the 60s pitch template, optional visual/summary, traps, and speak-back drill', () => {
  const html = renderToStaticMarkup(
    <DrillCardView
      lessonId="lesson-drill-1"
      title="实验复盘与归因沟通"
      v2={v2}
      summary="核心思路：把结果拆成流量、执行与假设三层排查。"
      practiceHref="/projects/proj-1/interviews"
    />,
  );
  expect(html).toContain('速记演练卡');
  expect(html).toContain('实验复盘与归因沟通');
  expect(html).toContain(v2.pitch60s);
  expect(html).toContain('把结果拆成流量、执行与假设三层排查');
  expect(html).toContain('面试官高频坑题');
  expect(html).toContain('60 秒口述复述');
});
