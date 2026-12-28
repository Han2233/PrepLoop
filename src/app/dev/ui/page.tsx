import type { Metadata } from 'next';
import {
  ArrowUpRight,
  ChevronRight,
  Layers,
  Moon,
  PanelsTopLeft,
  Presentation,
  ScanText,
  SlidersHorizontal,
  Sparkles,
  Sun,
  TextQuote,
  Workflow,
} from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { Brand } from '@/components/common/brand';
import { ControlsPreview } from '@/components/dev/controls-preview';
import { DiagramPreview } from '@/components/dev/diagram-preview';
import { StagePreview } from '@/components/dev/stage-preview';
import { ReviewPreview } from '@/components/dev/review-preview';
import { ReviewPagePreview } from '@/components/dev/review-page-preview';
import { StatePreview } from '@/components/dev/state-preview';
import { SurfacePreview } from '@/components/dev/surface-preview';
import { V2StudioPreview } from '@/components/dev/v2-studio-preview';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { getEnv } from '@/server/env';
import { SkillEvidencePreview } from './skill-evidence-preview';

export const metadata: Metadata = {
  title: '组件展示 · PrepLoop',
  robots: { index: false, follow: false },
};

const sections = [
  {
    id: 'v2-studio',
    title: 'PrepLoop v2.0 新组件展示',
    icon: Sparkles,
    content: <V2StudioPreview />,
  },
  { id: 'surfaces', title: '层级与页面标题', icon: Layers, content: <SurfacePreview /> },
  {
    id: 'skill-evidence',
    title: '技能状态与回答证据',
    icon: TextQuote,
    content: <SkillEvidencePreview />,
  },
  { id: 'feedback', title: '复盘反馈', icon: TextQuote, content: <ReviewPreview /> },
  // One full-width copy with a theme switch: two copies would share the URL hash and element ids.
  {
    id: 'review-page',
    title: '复盘页',
    icon: ScanText,
    content: <ReviewPagePreview />,
    single: true,
  },
  { id: 'diagrams', title: '课程图示', icon: Workflow, content: <DiagramPreview /> },
  { id: 'stage', title: '课堂舞台', icon: Presentation, content: <StagePreview /> },
  { id: 'controls', title: '基础控件', icon: SlidersHorizontal, content: <ControlsPreview /> },
  { id: 'states', title: '页面状态', icon: PanelsTopLeft, content: <StatePreview /> },
] as const;

function ThemePair({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      {(['light', 'dark'] as const).map((theme) => {
        const light = theme === 'light',
          Icon = light ? Sun : Moon,
          label = light ? '浅色' : '深色';
        return (
          <section
            aria-label={title + ' · ' + label}
            key={theme}
            data-preview-theme={theme}
            className="rounded-card border-border bg-background text-foreground min-w-0 overflow-hidden border"
          >
            <div className="border-border bg-card flex items-center gap-2.5 border-b px-4 py-3 sm:px-5">
              <span className="bg-muted text-muted-foreground grid size-8 place-items-center rounded-full">
                <Icon aria-hidden className="size-4" />
              </span>
              <h3 className="text-title font-semibold">{label}主题</h3>
            </div>
            {children}
          </section>
        );
      })}
    </div>
  );
}

export default function UiGalleryPage() {
  if (getEnv().NODE_ENV !== 'development') notFound();
  return (
    <>
      <header className="border-border bg-card border-b">
        <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-3 px-6 py-3">
          <div className="flex items-center gap-3">
            <Brand />
            <ChevronRight aria-hidden className="text-subtle-foreground size-3.5" />
            <span className="text-meta text-muted-foreground">开发预览</span>
          </div>
          <Button asChild size="sm" variant="secondary">
            <Link href="/projects">
              打开工作区
              <ArrowUpRight aria-hidden />
            </Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto grid w-full max-w-[1240px] gap-6 px-6 py-6">
        <div className="border-border grid gap-4 border-b pb-4">
          <PageHeader
            title="组件展示"
            description="对照浅色与深色主题，试用面试练习室的层级、反馈、控件和页面状态。"
          />
          <nav aria-label="组件目录" className="flex flex-wrap gap-2">
            {sections.map(({ id, title, icon: Icon }) => (
              <Button key={id} asChild variant="secondary" size="sm">
                <a href={'#' + id}>
                  <Icon aria-hidden />
                  {title}
                </a>
              </Button>
            ))}
          </nav>
        </div>
        {sections.map((section) => (
          <section key={section.id} id={section.id} className="grid scroll-mt-4 gap-3">
            <h2 className="text-title font-semibold">{section.title}</h2>
            {'single' in section ? (
              section.content
            ) : (
              <ThemePair title={section.title}>{section.content}</ThemePair>
            )}
          </section>
        ))}
      </main>
    </>
  );
}
