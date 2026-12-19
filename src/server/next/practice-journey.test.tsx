import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { expect, vi } from 'vitest';
import ProjectPage from '@/app/(workspace)/projects/[projectId]/page';
import ProjectInterviewsPage from '@/app/(workspace)/projects/[projectId]/interviews/page';
import HistoryPage from '@/app/(workspace)/projects/[projectId]/history/page';
import LearningPage from '@/app/(workspace)/learning/page';
import InterviewsPage from '@/app/(workspace)/interviews/page';
import { answer, beginQuick } from '@/app/(workspace)/interviews/actions';
import { databaseTest } from '../db/testing/database-test';
import { users } from '../db/schema';
import { readInterview } from '../db/repositories/interviews';
import { createModelAdapter } from '../ai/model';
import { FakeLLM } from '../ai/fake';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { createIntakeHandler, beginIntake, intakeJobType } from '../services/project-intake';
import { createInterviewHandler } from '../services/interview-job';
import { interviewJobType, recommendInterviewPractice } from '../services/interviews';
import { reviewJobType } from '../services/reviews';
import { createReviewHandler } from '../services/review-job';
import { lessonJobType, requestLesson, readLesson } from '../services/lessons';
import { createLessonHandler } from '../services/lesson-job';
import { completeLesson } from '../services/classroom';
import { recordLessonProgress } from '../services/lesson-progress';
import { requireOwner } from './auth';

vi.mock('./auth', () => ({ requireOwner: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/components/common/refresh-while-pending', () => ({ RefreshWhilePending: () => null }));

databaseTest(
  'keeps the goal, course, one-off question, queue and report connected across the workspace',
  async ({ db }) => {
    const [owner, other] = await db
      .insert(users)
      .values(
        ['owner', 'other'].map((name) => ({ displayName: name, email: name + '@example.test' })),
      )
      .returning();
    const ctx = { db, ownerId: owner!.id };
    vi.mocked(requireOwner).mockResolvedValue(ctx);
    const generate = createModelAdapter(new FakeLLM(), 'offline').generateStructured;
    const handlers = registerJobHandlers([
      [intakeJobType, createIntakeHandler(generate)],
      [interviewJobType, createInterviewHandler(generate)],
      [reviewJobType, createReviewHandler(generate)],
      [lessonJobType, createLessonHandler(generate)],
    ]);
    const run = () => runNextJob(db, 'practice', handlers);
    const projectId = randomUUID();
    const project = async (query: Record<string, string> = {}) =>
      render(
        await ProjectPage({
          params: Promise.resolve({ projectId }),
          searchParams: Promise.resolve(query),
        }),
      );
    await beginIntake(ctx, projectId, { goal: '数据分析岗位面试' });
    await run();
    const suggestion = await recommendInterviewPractice(ctx, projectId);
    expect(suggestion).toBeTruthy();
    const skillId = suggestion!.skillId;
    const first = await project();
    expect(first).toContain('今天的练习建议');
    expect(first).toContain('5 分钟');
    expect(first).not.toContain('每题最多追问');
    expect(first).not.toContain('我的成长记录');
    const props = { params: Promise.resolve({ projectId }), searchParams: Promise.resolve({}) };
    expect(render(await ProjectInterviewsPage(props))).toContain('每题最多追问');
    const links = [...first.matchAll(/href="[^"]*\?skill=([^"#]+)"/g)];
    const second = links.find(([, skill]) => skill !== skillId)?.[1];
    expect(second).toBeTruthy();
    expect(await project({ skill: second! })).toContain('skill=' + second + '#skill-record');
    expect(await project({ skill: 'other.invalid' })).not.toContain('other.invalid');
    const lessonId = await requestLesson(ctx, projectId, { kind: 'skill', skillId });
    expect(await project()).toContain('短课排队中');
    await run();
    const last = (await readLesson(ctx, projectId, lessonId))!.content.steps.at(-1)!.id;
    await recordLessonProgress(ctx, { projectId, lessonId }, last);
    expect(render(await LearningPage())).toContain('接着上次学');
    const reading = await project({ skill: skillId });
    expect(reading).toContain('继续短课');
    expect(reading).toContain('/lessons/' + lessonId + '?step=' + last);
    await completeLesson(ctx, { projectId, lessonId });
    await recordLessonProgress(ctx, { projectId, lessonId }, last);
    const home = await project();
    expect(home).toContain('已学完 1 节短课');
    expect(home).not.toContain('下一步 · 继续短课');
    expect(home).toContain('回看短课');
    expect(render(await LearningPage())).toContain('已完成的课程');
    const id = randomUUID();
    await expect(beginQuick(projectId, id, skillId)).rejects.toThrow('NEXT_REDIRECT');
    await run();
    const start = await readInterview(ctx, projectId, id);
    expect(start!.state.plan).toHaveLength(1);
    expect(start!.state.plan[0]!.skillIds).toContain(skillId);
    const form = new FormData();
    form.set('answer', '先核对分母和时间窗口。');
    form.set('finish', 'yes');
    expect(await answer(projectId, id, 1, '', form)).toBe('');
    expect(await project()).toContain('复盘排队中');
    expect(render(await InterviewsPage())).toContain('复盘排队中');
    await run();
    expect(render(await InterviewsPage())).toContain('查看复盘');
    expect(render(await HistoryPage(props))).toContain('我的成长记录');
    vi.mocked(requireOwner).mockResolvedValue({ db, ownerId: other!.id });
    expect(render(await InterviewsPage())).not.toContain(projectId);
    expect(render(await LearningPage())).not.toContain(lessonId);
    await expect(project()).rejects.toThrow('404');
    await expect(ProjectInterviewsPage(props)).rejects.toThrow('404');
    await expect(HistoryPage(props)).rejects.toThrow('404');
  },
);
