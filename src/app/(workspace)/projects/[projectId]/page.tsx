import { z } from 'zod';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { QuickPractice } from '@/components/interviews/quick-practice';
import { TodayPlan } from '@/components/projects/today-plan';
import { sessionProgress } from '@/lib/session-progress';
import { reportComparisons } from '@/server/services/retakes';
import { Growth } from './growth';
import { PageHeader } from '@/components/common/page-header';
import { randomUUID } from 'node:crypto';
import { begin, beginRetake } from '@/app/(workspace)/interviews/actions';
import { SubmitButton } from '@/components/common/submit-button';
import { lessonPath } from '@/lib/lesson';
import {
  pendingLessonRetake,
  continueBySkill,
  projectLessons,
  lessonGenerationList,
} from '@/server/services/classroom';
import { positionLabel, positionPath } from '@/lib/lesson-progress';
import { ContinueLesson, type LessonResume } from '@/components/lessons/continue-lesson';
import { recordingPath } from '@/lib/recordings';
import { projectHeading } from '@/lib/project-heading';
import { interviewPreview } from '@/lib/interviews';
import { listInterviews, recommendInterviewPractice } from '@/server/services/interviews';
import {
  BriefcaseBusiness,
  FileText,
  Plus,
  Map as MapIcon,
  ChevronDown,
  Mic,
  Repeat2,
  Target,
} from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ProjectDate } from '@/components/projects/document-meta';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { documentKinds, documentLabels, projectIdSchema } from '@/lib/project-documents';
import { requireOwner } from '@/server/next/auth';
import { preparationView } from '@/server/services/prep-checklists';
import { projectOverview, projectRoles } from '@/server/services/projects';
import { StartLesson } from '@/components/lessons/start-lesson';
import {
  inactivePersonalSkills,
  personalTopicArea,
  projectCurriculum,
  snapshotSchema,
} from '@/server/services/project-role';
import { skillStates } from '@/server/services/skill-map';
import { reviewGroupCounts } from '@/server/services/review-detail';
import {
  activeInterview,
  projectNextStep,
  recentPractice,
} from '@/server/services/project-next-step';
import { formatDate } from '@/lib/date-format';
import { NextStepCard, StartInterview } from './next-step';
import { SettingsDialog } from '@/components/common/settings-dialog';
import { InterviewSettingsForm } from '@/components/interviews/settings-form';
import { updateInterviewSettings } from '@/app/(workspace)/account/actions';
import { getInterviewSettings } from '@/server/services/account';
import { RecentSessions } from './recent-sessions';
import { materialSuggestions } from '@/server/services/personal-materials';
import { addToPractice } from '../../account/materials/actions';
import { GeneratedRoute, Planning } from './intake-route';
import { intakeDocuments, intakeStatus } from '@/server/services/project-intake';
import { documentPath, IntakeDocumentsReview } from '@/components/projects/intake-documents-review';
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
  const { project, documents } = overview;
  if (project.intakeGoal !== null && !project.intakeSnapshot)
    return (
      <Planning
        id={project.id}
        goal={project.intakeGoal}
        job={await intakeStatus(ctx, project.id)}
      />
    );
  const role = project.intakeSnapshot
    ? { version: project.roleConfigVersion, name: project.roleLabel }
    : roles.find((entry) => entry.id === project.roleId);
  const snapshot = project.intakeSnapshot ? snapshotSchema.parse(project.intakeSnapshot) : null;
  const route = snapshot?.plan ?? null;
  const routeTopics = snapshot
    ? projectCurriculum(
        snapshot.plan,
        snapshot.bank,
        project.id,
        project.materialTopics,
      ).areas.flatMap((a) => a.topics)
    : [];
  const [
    preparation,
    sessions,
    courses,
    suggestions,
    intake,
    interviewSettings,
    suggested,
    jobs,
    inactive,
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
  ]);
  const query = await searchParams;
  const selected = z.uuid().safeParse(query.practice);
  const topic = selected.success
    ? project.materialTopics.find((t) => t.itemId === selected.data)
    : undefined;
  const selectedSkill = topic && personalTopicArea(project.roleId, [topic]).topics[0];
  const candidate =
    selectedSkill && !inactive.has(selectedSkill.skillId) && !sessions.length
      ? {
          skillId: selectedSkill.skillId,
          title: selectedSkill.title,
          reason: '这是你从面经里选的考点。可以直接试一题，或先听一节短课。',
        }
      : suggested;
  const states = await skillStates(
    ctx,
    project.id,
    routeTopics.map((t) => t.skillId),
  );
  const resume: Record<string, LessonResume> = Object.fromEntries(
    [...continueBySkill(courses)].map(([skillId, { lessonId, position, completedAt }]) => [
      skillId,
      { projectId: project.id, lessonId, position, completedAt },
    ]),
  );
  const titles = new Map(routeTopics.map((t) => [t.skillId, t.title]));
  const completed = courses.filter((c) => c.completedAt).length;
  const retake = sessions.find((s) => s.source === 'retake' && s.reviewId);
  const [latestPair] = retake?.reviewId
    ? await reportComparisons(ctx, project.id, retake.reviewId)
    : [];
  const milestones = routeTopics
    .flatMap((t) => {
      const state = states.get(t.skillId);
      if (
        !state?.source ||
        (state.status === 'unverified' && state.source.kind !== 'lesson_completed')
      )
        return [];
      return [{ skillId: t.skillId, title: t.title, status: state.status, at: state.source.at }];
    })
    .sort((a, b) => +b.at - +a.at)
    .slice(0, 3);
  const recording = sessions.find((row) => row.source === 'upload');
  const active = activeInterview(sessions);
  const step = projectNextStep(sessions, courses);
  const recent = recentPractice(sessions).slice(0, 3);
  const nextCounts =
    step.kind === 'view_review' ? await reviewGroupCounts(ctx, project.id, step.reviewId) : null;
  const course =
    step.kind === 'practice_lesson' || step.kind === 'continue_lesson'
      ? courses.find((c) => c.id === step.lessonId && !inactive.has(c.skillId))
      : undefined;
  const target =
    course?.source.kind === 'finding' && course.completedAt
      ? await pendingLessonRetake(ctx, project.id, course.source)
      : null;
  const recommendation =
    course && (course.source.kind !== 'finding' || target || !course.completedAt)
      ? { skillId: course.skillId, title: titles.get(course.skillId) ?? course.title }
      : candidate;
  const topicExercise = routeTopics.find((t) => t.skillId === recommendation?.skillId)?.exercise;
  const heading = project.intakeSnapshot
    ? projectHeading(
        project.title,
        project.roleLabel,
        roles.map((r) => r.name),
      )
    : project.title;
  const nextFocus =
    step.kind === 'view_review'
      ? sessions.find((s) => s.reviewId === step.reviewId)?.focus
      : active?.focus;
  const routeStates = Object.fromEntries(
    routeTopics.map((t) => {
      const state = states.get(t.skillId);
      const reading = resume[t.skillId]?.position;
      const note = [
        state?.source && formatDate(state.source.at) + ' · ' + state.source.name,
        reading &&
          !resume[t.skillId]?.completedAt &&
          !reading.finished &&
          '短课读到第 ' + reading.step + ' / ' + reading.total + ' 步',
      ]
        .filter(Boolean)
        .join(' · ');
      return [
        t.skillId,
        { status: state?.status ?? 'unverified', note, unavailable: inactive.has(t.skillId) },
      ] as const;
    }),
  );
  // Interview settings open over the page, so the learner stays in the project (O1-19).
  const settingsDialog = (size: 'sm' | 'lg') => (
    <SettingsDialog
      label="面试设置"
      title="面试设置"
      description="下一场面试开始时生效。"
      size={size}
    >
      <InterviewSettingsForm initial={interviewSettings} action={updateInterviewSettings} />
    </SettingsDialog>
  );
  const quickLesson =
    course?.openingPosition && course.skillId === recommendation?.skillId
      ? {
          projectId: project.id,
          lessonId: course.id,
          position: course.openingPosition,
          completedAt: course.completedAt,
        }
      : recommendation
        ? resume[recommendation.skillId]
        : undefined;
  const direct = recommendation && (
    <QuickPractice projectId={project.id} skillId={recommendation.skillId} label="直接练一题" />
  );
  const lesson = (primary: boolean) =>
    recommendation &&
    (quickLesson ? (
      <ContinueLesson compact primary={primary} resume={quickLesson} />
    ) : (
      <StartLesson
        primary={primary}
        projectId={project.id}
        source={{ kind: 'skill', skillId: recommendation.skillId }}
        label={primary ? '开始短课' : '先看短课'}
      />
    ));
  const today = recommendation && (
    <TodayPlan
      key={recommendation.skillId}
      title={
        !target && topicExercise && topicExercise.length <= 32 && /[？?]$/.test(topicExercise)
          ? topicExercise
          : recommendation.title
      }
      studied={!!quickLesson?.completedAt}
      initialMinutes={
        !sessions.length &&
        !courses.length &&
        /(?:只有|只剩|仅有|就剩)\s*(?:5|五)\s*分钟/.test(project.intakeGoal ?? '')
          ? 5
          : 15
      }
      settings={interviewSettings}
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
      alternative={direct}
      interview={<StartInterview projectId={project.id} variant="primary" label="开始模拟面试" />}
      preferences={settingsDialog('sm')}
    />
  );
  return (
    <>
      {(jobs.some((j) => j.status === 'queued' || j.status === 'running') ||
        sessions.some((r) => sessionProgress(r).pending)) && <RefreshWhilePending />}
      <PageHeader
        title={heading}
        actions={
          <Button asChild size="sm" variant="secondary">
            <Link href={'/projects/' + project.id + '/skills'}>
              <MapIcon aria-hidden />
              技能地图
            </Link>
          </Button>
        }
      />
      <NextStepCard
        today={today}
        focus={nextFocus}
        finishedReview={typeof query.finishedReview === 'string' ? query.finishedReview : undefined}
        alternative={course && direct}
        preview={interviewPreview(interviewSettings)}
        completedLessons={completed}
        projectId={project.id}
        step={step}
        statuses={routeTopics.map((t) => routeStates[t.skillId]!.status)}
        reviewCounts={nextCounts ?? undefined}
        settings={settingsDialog('lg')}
      />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(17rem,2fr)]">
        <div className="grid min-w-0 gap-4">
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
            <IntakeDocumentsReview
              projectId={project.id}
              states={intake.states}
              goalMayContain={intake.goalMayContain}
              documents={documents}
            />
          )}
          {!!project.intakeSnapshot && (
            <GeneratedRoute
              projectId={project.id}
              snapshot={project.intakeSnapshot}
              recommendedSkill={recommendation?.skillId}
              personalTopics={project.materialTopics}
              resume={resume}
              states={routeStates}
            />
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
          {(!project.intakeSnapshot || (project.currentResumeId && project.currentJdId)) && (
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
        <aside className="grid min-w-0 gap-3 lg:sticky lg:top-4">
          <RecentSessions sessions={recent} courses={courses} projectId={project.id} />
          <Card id="interview" className="grid scroll-mt-4 gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-title flex items-center gap-2 font-semibold">
                <Mic aria-hidden className="text-primary-soft-foreground size-5" />
                模拟面试
              </h2>
              {settingsDialog('sm')}
            </div>
            <p className="text-meta text-muted-foreground">{interviewPreview(interviewSettings)}</p>
            <div className="flex flex-wrap items-center gap-2">
              <form action={begin.bind(null, project.id, randomUUID())}>
                <SubmitButton
                  size="sm"
                  variant={active ? 'ghost' : 'secondary'}
                  pendingLabel="正在开始…"
                >
                  {active ? '另开一场' : '开始面试'}
                </SubmitButton>
              </form>
              {!today && <QuickPractice projectId={project.id} />}
            </div>
          </Card>
          {!!project.intakeGoal && (
            <details className="group border-card-border bg-card shadow-card rounded-card min-w-0 border p-4">
              <summary className="text-title flex cursor-pointer list-none items-center gap-2 font-medium">
                <Target aria-hidden className="text-primary size-5" />
                准备目标
                <ChevronDown
                  aria-hidden
                  className="text-muted-foreground ml-auto size-4 group-open:rotate-180"
                />
              </summary>
              <p className="text-body mt-3 wrap-anywhere whitespace-pre-wrap">
                {project.intakeGoal}
              </p>
            </details>
          )}
          <Growth
            projectId={project.id}
            milestones={milestones}
            latestPair={latestPair}
            completed={completed}
            reviewed={sessions.filter((s) => s.reviewId).length}
          />

          <Card className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-title font-semibold">面试录音</h2>
            <div className="flex flex-wrap gap-2">
              {recording && (
                <Button asChild variant="ghost" size="sm">
                  <Link href={recordingPath(project.id, recording.id)}>最近一次转写</Link>
                </Button>
              )}
              <Button asChild variant="secondary" size="sm">
                <Link href={recordingPath(project.id, 'new')}>上传录音</Link>
              </Button>
            </div>
          </Card>
          <details className="group border-card-border bg-card shadow-card rounded-card border p-4">
            <summary className="text-title flex cursor-pointer list-none items-center justify-between font-medium">
              简历与岗位资料
              <ChevronDown
                aria-hidden
                className="text-muted-foreground size-4 group-open:rotate-180"
              />
            </summary>
            <div className="mt-4 grid items-stretch gap-4 lg:grid-cols-2">
              {documentKinds.map((kind) => {
                const document = documents.find((d) => d.kind === kind);
                const label = documentLabels[kind];
                const Icon = kind === 'resume' ? FileText : BriefcaseBusiness;
                const path = documentPath(project.id, kind);
                const fromGoal = intake?.states[kind] === 'from_goal';
                const unrecognized = !document && intake?.goalMayContain;
                return (
                  <Card key={kind} className="flex min-w-0 flex-col gap-4">
                    <div className="flex items-center gap-3">
                      <span className="bg-muted text-muted-foreground grid size-10 shrink-0 place-items-center rounded-full">
                        <Icon aria-hidden className="size-5" />
                      </span>
                      <div className="grid gap-0.5">
                        <h2 className="text-title font-semibold">{label}</h2>
                        <p className="text-caption text-subtle-foreground">
                          {document ? (
                            <>
                              {fromGoal && '摘自目标 · '}当前版本 V{document.versionNo} ·{' '}
                              <ProjectDate date={document.createdAt} />
                            </>
                          ) : unrecognized ? (
                            '目标中未识别'
                          ) : (
                            '尚未添加'
                          )}
                        </p>
                      </div>
                    </div>
                    <p className="text-body text-muted-foreground line-clamp-3 wrap-anywhere whitespace-pre-line">
                      {document
                        ? document.preview
                        : unrecognized
                          ? '目标里如果粘贴过' + label + '，可以从原文补存。'
                          : kind === 'resume'
                            ? '添加用于这个岗位的简历，可随时保存新的版本。'
                            : '保存目标职位的职责与要求，方便准备时对照。'}
                    </p>
                    <div className="mt-auto flex flex-wrap gap-2">
                      {unrecognized && (
                        <Button asChild variant="soft" size="sm">
                          <Link href={path + '?from=goal'}>从目标原文补存</Link>
                        </Button>
                      )}
                      <Button
                        asChild
                        variant={document ? 'secondary' : unrecognized ? 'ghost' : 'soft'}
                        size="sm"
                      >
                        <Link href={path}>
                          {!document && <Plus aria-hidden />}
                          {(document ? '查看' : '添加') + label}
                        </Link>
                      </Button>
                      {document && (
                        <Button asChild variant="ghost" size="sm">
                          <Link href={path + '?edit=1'} aria-label={'更新' + label}>
                            更新版本
                          </Link>
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          </details>
        </aside>
      </div>
      {courses.length > 0 && (
        <Card id="learning-records" className="grid gap-3">
          <h2 className="text-title font-semibold">短课与学习记录</h2>
          <ul className="divide-border-subtle grid divide-y">
            {courses.map((course) => {
              const path = lessonPath(project.id, course.id);
              return (
                <li
                  key={course.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <Link
                    className="text-body hover:text-primary-soft-foreground font-medium"
                    href={path}
                  >
                    {course.title}
                  </Link>
                  <div className="text-meta text-primary-soft-foreground flex flex-wrap gap-3">
                    {course.completedAt ? (
                      <span>已学完 · {formatDate(course.completedAt)}</span>
                    ) : (
                      course.position && (
                        <Link href={positionPath(project.id, course.id, course.position)}>
                          {positionLabel(course.position)}
                        </Link>
                      )
                    )}
                    <Link href={path + '#classroom'}>问答（{course.questions}）</Link>
                    <Link href={path + '?step=practice#practice'}>练习（{course.attempts}）</Link>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </>
  );
}
