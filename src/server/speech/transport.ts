import { z } from 'zod';
import type { Env } from '../env';

export const taskId = z.string().regex(/^[a-zA-Z0-9-]{1,128}$/);
export const httpsUrl = z.url({ protocol: /^https$/ });
export class SpeechSubmissionRejected extends Error {}

export function bailianBase(env: Env) {
  return env.DASHSCOPE_WORKSPACE_ID
    ? 'https://' + env.DASHSCOPE_WORKSPACE_ID + '.cn-beijing.maas.aliyuncs.com/api/v1'
    : 'https://dashscope.aliyuncs.com/api/v1';
}

export function speechHttp(provider: 'aliyun' | 'azure', key: string, request: typeof fetch) {
  const ali = provider === 'aliyun';
  const headers: Record<string, string> = ali
    ? { Authorization: 'Bearer ' + key }
    : { 'Ocp-Apim-Subscription-Key': key };
  async function send(url: string, options: RequestInit = {}, submitting = false) {
    const response = await request(url, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) {
      const body = z
        .object({ code: z.string().regex(/^[A-Za-z0-9_.-]{1,80}$/) })
        .safeParse(await response.json().catch(() => null));
      const message =
        provider + ' HTTP ' + response.status + (body.success ? ' ' + body.data.code : '');
      if (submitting && [400, 401, 403, 404, 413, 415, 422, 429].includes(response.status))
        throw new SpeechSubmissionRejected(message);
      throw new Error(message);
    }
    return response;
  }
  function post(
    url: string,
    data: unknown,
    extra: Record<string, string> = {},
    submitting = false,
  ) {
    return send(
      url,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json', ...extra },
        body: JSON.stringify(data),
      },
      submitting,
    );
  }
  function resultUrl(raw: string) {
    const url = new URL(raw);
    // Some DashScope result links use http on the official OSS host.
    if (ali && url.protocol === 'http:' && url.hostname.endsWith('.aliyuncs.com'))
      url.protocol = 'https:';
    return httpsUrl.parse(url.href);
  }
  return { send, post, resultUrl, headers };
}
