import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, vi } from 'vitest';
import { FakeLLM } from '@/server/ai/fake';
import { createModelAdapter } from '@/server/ai/model';
import { users } from '@/server/db/schema';
import { databaseTest } from '@/server/db/testing/database-test';
import { registerJobHandlers, runNextJob } from '@/server/jobs/worker';
import { requireOwner } from '@/server/next/auth';
import { startInterview } from '@/server/services/interviews';
import { saveProjectDocument } from '@/server/services/project-documents';
import { beginIntake, createIntakeHandler, intakeJobType } from '@/server/services/project-intake';
import ProjectLayout from '@/app/(workspace)/projects/[projectId]/layout';
import PreparationPage from '@/app/(workspace)/projects/[projectId]/page';
import ProjectInterviewsPage from '@/app/(workspace)/projects/[projectId]/interviews/page';

vi.mock('@/server/next/auth', () => ({ requireOwner: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/projects/demo',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  notFound: () => {
    throw new Error('Unexpected missing project');
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/components/common/refresh-while-pending', () => ({
  RefreshWhilePending: () => <span>refresh-pending</span>,
}));
vi.mock('@/app/(workspace)/queue-note', () => ({ QueueNote: () => null }));

databaseTest(
  'shows available topics and preserves access to an existing interview during updates',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'scope-ui@example.test', displayName: 'Scope UI Test' })
      .returning();
    const ctx = { db, ownerId: owner!.id };
    vi.mocked(requireOwner).mockResolvedValue(ctx);
    const generate = createModelAdapter(new FakeLLM(), 'offline').generateStructured;
    const handlers = registerJobHandlers([[intakeJobType, createIntakeHandler(generate)]]);
    const projectId = randomUUID();
    const interviewId = randomUUID();
    const props = {
      params: Promise.resolve({ projectId }),
      searchParams: Promise.resolve({}),
    };
    await beginIntake(ctx, projectId, { goal: '产品经理' });
    await runNextJob(db, 'scope-ui', handlers);

    const ready = renderToStaticMarkup(await ProjectInterviewsPage(props));
    expect(ready).toContain('本场 2 道主问题 · 最多回答 6 次 · 约 6–10 分钟');
    expect(ready).toContain('开始面试');
    await startInterview(ctx, projectId, interviewId);
    await saveProjectDocument(ctx, projectId, 'job_description', randomUUID(), {
      mode: 'text',
      text: '电商运营，负责商品上架和处理退货。',
    });

    const layout = async () =>
      renderToStaticMarkup(await ProjectLayout({ ...props, children: null }));
    expect(await layout()).toContain('refresh-pending');
    expect(await layout()).not.toContain('产品经理面试准备');
    const updating = renderToStaticMarkup(await ProjectInterviewsPage(props));
    expect(updating).toContain('正在按新资料更新准备路线');
    expect(updating).toContain('继续面试');
    expect(updating).toContain('/projects/' + projectId + '/interviews/' + interviewId);
    expect(updating).not.toContain('另开一场');
    expect(updating).not.toContain('上传录音');
    const preparation = renderToStaticMarkup(await PreparationPage(props));
    expect(preparation).toContain('更新准备路线');
    expect(preparation).toContain('查看复盘');
    expect(preparation).not.toContain('练这一题');

    await runNextJob(db, 'scope-ui', handlers);
    expect(await layout()).not.toContain('refresh-pending');
    expect(await layout()).toContain('电商运营面试准备');
    const newHome = renderToStaticMarkup(await PreparationPage(props));
    expect(newHome).toContain('沿用旧资料 ·');
    expect(newHome).toContain('负责商品上架和处理退货');
    const updated = renderToStaticMarkup(await ProjectInterviewsPage(props));
    expect(updated).toContain('继续面试');
    expect(updated).toContain('另开一场');
    expect(updated).toContain('上次面试沿用原资料');
    expect(updated).toContain('上传录音');
    expect(updated).not.toContain('正在按新资料更新准备路线');
  },
);
