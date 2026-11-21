import { expect, it, vi } from 'vitest';
import {
  defaultNarration,
  narrationRequest,
  narrationVoice,
  previewText,
} from '../../lib/narration';
import { pcmWav } from '../../lib/answer-recording';
import { createNarrator } from '../services/narration';
import type { ServiceContext } from '../services/context';
import { parseEnv } from '../env';
import { synthesizeBailian } from './tts';

it.each(narrationVoice.options)(
  'requests voice %s at the selected rate with the default pitch',
  async (voice) => {
    const wav = pcmWav(new Float32Array(8), 24000);
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ output: { audio: { url: 'https://files.example/demo' } } }),
      )
      .mockResolvedValueOnce(new Response(wav));
    const bytes = await synthesizeBailian(
      previewText,
      { voice, speed: 'slow' },
      parseEnv({ DASHSCOPE_API_KEY: 'test-only' }),
      request,
    );
    expect(bytes.subarray(8, 12).toString()).toBe('WAVE');
    expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body)).input).toEqual({
      text: previewText,
      voice,
      rate: 0.85,
      format: 'wav',
      sample_rate: 24000,
    });
    expect(request.mock.calls[1]![1]?.headers).toBeUndefined();
  },
);

it('limits previews to fixed inputs and allows retry after a provider failure', async () => {
  const spec = { kind: 'preview', voice: defaultNarration.voice, speed: 'fast' } as const;
  expect(narrationRequest.safeParse({ ...spec, text: 'arbitrary input' }).success).toBe(false);
  expect(narrationRequest.safeParse({ ...spec, speed: '3' }).success).toBe(false);
  expect(narrationRequest.safeParse({ ...spec, pitch: 2 }).success).toBe(false);
  const synth = vi
    .fn()
    .mockRejectedValueOnce(new Error('provider'))
    .mockResolvedValue(Buffer.from('wav'));
  const narrate = createNarrator(synth);
  const ctx = {} as ServiceContext;
  await expect(narrate(ctx, spec)).rejects.toMatchObject({ code: 'provider_error' });
  await Promise.all([narrate(ctx, spec), narrate(ctx, spec)]);
  await narrate(ctx, spec);
  expect(synth).toHaveBeenCalledTimes(2);
  expect(synth).toHaveBeenLastCalledWith(previewText, spec);
});
