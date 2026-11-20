import { ArrowLeft, BookOpen } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ChecklistEvidence } from '@/components/projects/checklist-evidence';
import { ProjectDate } from '@/components/projects/document-meta';
import { AnswerQuote } from '@/components/skills/answer-quote';
import { SkillStatusBadge } from '@/components/skills/skill-status-badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { checklistIdSchema, prepPriorityLabels } from '@/lib/prep-checklist';
import { projectIdSchema } from '@/lib/project-documents';
import { skillIdSchema } from '@/server/content/role-config';
import { requireOwner } from '@/server/next/auth';
import { skillLearningView } from '@/server/services/prep-checklists';

const routeSchema = z.object({ projectId: projectIdSchema, skillId: skillIdSchema });
const querySchema = z.object({ checklist: checklistIdSchema });

export default async function SkillLearningPage({
  params,
  searchParams,
}: PageProps<'/projects/[projectId]/skills/[skillId]'>) {
  const ctx = await requireOwner();
  const route = routeSchema.safeParse(await params);
  const query = querySchema.safeParse(await searchParams);
  if (!route.success || !query.success) notFound();
  const { projectId, skillId } = route.data;
  const view = await skillLearningView(ctx, projectId, query.data.checklist, skillId);
  if (!view) notFound();
  const { item, progress, versions, activity } = view;
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <p className="text-meta text-muted-foreground wrap-anywhere">{view.projectTitle}</p>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-heading font-semibold wrap-anywhere">{item.skillTitle}</h1>
            <SkillStatusBadge status={progress.status} />
          </div>
        </div>
        <Button asChild size="sm" variant="secondary">
          <Link href={'/projects/' + projectId + '#preparation'}>
            <ArrowLeft aria-hidden />
            返回准备清单
          </Link>
        </Button>
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(18rem,2fr)]">
        <div className="grid min-w-0 gap-4">
          <Card className="grid min-w-0 gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-title font-semibold">练习建议</h2>
              <span className="text-caption text-primary font-medium">
                {prepPriorityLabels[item.priority]}
              </span>
            </div>
            <p className="text-body wrap-anywhere">{item.reason}</p>
            {item.reference && (
              <a
                href={item.reference.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="text-meta text-primary inline-flex min-h-6 w-fit items-center gap-1.5 underline-offset-4 hover:underline"
              >
                <BookOpen aria-hidden className="size-4 shrink-0" />
                {item.reference.title} · {item.reference.sourceTitle}
              </a>
            )}
            <p className="border-border-subtle text-caption text-muted-foreground border-t pt-3">
              可以先按这条建议练习。互动短课将在这里开放。
            </p>
          </Card>
          <Card className="grid min-w-0 gap-3">
            <h2 className="text-title font-semibold">准备依据</h2>
            <ChecklistEvidence projectId={projectId} versions={versions} evidence={item.evidence} />
          </Card>
        </div>
        <Card className="grid min-w-0 gap-3">
          <h2 className="text-title font-semibold">回答与学习记录</h2>
          {activity.length ? (
            <ol className="divide-border-subtle grid divide-y">
              {activity.map((entry) => (
                <li key={entry.id} className="grid gap-2 py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-meta font-medium">{entry.label}</span>
                    <span className="text-caption text-muted-foreground">
                      <ProjectDate date={entry.date} />
                    </span>
                  </div>
                  {entry.summary !== entry.quote && (
                    <p className="text-body wrap-anywhere">{entry.summary}</p>
                  )}
                  {entry.quote && <AnswerQuote quote={entry.quote} />}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-body text-muted-foreground">
              目前的依据来自准备资料。这里会显示该技能经核验的回答、完成的学习和复测记录。
            </p>
          )}
        </Card>
      </div>
    </>
  );
}
