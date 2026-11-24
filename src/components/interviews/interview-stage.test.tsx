import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { InterviewStage } from './interview-stage';

it('shows this question as a dialogue without numbers, counts or evaluation', () => {
  const html = renderToStaticMarkup(
    <InterviewStage
      earlier={[
        { question: '缓存失效时数据库怎么保护？', answer: '加互斥锁回源。' },
        { question: '锁超时怎么办？', answer: null },
      ]}
      question="如果持锁的实例挂了呢？"
      phase="speaking"
      status="正在朗读题目"
    />,
  );
  const order = [
    '缓存失效时数据库怎么保护？',
    '加互斥锁回源。',
    '锁超时怎么办？',
    '未作答',
    '如果持锁的实例挂了呢？',
  ];
  const positions = order.map((text) => html.indexOf(text));
  expect(positions.every((p) => p >= 0)).toBe(true);
  expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  expect(html).toContain('aria-current="true"');
  expect(html).toContain('正在朗读题目');
  expect(html).toContain('你的回答：');
  for (const hidden of ['追问', '主问题', '第 ', '/ ', '已展现', '待练习', '评价'])
    expect(html).not.toContain(hidden);
});

it('keeps the stage while the interviewer prepares the next question', () => {
  const html = renderToStaticMarkup(
    <InterviewStage earlier={[]} phase="none" status="面试官正在准备问题" />,
  );
  expect(html).toContain('面试官正在准备问题');
  expect(html).not.toContain('本题对话');
});
