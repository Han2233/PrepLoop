import { formatDate } from '@/lib/date-format';

export function ProjectDate({ date }: { date: Date }) {
  return (
    <time dateTime={date.toISOString()} className="tabular-nums">
      {formatDate(date)}
    </time>
  );
}
