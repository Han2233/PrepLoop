import { randomUUID } from 'node:crypto';
import { MessageSquareText } from 'lucide-react';
import { beginQuick } from '@/app/(workspace)/interviews/actions';
import { SubmitButton } from '../common/submit-button';

/** A one-off question. The owner and skill title are always resolved on the server. */
export function QuickPractice({
  projectId,
  skillId,
  label = '只练一题',
  primary = false,
}: {
  projectId: string;
  skillId?: string;
  label?: string;
  primary?: boolean;
}) {
  return (
    <form action={beginQuick.bind(null, projectId, randomUUID(), skillId)}>
      <SubmitButton
        size={primary ? 'lg' : 'sm'}
        variant={primary ? 'primary' : 'secondary'}
        pendingLabel="正在准备…"
      >
        <MessageSquareText aria-hidden />
        {label}
      </SubmitButton>
    </form>
  );
}
