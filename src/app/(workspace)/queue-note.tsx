import { queueWaitText } from '@/lib/job-status';
import { requireOwner } from '@/server/next/auth';
import { queueWait } from '@/server/services/job-lanes';

/** What one of the viewer's queued jobs is waiting for, shown under its progress line (O1-19). */
export async function QueueNote({ jobId }: { jobId?: string | null }) {
  if (!jobId) return null;
  const wait = await queueWait(await requireOwner(), jobId);
  return wait ? <p className="text-caption text-muted-foreground">{queueWaitText(wait)}</p> : null;
}
