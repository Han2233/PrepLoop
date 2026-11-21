import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { LessonReader } from './lesson-reader';
import { StepQuestion } from './step-question';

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
      firstDiagram="step-2"
      sources={null}
      panel={
        <StepQuestion
          initial="取回结果"
          question={{
            kind: 'short_answer',
            prompt: '下一步怎么做？',
            answer: '读取原有结果',
            explanation: '根据已保存的流水核对。',
          }}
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
  expect(markup).toContain('?step=step-2#lesson-diagram');
});
