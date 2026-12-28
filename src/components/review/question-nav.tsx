import { CircleCheck, CornerDownRight } from 'lucide-react';
import { questionGroups, questionName, type ReportQuestion } from '@/lib/review-detail';
import { cn } from '@/lib/utils';
import { Card } from '@/components/ui/card';
import { groupStyles } from './feedback-groups';

const noResolutions = new Set<string>();

export function questionStatusText(question: ReportQuestion, resolved = noResolutions) {
  if (!question.answered) return '未作答';
  const hasResolution = question.findings.some((f) => resolved.has(f.id));
  const groups = questionGroups({
    ...question,
    findings: question.findings.filter((f) => !resolved.has(f.id)),
  });
  const labels = groups.map(({ group, count }) => groupStyles[group].label + ' ' + count);
  if (question.findings.some((f) => f.materialUnverified)) labels.push('材料未核实');
  if (hasResolution) labels.push('复测已补上');
  return labels.length ? labels.join('、') : '表现扎实 · 暂无明显硬伤';
}

export function QuestionNav({
  questions,
  current,
  onSelect,
  resolved = noResolutions,
}: {
  questions: ReportQuestion[];
  current: string;
  onSelect: (questionId: string) => void;
  resolved?: Set<string>;
}) {
  function row(question: ReportQuestion) {
    const selected = question.id === current;
    const status = questionStatusText(question, resolved);
    const title = question.followUp
      ? '追问 ' + question.followUp
      : questionName(question) + (question.focus ? ' · ' + question.focus : '');
    return (
      <button
        key={question.id}
        type="button"
        aria-pressed={selected}
        aria-label={questionName(question) + '，' + status}
        onClick={() => onSelect(question.id)}
        className={cn(
          'rounded-item focus-visible:ring-ring grid w-full min-w-0 gap-1 px-2.5 py-2.5 text-start focus-visible:ring-2',
          question.followUp > 0 && 'ps-5',
          selected ? 'bg-primary-soft text-primary-soft-foreground' : 'hover:bg-muted',
        )}
      >
        <span className="text-meta flex items-start gap-1.5 font-semibold wrap-anywhere">
          {question.followUp > 0 && <CornerDownRight aria-hidden className="size-3.5 shrink-0" />}
          {title}
        </span>
        <span
          className={cn(
            'text-caption flex items-center gap-1 wrap-anywhere',
            status === '复测已补上' ? 'text-status-retested' : 'text-muted-foreground',
          )}
        >
          {status === '复测已补上' && <CircleCheck aria-hidden className="size-3.5 shrink-0" />}
          {status}
        </span>
      </button>
    );
  }

  return (
    <nav aria-label="选择主问题或追问" className="min-w-0">
      <Card className="grid gap-2 p-2">
        <h2 className="text-meta px-2.5 pt-1 font-semibold">题目</h2>
        <ul className="divide-border-subtle divide-y">
          {questions
            .filter((q) => !q.followUp)
            .map((main) => (
              <li key={main.id} className="grid gap-0.5 py-1">
                {questions.filter((q) => q.main === main.main).map(row)}
              </li>
            ))}
        </ul>
      </Card>
    </nav>
  );
}
