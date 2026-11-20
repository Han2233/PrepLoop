'use client';

import { useId, useState } from 'react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

export function ControlsPreview() {
  const id = useId();
  const [draft, setDraft] = useState('');
  const [saved, setSaved] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  return (
    <div className="grid gap-3 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-meta font-semibold" htmlFor={id}>
          练习备注
        </label>
        <Badge>{draft !== saved ? '待保存' : saved ? '已保存' : '示例'}</Badge>
      </div>
      <Input
        id={id}
        placeholder="写下下次练习的重点"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          setMessage('');
          setConfirm(false);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => {
            setSaved(draft);
            setConfirm(false);
            setMessage('已保存本页备注。');
          }}
          disabled={!draft.trim() || draft === saved}
        >
          保存备注
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setDraft(saved);
            setConfirm(false);
            setMessage('已还原为上次保存的内容。');
          }}
        >
          还原备注
        </Button>
        <Button
          variant="soft"
          onClick={() => {
            setDraft('下次回答时，举一个具体例子。');
            setConfirm(false);
            setMessage('已填入示例。');
          }}
        >
          填入示例
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setDraft('');
            setConfirm(false);
            setMessage('输入框已清空。');
          }}
        >
          清空输入
        </Button>
        <Button variant="destructive" disabled={!saved} onClick={() => setConfirm(true)}>
          删除备注
        </Button>
      </div>
      {confirm && (
        <div className="rounded-item border-border bg-card flex flex-wrap items-center gap-2 border p-3">
          <span className="text-meta">删除这条示例备注？</span>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => {
              setSaved('');
              setDraft('');
              setConfirm(false);
              setMessage('示例备注已删除。');
            }}
          >
            确认删除
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setConfirm(false)}>
            保留备注
          </Button>
        </div>
      )}
      <p role="status" className="text-caption text-muted-foreground min-h-5">
        {message || '示例备注仅在本页生效。'}
      </p>
    </div>
  );
}
