import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import {
  AudioLines,
  Columns2,
  Flame,
  Map as MapIcon,
  MessagesSquare,
  Repeat2,
  ScanText,
  FileText,
  ChevronRight,
  ListTree,
} from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { beginRetake } from '@/app/(workspace)/interviews/actions';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { SubmitButton } from '@/components/common/submit-button';
import { QuickPractice } from '@/components/interviews/quick-practice';
import { ContinueLesson } from '@/components/lessons/continue-lesson';
import { availablePublicLesson } from '@/server/services/public-lessons';
import { StartLesson } from '@/components/lessons/start-lesson';
import { TodayPlan } from '@/components/projects/today-plan';
import { SkillStatusBadge } from '@/components/skills/skill-status-badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { formatDate } from '@/lib/date-format';
import { interviewPreview, limitInterviewSettings } from '@/lib/interviews';
import { lessonPath } from '@/lib/lesson';
import { positionLabel } from '@/lib/lesson-progress';
import { projectIdSchema } from '@/lib/project-documents';
import { sessionProgress } from '@/lib/session-progress';
import { requireOwner } from '@/server/next/auth';
import { getInterviewSettings } from '@/server/services/account';
import {
  pendingLessonRetake,
  continueBySkill,
  projectLessons,
  lessonGenerationList,
} from '@/server/services/classroom';
import {
  interviewCapacity,
  listInterviews,
  recommendInterviewPractice,
} from '@/server/services/interviews';
import { materialSuggestions } from '@/server/services/personal-materials';
import { preparationView } from '@/server/services/prep-checklists';
import { intakeDocuments, intakeStatus, preparationWarmup } from '@/server/services/project-intake';
import { sectionQueueStopped } from '@/server/services/preparation-sections';
import { routeRefreshStatus } from '@/server/services/project-refresh';
import { activeInterview, projectNextStep } from '@/server/services/project-next-step';
import {
  isInternetSnapshot,
  inactivePersonalSkills,
  personalTopicArea,
  projectCurriculum,
  snapshotSchema,
} from '@/server/services/project-role';
import { projectOverview, projectRoles } from '@/server/services/projects';
import { reviewGroupCounts } from '@/server/services/review-detail';
import { coreDutyProgress, skillFollowUp, skillStates } from '@/server/services/skill-map';
import { addToPractice } from '../../account/materials/actions';
import { practiceGrowthStatus } from '@/server/services/practice-growth';
import { GeneratedRoute, Planning, sectionsPending, TopicDetails } from './intake-route';
import { NextStepCard } from './next-step';
import { PrepChecklistPanel } from './prep-checklist';

export default async function ProjectPage({
  params,
  searchParams,
}: PageProps<'/projects/[projectId]'>) {
  const ctx = await requireOwner();
  const id = projectIdSchema.safeParse((await params).projectId);
  if (!id.success) notFound();
  const [overview, roles] = await Promise.all([projectOverview(ctx, id.data), projectRoles()]);
  if (!overview) notFound();
  const { project } = overview;
  const home = '/projects/' + project.id;
  if (project.intakeGoal !== null && !project.intakeSnapshot) {
    const [job, warmup] = await Promise.all([
      intakeStatus(ctx, project.id),
      preparationWarmup(ctx, project),
    ]);
    return <Planning id={project.id} goal={project.intakeGoal} job={job} warmup={warmup} />;
  }
  const refresh = await routeRefreshStatus(ctx, project.id);
  if (refresh) {
    const previous = project.intakeSnapshot
      ? snapshotSchema.parse(project.intakeSnapshot).plan
      : null;
    return (
      <div className="grid gap-4">
        <Planning id={project.id} goal="" job={refresh} updating />
        {previous && (refresh.status === 'failed' || refresh.status === 'cancelled') && (
          <Card className="mx-auto grid w-full max-w-2xl gap-3">
            <details>
              <summary className="text-body w-fit cursor-pointer font-semibold">
                查看旧版准备目录
              </summary>
              <ul className="mt-3 grid gap-2">
                {previous.areas.map((area, index) => (
                  <li key={index} className="text-meta">
                    <h3 className="font-semibold">{area.title}</h3>
                    {!!area.topics.length && (
                      <ul className="text-muted-foreground mt-1 list-disc pl-5">
                        {area.topics.map((topic, topicIndex) => (
                          <li key={topicIndex}>{topic.title}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          </Card>
        )}
      </div>
    );
  }
  const role = project.intakeSnapshot
    ? { version: project.roleConfigVersion, name: project.roleLabel }
    : roles.find((entry) => entry.id === project.roleId);
  const snapshot = project.intakeSnapshot ? snapshotSchema.parse(project.intakeSnapshot) : null;
  const archivedScope = snapshot && !isInternetSnapshot(snapshot);
  const route = snapshot?.plan ?? null;
  const areas = snapshot
    ? projectCurriculum(snapshot.plan, snapshot.bank, project.id, project.materialTopics).areas
    : [];
  const routeTopics = areas.flatMap((a) => a.topics);
  const [
    preparation,
    sessions,
    allCourses,
    suggestions,
    intake,
    interviewSettings,
    suggested,
    jobs,
    inactive,
    availableTopics,
    duties,
  ] = await Promise.all([
    preparationView(ctx, project, role?.version),
    listInterviews(ctx, project.id),
    projectLessons(ctx, project.id),
    materialSuggestions(
      ctx,
      project.id,
      [project.roleLabel, project.title, route?.summary].filter(Boolean).join(' '),
      [
        ...(route?.areas.flatMap((a) => a.topics.map((t) => t.exercise)) ?? []),
        ...project.materialTopics.map((t) => t.focus),
      ],
    ),
    intakeDocuments(ctx, project),
    getInterviewSettings(ctx),
    recommendInterviewPractice(ctx, project.id),
    lessonGenerationList(ctx, project.id),
    inactivePersonalSkills(ctx, project),
    interviewCapacity(ctx, project.id),
    snapshot ? coreDutyProgress(ctx, project.id, snapshot) : null,
  ]);
  const sessionSettings = limitInterviewSettings(interviewSettings, availableTopics);
  const query = await searchParams;
  const selected = z.uuid().safeParse(query.practice);
  const topic = selected.success
    ? project.materialTopics.find((t) => t.itemId === selected.data)
    : undefined;
  const selectedSkill = topic && personalTopicArea(project.roleId, [topic]).topics[0];
  // Only resolve selections against this owner's project. A URL cannot supply a practice source.
  const manual =
    routeTopics.find((t) => t.skillId === query.skill) ??
    (selectedSkill && !inactive.has(selectedSkill.skillId) ? selectedSkill : undefined);
  const states = await skillStates(
    ctx,
    project.id,
    routeTopics.map((t) => t.skillId),
  );
  const titles = new Map(routeTopics.map((t) => [t.skillId, t.title]));
  // Older courses remain available in history without becoming a new practice target.
  const courses = snapshot ? allCourses.filter((c) => titles.has(c.skillId)) : allCourses;
  const saved = continueBySkill(courses);
  const active = activeInterview(sessions);
  const step = projectNextStep(sessions, courses);
  const nextCounts =
    step.kind === 'view_review' ? await reviewGroupCounts(ctx, project.id, step.reviewId) : null;
  const previous =
    step.kind === 'view_review' ? sessions.find((s) => s.reviewId === step.reviewId) : active;
  const nextFocus = previous?.earlierRoute
    ? '沿用旧资料 · ' + (previous.focus || formatDate(previous.startedAt))
    : previous?.focus;
  const last =
    step.kind === 'practice_lesson' || step.kind === 'continue_lesson'
      ? courses.find((c) => c.id === step.lessonId && !inactive.has(c.skillId))
      : undefined;
  const course = manual ? courses.find((c) => c.id === saved.get(manual.skillId)?.lessonId) : last;
  const target =
    course?.source.kind === 'finding' && course.completedAt
      ? await pendingLessonRetake(ctx, project.id, course.source)
      : null;
  const resumeLast =
    course &&
    (!course.completedAt ||
      target ||
      (course.source.kind !== 'finding' && states.get(course.skillId)?.status !== 'reassessed'));
  const firstPrepared =
    snapshot?.sections &&
    (!sessions.length || snapshot.sections.audit !== 'ready') &&
    routeTopics.find((t) => t.skillId === snapshot.sections?.firstSkillId);
  const recommendation =
    manual ??
    (resumeLast && course
      ? { skillId: course.skillId, title: titles.get(course.skillId) ?? course.title }
      : firstPrepared || suggested);
  const current = routeTopics.find((t) => t.skillId === recommendation?.skillId);
  const state = current && states.get(current.skillId);
  const followUp =
    current && state && ['gap_found', 'studied', 'reassessed'].includes(state.status)
      ? await skillFollowUp(ctx, project.id, current.skillId)
      : null;
  const disabled = recommendation && inactive.has(recommendation.skillId);
  const quickLesson =
    course?.openingPosition && course.skillId === recommendation?.skillId && (resumeLast || manual)
      ? { lessonId: course.id, position: course.openingPosition, completedAt: course.completedAt }
      : recommendation && saved.get(recommendation.skillId);
  const hasPublic = !!(
    recommendation &&
    !disabled &&
    !quickLesson &&
    current?.publicCard &&
    (await availablePublicLesson(ctx, project.id, recommendation.skillId))
  );
  const lesson = (primary: boolean) =>
    recommendation &&
    (quickLesson ? (
      <ContinueLesson
        compact
        primary={primary}
        resume={{ projectId: project.id, ...quickLesson }}
      />
    ) : (
      <StartLesson
        key={recommendation.skillId}
        hasPublic={hasPublic}
        primary={primary}
        projectId={project.id}
        source={{ kind: 'skill', skillId: recommendation.skillId }}
        label={primary ? '开始短课' : '先看短课'}
      />
    ));
  const today =
    recommendation &&
    (disabled ? (
      <div className="grid justify-items-start gap-4">
        <h2 className="text-feature font-semibold">{recommendation.title}</h2>
        <p className="text-body text-muted-foreground">这份资料当前未在本项目启用。</p>
        {quickLesson && lesson(false)}
        <Link className="text-meta text-primary" href="/account/materials">
          管理我的资料
        </Link>
      </div>
    ) : (
      <TodayPlan
        title={current?.title ?? recommendation.title}
        area={areas.find((a) => a.topics.some((t) => t.skillId === recommendation.skillId))?.title}
        exercise={current?.exercise}
        details={
          current && (
            <TopicDetails
              projectId={project.id}
              topic={current}
              note={
                state?.source ? formatDate(state.source.at) + ' · ' + state.source.name : undefined
              }
            />
          )
        }
        progress={
          (state || quickLesson) && (
            <div className="flex flex-wrap items-center gap-2">
              {state && <SkillStatusBadge status={state.status} />}
              {quickLesson && (
                <span className="text-caption text-muted-foreground">
                  {quickLesson.completedAt ? '短课已完成' : positionLabel(quickLesson.position)}
                </span>
              )}
            </div>
          )
        }
        followUp={
          followUp && (
            <Button asChild size="lg">
              <Link href={followUp.href}>
                {followUp.kind === 'compare' ? (
                  <>
                    <Columns2 aria-hidden />
                    看回答对比
                  </>
                ) : (
                  <>
                    <ScanText aria-hidden />
                    查看待补强项
                  </>
                )}
              </Link>
            </Button>
          )
        }
        studied={!!quickLesson?.completedAt}
        initialMinutes={
          !sessions.length &&
          !courses.length &&
          /(?:只有|只剩|仅有|就剩)\s*(?:5|五)\s*分钟/.test(project.intakeGoal ?? '')
            ? 5
            : 15
        }
        settings={sessionSettings}
        quick={
          <QuickPractice
            projectId={project.id}
            skillId={recommendation.skillId}
            primary
            label="练这一题"
          />
        }
        retake={
          target && (
            <form
              action={beginRetake.bind(
                null,
                project.id,
                target.reviewId,
                target.qaItemId,
                randomUUID(),
              )}
            >
              <SubmitButton size="lg" pendingLabel="正在准备…">
                <Repeat2 aria-hidden />
                重新答原题
              </SubmitButton>
            </form>
          )
        }
        lesson={lesson(true)}
        replay={lesson(false)}
        alternative={
          <QuickPractice
            projectId={project.id}
            skillId={recommendation.skillId}
            label="直接练一题"
          />
        }
        interview={
          <Button asChild size="lg">
            <Link href={home + '/interviews'}>
              <MessagesSquare aria-hidden />
              去模拟面试
            </Link>
          </Button>
        }
      />
    ));
  const growth =
    snapshot?.sections?.audit === 'ready'
      ? await practiceGrowthStatus(ctx, project.id, snapshot.sections.generationId)
      : undefined;
  const stopped = await sectionQueueStopped(ctx, project.id, snapshot?.sections);
  const pendingSections = !archivedScope && !stopped && sectionsPending(snapshot?.sections);
  const resume = Object.fromEntries(
    [...saved].map(([id, reading]) => [id, { projectId: project.id, ...reading }]),
  );
  return (
    <>
      {(pendingSections ||
        growth?.status === 'pending' ||
        jobs.some((j) => j.status === 'queued' || j.status === 'running') ||
        sessions.some((r) => sessionProgress(r).pending)) && <RefreshWhilePending />}
      <div
        className={cn(
          'grid min-w-0 items-start gap-4 lg:gap-6',
          snapshot && 'lg:grid-cols-[minmax(11.5rem,31%)_minmax(0,1fr)]',
        )}
      >
        {snapshot && (
          <GeneratedRoute
            projectId={project.id}
            snapshot={archivedScope ? { ...snapshot, sections: undefined } : snapshot}
            duties={duties}
            stopped={!archivedScope && stopped}
            growth={growth}
            recommendedSkill={recommendation?.skillId}
            areas={areas}
            completedLessons={courses.filter((c) => c.completedAt).length}
            states={Object.fromEntries(
              routeTopics.map((t) => [
                t.skillId,
                {
                  status: states.get(t.skillId)?.status ?? 'unverified',
                  unavailable: inactive.has(t.skillId),
                },
              ]),
            )}
          />
        )}
        <div className="grid min-w-0 gap-4 max-lg:row-start-1">
          {snapshot ? (
            <Link
              className="text-primary-soft-foreground text-meta flex w-fit items-center gap-1.5 lg:hidden"
              href="#preparation"
            >
              <ListTree aria-hidden className="size-4" />
              切换考点
              <ChevronRight aria-hidden className="size-4" />
            </Link>
          ) : (
            <Button asChild size="sm" variant="secondary" className="justify-self-start">
              <Link href={home + '/skills'}>
                <MapIcon aria-hidden />
                技能地图
              </Link>
            </Button>
          )}
          {archivedScope ? (
            <Card className="grid gap-3">
              <h2 className="text-title font-semibold">已保留原有练习记录</h2>
              <p className="text-body text-muted-foreground">
                现在只支持互联网岗位，换一份岗位说明可以重新准备。
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild>
                  <Link href={home + '/materials'}>更新岗位说明</Link>
                </Button>
                <Button asChild variant="secondary">
                  <Link href={home + '/reviews'}>查看复盘</Link>
                </Button>
              </div>
            </Card>
          ) : (
            <NextStepCard
              today={
                today ||
                (snapshot?.sections && (
                  <div className="grid gap-2">
                    <h2 className="text-feature font-semibold">
                      {pendingSections ? '正在准备第一批练习' : '暂无可练习题'}
                    </h2>
                    <p className="text-meta text-muted-foreground">
                      {pendingSections ? '板块就绪后即可开始。' : '可在准备路线里重试失败的板块。'}
                    </p>
                  </div>
                ))
              }
              focus={nextFocus}
              finishedReview={
                typeof query.finishedReview === 'string' ? query.finishedReview : undefined
              }
              preview={availableTopics > 0 ? interviewPreview(sessionSettings) : undefined}
              interviewAvailable={availableTopics > 0}
              projectId={project.id}
              step={step}
              reviewCounts={nextCounts ?? undefined}
            />
          )}
          {!archivedScope && (
            <nav aria-label="快捷练习入口" className="grid gap-3 sm:grid-cols-3">
              {[
                {
                  href: home + '/interviews?round=project_deep_dive',
                  title: '简历项目连环烤打',
                  desc: '针对项目经历深度追问',
                  icon: Flame,
                },
                {
                  href: home + '/interviews/material',
                  title: '用面经模拟',
                  desc: '导入目标面经实战演练',
                  icon: FileText,
                },
                {
                  href: home + '/recordings/new',
                  title: '导入真实面试录音',
                  desc: '上传录音生成证据复盘',
                  icon: AudioLines,
                },
              ].map(({ href, title, desc, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className="bg-card border-card-border shadow-card hover:border-primary rounded-item group flex items-start gap-3 border p-4 transition-colors"
                >
                  <span
                    aria-hidden
                    className="bg-primary-soft text-primary-soft-foreground grid size-9 shrink-0 place-items-center rounded-full"
                  >
                    <Icon className="size-4" />
                  </span>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="text-meta group-hover:text-primary font-semibold">
                      {title}
                    </span>
                    <span className="text-caption text-muted-foreground">{desc}</span>
                  </span>
                </Link>
              ))}
            </nav>
          )}
          {jobs.length > 0 && (
            <Card className="grid gap-2" aria-label="短课生成进度">
              {jobs.map((job) => (
                <Link
                  key={job.id}
                  className="text-meta text-primary-soft-foreground flex flex-wrap justify-between gap-1 hover:underline"
                  href={lessonPath(project.id, job.id)}
                >
                  <span>
                    {job.status === 'queued'
                      ? '短课排队中'
                      : job.status === 'running'
                        ? '正在准备短课'
                        : '短课生成未完成'}
                    {job.source.kind === 'skill' &&
                      ' · ' + (titles.get(job.source.skillId) ?? '技能短课')}
                  </span>
                  <span>
                    {job.status === 'queued' || job.status === 'running' ? '查看进度' : '查看原因'}
                  </span>
                </Link>
              ))}
            </Card>
          )}
          {intake?.needsReview && sessions.length === 0 && (
            <Link
              href={home + '/materials#check-project-materials'}
              className="text-meta text-primary-soft-foreground flex w-fit items-center gap-2"
            >
              <FileText aria-hidden className="size-4" />
              核对从目标中提取的资料
              <ChevronRight aria-hidden className="size-4" />
            </Link>
          )}
          {!route && project.materialTopics.length > 0 && (
            <Card id="personal-topics" className="grid gap-2">
              <h2 className="text-title font-semibold">我加入的考点</h2>
              {personalTopicArea(project.roleId, project.materialTopics).topics.map((t) => (
                <div key={t.skillId}>
                  <p>{t.title}</p>
                  {inactive.has(t.skillId) ? (
                    <p className="text-meta text-muted-foreground">这份资料当前未在本项目启用。</p>
                  ) : (
                    <QuickPractice projectId={project.id} skillId={t.skillId} label="练这一项" />
                  )}
                  {resume[t.skillId] ? (
                    <ContinueLesson resume={resume[t.skillId]!} />
                  ) : (
                    !inactive.has(t.skillId) && (
                      <StartLesson
                        projectId={project.id}
                        source={{ kind: 'skill', skillId: t.skillId }}
                      />
                    )
                  )}
                </div>
              ))}
            </Card>
          )}
          {suggestions.length > 0 && (
            <details className="text-meta">
              <summary className="text-primary w-fit cursor-pointer">从我的题库补充练习</summary>
              <ul className="grid gap-3 pt-3">
                {suggestions.map((s) => (
                  <li key={s.itemId} className="flex flex-wrap items-center gap-2">
                    <Link
                      href={
                        '/account/materials/' +
                        s.materialId +
                        '?item=' +
                        s.itemId +
                        '#item-' +
                        s.itemId
                      }
                      className="text-body hover:underline"
                    >
                      {s.focus}
                    </Link>
                    <form action={addToPractice.bind(null, s.itemId)}>
                      <input type="hidden" name="projectId" value={project.id} />
                      <SubmitButton
                        name="attempt"
                        value={randomUUID()}
                        size="sm"
                        variant="soft"
                        pendingLabel="正在准备…"
                      >
                        加入并练一题
                      </SubmitButton>
                      <SubmitButton size="sm" variant="ghost" pendingLabel="正在加入…">
                        仅加入路线
                      </SubmitButton>
                    </form>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {(!snapshot?.sections || snapshot.sections.audit === 'ready') &&
            (!project.intakeSnapshot || (project.currentResumeId && project.currentJdId)) && (
              <PrepChecklistPanel
                personalized={!!project.intakeSnapshot}
                view={preparation}
                projectId={project.id}
                resumeId={project.currentResumeId}
                jdId={project.currentJdId}
                roleVersion={role?.version}
              />
            )}
        </div>
      </div>
    </>
  );
}
