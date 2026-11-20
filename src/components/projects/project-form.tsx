'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import type { ProjectFormAction } from '@/lib/project-documents';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

export function ProjectForm({
  roles,
  action,
}: {
  roles: { id: string; name: string; topics: string[] }[];
  action: ProjectFormAction;
}) {
  const [state, submit, pending] = useActionState(action, {});
  const [title, setTitle] = useState('');
  const [roleId, setRoleId] = useState('');
  return (
    <form action={submit} onReset={(event) => event.preventDefault()} className="grid gap-6">
      <div className="grid gap-1.5">
        <label htmlFor="project-title" className="text-body font-medium">
          项目名称
        </label>
        <Input
          id="project-title"
          name="title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          maxLength={100}
          placeholder="例如，后端开发实习 · 春招"
          aria-invalid={!!state.errors?.title}
          aria-describedby={state.errors?.title ? 'title-error' : undefined}
        />
        {state.errors?.title && (
          <p id="title-error" className="text-meta text-error-foreground" role="alert">
            {state.errors.title}
          </p>
        )}
      </div>
      <fieldset aria-describedby={state.errors?.roleId ? 'role-error' : undefined}>
        <legend className="text-body mb-2 font-medium">岗位方向</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {roles.map((r) => (
            <label
              key={r.id}
              className="border-border rounded-item has-checked:border-primary has-checked:ring-selection-ring hover:bg-muted flex cursor-pointer items-start gap-3 border p-4 has-checked:ring-3"
            >
              <input
                type="radio"
                name="roleId"
                value={r.id}
                checked={roleId === r.id}
                onChange={() => setRoleId(r.id)}
                required
                className="accent-primary mt-1 size-4 shrink-0"
              />
              <span className="grid gap-1">
                <span className="text-body font-medium">{r.name}</span>
                <span className="text-meta text-muted-foreground">{r.topics.join('、')}</span>
              </span>
            </label>
          ))}
        </div>
        {state.errors?.roleId && (
          <p id="role-error" className="text-meta text-error-foreground mt-2" role="alert">
            {state.errors.roleId}
          </p>
        )}
      </fieldset>
      {state.errors?.form && (
        <p className="text-meta text-error-foreground" role="alert">
          {state.errors.form}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending ? '创建中…' : '创建项目'}
        </Button>
        <Button asChild variant="ghost">
          <Link href="/projects">取消</Link>
        </Button>
      </div>
    </form>
  );
}
