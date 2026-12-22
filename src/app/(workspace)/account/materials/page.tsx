import { PageHeader } from '@/components/common/page-header';
import Link from 'next/link';
import { FileText } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { MaterialImport } from '@/components/materials/import-form';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { requireOwner } from '@/server/next/auth';
import { activeMaterialFamilies, listMaterials } from '@/server/services/personal-materials';
import { uploadMaterial } from './actions';

export default async function MaterialsPage() {
  const ctx = await requireOwner();
  const [docs, entries] = await Promise.all([listMaterials(ctx), activeMaterialFamilies(ctx)]);
  const families = Map.groupBy(entries, (row) => row.family);
  return (
    <section className="grid w-full max-w-2xl gap-4">
      <PageHeader
        eyebrow={
          <Link
            href="/account"
            className="text-primary-soft-foreground inline-flex min-h-6 w-fit items-center hover:underline"
          >
            返回账户设置
          </Link>
        }
        title="补充我的题库"
      />
      <Card className="grid gap-4">
        <p className="text-body">
          上传互联网岗位的面试题、面经或笔记。DeepSeek
          会整理出练习考点，供你在相关短课和模拟面试中使用。资料仅自己可见。
        </p>
        <MaterialImport action={uploadMaterial} />
      </Card>
      {families.size > 0 && (
        <Card>
          <details>
            <summary className="text-title w-fit cursor-pointer font-semibold">
              按考点查看（{families.size}）
            </summary>
            <ul className="divide-border-subtle mt-2 divide-y">
              {[...families].map(([family, group]) => (
                <li key={family} className="grid gap-1 py-2">
                  <p className="text-body">{family}</p>
                  {group.map((h) => (
                    <Link
                      key={h.materialId}
                      className="text-meta text-primary w-fit hover:underline"
                      href={
                        '/account/materials/' +
                        h.materialId +
                        '?item=' +
                        h.itemId +
                        '#item-' +
                        h.itemId
                      }
                    >
                      {h.title}
                    </Link>
                  ))}
                </li>
              ))}
            </ul>
          </details>
        </Card>
      )}
      {docs.length > 0 && (
        <Card className="grid gap-3">
          <h2 className="text-title font-semibold">已上传的资料</h2>
          <ul className="divide-border-subtle divide-y">
            {docs.map((d) => (
              <li key={d.id}>
                <Link
                  href={'/account/materials/' + d.id}
                  className="hover:bg-muted flex items-center justify-between gap-3 py-3"
                >
                  <span className="text-body flex min-w-0 items-center gap-2">
                    <FileText aria-hidden className="text-muted-foreground size-4 shrink-0" />
                    <span className="wrap-anywhere">{d.title}</span>
                  </span>
                  <span className="text-caption text-muted-foreground shrink-0">
                    {d.readyAt
                      ? d.enabled
                        ? '已整理'
                        : '已停用'
                      : d.status === 'failed' || d.status === 'cancelled'
                        ? '整理未完成'
                        : '正在整理'}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {docs.some((d) => !d.readyAt && (d.status === 'queued' || d.status === 'running')) && (
        <RefreshWhilePending />
      )}
    </section>
  );
}
