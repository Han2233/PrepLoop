import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { LessonReader } from './lesson-reader';
import { presentQuestion } from './question-presentation';
import { StepQuestion } from './step-question';

const prompt = {
  kind: 'short_answer' as const,
  prompt: '活动只有一个剩余席位。你会先核实哪条报名记录？',
  answer: '核对已经确认的报名记录。',
  explanation: '等候名单里的申请仍未获确认。',
};

it('invites an independent answer or a deliberate reveal before showing the explanation', () => {
  const markup = renderToStaticMarkup(
    <StepQuestion
      question={presentQuestion(prompt, false)}
      revealHref="?step=step-1&explain=1#lesson-answer"
      action={async () => ({})}
    />,
  );
  expect(markup).toContain(prompt.prompt);
  expect(markup).toContain('直接看讲解');
  expect(markup).not.toContain(prompt.answer);
  expect(markup).not.toContain(prompt.explanation);
});

it('allows reading the reference answer without recording an attempt', () => {
  const markup = renderToStaticMarkup(
    <StepQuestion question={presentQuestion(prompt, true)} revealed action={async () => ({})} />,
  );
  expect(markup).toContain(prompt.answer);
  expect(markup).toContain(prompt.explanation);
  expect(markup).not.toContain('回答已保存');
});

it('renders the requested step with reloadable links and its previously submitted answer', () => {
  const chapters = [
    { id: 'step-1', title: '问题' },
    { id: 'step-2', title: '解释' },
    { id: 'practice', title: '课后自测' },
  ];
  const markup = renderToStaticMarkup(
    <LessonReader
      chapters={chapters}
      at={1}
      practiceEnabled
      diagramStepId="step-2"
      sources={null}
      panel={
        <StepQuestion
          initial="取回结果"
          question={presentQuestion(
            {
              kind: 'short_answer',
              prompt: '下一步怎么做？',
              answer: '读取原有结果',
              explanation: '根据已保存的流水核对。',
            },
            true,
          )}
          action={async () => ({})}
        />
      }
    />,
  );
  expect(markup).toContain('第 2 步 · 共 2 步');
  expect(markup).toContain('取回结果');
  expect(markup).toContain('回答已保存 · 对照参考答案');
  expect(markup).toContain('?step=step-1#lesson-step');
  expect(markup).toContain('?step=practice#lesson-step');
  expect(markup).toContain('?step=step-2&amp;explain=1#lesson-diagram');
});
