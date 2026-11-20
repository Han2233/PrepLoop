import { Quote } from 'lucide-react';

export function AnswerQuote({ quote }: { quote: string }) {
  return (
    <figure className="bg-muted grid min-w-0 gap-1 rounded-lg px-3 py-2">
      <figcaption className="text-caption text-muted-foreground flex items-center gap-1.5">
        <Quote aria-hidden className="size-3.5" /> 回答原话
      </figcaption>
      <blockquote className="text-body wrap-anywhere whitespace-pre-wrap">{quote}</blockquote>
    </figure>
  );
}
