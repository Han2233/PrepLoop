import { CircleCheck, FileSearch } from 'lucide-react';
import Link from 'next/link';
import { documentKinds, documentLabels, type DocumentKind } from '@/lib/project-documents';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

type State = 'provided' | 'from_goal' | 'missing';
type Summary = { kind: DocumentKind; versionNo: number; preview: string };

const missingEffect = {
  resume: '没有简历时，面试官不会围绕你的项目经历提问。',
  job_description: '没有岗位描述时，准备清单无法对照岗位要求。',
} satisfies Record<DocumentKind, string>;

export function documentPath(projectId: string, kind: DocumentKind) {
  return '/projects/' + projectId + '/documents/' + kind;
}

/** Shown before practice when the planner copied documents out of the goal or found none in it. */
export function IntakeDocumentsReview({
  projectId,
  states,
  goalMayContain,
  documents,
}: {
  projectId: string;
  states: Record<DocumentKind, State>;
  goalMayContain: boolean;
  documents: readonly Summary[];
}) {
  return (
    <Card id="intake-documents" className="grid gap-3">
      <div className="grid gap-1">
        <h2 className="text-title flex items-center gap-2 font-semibold">
          <FileSearch aria-hidden className="text-primary size-5" />
          核对目标里的资料
        </h2>
        <p className="text-meta text-muted-foreground">
          模拟面试和准备清单只使用这里保存的简历和岗位描述。开始练习前，请确认内容完整。
        </p>
      </div>
      <ul className="divide-border-subtle grid divide-y">
        {documentKinds.map((kind) => {
          const label = documentLabels[kind];
          const path = documentPath(projectId, kind);
          const document = documents.find((d) => d.kind === kind);
          const state = states[kind];
          return (
            <li key={kind} className="grid gap-2 py-3 first:pt-0 last:pb-0">
              {state === 'provided' && document ? (
                <p className="text-body flex items-center gap-2">
                  <CircleCheck aria-hidden className="text-success size-4" />
                  {label + ' · 已保存 V' + document.versionNo}
                </p>
              ) : state === 'from_goal' && document ? (
                <>
                  <p className="text-body font-medium">
                    {label + ' · 已从目标中摘录 V' + document.versionNo}
                  </p>
                  <p className="text-meta text-muted-foreground line-clamp-2 wrap-anywhere whitespace-pre-line">
                    {document.preview}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild size="sm" variant="secondary">
                      <Link href={path}>查看全文</Link>
                    </Button>
                    <Button asChild size="sm" variant="ghost">
                      <Link href={path + '?from=goal'}>用目标原文补全</Link>
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-body font-medium">
                    {label + (goalMayContain ? ' · 没有从目标中识别出来' : ' · 尚未添加')}
                  </p>
                  <p className="text-meta text-muted-foreground">{missingEffect[kind]}</p>
                  <div className="flex flex-wrap gap-2">
                    {goalMayContain && (
                      <Button asChild size="sm" variant="soft">
                        <Link href={path + '?from=goal'}>从目标原文补存</Link>
                      </Button>
                    )}
                    <Button asChild size="sm" variant={goalMayContain ? 'ghost' : 'soft'}>
                      <Link href={path}>{'上传或粘贴' + label}</Link>
                    </Button>
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
