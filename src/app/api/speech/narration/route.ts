import { narrationRequest } from '@/lib/narration';
import { parseByteRange } from '@/server/domain/byte-range';
import { AppError } from '@/server/errors';
import { privateHeaders, withApiErrors } from '@/server/next/api-errors';
import { getOwnerContext } from '@/server/next/auth';
import { narrate } from '@/server/services/narration';

export function GET(request: Request) {
  return withApiErrors(request, 'speech.narrate', async () => {
    const ctx = await getOwnerContext(request.headers);
    if (!ctx) throw new AppError('unauthenticated');
    if (request.headers.get('sec-fetch-site') === 'cross-site') throw new AppError('forbidden');
    const target = narrationRequest.safeParse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    if (!target.success) throw new AppError('validation');
    const wav = await narrate(ctx, target.data);
    const range = parseByteRange(request.headers.get('range'), wav.length);
    const headers = new Headers({
      ...privateHeaders,
      'Content-Type': 'audio/wav',
      'Accept-Ranges': 'bytes',
    });
    if (range === 'unsatisfiable') {
      headers.set('Content-Range', 'bytes */' + wav.length);
      return new Response(null, { status: 416, headers });
    }
    if (range === 'full') return new Response(new Uint8Array(wav), { headers });
    headers.set('Content-Range', `bytes ${range.start}-${range.end}/${wav.length}`);
    return new Response(new Uint8Array(wav.subarray(range.start, range.end + 1)), {
      status: 206,
      headers,
    });
  });
}
