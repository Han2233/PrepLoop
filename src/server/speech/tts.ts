import { z } from 'zod';
import { pcmWav } from '../../lib/answer-recording';
import { narrationRates, type VoiceOptions } from '../../lib/narration';
import { getEnv, type Env } from '../env';
import { bailianBase, speechHttp } from './transport';

export function finalizeWav(bytes: Buffer) {
  if (
    bytes.length <= 44 ||
    bytes.toString('ascii', 0, 4) !== 'RIFF' ||
    bytes.toString('ascii', 8, 12) !== 'WAVE'
  )
    throw new Error('合成结果缺少 WAV 音频');
  // Qwen returns this fixed-length PCM header even for a finished non-streaming download.
  if (
    bytes.readUInt32LE(4) === 0x7fffffbf &&
    bytes.toString('ascii', 12, 16) === 'fmt ' &&
    bytes.readUInt32LE(16) === 16 &&
    bytes.readUInt16LE(20) === 1 &&
    bytes.toString('ascii', 36, 40) === 'data' &&
    bytes.readUInt32LE(40) === 0x7fffff9b
  ) {
    const blockAlign = bytes.readUInt16LE(32);
    if (!blockAlign || (bytes.length - 44) % blockAlign) throw new Error('合成 WAV 音频帧不完整');
    bytes.writeUInt32LE(bytes.length - 8, 4);
    bytes.writeUInt32LE(bytes.length - 44, 40);
  }
  return bytes;
}

export async function synthesizeBailian(
  text: string,
  options: VoiceOptions,
  env: Env,
  request: typeof fetch = fetch,
) {
  if (!env.DASHSCOPE_API_KEY) throw new Error('需要北京区 DASHSCOPE_API_KEY');
  const { post, send, resultUrl } = speechHttp('aliyun', env.DASHSCOPE_API_KEY, request);
  const result = await post(bailianBase(env) + '/services/audio/tts/SpeechSynthesizer', {
    model: 'qwen-audio-3.1-tts-plus',
    input: {
      text,
      voice: options.voice,
      rate: narrationRates[options.speed],
      format: 'wav',
      sample_rate: 24000,
    },
  });
  const { output } = z
    .object({ output: z.object({ audio: z.object({ url: z.string() }) }) })
    .parse(await result.json());
  const audio = await send(resultUrl(output.audio.url));
  return finalizeWav(Buffer.from(await audio.arrayBuffer()));
}

export async function synthesizeNarration(text: string, options: VoiceOptions) {
  const env = getEnv();
  if (env.SPEECH_PROVIDER === 'aliyun') return synthesizeBailian(text, options, env);
  // Offline adapter emits a short cue for testing the playback controls.
  const samples = Float32Array.from({ length: 3200 }, (_, i) => 0.1 * Math.sin(i * 0.12));
  return Buffer.from(await pcmWav(samples, 16000).arrayBuffer());
}
