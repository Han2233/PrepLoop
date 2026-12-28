'use client';

import { Code2, Eraser, GitBranch, ListTree } from 'lucide-react';
import { archetypeProfile, type RoleArchetype, type ScratchpadMode } from '@/lib/role-archetype';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';

const modeMeta: Record<
  ScratchpadMode,
  { label: string; placeholder: string; mono: boolean; icon: typeof Code2 }
> = {
  code_sql: {
    label: '代码 / SQL',
    placeholder: '写下伪代码、核心算法思路、SQL 查询或接口定义…',
    mono: true,
    icon: Code2,
  },
  prd_metrics: {
    label: '指标树 / PRD',
    placeholder: '拆解核心指标（北极星 / 拆解维度 / 护栏指标）或需求方案要点…',
    mono: false,
    icon: ListTree,
  },
  arch_flow: {
    label: '流程 / 架构',
    placeholder: '梳理模块边界、状态流转、协同链路或异常兜底步骤…',
    mono: true,
    icon: GitBranch,
  },
};

const modeOrder: readonly ScratchpadMode[] = ['code_sql', 'prd_metrics', 'arch_flow'];

/** Returns the default scratchpad mode for any internet role archetype. */
export function defaultScratchpadMode(archetype: RoleArchetype = 'design_general'): ScratchpadMode {
  return archetypeProfile(archetype).defaultScratchpadMode;
}

/** Formats non-empty scratchpad text with line numbers for submission alongside an answer. */
export function formatScratchpadAttachment(mode: ScratchpadMode, content: string): string {
  const trimmed = content.trimEnd();
  if (!trimmed.trim()) return '';
  const lines = trimmed.split(/\r?\n/u);
  const width = String(lines.length).length;
  const numbered = lines
    .map((line, index) => String(index + 1).padStart(width, ' ') + ' | ' + line)
    .join('\n');
  return `\n\n---\n[工作台草稿板 · ${modeMeta[mode].label}]\n${numbered}`;
}

export function ScratchpadPanel({
  mode,
  onModeChange,
  value,
  onChange,
  includeWithAnswer,
  onIncludeChange,
  disabled = false,
}: {
  mode: ScratchpadMode;
  onModeChange: (mode: ScratchpadMode) => void;
  value: string;
  onChange: (value: string) => void;
  includeWithAnswer: boolean;
  onIncludeChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const meta = modeMeta[mode];
  const lineCount = Math.max(8, value.split(/\r?\n/u).length);

  return (
    <section
      aria-label="工作台草稿板"
      className="bg-muted/50 border-border rounded-item grid min-w-0 content-start gap-2.5 border p-3"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="草稿板模式"
          className="bg-card flex flex-wrap gap-1 rounded-full p-1"
        >
          {modeOrder.map((key) => {
            const Icon = modeMeta[key].icon;
            const active = mode === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={disabled}
                onClick={() => onModeChange(key)}
                className={cn(
                  'text-caption inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium transition-colors',
                  active
                    ? 'bg-primary-soft text-primary-soft-foreground font-semibold'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted',
                )}
              >
                <Icon aria-hidden className="size-3.5 shrink-0" />
                {modeMeta[key].label}
              </button>
            );
          })}
        </div>
        {value.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => onChange('')}
            aria-label="清空草稿板"
          >
            <Eraser aria-hidden />
            清空
          </Button>
        )}
      </header>

      <div className="bg-background border-input focus-within:ring-ring grid grid-cols-[auto_minmax(0,1fr)] overflow-hidden rounded-lg border focus-within:ring-2">
        <div
          aria-hidden
          className="bg-muted/60 text-subtle-foreground border-border-subtle text-caption border-r px-2.5 py-3 text-right font-mono leading-relaxed tabular-nums select-none"
        >
          {Array.from({ length: lineCount }, (_, index) => (
            <div key={index + 1}>{index + 1}</div>
          ))}
        </div>
        <textarea
          aria-label={'工作台草稿板 · ' + meta.label}
          value={value}
          readOnly={disabled}
          rows={Math.min(14, lineCount)}
          onChange={(event) => onChange(event.target.value)}
          placeholder={meta.placeholder}
          spellCheck={!meta.mono}
          className={cn(
            'bg-background text-foreground text-body min-w-0 resize-y p-3 leading-relaxed focus:outline-none',
            meta.mono && 'text-meta font-mono',
          )}
        />
      </div>

      <label className="text-caption text-muted-foreground flex cursor-pointer items-center gap-2 select-none">
        <input
          type="checkbox"
          checked={includeWithAnswer}
          disabled={disabled}
          onChange={(event) => onIncludeChange(event.target.checked)}
          className="accent-primary size-4"
        />
        随本次回答一起提交给面试官
      </label>
    </section>
  );
}
