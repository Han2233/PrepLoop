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
  const studio = resource === 'lessons' || resource === 'interviews';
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
          studio && 'max-sm:gap-x-1 max-sm:px-4 max-sm:py-2',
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
                studio && 'max-sm:px-2.5',
              )}
            >
              <Icon aria-hidden className="size-4" />
              <span className={studio ? 'max-sm:sr-only' : undefined}>{label}</span>
            </Link>
          ))}
        </nav>
        <Link
          href="/account"
          aria-current={account ? 'page' : undefined}
          className={cn(
            'text-meta hover:bg-muted inline-flex min-h-9 items-center gap-2 rounded-full px-3',
            account && 'bg-muted',
            studio && 'max-sm:px-2.5',
          )}
        >
          <UserRound aria-hidden className="size-4" />
          <span className={studio ? 'max-sm:sr-only' : undefined}>我的账户</span>
        </Link>
      </div>
      <nav
        aria-label="面包屑"
        className={cn('border-border-subtle border-t', studio && 'max-sm:hidden')}
      >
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
      {keyNotice && !account && (
        <p
          className={cn(
            'text-meta border-border-subtle mx-auto flex max-w-[1240px] flex-wrap items-baseline gap-x-2 border-t px-6 py-2',
            studio && 'max-sm:text-caption max-sm:px-4 max-sm:py-1',
          )}
        >
          {keyNotice === 'missing'
            ? '使用 AI 功能前，请先添加你自己的 DeepSeek Key。'
            : '当前使用离线演示。添加个人 Key 即可使用 DeepSeek。'}
          <Link
            className="text-primary relative font-medium underline underline-offset-2 after:absolute after:-inset-x-1 after:-inset-y-1.5"
            href="/account#deepseek-key"
          >
            设置个人 Key
          </Link>
        </p>
      )}
    </header>
  );
}
