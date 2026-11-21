'use client';

import { useActionState, useRef, useState } from 'react';
import Link from 'next/link';
import { Merge, Scissors } from 'lucide-react';
import {
  assignCandidate,
  correctionRole,
  partLabels,
  roleLabels,
  timeLabel,
  type EditRow,
  type SpeechRow,
} from '@/lib/transcript-correction';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

const selectClass = 'border-border bg-card text-meta rounded-lg border px-2 py-1.5';
type Draft = SpeechRow & { key: number };
type Props = {
  initialRows: SpeechRow[];
  backHref: string;
  number: number;
  save: (previous: string, data: FormData) => Promise<string>;
};

export function TranscriptEditor({ initialRows, number, backHref, save }: Props) {
  const [rows, setRows] = useState<Draft[]>(() => initialRows.map((r, i) => ({ ...r, key: i })));
  const nextKey = useRef(initialRows.length);
  const [hint, setHint] = useState('');
  const [error, submit, pending] = useActionState(save, '');
  const labels = [
    ...new Set(initialRows.flatMap((r) => (r.speakerLabel === null ? [] : [r.speakerLabel]))),
  ];
  const candidateLabels = new Set(
    rows.filter((r) => r.role === 'candidate').map((r) => r.speakerLabel),
  );
  const candidate = candidateLabels.size === 1 ? [...candidateLabels][0] : null;
  const assigned =
    candidate && rows.every((r) => r.speakerLabel !== candidate || r.role === 'candidate')
      ? candidate
      : '';
  const changed =
    rows.length !== initialRows.length ||
    rows.some((r, i) => {
      const original = initialRows[i]!;
      return (
        r.from !== original.from ||
        r.to !== original.to ||
        r.role !== original.role ||
        r.part !== original.part ||
        r.text.trim() !== original.text.trim()
      );
    });
  function change(index: number, patch: Partial<EditRow>) {
    setRows(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }
  function split(index: number) {
    const row = rows[index]!;
    const field = document.getElementById('speech-' + row.key) as HTMLTextAreaElement;
    const cut = field.selectionStart;
    const left = row.text.slice(0, cut).trim(),
      right = row.text.slice(cut).trim();
    if (!left || !right) {
      setHint('先把光标放到第 ' + (index + 1) + ' 段文字中需要拆开的位置。');
      field.focus();
      return;
    }
    const timingPrecision = row.timingPrecision === 'none' ? 'none' : 'chunk';
    setRows([
      ...rows.slice(0, index),
      { ...row, text: left, timingPrecision },
      {
        ...row,
        text: right,
        key: nextKey.current++,
        timingPrecision,
        part: row.part === 'main' || row.part === 'follow_up' ? 'question' : row.part,
      },
      ...rows.slice(index + 1),
    ]);
    setHint('');
  }
  function merge(index: number) {
    const row = rows[index]!,
      next = rows[index + 1]!;
    const hasTime =
      row.startMs !== null && row.endMs !== null && next.startMs !== null && next.endMs !== null;
    const merged = {
      ...row,
      to: next.to,
      text: row.text + ' ' + next.text,
      speakerLabel: row.speakerLabel === next.speakerLabel ? row.speakerLabel : null,
      timingPrecision: hasTime ? 'chunk' : 'none',
      startMs: hasTime ? Math.min(row.startMs!, next.startMs!) : null,
      endMs: hasTime ? Math.max(row.endMs!, next.endMs!) : null,
    };
    setRows([...rows.slice(0, index), merged, ...rows.slice(index + 2)]);
    setHint('');
  }
  return (
    <Card className="grid gap-5">
      <header className="grid gap-1">
        <h2 className="text-title font-semibold">校对转写</h2>
        <p className="text-meta text-muted-foreground">
          正在校对第 {number} 版。确认后会保存新版本，并按你划分的问答生成复盘。
        </p>
      </header>
      <form action={submit} onSubmit={() => setHint('')} className="grid min-w-0 gap-5">
        <input
          type="hidden"
          name="rows"
          value={JSON.stringify(
            rows.map(({ from, to, role, part, text }) => ({ from, to, role, part, text })),
          )}
        />
        <fieldset disabled={pending} className="grid min-w-0 gap-4">
          {labels.length > 0 && (
            <label className="text-meta flex flex-wrap items-center gap-3 font-medium">
              按说话人指定候选人
              <select
                className={selectClass}
                value={assigned}
                onChange={(e) => {
                  if (e.target.value) setRows(assignCandidate(rows, e.target.value));
                }}
              >
                <option value="" disabled>
                  选择说话人
                </option>
                {labels.map((l) => (
                  <option key={l} value={l}>
                    说话人 {l}
                  </option>
                ))}
              </select>
            </label>
          )}
          <ol className="divide-border-subtle border-border-subtle divide-y border-t">
            {rows.map((row, i) => {
              const next = rows[i + 1];
              const canMerge =
                next &&
                next.role === row.role &&
                ((next.part === row.part && ['outside', 'answer', 'question'].includes(row.part)) ||
                  (next.part === 'question' && ['main', 'follow_up'].includes(row.part)));
              return (
                <li key={row.key} className="grid gap-2.5 py-4">
                  <div className="text-caption text-muted-foreground flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor={'speech-' + row.key}>
                      第 {i + 1} 段 ·{' '}
                      {row.speakerLabel === null ? '说话人未区分' : '说话人 ' + row.speakerLabel}
                    </label>
                    {row.startMs !== null && row.endMs !== null && (
                      <span className="tabular-nums">
                        {timeLabel(row.startMs)}–{timeLabel(row.endMs)}
                        {row.timingPrecision === 'chunk' ? ' · 分块范围' : ''}
                      </span>
                    )}
                  </div>
                  <textarea
                    id={'speech-' + row.key}
                    value={row.text}
                    rows={2}
                    required
                    className="bg-background border-border text-body w-full resize-y rounded-lg border px-3 py-2 leading-relaxed"
                    onChange={(e) => change(i, { text: e.target.value })}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={'第 ' + (i + 1) + ' 段身份'}
                      className={selectClass}
                      value={row.role}
                      onChange={(e) => change(i, { role: correctionRole.parse(e.target.value) })}
                    >
                      {Object.entries(roleLabels).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label={'第 ' + (i + 1) + ' 段问答归属'}
                      className={selectClass}
                      value={row.part}
                      onChange={(e) => change(i, { part: e.target.value as EditRow['part'] })}
                    >
                      {Object.entries(partLabels).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <Button type="button" variant="ghost" size="sm" onClick={() => split(i)}>
                      <Scissors aria-hidden />
                      拆分
                    </Button>
                    {canMerge && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => merge(i)}>
                        <Merge aria-hidden />
                        合并下一段
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </fieldset>
        <div aria-live="polite">
          {(hint || error) && <p className="text-meta text-error-foreground">{hint || error}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending || !changed}>
            {pending ? '正在保存…' : '确认校对并生成复盘'}
          </Button>
          <Button asChild variant="ghost">
            <Link href={backHref}>取消校对</Link>
          </Button>
        </div>
      </form>
    </Card>
  );
}
