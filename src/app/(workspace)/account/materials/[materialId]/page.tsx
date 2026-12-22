import { randomUUID } from 'node:crypto';
import { SubmitButton } from '@/components/common/submit-button';
import { PageHeader } from '@/components/common/page-header';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { MaterialOptionsForm } from '@/components/materials/import-form';
import { materialKindLabels, materialKinds } from '@/lib/personal-materials';
import { personalKeyErrorMessage } from '@/lib/deepseek-key';
import { requireOwner } from '@/server/next/auth';
import { getJobStatus } from '@/server/services/jobs';
import { materialDetail } from '@/server/services/personal-materials';
import { listProjects } from '@/server/services/projects';
import {
  addToPractice,
  prepareAroundItem,
  retryImport,
  saveItem,
  saveMaterialOptions,
} from '../actions';

const selector = 'border-input bg-background text-meta max-w-full rounded-lg border px-2 py-1';
export default async function MaterialPage({
  params,
  searchParams,
}: PageProps<'/account/materials/[materialId]'>) {
  const id = z.uuid().safeParse((await params).materialId);
  if (!id.success) notFound();
  const ctx = await requireOwner();
  const [detail, projects, query] = await Promise.all([
    materialDetail(ctx, id.data),
    listProjects(ctx),
    searchParams,
  ]);
  if (!detail) notFound();
  const { material, items } = detail;
  const job = material.readyAt || !material.jobId ? null : await getJobStatus(ctx, material.jobId);
  const unsupportedRole = job?.lastError === 'internet_role_required';
  const failed = job?.status === 'failed' || job?.status === 'cancelled';
  const chosen = items.find((i) => i.id === query.item);
  const groups = Map.groupBy(items, (i) => i.family);
  const projectOptions = projects.filter(
    (p) => !p.planning && (!material.projectId || p.id === material.projectId),
  );
  return (
    <section className="grid w-full max-w-2xl gap-4">
      <PageHeader
        eyebrow={
          <Link
            href="/account/materials"
            className="text-primary-soft-foreground inline-flex min-h-6 w-fit items-center hover:underline"
          >
            返回我的题库
          </Link>
        }
        title={material.title}
      />
      {query.notice === 'internet-role' && (
        <Card role="alert" className="text-body">
          目前只支持互联网岗位，请选择和互联网岗位相关的面试题。
        </Card>
      )}
      {!material.readyAt ? (
        <Card className="grid gap-2" role="status">
          <h2 className="text-title font-semibold">
            {failed ? '整理未完成' : '已收到资料，正在整理'}
          </h2>
          <p className="text-meta text-muted-foreground">
            {failed
              ? unsupportedRole
                ? '请上传互联网岗位的面试题、面经或笔记。'
                : (personalKeyErrorMessage(job?.lastError) ?? '原文已经保存，可以接着整理。')
              : '可以先离开，完成后回到这里查看。'}
          </p>
          {unsupportedRole ? (
            <Button asChild size="sm" className="w-fit">
              <Link href="/account/materials">重新上传</Link>
            </Button>
          ) : failed ? (
            <form action={retryImport.bind(null, material.id)}>
              <Button type="submit" size="sm">
                继续整理
              </Button>
            </form>
          ) : (
            <RefreshWhilePending />
          )}
        </Card>
      ) : (
        <Card className="grid gap-3">
          <h2 className="text-title font-semibold">整理结果</h2>
          <p className="text-meta text-muted-foreground">
            {groups.size
              ? '共整理出 ' + items.length + ' 条。相关的问法归在一起，展开即可查看原文。'
              : '这份资料里没有识别到可以整理的面试内容。'}
            {material.enabled ? '' : ' 这份资料已停用。'}
          </p>
          {material.enabled &&
            items.length > 0 &&
            (projectOptions.length ? (
              <p className="text-meta text-muted-foreground">
                资料已保存。展开考点可以直接练一道题，不影响你的面试设置。
              </p>
            ) : (
              <div className="grid justify-items-start gap-2">
                <p className="text-meta text-muted-foreground">
                  {material.projectId
                    ? '资料已保存。等指定项目规划好，就可以加入路线。'
                    : '资料已保存。展开条目，选一个考点就可以开始准备。'}
                </p>
                <Button asChild size="sm" variant="soft">
                  <Link href="/projects">去准备面试</Link>
                </Button>
              </div>
            ))}
          {[...groups].map(([family, rows]) => (
            <details
              className="border-border-subtle border-t pt-3"
              key={family}
              open={rows.some((r) => r.id === chosen?.id) || undefined}
            >
              <summary className="text-body cursor-pointer font-medium">
                {family}{' '}
                <span className="text-caption text-subtle-foreground">（{rows.length}）</span>
              </summary>
              <ul className="grid gap-4 py-3">
                {rows.map((item) => (
                  <li key={item.id} id={'item-' + item.id} className="grid scroll-mt-4 gap-2">
                    <span className="text-caption text-muted-foreground">
                      {materialKindLabels[item.kind]}
                      {!item.enabled ? ' · 已停用' : ''}
                    </span>
                    <p className="text-body">{item.focus}</p>
                    <blockquote className="border-primary-soft text-meta border-l-2 pl-3 whitespace-pre-wrap">
                      {item.quote}
                    </blockquote>
                    <Link
                      href={'?item=' + item.id + '#original-excerpt'}
                      className="text-meta text-primary w-fit"
                    >
                      查看原文位置
                    </Link>
                    {!projectOptions.length &&
                      !material.projectId &&
                      material.enabled &&
                      item.enabled &&
                      item.kind !== 'recollection' && (
                        <form
                          action={prepareAroundItem.bind(null, randomUUID(), item.id, material.id)}
                        >
                          <SubmitButton size="sm" pendingLabel="正在创建…">
                            用这个考点创建项目
                          </SubmitButton>
                        </form>
                      )}
                    {item.kind === 'recollection' ? (
                      <p className="text-caption text-subtle-foreground">保留作者说法，供回看。</p>
                    ) : (
                      item.enabled &&
                      material.enabled &&
                      projectOptions.length > 0 && (
                        <form
                          action={addToPractice.bind(null, item.id)}
                          className="text-meta mt-2 flex min-w-0 flex-wrap items-center gap-2"
                        >
                          <select
                            name="projectId"
                            aria-label="要加入的项目"
                            className={selector + ' max-w-full min-w-0'}
                          >
                            {projectOptions.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.title}
                              </option>
                            ))}
                          </select>
                          <SubmitButton
                            name="attempt"
                            value={randomUUID()}
                            size="sm"
                            pendingLabel="请稍候…"
                          >
                            加入并练一题
                          </SubmitButton>
                          <SubmitButton size="sm" variant="soft" pendingLabel="请稍候…">
                            仅加入路线
                          </SubmitButton>
                        </form>
                      )
                    )}
                    <details className="text-meta">
                      <summary className="text-muted-foreground w-fit cursor-pointer">
                        纠正或停用这条
                      </summary>
                      <MaterialOptionsForm action={saveItem.bind(null, item.id)}>
                        <label className="grid w-full gap-1">
                          练习考点
                          <Input
                            name="focus"
                            maxLength={220}
                            minLength={2}
                            defaultValue={item.focus}
                            required
                          />
                        </label>
                        <label className="grid gap-1">
                          来源类型
                          <select name="kind" defaultValue={item.kind} className={selector}>
                            {materialKinds.map((k) => (
                              <option key={k} value={k}>
                                {materialKindLabels[k]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          <input type="checkbox" name="enabled" defaultChecked={item.enabled} />{' '}
                          启用这条资料
                        </label>
                      </MaterialOptionsForm>
                    </details>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </Card>
      )}
      <Card>
        <details>
          <summary className="text-title w-fit cursor-pointer font-semibold">使用范围</summary>
          <MaterialOptionsForm action={saveMaterialOptions.bind(null, material.id)}>
            <label>
              <input name="enabled" type="checkbox" defaultChecked={material.enabled} />{' '}
              允许之后的课程和模拟面试参考
            </label>
            <label className="text-meta grid gap-1">
              可用项目
              <select name="project" defaultValue={material.projectId ?? ''} className={selector}>
                <option value="">我的所有项目</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
          </MaterialOptionsForm>
        </details>
      </Card>
      <Card id="original">
        <details open={!!chosen || undefined}>
          <summary className="text-title w-fit cursor-pointer font-semibold">完整原文</summary>
          <p className="text-body mt-3 wrap-anywhere whitespace-pre-wrap">
            {chosen ? (
              <>
                {material.body.slice(0, chosen.offset)}
                <mark id="original-excerpt" className="bg-highlight text-foreground">
                  {chosen.quote}
                </mark>
                {material.body.slice(chosen.offset + chosen.quote.length)}
              </>
            ) : (
              material.body
            )}
          </p>
        </details>
      </Card>
    </section>
  );
}
