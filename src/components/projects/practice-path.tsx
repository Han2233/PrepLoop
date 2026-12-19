'use client';

import { BookOpen, MessagesSquare, ScanText, Repeat2, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

export function PracticePath({
  home,
  interview,
  review,
  retake,
  retakeIds,
  remediationLessons,
}: {
  home: string;
  interview: string | null;
  review: string | null;
  retake: string | null;
  retakeIds: string[];
  remediationLessons: string[];
}) {
  const path = usePathname();
  const studio = path.includes('/lessons/') || path.includes('/interviews/');
  const index =
    path.includes('/compare/') ||
    (path.includes('/lessons/') && remediationLessons.includes(path.split('/').at(-1) ?? '')) ||
    retakeIds.includes(path.split('/').at(-1) ?? '')
      ? 3
      : path.includes('/reviews/') || path.includes('/recordings/')
        ? 2
        : path.includes('/interviews/')
          ? 1
          : 0;
  const steps = [
    { label: '面试准备', icon: BookOpen, href: home },
    { label: '模拟面试', icon: MessagesSquare, href: interview ?? home + '#interview' },
    { label: '回答复盘', icon: ScanText, href: path.includes('/reviews/') ? path : review },
    {
      label: '补强与复测',
      icon: Repeat2,
      href: path.includes('/reviews/') ? path + '#practice-again' : retake,
    },
  ];
  return (
    <nav
      aria-label="项目练习流程"
      className="rounded-card border-card-border bg-card shadow-card border p-1 sm:rounded-full"
    >
      <ol className="flex items-center">
        {steps.map(({ label, icon: Icon, href }, i) => {
          const content = (
            <>
              <Icon aria-hidden className={cn('size-4 shrink-0', studio && 'max-sm:hidden')} />
              <span>{label}</span>
            </>
          );
          const style = cn(
            'text-caption sm:text-meta flex flex-1 flex-col items-center justify-center gap-1 rounded-item px-1 py-2 sm:flex-row sm:gap-2 sm:rounded-full',
            studio && 'max-sm:py-1.5',
            index === i
              ? 'bg-primary-soft text-primary-soft-foreground font-bold'
              : href
                ? 'text-muted-foreground hover:bg-muted hover:text-foreground font-medium'
                : 'text-subtle-foreground',
          );
          return (
            <li key={label} className="flex min-w-0 flex-1 items-center">
              {i > 0 && (
                <ChevronRight
                  aria-hidden
                  className={cn(
                    'text-subtle-foreground size-3 shrink-0 max-[360px]:hidden',
                    studio && 'max-sm:hidden',
                  )}
                />
              )}
              {href ? (
                <Link aria-current={i === index ? 'step' : undefined} className={style} href={href}>
                  {content}
                </Link>
              ) : (
                <span className={style}>{content}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
