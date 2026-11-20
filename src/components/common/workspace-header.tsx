'use client';

import { BookOpen, ChevronRight, Folders, History, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Brand } from './brand';

const destinations = [
  { href: '/projects', label: '项目', icon: Folders },
  { href: '/learning', label: '学习空间', icon: BookOpen },
  { href: '/interviews', label: '面试记录', icon: History },
] as const;

export function WorkspaceHeader() {
  const path = usePathname();
  const section = destinations.find(
    (item) => path === item.href || path.startsWith(item.href + '/'),
  );
  const account = path === '/account';
  return (
    <header className="border-border bg-card border-b">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-6 py-3">
        <Brand />
        <nav
          aria-label="主导航"
          className="order-3 flex w-full flex-wrap gap-1 sm:order-none sm:w-auto"
        >
          {destinations.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={section?.href === href ? 'page' : undefined}
              className={cn(
                'text-meta text-muted-foreground hover:bg-muted inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 font-medium',
                section?.href === href && 'bg-muted text-foreground',
              )}
            >
              <Icon aria-hidden className="size-4" />
              {label}
            </Link>
          ))}
        </nav>
        <Link
          href="/account"
          aria-current={account ? 'page' : undefined}
          className={cn(
            'text-meta hover:bg-muted inline-flex min-h-9 items-center gap-2 rounded-full px-3',
            account && 'bg-muted',
          )}
        >
          <UserRound aria-hidden className="size-4" />
          我的账户
        </Link>
      </div>
      <nav aria-label="面包屑" className="border-border-subtle border-t">
        <ol className="text-caption mx-auto flex max-w-[1240px] items-center gap-2 px-6 py-1.5">
          <li>
            <Link
              className="text-muted-foreground inline-flex min-h-6 items-center hover:underline"
              href="/projects"
            >
              工作区
            </Link>
          </li>
          <li aria-hidden>
            <ChevronRight className="text-subtle-foreground size-3.5" />
          </li>
          <li aria-current="page">{section?.label ?? '我的账户'}</li>
        </ol>
      </nav>
    </header>
  );
}
