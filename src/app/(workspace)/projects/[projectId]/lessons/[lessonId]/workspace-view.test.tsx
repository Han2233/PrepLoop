import { renderToReadableStream } from 'react-dom/server';
import type * as navigation from 'next/navigation';
import { expect, it, vi } from 'vitest';
import { StepQuestion } from '@/components/lessons/step-question';
import { CoursePractice } from '@/components/lessons/course-practice';
import { ClassroomChat } from '@/components/lessons/classroom-chat';
import { LessonReader } from '@/components/lessons/lesson-reader';
import type { ClassroomMessage } from '@/lib/classroom';
import type { Lesson } from '@/lib/lesson';
import { progressAction } from './actions';
import { LessonContent, LessonGenerationStatus } from './workspace-view';

vi.mock('@/components/lessons/step-question', { spy: true });
vi.mock('@/components/lessons/course-practice', { spy: true });
vi.mock('@/components/lessons/classroom-chat', { spy: true });
vi.mock('@/components/lessons/lesson-reader', { spy: true });
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof navigation>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/app/(workspace)/account/actions', () => ({ updateLessonPracticePreference: vi.fn() }));
vi.mock('@/app/(workspace)/interviews/actions', () => ({ beginRetake: vi.fn() }));
vi.mock('@/components/interviews/quick-practice', () => ({
  QuickPractice: ({ label, skillId }: { label: string; skillId: string }) => (
    <button data-skill={skillId}>{label}</button>
  ),
}));
vi.mock('./actions', () => ({
  linkedPracticeAction: vi.fn(),
  lessonChoiceAction: vi.fn(),
  submitLessonAnswer: vi.fn(),
  completeAction: vi.fn(),
  practiceAction: vi.fn(),
  progressAction: vi.fn(),
}));

const question = {
  kind: 'short_answer' as const,
  prompt: '两位客户预约同一个时段。你会先向谁核实？',
  answer: '查已确认的预约。',
  explanation: '等候名单仍有可能变动。',
};
const step = {
  id: 'step-1',
  title: '核实预约',
  body: '先查看当天已确认的预约记录。',
  narration: '看这条已确认记录。',
  sourcePassageIds: [],
  check: question,
  diagram: {
    kind: 'mermaid' as const,
    code: 'flowchart TD\nA["查看预约"]\nB["查看确认时间"]\nA --> B',
    caption: '按登记时间找到已确认的预约',
  },
};
const course = {
  id: 'lesson',
  ownerId: 'owner',
  projectId: 'project',
  skillId: 'appointments',
  learningTaskId: null,
  source: { kind: 'skill' as const, skillId: 'appointments' },
  roleConfigVersion: '1',
  promptRef: 'sample',
  model: 'sample',
  idempotencyKey: 'sample',
  createdAt: new Date(0),
  retrieval: {
    method: 'bm25-v1' as const,
    roleId: 'backend',
    query: '',
    skillIds: [],
    limit: 0,
    hits: [],
  },
  content: {
    skillId: 'appointments',
    title: '预约判断',
    objectives: ['能选出要核实的记录。'],
    target: {
      exercise: '核对两个预约的先后顺序，说明如何分配时段。',
      criteria: ['给出可以核实的依据。'],
    },
    steps: [
      step,
      {
        id: 'step-2',
        title: '沟通结果',
        body: '与等候的客户另约时段。',
        narration: '现在来商量时间。',
        sourcePassageIds: [],
      },
    ],
    practice: [
      question,
      {
        ...question,
        prompt: '新时段开放了，如何安排等候名单？',
        answer: '按已公布的候补规则通知。',
      },
    ],
    sourcePassageIds: [],
  },
};

async function readPage(
  {
    answered = false,
    explain = false,
    selected = 'step-1',
    legacy = false,
    practiceAnswer = '',
    practiceEnabled = false,
    noQuestions = false,
    linked = undefined as Parameters<typeof LessonContent>[0]['linked'],
    retry = false,
    completed = false,
    retake = undefined as { reviewId: string; qaItemId: string } | undefined,
    reviewNotes = undefined as Lesson['reviewNotes'],
  } = {},
  chat: ClassroomMessage[] = [],
) {
  const content = {
    ...course.content,
    reviewNotes,
    target: legacy ? undefined : course.content.target,
    steps: noQuestions
      ? course.content.steps.map((s) => ({ ...s, check: undefined }))
      : course.content.steps,
    practice: noQuestions ? [] : course.content.practice,
  };
  const tree = await LessonContent({
    projectId: course.projectId,
    lessonId: course.id,
    explain,
    selected,
    practiceAnswer,
    practiceEnabled,
    linked,
    retake,
    view: {
      kind: 'ready',
      course: { ...course, content },
      completed,
      chat,
      attempts: [],
      stepAttempts: retry
        ? {
            'step-1': [
              {
                attemptId: 'attempt',
                itemIndex: 0,
                response: '我会查确认记录',
                isCorrect: null,
                retrySuggested: true,
                feedback: '先找出谁已来过。',
              },
            ],
          }
        : {},
      answers: answered ? { 'step-1': '我会查确认记录' } : {},
    },
  });
  const stream = await renderToReadableStream(tree);
  await stream.allReady;
  return new Response(stream).text();
}

it('shows the learner’s message without repeating the chapter title in the chat', async () => {
  const turn = { turnId: 'turn-1', stepId: step.id, citedPassageIds: [] };
  const html = await readPage({}, [
    { ...turn, role: 'user', content: '你好' },
    { ...turn, role: 'assistant', content: '你好，有什么想聊的？' },
  ]);
  const history = html.match(/<ol aria-label="问答记录"[\s\S]*?<\/ol>/)?.[0];
  expect(history).toContain('>你好</p>');
  expect(history).toContain('课堂助教');
  expect(history).not.toContain(step.title);
});

it('lets the classroom save the chapter the learner is on for this lesson', async () => {
  vi.mocked(LessonReader).mockClear();
  await readPage({ selected: 'step-2' });
  const { recordProgress } = vi.mocked(LessonReader).mock.calls.at(-1)![0];
  await recordProgress?.('step-2');
  expect(progressAction).toHaveBeenCalledWith(
    { projectId: course.projectId, lessonId: course.id },
    'step-2',
  );
});

it('opens a lesson with its diagram and explanation, with narration available on request', async () => {
  const html = await readPage();
  expect(html).toContain('aria-checked="false"');
  expect(html).toContain(step.diagram.caption);
  expect(html.indexOf('<figure')).toBeLessThan(html.indexOf(step.body));
  expect(html).toContain('aria-label="课堂舞台"');
  expect(html).toContain('开始讲解');
  expect(html).toContain(step.narration);
  expect(html.indexOf('<figure')).toBeLessThan(html.indexOf(step.narration));
  expect(html).toMatch(/data-listening-controls="true"[^>]*hidden/);
  expect(html).toContain(step.body);
  expect(html).not.toContain(question.prompt);
  expect(html).not.toContain('给我一点提示');
  expect(html).not.toContain('进入课后练习');
  expect(html).toContain('第 1 步 · 共 2 步');
});

it('lets readers finish at the last lecture step, including courses with no exercises', async () => {
  const html = await readPage({ selected: 'step-2', noQuestions: true, practiceEnabled: true });
  expect(html).toContain('完成学习');
  expect(html).toMatch(/回看第 .*1.* 步图示/);
  expect(html).toContain(course.content.steps[1]!.body);
  expect(html).toContain('aria-label="本课练习"');
  expect(html).toContain('查看路线中的学习目标');
  expect(html).not.toContain('对照路线里的原练习');
  expect(html).not.toContain('课后练习');
  expect(html).not.toContain('练一道相关题');
});

it('offers optional practice on the same skill after completion, independent of classroom practice', async () => {
  const html = await readPage({ selected: 'step-2', noQuestions: true, completed: true });
  expect(html).toContain('已完成本课');
  expect(html).toContain('练一道相关题');
  expect(html).toContain('data-skill="appointments"');
  expect(html).toContain('回学习空间');
});

it('offers the original interview question when the lesson comes from reviewed feedback', async () => {
  const html = await readPage({
    selected: 'step-2',
    completed: true,
    retake: { reviewId: 'review-1', qaItemId: 'question-1' },
  });
  expect(html).toContain('再答原题');
  expect(html).not.toContain('练一道相关题');
});

it('opens an old practice bookmark with the switch off without exposing any questions', async () => {
  const html = await readPage({ selected: 'practice', practiceAnswer: '1' });
  expect(html).toContain('打开本页的「本课练习」');
  expect(html).toContain('完成学习');
  expect(html).not.toContain(question.prompt);
  expect(html).not.toContain(question.answer);
});

it('retains a first retry as a prediction and keeps the solution off the client', async () => {
  const html = await readPage({ practiceEnabled: true, answered: true, retry: true });
  expect(vi.mocked(StepQuestion).mock.lastCall?.[0].question.solution).toBeUndefined();
  expect(html).not.toContain(step.body);
  expect(html).not.toContain(question.answer);
});

it('shows the saved route exercise and the prediction before prose, audio or answers', async () => {
  const html = await readPage({ practiceEnabled: true });
  expect(vi.mocked(StepQuestion).mock.lastCall?.[0].question).toEqual({
    kind: question.kind,
    prompt: question.prompt,
    solution: undefined,
  });
  expect(JSON.stringify(vi.mocked(ClassroomChat).mock.lastCall?.[0])).not.toContain(
    question.answer,
  );
  expect(html).toContain(course.content.target.exercise);
  expect(html).toContain('对照路线里的原练习');
  expect(html.match(/<details\b/g)).toHaveLength(1);
  expect(html).toContain(question.prompt);
  expect(html).toContain('给我一点提示');
  expect(html).toContain('直接看讲解');
  expect(html).not.toContain(course.content.target.criteria[0]);
  expect(html).not.toContain(question.answer);
  expect(html).not.toContain(step.body);
  expect(html).not.toContain(step.narration);
  expect(html).toContain('先想一想这一步的问题');
  expect(html).toContain('直接看讲解');
});

it.each([{ answered: true }, { explain: true }])(
  'shows the explanation on return or deliberate reveal %o',
  async (mode) => {
    const html = await readPage({ ...mode, practiceEnabled: true });
    expect(html).toContain(course.content.target.criteria[0]);
    expect(html).toContain(question.answer);
    expect(html).toContain(step.body);
    expect(html).toContain(step.narration);
    expect(html).not.toContain('给我一点提示');
  },
);

it('reads a legacy lesson or a step without a question', async () => {
  const html = await readPage({ selected: 'step-2', legacy: true });
  expect(html).toContain(course.content.steps[1]!.body);
  expect(html).toContain('学习目标');
  expect(html).not.toContain('路线里的练习');
  expect(html).not.toContain('直接看讲解');
});

it('sends reference answers to the practice client only for the item deliberately revealed', async () => {
  const html = await readPage({ selected: 'practice', practiceAnswer: '2', practiceEnabled: true });
  const props = vi
    .mocked(CoursePractice)
    .mock.calls.slice(-2)
    .map(([input]) => input.question);
  expect(props[0]).toEqual({ kind: question.kind, prompt: question.prompt, solution: undefined });
  expect(props[1]?.solution?.answer).toBe(course.content.practice[1]!.answer);
  expect(html).not.toContain(question.answer);
  expect(html).toContain(course.content.practice[1]!.answer);
});

it('shows remaining audit notes at the quoted step and lesson-level notes in the header', async () => {
  const reviewNotes = [
    { stepId: 'step-1', quote: '已确认的预约记录', instruction: '说明确认记录由谁维护。' },
    { stepId: 'step-2', quote: '另约时段', instruction: '补充等候客户不同意时怎么办。' },
    { quote: '预约判断', instruction: '标题说清要判断的对象。' },
  ];
  const html = await readPage({ reviewNotes });
  expect(html).toContain('审课备注（1）');
  expect(html).toContain('说明确认记录由谁维护。');
  expect(html).toContain('标题说清要判断的对象。');
  expect(html).not.toContain('补充等候客户不同意时怎么办。');
  expect(html.indexOf('标题说清要判断的对象。')).toBeLessThan(html.indexOf(step.body));
  expect(html.indexOf(step.body)).toBeLessThan(html.indexOf('说明确认记录由谁维护。'));
  const plain = await readPage();
  expect(plain).not.toContain('审课备注');
});

type JobView = Extract<Parameters<typeof LessonGenerationStatus>[0]['view'], { kind: 'job' }>;
const generation: JobView['generation'] = {
  status: 'failed',
  step: 'auditing',
  hasPlan: true,
  usesPublicSources: true,
  hasSourceSelection: true,
  revisions: 0,
  checkedPractice: false,
};

async function renderStatus(view: Partial<JobView>) {
  const stream = await renderToReadableStream(
    <LessonGenerationStatus
      projectId={course.projectId}
      view={{
        kind: 'job',
        status: 'failed',
        error: null,
        source: course.source,
        generation,
        attemptStartedAt: '2026-11-24T06:00:00.000Z',
        attemptElapsedMs: 0,
        typical: null,
        ...view,
      }}
    />,
  );
  await stream.allReady;
  return new Response(stream).text();
}

const readStatus = (error: string) => renderStatus({ error });

it('tells a quality review apart from an interrupted service call', async () => {
  const quality = await readStatus('lesson_quality_review');
  expect(quality).toContain('审课未通过');
  expect(quality).toContain('从新的初稿开始');
  expect(quality).toContain('重新生成');
  const service = await readStatus('lesson_provider_error');
  expect(service).toContain('生成中断');
  expect(service).not.toContain('已完成的步骤都已保存');
  expect(service).toContain('继续生成');
  expect(service).not.toContain('审课未通过');
  expect(service).toContain('在“审课”这一步停了下来');
});

it("shows the running stage, the elapsed time and the learner's usual wait", async () => {
  const html = await renderStatus({
    status: 'running',
    generation: { ...generation, status: 'running', step: 'revising', revisions: 1 },
    attemptStartedAt: '2026-11-24T06:00:00.000Z',
    attemptElapsedMs: 125_000,
    typical: { minutes: 7, samples: 3 },
  });
  expect(html).toContain('正在生成短课');
  expect(html).toContain('正在按审课意见修改（第 2 轮，最多两轮）。');
  expect(html).toContain('aria-current="step"');
  expect(html).toMatch(/本次已用时 (<!-- -->)?<span[^>]*>2 分 05 秒/);
  expect(html).toContain('你之前的短课一般需要约 7 分钟');
  expect(html).toContain('可以先离开本页');
  const queued = await renderStatus({
    status: 'queued',
    generation: { ...generation, status: 'queued', step: 'start', hasPlan: false },
    typical: { minutes: 9, samples: 1 },
  });
  expect(queued).toContain('前面还有其他任务');
  expect(queued).toContain('上一节短课用了约 9 分钟');
});

it('shows public reading first, then displays only the first audited section while practice is checked', async () => {
  const brief = {
    title: '题库要点',
    text: '提醒确认资料的时间范围。',
    reference: { title: '官方参考', url: 'https://example.test/source', sourceVersion: '1' },
  };
  const pending = await renderStatus({
    status: 'queued',
    generation: { ...generation, status: 'queued', step: 'generating' },
    brief,
  });
  expect(pending).toContain('先看知识要点');
  expect(pending).toContain(brief.text);
  expect(pending).toContain(brief.reference.url);
  const audited = await renderStatus({
    status: 'running',
    generation: { ...generation, status: 'running', step: 'checking_practice' },
    brief,
    preview: { title: '第一节', text: '先查看有日期的记录。', references: [] },
  });
  expect(audited).toContain('第一节已核验');
  expect(audited).toContain('先查看有日期的记录。');
  expect(audited).not.toContain(brief.text);
});

it('shows the attempt limit and keeps the existing resume action for a timed out course', async () => {
  const timeout = await readStatus('lesson_timeout');
  expect(timeout).toContain('6 分钟');
  expect(timeout).toContain('继续生成');
  expect(timeout).toContain('上次保存');
  expect(timeout).not.toContain('都已保存');
});

it('offers recall before completion even when the optional variation was removed', async () => {
  const html = await readPage({ selected: 'step-2', noQuestions: true });
  expect(html).toContain('自己答一次');
  expect(html).toContain('完成学习');
});

it('keeps the lesson, criteria and prior examples out of a closed-book answer', async () => {
  const html = await readPage({ selected: 'practice', practiceAnswer: 'self', noQuestions: true });
  expect(html).toContain(course.content.target.exercise);
  expect(html).toContain('提交自测');
  expect(html).not.toContain(course.content.target.criteria[0]);
  expect(html).not.toContain(step.body);
  expect(html).not.toContain(step.narration);
});

it('offers immediate recall or a specific reason when the learner turns practice on', async () => {
  const mode = { noQuestions: true, practiceEnabled: true };
  expect(await readPage(mode)).toContain('原题自测');
  expect(await readPage({ ...mode, legacy: true })).toContain('没有保存原题');
  expect(await readPage({ ...mode, practiceEnabled: false })).not.toContain('原题自测');
});

it('keeps an optional variant off the client until verified and hides its answer until deliberate reveal', async () => {
  const linked = {
    digest: 'a'.repeat(64),
    intent: { enabled: false, source: 'lesson' as const },
    stale: false,
    invalidVariant: false,
    item: undefined,
    pending: false,
    hasKey: true,
    reason: 'ambiguous' as const,
  };
  const mode = { selected: 'practice', practiceAnswer: 'self', noQuestions: true, linked };
  const failed = await readPage(mode);
  expect(failed).toContain('重新出一道变式题');
  expect(failed).not.toContain('换个条件练');
  expect(failed).toContain('提交自测');
  const item = {
    kind: 'single_choice' as const,
    prompt: '现在释放了两个时段，能确定谁最早到达吗？',
    options: ['能', '不能'],
    answer: '不能',
    explanation: '缺少到达时间。',
  };
  const ready = { ...mode, linked: { ...linked, reason: undefined, item } };
  expect(await readPage(ready)).toContain('换个条件练');
  const html = await readPage({ ...ready, practiceAnswer: 'variant' });
  expect(html).toContain(item.prompt);
  expect(html).not.toContain(item.explanation);
  expect(vi.mocked(CoursePractice).mock.lastCall?.[0].question.solution).toBeUndefined();
  expect(await readPage({ ...ready, practiceAnswer: 'show-variant' })).toContain(item.explanation);
});

it('keeps completion first for an explicit listen-only learner even on a remedial lesson', async () => {
  const html = await readPage({
    selected: 'step-2',
    retake: { reviewId: 'review-1', qaItemId: 'question-1' },
    linked: {
      digest: 'b'.repeat(64),
      intent: { source: 'lesson', enabled: false },
      stale: false,
      invalidVariant: false,
      pending: false,
      item: undefined,
      hasKey: false,
      reason: undefined,
    },
  });
  expect(html).toContain('再答原题');
  expect(html.indexOf('完成学习')).toBeLessThan(html.indexOf('再答原题'));
});
