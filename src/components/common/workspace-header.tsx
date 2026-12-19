'use client';

import { BookOpen, ChevronRight, Folders, History, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { documentKindSchema, documentLabels } from '@/lib/project-documents';
import { cn } from '@/lib/utils';
import { Brand } from './brand';

const destinations = [
  { href: '/projects', label: '项目', icon: Folders },
  { href: '/learning', label: '学习空间', icon: BookOpen },
  { href: '/interviews', label: '面试记录', icon: History },
] as const;

export function WorkspaceHeader({ keyNotice }: { keyNotice?: 'demo' | 'missing' }) {
  const path = usePathname();
  const section = destinations.find(
    (item) => path === item.href || path.startsWith(item.href + '/'),
  );
  const account = path === '/account';
  const [, , projectId, resource, kind] = path.split('/');
  const projectPage = section?.href === '/projects' && !!projectId && projectId !== 'new';
  const studio =
    projectPage &&
    (!resource ||
      [
        'lessons',
        'interviews',
        'reviews',
        'compare',
        'history',
        'materials',
        'recordings',
      ].includes(resource));
  const documentKind = documentKindSchema.safeParse(kind);
  const crumbs = [
    { label: '工作区', href: '/projects' },
    { label: section?.label ?? '我的账户', href: section?.href ?? '/account' },
  ];
  if (section?.href === '/projects' && projectId) {
    crumbs.push({
      label: projectId === 'new' ? '新建项目' : '项目主页',
      href: '/projects/' + projectId,
    });
    if (resource === 'documents' && documentKind.success)
      crumbs.push({ label: documentLabels[documentKind.data], href: path });
    if (resource === 'interviews') crumbs.push({ label: '模拟面试', href: path });
    if (resource === 'recordings')
      crumbs.push({ label: kind === 'new' ? '上传录音' : '录音转写', href: path });
    if (resource === 'compare') crumbs.push({ label: '回答对比', href: path });
    if (resource === 'reviews') crumbs.push({ label: '面试复盘', href: path });
    if (resource === 'lessons') crumbs.push({ label: '短课', href: path });
    if (resource === 'skills') {
      crumbs.push({ label: '技能地图', href: '/projects/' + projectId + '/skills' });
      if (kind) crumbs.push({ label: '技能学习', href: path });
    }
  }
  return (
    <header className="border-border bg-card border-b">
      <div
        className={cn(
          'mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-6 py-3',
          studio &&
            'max-[360px]:[&>a]:text-meta max-sm:gap-x-1 max-sm:px-3 max-sm:py-2 max-[360px]:[&>a]:gap-1',
        )}
      >
        <Brand />
        <nav
          aria-label="主导航"
          className={cn(
            'order-3 flex w-full flex-wrap gap-1 sm:order-none sm:w-auto',
            studio && 'max-sm:order-none max-sm:w-auto',
          )}
        >
          {destinations.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={section?.href === href ? 'page' : undefined}
              className={cn(
                'text-meta text-muted-foreground hover:bg-muted inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 font-medium',
                section?.href === href && 'bg-muted text-foreground',
                studio && 'max-sm:px-1.5',
              )}
            >
              <Icon aria-hidden className="size-4" />
              <span className={studio ? 'max-[570px]:sr-only' : undefined}>{label}</span>
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-1 max-[360px]:gap-0">
          {keyNotice && !account && (
            <Link
              href="/account#deepseek-key"
              aria-label={
                keyNotice === 'demo'
                  ? '离线演示，设置个人 DeepSeek Key'
                  : '使用 AI 前需设置个人 DeepSeek Key'
              }
              className="text-caption text-primary-soft-foreground bg-primary-soft inline-flex min-h-7 items-center rounded-full px-2 font-medium hover:underline max-[360px]:px-1"
            >
              {keyNotice === 'demo' ? '离线演示' : '设置 Key'}
            </Link>
          )}
          <Link
            href="/account"
            aria-current={account ? 'page' : undefined}
            className={cn(
              'text-meta hover:bg-muted inline-flex min-h-9 items-center gap-2 rounded-full px-3',
              account && 'bg-muted',
              studio && 'max-sm:px-1.5',
            )}
          >
            <UserRound aria-hidden className="size-4" />
            <span className={studio ? 'max-[570px]:sr-only' : undefined}>我的账户</span>
          </Link>
        </div>
      </div>
      {!studio && (
        <nav aria-label="面包屑" className="border-border-subtle border-t">
          <ol className="text-caption mx-auto flex max-w-[1240px] flex-wrap items-center gap-2 px-6 py-1.5">
            {crumbs.map((crumb, index) => (
              <li key={crumb.label} className="flex items-center gap-2">
                {index > 0 && (
                  <ChevronRight aria-hidden className="text-subtle-foreground size-3.5" />
                )}
                {index === crumbs.length - 1 ? (
                  <span aria-current="page">{crumb.label}</span>
                ) : (
                  <Link
                    className="text-muted-foreground inline-flex min-h-6 items-center hover:underline"
                    href={crumb.href}
                  >
                    {crumb.label}
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </nav>
      )}
    </header>
  );
}
