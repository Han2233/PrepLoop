import { ChevronDown } from 'lucide-react';
import type { PracticeItem } from '@/lib/lesson';

export function PracticePreview({ question }: { question: PracticeItem }) {
  return (
    <div className="bg-muted rounded-item grid gap-2 p-4">
      <p className="text-body font-medium whitespace-pre-line">{question.prompt}</p>
      {question.kind === 'single_choice' && (
        <ol type="A" className="text-meta grid list-[upper-alpha] gap-1 pl-6">
          {question.options.map((option) => (
            <li key={option}>{option}</li>
          ))}
        </ol>
      )}
      <details className="group text-meta">
        <summary className="text-primary-soft-foreground flex w-fit cursor-pointer list-none items-center gap-1.5 py-1 font-medium">
          查看参考答案与解析
          <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
        </summary>
        <p className="mt-2 whitespace-pre-line">{question.answer}</p>
        <p className="text-muted-foreground mt-2 whitespace-pre-line">{question.explanation}</p>
      </details>
    </div>
  );
}
