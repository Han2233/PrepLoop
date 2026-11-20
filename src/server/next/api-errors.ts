import { publicError } from '../errors';
import { logEvent, type RequestOperation } from '../logger';

export const privateHeaders = {
  'Cache-Control': 'private, no-store, no-transform',
  'X-Content-Type-Options': 'nosniff',
};

export async function withApiErrors(
  request: Request,
  operation: RequestOperation,
  run: () => Promise<Response>,
) {
  try {
    return await run();
  } catch (error) {
    const { code, status, message } = publicError(error);
    if (status >= 500) logEvent({ event: 'request.failed', operation, code });
    const init = { status, headers: privateHeaders };
    return request.method === 'HEAD'
      ? new Response(null, init)
      : Response.json({ error: message, code }, init);
  }
}
