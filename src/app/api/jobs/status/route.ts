import { NextResponse } from 'next/server';
import { AppError, publicError } from '@/server/errors';
import { privateHeaders } from '@/server/next/api-errors';
import { getOwnerContext } from '@/server/next/auth';
import { getOwnerJobSnapshot } from '@/server/services/job-watcher';

export async function GET(request: Request) {
  try {
    const ctx = await getOwnerContext(request.headers);
    if (!ctx) throw new AppError('unauthenticated');
    const snapshot = await getOwnerJobSnapshot(ctx);
    return NextResponse.json(snapshot, { headers: privateHeaders });
  } catch (error) {
    const { code, status, message } = publicError(error);
    if (status >= 500) {
      console.error(
        JSON.stringify({
          time: new Date().toISOString(),
          level: 'error',
          event: 'request.failed',
          operation: 'jobs.status',
          code,
        }),
      );
    }
    return NextResponse.json({ error: message, code }, { status, headers: privateHeaders });
  }
}
