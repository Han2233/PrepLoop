import { renderToStaticMarkup } from 'react-dom/server';
import type * as navigation from 'next/navigation';
import { expect, it, vi } from 'vitest';
import { LessonReader, shouldOpenChatForHash } from './lesson-reader';
import { presentQuestion } from './question-presentation';
import { StepQuestion } from './step-question';

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof navigation>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const stageSteps = [
  {
    id: 'step-1',
    title: '问题',
    narration: '先看问题。',
    sentences: [{ text: '先看问题。' }],
    questionFirst: false,
    interactive: false,
  },
  {
    id: 'step-2',
    title: '解释',
    narration: '再看解释。',
    sentences: [{ text: '再看解释。' }],
    questionFirst: false,
    interactive: true,
  },
];
const target = {
  projectId: '00000000-0000-4000-8000-000000000001',
  lessonId: '00000000-0000-4000-8000-000000000002',
};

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
      steps={stageSteps}
      target={target}
      rate={1}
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

it('starts in reading mode, keeps listening mounted and places navigation after content', () => {
  const markup = renderToStaticMarkup(
    <LessonReader
      chapters={stageSteps.map(({ id, title }) => ({ id, title }))}
      at={0}
      steps={stageSteps}
      target={target}
      rate={1}
      practiceEnabled={false}
      visual={<svg aria-label="图示" />}
      sources={null}
      panel={<p>正文</p>}
      chat={<p>问答区</p>}
    />,
  );
  expect(markup).toContain('aria-label="课堂舞台"');
  expect(markup).toContain('老师 · 第 1 步 / 共 2 步 · 问题');
  expect(markup).toContain('先看问题。');
  expect(markup).toContain('开始讲解');
  expect(markup).toMatch(/aria-pressed="true"[^>]*>.*?看图文<\/button>/);
  expect(markup).toMatch(/data-listening-controls="true"[^>]*hidden/);
  expect(markup.indexOf('aria-label="图示"')).toBeLessThan(markup.indexOf('切换学习步骤'));
  expect(markup.indexOf('正文')).toBeLessThan(markup.indexOf('切换学习步骤'));
  expect(markup).toContain('重听本步');
  expect(markup).toContain('aria-pressed="true"');
  expect(markup).toContain('自动翻页');
  expect(markup).toContain('空格键播放或暂停');
  expect(markup).toContain('role="tablist"');
  // The chat stays mounted behind its tab so an answer in progress is not cut off.
  expect(markup).toMatch(/id="stage-panel-chat"[^>]*hidden/);
  expect(markup).toContain('问答区');
  expect(markup).not.toContain('再看解释。');
});

it('shows the whole diagram before playback and lists the current step sentence by sentence', () => {
  const sentences = [
    { text: '先看读请求。', node: 'read' },
    { text: '再看回填。', node: 'fill' },
  ];
  const markup = renderToStaticMarkup(
    <LessonReader
      chapters={stageSteps.map(({ id, title }) => ({ id, title }))}
      at={0}
      steps={[
        { ...stageSteps[0]!, narration: '先看读请求。再看回填。', sentences },
        stageSteps[1]!,
      ]}
      target={target}
      rate={1}
      practiceEnabled={false}
      stageDiagram={{
        kind: 'flow',
        direction: 'right',
        nodes: [
          { id: 'read', label: '读请求未命中' },
          { id: 'fill', label: '回填旧值' },
        ],
        edges: [{ from: 'read', to: 'fill' }],
        caption: '旧值被写回。',
      }}
      sources={null}
      panel={<p>正文</p>}
    />,
  );
  // Reading the diagram alone still works: nothing is hidden until narration starts (ADR-0018).
  expect(markup).toContain('读请求未命中');
  expect(markup).toContain('回填旧值');
  expect(markup).toContain('aria-label="本步讲解词，点一句从这里讲"');
  expect(markup.match(/<button[^>]*>先看读请求。<\/button>/)).not.toBeNull();
  expect(markup.match(/<button[^>]*>再看回填。<\/button>/)).not.toBeNull();
});

it('uses a compact mode bar without the dark stage on diagramless reading steps and keeps the outline visible in the desktop rail', () => {
  const diagramless = renderToStaticMarkup(
    <LessonReader
      chapters={stageSteps.map(({ id, title }) => ({ id, title }))}
      at={0}
      steps={stageSteps}
      target={target}
      rate={1}
      practiceEnabled={false}
      sources={null}
      panel={<p>纯文字步骤</p>}
      chat={<p>问答区</p>}
    />,
  );
  expect(diagramless).not.toContain('bg-stage-gradient');
  expect(diagramless).toContain('看图文');
  expect(diagramless).toContain('听讲');
  // Persistent desktop course step outline appears before the Q&A / Script tabs and is not hidden.
  expect(diagramless).toContain('aria-label="课程目录"');
  expect(diagramless.indexOf('aria-label="课程目录"')).toBeLessThan(
    diagramless.indexOf('role="tablist"'),
  );
  // Tabs below outline show 问答 and 讲解词.
  expect(diagramless.indexOf('id="stage-tab-chat"')).toBeLessThan(
    diagramless.indexOf('id="stage-tab-script"'),
  );

  const withVisual = renderToStaticMarkup(
    <LessonReader
      chapters={stageSteps.map(({ id, title }) => ({ id, title }))}
      at={0}
      steps={stageSteps}
      target={target}
      rate={1}
      practiceEnabled={false}
      visual={<svg aria-label="图示" />}
      sources={null}
      panel={<p>含图步骤</p>}
    />,
  );
  expect(withVisual).toContain('bg-stage-gradient');

  expect(shouldOpenChatForHash('#classroom')).toBe(true);
  expect(shouldOpenChatForHash('#lesson-step')).toBe(false);
  expect(shouldOpenChatForHash('')).toBe(false);
});
