import { CircleDashed, CircleMinus, CornerDownRight } from 'lucide-react';
import { questionGroups, questionName, type ReportQuestion } from '@/lib/review-detail';
import { cn } from '@/lib/utils';
import { groupStyles } from './feedback-groups';

/** What a question's button says under its name: its feedback groups, or why it has none. */
export function questionStatusText(question: ReportQuestion) {
  if (!question.answered) return '未作答';
  const groups = questionGroups(question);
  return groups.length
    ? groups.map(({ group, count }) => groupStyles[group].label + ' ' + count).join('、')
    : '无保留反馈';
}

/**
 * Question picker of the review page (O1-29): one group per main question titled with its
 * focus, holding the main question and its follow-ups, each marked with its feedback groups.
 */
export function QuestionNav({
  questions,
  current,
  onSelect,
}: {
  questions: ReportQuestion[];
  current: string;
  onSelect: (questionId: string) => void;
}) {
  return (
    <nav aria-label="选择主问题或追问" className="flex min-w-0 flex-wrap gap-3">
      {questions
        .filter((q) => !q.followUp)
        .map((main) => (
          <div
            key={main.id}
            className="rounded-item border-card-border bg-card shadow-card grid max-w-full min-w-0 gap-2 border p-2.5 max-sm:w-full"
          >
            <p className="text-caption text-muted-foreground px-1.5 font-semibold wrap-anywhere">
              主问题 {main.main}
              {main.focus ? ' · ' + main.focus : ''}
            </p>
            <div className="flex flex-wrap gap-1">
              {questions
                .filter((q) => q.main === main.main)
                .map((q) => {
                  const selected = q.id === current;
                  const groups = questionGroups(q);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      aria-pressed={selected}
                      aria-label={questionName(q) + '，' + questionStatusText(q)}
                      onClick={() => onSelect(q.id)}
                      className={cn(
                        'rounded-item grid min-w-[84px] justify-items-start gap-0.5 px-3 py-1.5 text-left',
                        selected ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
                      )}
                    >
                      <span className="text-meta inline-flex items-center gap-1 font-bold">
                        {q.followUp > 0 && (
                          <CornerDownRight
                            aria-hidden
                            className={cn('size-3.5', !selected && 'text-subtle-foreground')}
                          />
                        )}
                        {q.followUp ? '追问 ' + q.followUp : '主问题 ' + q.main}
                      </span>
                      <span aria-hidden className="flex flex-wrap gap-x-2 gap-y-0.5">
                        {!q.answered ? (
                          <Mark
                            selected={selected}
                            ink="text-subtle-foreground"
                            icon={CircleDashed}
                          >
                            未作答
                          </Mark>
                        ) : groups.length ? (
                          groups.map(({ group }) => (
                            <Mark
                              key={group}
                              selected={selected}
                              ink={groupStyles[group].ink}
                              icon={groupStyles[group].icon}
                            >
                              {groupStyles[group].label}
                            </Mark>
                          ))
                        ) : (
                          <Mark selected={selected} ink="text-subtle-foreground" icon={CircleMinus}>
                            无保留反馈
                          </Mark>
                        )}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
    </nav>
  );
}

function Mark({
  selected,
  ink,
  icon: Icon,
  children,
}: {
  selected: boolean;
  ink: string;
  icon: typeof CircleDashed;
  children: string;
}) {
  return (
    <span
      className={cn(
        'text-caption inline-flex items-center gap-1 font-semibold',
        selected ? 'text-primary-foreground' : ink,
      )}
    >
      <Icon className="size-3.5" />
      {children}
    </span>
  );
}
