'use client';

import { BookOpen, FolderOpen, History, MessagesSquare, ScanText } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const sections = [
  { label: '面试准备', icon: BookOpen, slug: '' },
  { label: '模拟面试', icon: MessagesSquare, slug: 'interviews' },
  { label: '复盘与补强', icon: ScanText, slug: 'reviews' },
];
const tools = [
  { label: '练习记录', icon: History, slug: 'history' },
  { label: '项目资料', icon: FolderOpen, slug: 'materials' },
];

export function PracticePath({
  home,
  title,
  retakeIds,
  remediationLessons,
}: {
  home: string;
  title: string;
  retakeIds: string[];
  remediationLessons: string[];
}) {
  const path = usePathname();
  const [section, id = ''] = path.slice(home.length + 1).split('/');
  function currentSection() {
    switch (section) {
      case 'interviews':
        return retakeIds.includes(id) ? 'reviews' : 'interviews';
      case 'lessons':
        return remediationLessons.includes(id) ? 'reviews' : '';
      case 'reviews':
      case 'compare':
      case 'recordings':
        return 'reviews';
      case 'history':
        return 'history';
      case 'documents':
      case 'materials':
        return 'materials';
      default:
        return '';
    }
  }
  const current = currentSection();
  const Heading = path === home ? 'h1' : 'p';
  return (
    <header className="grid min-w-0 gap-2 sm:gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Heading className="text-title sm:text-feature min-w-0 font-bold wrap-anywhere">
          {path === home ? (
            title
          ) : (
            <Link href={home} className="hover:text-primary">
              {title}
            </Link>
          )}
        </Heading>
        <nav aria-label="项目工具" className="flex items-center gap-1">
          {tools.map(({ label, icon: Icon, slug }) => (
            <Link
              key={slug}
              href={home + '/' + slug}
              aria-current={current === slug ? 'page' : undefined}
              className={cn(
                'text-meta inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 font-medium',
                current === slug
                  ? 'bg-primary-soft text-primary-soft-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <Icon aria-hidden className="size-4" />
              {label}
            </Link>
          ))}
        </nav>
      </div>
      <nav
        aria-label="项目导航"
        className="border-card-border bg-card shadow-card grid grid-cols-3 gap-1 rounded-full border p-1"
      >
        {sections.map(({ label, icon: Icon, slug }) => (
          <Link
            key={slug}
            href={slug ? home + '/' + slug : home}
            aria-current={current === slug ? 'page' : undefined}
            className={cn(
              'text-caption min-[420px]:text-meta sm:text-body flex min-h-10 items-center justify-center gap-1.5 rounded-full px-1 py-2',
              current === slug
                ? 'bg-primary-soft text-primary-soft-foreground font-bold'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground font-medium',
            )}
          >
            <Icon aria-hidden className="size-4 shrink-0 max-[390px]:hidden sm:size-5" />
            {label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
