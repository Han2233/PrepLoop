import { PageHeader } from '@/components/common/page-header';
import { randomUUID } from 'node:crypto';
import { begin } from '@/app/(workspace)/interviews/actions';
import { SubmitButton } from '@/components/common/submit-button';
import { lessonPath } from '@/lib/lesson';
import { continueBySkill, projectLessons } from '@/server/services/classroom';
import { positionLabel, positionPath } from '@/lib/lesson-progress';
import { ContinueLesson, type LessonResume } from '@/components/lessons/continue-lesson';
import { reviewPath } from '@/lib/review-detail';
import { recordingPath } from '@/lib/recordings';
import { interviewPath } from '@/lib/interviews';
import { listInterviews } from '@/server/services/interviews';
import { BriefcaseBusiness, FileText, Plus, Settings2, Map, ChevronDown } from 'lucide-react';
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
import { personalTopicArea, snapshotSchema } from '@/server/services/project-role';
import { materialSuggestions } from '@/server/services/personal-materials';
import { addToPractice } from '../../account/materials/actions';
import { GeneratedRoute, Planning } from './intake-route';
import { intakeDocuments, intakeStatus } from '@/server/services/project-intake';
import { documentPath, IntakeDocumentsReview } from '@/components/projects/intake-documents-review';
import { PrepChecklistPanel } from './prep-checklist';

export default async function ProjectPage({ params }: PageProps<'/projects/[projectId]'>) {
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
  const route = project.intakeSnapshot ? snapshotSchema.parse(project.intakeSnapshot).plan : null;
  const [preparation, sessions, courses, suggestions, intake] = await Promise.all([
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
  ]);
  const resume: Record<string, LessonResume> = Object.fromEntries(
    [...continueBySkill(courses)].map(([skillId, { lessonId, position }]) => [
      skillId,
      { projectId: project.id, lessonId, position },
    ]),
  );
  const recording = sessions.find((row) => row.source === 'upload');
  const latestReview = sessions.find((s) => s.source !== 'retake' && s.reviewId)?.reviewId;
  const active = sessions.find(
    (row) => row.source !== 'upload' && row.status !== 'completed' && row.status !== 'abandoned',
  );
  return (
    <>
      <PageHeader
        eyebrow={
          (role?.name ?? project.roleId) +
          ' · ' +
          (project.intakeSnapshot ? '按本次目标规划' : '准备项目')
        }
        title={project.title}
        actions={
          <Button asChild size="sm" variant="secondary">
            <Link href={'/projects/' + project.id + '/skills'}>
              <Map aria-hidden />
              查看技能地图
            </Link>
          </Button>
        }
      />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(17rem,2fr)]">
        <div className="grid min-w-0 gap-4">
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
              personalTopics={project.materialTopics}
              resume={resume}
            />
          )}
          {!route && project.materialTopics.length > 0 && (
            <Card id="personal-topics" className="grid gap-2">
              <h2 className="text-title font-semibold">我加入的考点</h2>
              {personalTopicArea(project.roleId, project.materialTopics).topics.map((t) => (
                <div key={t.skillId}>
                  <p>{t.title}</p>
                  {resume[t.skillId] ? (
                    <ContinueLesson resume={resume[t.skillId]!} />
                  ) : (
                    <StartLesson
                      projectId={project.id}
                      source={{ kind: 'skill', skillId: t.skillId }}
                    />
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
                      <Button size="sm" variant="soft" type="submit">
                        加入路线
                      </Button>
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
          <Card id="interview" className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid gap-1">
              <h2 className="text-title font-semibold">
                {active ? '继续上次的练习' : latestReview ? '回看这场面试' : '开始模拟面试'}
              </h2>
              <p className="text-meta text-muted-foreground">
                {active?.source === 'retake'
                  ? '上次的原题复测还在进行，可以继续作答。'
                  : active
                    ? '上一场面试还在进行，可以从上次停下的地方继续。'
                    : latestReview
                      ? '打开逐题反馈，找到想重新回答的那一题。'
                      : '按岗位方向练习，面试官会根据你的回答决定是否追问。'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="ghost" size="sm">
                <Link href="/account#interview-settings">
                  <Settings2 aria-hidden />
                  面试设置
                </Link>
              </Button>
              {latestReview && (
                <Button asChild variant={active ? 'secondary' : 'primary'} size="sm">
                  <Link href={reviewPath(project.id, latestReview)}>查看最近复盘</Link>
                </Button>
              )}
              {active && (
                <Button asChild size="sm">
                  <Link href={interviewPath(project.id, active.id)}>
                    {active.source === 'retake' ? '继续原题复测' : '继续面试'}
                  </Link>
                </Button>
              )}
              <form action={begin.bind(null, project.id, randomUUID())}>
                <SubmitButton
                  size="sm"
                  variant={active || latestReview ? 'secondary' : 'primary'}
                  pendingLabel="正在开始…"
                >
                  {active ? '另开一场' : '开始面试'}
                </SubmitButton>
              </form>
            </div>
          </Card>
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid gap-1">
              <h2 className="text-title font-semibold">面试录音</h2>
              <p className="text-meta text-muted-foreground">
                上传已有录音，查看按说话人分段的转写。
              </p>
            </div>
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
                    {course.position && (
                      <Link href={positionPath(project.id, course.id, course.position)}>
                        {positionLabel(course.position)}
                      </Link>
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
