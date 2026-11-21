import { execFile } from 'node:child_process';
import { createWriteStream, openAsBlob } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { promisify } from 'node:util';
import { audioFormat } from '../domain/audio-format';
import { getEnv } from '../env';
import { JobFailure } from '../jobs/types';

const demuxer = {
  mp3: 'mp3',
  m4a: 'mov',
  wav: 'wav',
  ogg: 'ogg',
  webm: 'matroska',
  flac: 'flac',
} as const;

// Prefer the original file when its PCM layout already matches the speech service.
async function isCanonicalWav(source: Blob) {
  const h = Buffer.from(await source.slice(0, 44).arrayBuffer());
  return (
    h.length === 44 &&
    h.toString('ascii', 0, 4) === 'RIFF' &&
    h.toString('ascii', 8, 16) === 'WAVEfmt ' &&
    h.readUInt32LE(16) === 16 &&
    h.readUInt16LE(20) === 1 &&
    h.readUInt16LE(22) === 1 &&
    h.readUInt32LE(24) === 16000 &&
    h.readUInt16LE(34) === 16 &&
    h.toString('ascii', 36, 40) === 'data' &&
    h.readUInt32LE(40) > 0 &&
    h.readUInt32LE(40) === source.size - 44
  );
}
export async function withNormalizedRecording<T>(
  input: ReadableStream<Uint8Array>,
  mime: string,
  signal: AbortSignal,
  onAudio: (wav: Blob) => Promise<T>,
) {
  const format = audioFormat(mime);
  if (!format) throw new JobFailure('invalid_recording', false);
  const directory = await mkdtemp(join(tmpdir(), 'preploop-asr-'));
  try {
    const source = join(directory, 'input.' + format.extension);
    await input.pipeTo(
      Writable.toWeb(createWriteStream(source, { mode: 0o600 })) as WritableStream<Uint8Array>,
      { signal },
    );
    const original = await openAsBlob(source, { type: 'audio/wav' });
    if (format.extension === 'wav' && (await isCanonicalWav(original)))
      return await onAudio(original);
    const out = join(directory, 'result.wav');
    const max = getEnv().MEDIA_MAX_UPLOAD_BYTES;
    try {
      await promisify(execFile)(
        getEnv().FFMPEG_PATH,
        [
          '-nostdin',
          '-v',
          'error',
          '-xerror',
          '-protocol_whitelist',
          'file',
          '-f',
          demuxer[format.extension],
          '-i',
          source,
          '-map',
          '0:a:0',
          '-map_metadata',
          '-1',
          '-ac',
          '1',
          '-ar',
          '16000',
          '-c:a',
          'pcm_s16le',
          '-fs',
          String(max + 1),
          out,
        ],
        { signal, timeout: 600000, windowsHide: true },
      );
    } catch (error) {
      signal.throwIfAborted();
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new JobFailure('ffmpeg_missing', false);
      throw new JobFailure('invalid_recording', false);
    }
    if ((await stat(out)).size > max) throw new JobFailure('normalized_too_large', false);
    return await onAudio(await openAsBlob(out, { type: 'audio/wav' }));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
