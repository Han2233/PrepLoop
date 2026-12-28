'use client';
import { useActionState, useRef, useState, useEffect } from 'react';
import {
  ArrowUp,
  AudioLines,
  BriefcaseBusiness,
  FileText,
  CornerDownLeft,
  Undo2,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { DeepSeekKeyForm } from '../account/deepseek-key-form';
import { Button } from '../ui/button';
import { withPreparationHandoff } from '@/lib/auth-form';
import { maxDocumentBytes } from '@/lib/project-documents';
import {
  readGuestGoal,
  recoverIntakeDraft,
  saveGuestGoal,
  saveGuestIntake,
  saveIntakeDraft,
  type IntakeLaunchResult,
} from './intake-draft';

const examples = [
  ['后端实习', '我下周面试后端开发实习，想练一次订单超时和数据库事务的场景题。'],
  ['AI 应用开发', '我要面试 AI 应用开发，想讲清楚 RAG 召回效果怎么评估，以及如何定位错误。'],
  ['互联网产品', '我要面试互联网产品经理，想练用户转化下滑时怎么定位问题和排需求优先级。'],
];
type IntakeComposerProps =
  | { accountId?: undefined; needsKey?: undefined; action?: undefined; keyAction?: undefined }
  | {
      accountId: string;
      needsKey: boolean;
      action: (form: FormData) => Promise<IntakeLaunchResult>;
      keyAction: (
        previous: { error?: string; message?: string },
        form: FormData,
      ) => Promise<{ error?: string; message?: string }>;
    };

export function IntakeComposer({ accountId, needsKey, action, keyAction }: IntakeComposerProps) {
  const router = useRouter();
  const [goal, setGoal] = useState('');
  const [beforeExample, setBeforeExample] = useState<string | null>(null);
  const [files, setFiles] = useState<Partial<Record<'resume' | 'jd', File | null>>>({});
  const [inlineKey, setInlineKey] = useState<boolean | null>(null);
  const [resumeRequest, setResumeRequest] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const missingKey = inlineKey ?? needsKey;
  const Heading = action ? 'h1' : 'h2';
  const area = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const requestId = useRef<string | null>(null);
  const total = Object.values(files).reduce((sum, f) => sum + (f?.size ?? 0), 0);
  const canPrepare = (!!goal.trim() || !!total) && total <= maxDocumentBytes;

  function persistGoal(value: string, retryId?: string) {
    try {
      if (accountId) saveIntakeDraft(sessionStorage, accountId, value, retryId);
      else saveGuestGoal(sessionStorage, value);
    } catch {
      // The active form is still usable when browser storage is unavailable.
    }
  }

  function changeGoal(value: string) {
    requestId.current = null;
    setGoal(value);
    persistGoal(value);
  }

  function changeFile(name: 'resume' | 'jd', file: File | null) {
    requestId.current = null;
    setFiles((previous) => ({ ...previous, [name]: file }));
    persistGoal(goal);
  }

  const [error, submit, pending] = useActionState(
    async (_previous: string | null, form: FormData) => {
      if (!action) {
        try {
          const handoff = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
            byte.toString(16).padStart(2, '0'),
          ).join('');
          saveGuestIntake(sessionStorage, handoff, String(form.get('goal') ?? ''));
          router.push(withPreparationHandoff('/login', handoff));
        } catch {
          return '浏览器暂时无法暂存草稿。请先登录，再输入目标。';
        }
        return null;
      }
      if (missingKey || submitted) return null;
      form.set('goal', goal);
      for (const [name, file] of Object.entries(files)) {
        if (file) form.set(name, file);
      }
      const retryId = requestId.current ?? crypto.randomUUID?.();
      if (retryId) {
        requestId.current = retryId;
        form.set('requestId', retryId);
        // File handles stay in memory, so only a text-only launch can resume after refresh.
        if (!total) persistGoal(goal, retryId);
      }
      let result: IntakeLaunchResult;
      try {
        result = await action(form);
      } catch {
        return '未能确认路线是否已提交。可以点击重试，已写的目标会保留。';
      }
      if ('error' in result) {
        if (result.requiresKey) {
          setInlineKey(true);
          return null;
        }
        return result.error;
      }
      setSubmitted(true);
      persistGoal('');
      router.push('/projects/' + result.projectId);
      return null;
    },
    null,
  );

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setBeforeExample(null);
      try {
        if (!accountId) {
          setGoal(readGuestGoal(sessionStorage));
          return;
        }
        const handoff = new URLSearchParams(window.location.search).get('prepare');
        const draft = recoverIntakeDraft(sessionStorage, accountId, handoff);
        setGoal(draft.goal);
        requestId.current = draft.requestId;
        setResumeRequest(draft.handedOff);
      } catch {
        // Users can still start a project without persistent browser storage.
      }
    });
    return () => {
      active = false;
    };
  }, [accountId]);

  useEffect(() => {
    if (!resumeRequest || missingKey || !canPrepare) return;
    const form = formRef.current;
    if (!form) return;
    const resume = () => {
      setResumeRequest(false);
      form.requestSubmit();
    };
    const frame = requestAnimationFrame(resume);
    return () => cancelAnimationFrame(frame);
  }, [resumeRequest, missingKey, canPrepare]);
  return (
    <section
      aria-labelledby="intake-heading"
      className="mx-auto grid w-full max-w-3xl gap-5 py-5 sm:py-10"
    >
      <header className="grid justify-items-center gap-3 text-center">
        <span className="bg-primary-soft text-primary-soft-foreground grid size-12 place-items-center rounded-full">
          <AudioLines aria-hidden className="size-6" />
        </span>
        <Heading id="intake-heading" className="text-heading font-semibold">
          准备你的互联网岗位面试
        </Heading>
      </header>
      <form
        ref={formRef}
        action={submit}
        onReset={(e) => e.preventDefault()}
        className="border-border bg-card rounded-card shadow-card focus-within:border-primary grid gap-3 border p-4 sm:p-5"
      >
        <label className="sr-only" htmlFor="intake-goal">
          面试准备目标
        </label>
        <textarea
          ref={area}
          id="intake-goal"
          name="goal"
          value={goal}
          onChange={(event) => {
            setBeforeExample(null);
            changeGoal(event.target.value);
          }}
          disabled={pending || submitted}
          maxLength={100000}
          placeholder="例如：下周面试推荐算法岗，我想练召回、排序，还有怎么讲清项目取舍……"
          className="text-body placeholder:text-subtle-foreground min-h-24 w-full resize-none bg-transparent outline-none"
        />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {action &&
              (
                [
                  ['resume', '简历', FileText],
                  ['jd', '岗位描述', BriefcaseBusiness],
                ] as const
              ).map(([key, label, Icon]) => (
                <div key={key} className="flex max-w-full items-center">
                  <label className="text-meta bg-muted hover:bg-primary-soft focus-within:ring-ring inline-flex min-h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-full px-3 focus-within:ring-2">
                    <Icon aria-hidden className="size-4 shrink-0" />
                    <span className="max-w-32 truncate">{files[key]?.name ?? label}</span>
                    <input
                      type="file"
                      name={key}
                      id={'intake-' + key}
                      accept=".pdf,.docx"
                      aria-label={'添加' + label}
                      className="sr-only"
                      disabled={pending || submitted}
                      onChange={(e) => changeFile(key, e.target.files?.[0] ?? null)}
                    />
                  </label>
                  {files[key] && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={'移除' + label}
                      disabled={pending || submitted}
                      onClick={() => {
                        const el = document.getElementById('intake-' + key) as HTMLInputElement;
                        el.value = '';
                        changeFile(key, null);
                      }}
                    >
                      <X aria-hidden />
                    </Button>
                  )}
                </div>
              ))}
          </div>
          {!missingKey && (
            <Button type="submit" disabled={pending || submitted || !canPrepare}>
              {pending || submitted ? '正在进入…' : action ? '进入面试准备' : '登录并进入面试准备'}
              <ArrowUp aria-hidden />
            </Button>
          )}
        </div>
        <p className="text-caption text-subtle-foreground">
          {action
            ? '目标和资料正文将交给 DeepSeek 规划。可直接粘贴，或添加 PDF、DOCX。'
            : '目标仅暂存在当前标签页'}
        </p>
        {(error || total > maxDocumentBytes) && (
          <p role="alert" className="text-meta text-error-foreground">
            {total > maxDocumentBytes ? '附件合计最多 5 MiB。' : error}
          </p>
        )}
      </form>
      {missingKey && keyAction && (
        <DeepSeekKeyForm
          suffix={null}
          action={keyAction}
          continuePreparation={canPrepare}
          onSaved={() => {
            setInlineKey(false);
            setResumeRequest(canPrepare);
          }}
        />
      )}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <span className="text-caption text-muted-foreground">试试</span>
        {examples.map(([name, value]) => (
          <Button
            key={name}
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending || submitted}
            onClick={() => {
              if (goal !== value) {
                setBeforeExample((previous) => previous ?? goal);
                changeGoal(value!);
              }
              area.current?.focus();
            }}
          >
            {name}
            <CornerDownLeft aria-hidden />
          </Button>
        ))}
        {beforeExample !== null && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={pending || submitted}
            onClick={() => {
              changeGoal(beforeExample);
              setBeforeExample(null);
              area.current?.focus();
            }}
          >
            <Undo2 aria-hidden />
            撤销填入
          </Button>
        )}
      </div>
    </section>
  );
}
