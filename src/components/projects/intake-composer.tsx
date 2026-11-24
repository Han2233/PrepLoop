'use client';
import { useActionState, useRef, useState, useEffect } from 'react';
import { ArrowUp, AudioLines, BriefcaseBusiness, FileText, CornerDownLeft, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '../ui/button';
import { maxDocumentBytes, type ProjectFormAction } from '@/lib/project-documents';

const examples = [
  ['算法工程师', '我准备算法工程师面试，想先练滑动窗口和动态规划，重点练习怎么解释边界条件。'],
  ['后端实习', '我下周面试后端开发实习，想练一次订单超时和数据库事务的场景题。'],
  ['AI 应用开发', '我要面试 AI 应用开发，想讲清楚 RAG 召回效果怎么评估，以及如何定位错误。'],
];
const draftKey = 'preploop:guest-intake';
export function IntakeComposer({ action }: { action?: ProjectFormAction }) {
  const router = useRouter();
  const signIn: ProjectFormAction = async (_state, form) => {
    try {
      sessionStorage.setItem(draftKey, String(form.get('goal') ?? ''));
    } catch {
      return { errors: { form: '浏览器暂时无法暂存草稿。请先登录，再输入目标。' } };
    }
    router.push('/login');
    return {};
  };
  const [state, submit, pending] = useActionState(action ?? signIn, {});
  const [goal, setGoal] = useState('');
  const [files, setFiles] = useState<Record<string, File | null>>({});
  const area = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!action) return;
    let draft: string | null = null;
    try {
      draft = sessionStorage.getItem(draftKey);
      if (draft) sessionStorage.removeItem(draftKey);
    } catch {
      return;
    }
    if (!draft || !area.current) return;
    const field = area.current;
    field.value = draft;
    setGoal(draft);
    formRef.current?.requestSubmit();
  }, [action]);
  const total = Object.values(files).reduce((sum, f) => sum + (f?.size ?? 0), 0);
  return (
    <section
      aria-labelledby="intake-heading"
      className="mx-auto grid w-full max-w-3xl gap-5 py-5 sm:py-10"
    >
      <header className="grid justify-items-center gap-3 text-center">
        <span className="bg-primary-soft text-primary-soft-foreground grid size-12 place-items-center rounded-full">
          <AudioLines aria-hidden className="size-6" />
        </span>
        <h1 id="intake-heading" className="text-heading font-semibold">
          这次想准备什么面试？
        </h1>
        <p className="text-body text-muted-foreground">
          告诉我目标岗位和想练的内容。我会为你安排练习路线，再陪你模拟面试。
        </p>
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
          onChange={(e) => setGoal(e.target.value)}
          maxLength={100000}
          placeholder="例如：下周面试推荐算法岗，我想练召回、排序，还有怎么讲清项目取舍……"
          className="text-body placeholder:text-subtle-foreground min-h-24 w-full resize-y bg-transparent outline-none"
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
                      onChange={(e) => setFiles({ ...files, [key]: e.target.files?.[0] ?? null })}
                    />
                  </label>
                  {files[key] && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={'移除' + label}
                      onClick={() => {
                        const el = document.getElementById('intake-' + key) as HTMLInputElement;
                        el.value = '';
                        setFiles({ ...files, [key]: null });
                      }}
                    >
                      <X aria-hidden />
                    </Button>
                  )}
                </div>
              ))}
          </div>
          <Button
            type="submit"
            disabled={pending || (!goal.trim() && !total) || total > maxDocumentBytes}
          >
            {pending ? '正在进入…' : action ? '进入面试准备' : '登录并进入面试准备'}
            <ArrowUp aria-hidden />
          </Button>
        </div>
        <p className="text-caption text-subtle-foreground">
          {action
            ? '目标和资料正文将交给 DeepSeek 规划。可直接粘贴，或添加 PDF、DOCX。'
            : '目标会暂存在此标签页，登录后自动交给 DeepSeek 规划。'}
        </p>
        {(state.errors?.form || total > maxDocumentBytes) && (
          <p role="alert" className="text-meta text-error-foreground">
            {total > maxDocumentBytes ? '附件合计最多 5 MiB。' : state.errors?.form}
          </p>
        )}
      </form>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <span className="text-caption text-muted-foreground">试试</span>
        {examples.map(([name, value]) => (
          <Button
            key={name}
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setGoal(value!);
              area.current?.focus();
            }}
          >
            {name}
            <CornerDownLeft aria-hidden />
          </Button>
        ))}
      </div>
    </section>
  );
}
