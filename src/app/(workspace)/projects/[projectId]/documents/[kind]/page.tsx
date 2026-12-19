import { PageHeader } from '@/components/common/page-header';
import { randomUUID } from 'node:crypto';
import { Download, FilePlus2, History } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { DocumentForm } from '@/components/projects/document-form';
import { ProjectDate } from '@/components/projects/document-meta';
import { EvidenceHighlight } from '@/components/review/evidence-highlight';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { documentKindSchema, documentLabels, projectIdSchema } from '@/lib/project-documents';
import { cn } from '@/lib/utils';
import { requireOwner } from '@/server/next/auth';
import { projectDocumentWorkspace } from '@/server/services/project-documents';
import { goalDocumentDraft } from '@/server/services/project-intake';
import { routeRefreshStatus } from '@/server/services/project-refresh';
import { saveDocument } from '../../../actions';

const offset = z.string().regex(/^\d+$/).transform(Number).pipe(z.int().nonnegative());
const querySchema = z.object({
  edit: z.literal('1').optional(),
  from: z.literal('goal').optional(),
  version: projectIdSchema.optional(),
  start: offset.optional(),
  end: offset.optional(),
});

export default async function DocumentPage({
  params,
  searchParams,
}: PageProps<'/projects/[projectId]/documents/[kind]'>) {
  const ctx = await requireOwner();
  const route = z
    .object({ projectId: projectIdSchema, kind: documentKindSchema })
    .safeParse(await params);
  const query = querySchema.safeParse(await searchParams);
  if (
    !route.success ||
    !query.success ||
    ((query.data.edit || query.data.from) && query.data.version)
  )
    notFound();
  const { projectId, kind } = route.data;
  const workspace = await projectDocumentWorkspace(ctx, projectId, kind, query.data.version);
  if (!workspace) notFound();
  const { project, currentId, selected, history } = workspace;
  const { start, end } = query.data;
  if (
    (start !== undefined || end !== undefined) &&
    (!query.data.version ||
      !selected ||
      start === undefined ||
      end === undefined ||
      end <= start ||
      end > selected.text.length)
  )
    notFound();
  const label = documentLabels[kind];
  // Start from the goal the learner typed when the planner missed or shortened a pasted document.
  const goalDraft = query.data.from === 'goal' ? goalDocumentDraft(project, kind) : null;
  const editing = !!query.data.edit || !selected || goalDraft !== null;
  const path = '/projects/' + projectId + '/documents/' + kind;
  const refresh =
    !editing && selected?.id === currentId ? await routeRefreshStatus(ctx, projectId) : null;
  return (
    <>
      <PageHeader
        title={label}
        actions={
          !editing && (
            <Button asChild>
              <Link href={path + '?edit=1'}>
                <FilePlus2 aria-hidden />
                保存新版本
              </Link>
            </Button>
          )
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(15rem,1fr)]">
        {editing ? (
          <Card className="grid min-w-0 gap-4">
            <div className="grid gap-1">
              <h2 className="text-title font-semibold">
                {currentId ? '更新' + label : '添加' + label}
              </h2>
              {goalDraft !== null ? (
                <p className="text-meta text-muted-foreground">
                  已载入你在目标里写的原文。删去与{label}无关的内容后保存，会成为新的版本。
                </p>
              ) : (
                selected && (
                  <p className="text-meta text-muted-foreground">
                    已载入 V{selected.versionNo}。保存后可在历史版本中查看原文。
                  </p>
                )
              )}
            </div>
            <DocumentForm
              key={(currentId ?? '') + (goalDraft !== null ? '-goal' : '')}
              action={saveDocument.bind(null, projectId, kind, randomUUID())}
              label={label}
              initialText={goalDraft ?? selected?.text ?? ''}
              cancelPath={currentId && goalDraft === null ? path : '/projects/' + projectId}
            />
          </Card>
        ) : (
          selected && (
            <Card className="grid min-w-0 gap-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="grid min-w-0 gap-1">
                  <h2 className="text-title font-semibold">
                    V{selected.versionNo} · {selected.id === currentId ? '当前版本' : '历史版本'}
                  </h2>
                  <p className="text-meta text-muted-foreground wrap-anywhere">
                    <ProjectDate date={selected.createdAt} /> · {selected.sourceName ?? '粘贴文字'}
                  </p>
                  {refresh && (
                    <Link
                      className="text-primary text-meta underline"
                      href={'/projects/' + projectId}
                    >
                      {refresh.status === 'failed' || refresh.status === 'cancelled'
                        ? '路线更新未完成 · 查看并重试'
                        : '已保存 · 查看路线更新进度'}
                    </Link>
                  )}
                </div>
                {selected.sourceAssetId && (
                  <Button asChild variant="secondary" size="sm">
                    <a
                      href={'/api/media/' + selected.sourceAssetId}
                      download={selected.sourceName ?? true}
                    >
                      <Download aria-hidden />
                      下载原文件
                    </a>
                  </Button>
                )}
              </div>
              <p className="border-border-subtle text-body border-t pt-4 leading-relaxed wrap-anywhere whitespace-pre-wrap">
                {start !== undefined && end !== undefined ? (
                  <>
                    {selected.text.slice(0, start)}
                    <EvidenceHighlight active id="source-excerpt" className="scroll-mt-20">
                      {selected.text.slice(start, end)}
                    </EvidenceHighlight>
                    {selected.text.slice(end)}
                  </>
                ) : (
                  selected.text
                )}
              </p>
            </Card>
          )
        )}
        <Card className="grid min-w-0 gap-3">
          <h2 className="text-title flex items-center gap-2 font-semibold">
            <History aria-hidden className="text-muted-foreground size-4" />
            版本记录
          </h2>
          {history.length ? (
            <ol className="grid gap-1">
              {history.map((item) => {
                const active = !editing && item.id === selected?.id;
                return (
                  <li key={item.id}>
                    <Link
                      href={path + '?version=' + item.id}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'hover:bg-muted rounded-item grid gap-1 border border-transparent px-3 py-2.5',
                        active && 'bg-primary-soft border-primary',
                      )}
                    >
                      <span className="text-meta font-medium">
                        V{item.versionNo}
                        {item.id === currentId ? ' · 当前版本' : ''}
                      </span>
                      <span className="text-caption text-muted-foreground wrap-anywhere">
                        <ProjectDate date={item.createdAt} /> · {item.sourceName ?? '粘贴文字'}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="text-meta text-muted-foreground">保存后，第一个版本会出现在这里。</p>
          )}
        </Card>
      </div>
    </>
  );
}
