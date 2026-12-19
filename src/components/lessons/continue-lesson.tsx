import { BookOpen } from 'lucide-react';
import Link from 'next/link';
import { positionLabel, positionPath, type LessonPosition } from '@/lib/lesson-progress';
import { Button } from '../ui/button';

export type LessonResume = {
  projectId: string;
  lessonId: string;
  position: LessonPosition;
  completedAt?: Date | null;
};

/** Opens the lesson at the learner's saved step, with the step count beside it (O1-26). */
export function ContinueLesson({
  resume,
  primary = false,
  compact = false,
}: {
  resume: LessonResume;
  primary?: boolean;
  compact?: boolean;
}) {
  const { projectId, lessonId, position, completedAt } = resume;
  return (
    <Button asChild size={primary ? 'lg' : 'sm'} variant={primary ? 'primary' : 'soft'}>
      <Link href={positionPath(projectId, lessonId, position)}>
        <BookOpen aria-hidden />
        {completedAt ? '回看短课' : '继续短课'}
        {!compact && (
          <span className="font-normal tabular-nums">
            · {completedAt ? '已完成' : positionLabel(position)}
          </span>
        )}
      </Link>
    </Button>
  );
}
