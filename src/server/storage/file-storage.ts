import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ByteRange } from '../domain/byte-range';

const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
export const storageKeySchema = z
  .string()
  .regex(new RegExp('^' + uuid + '/' + uuid + '/' + uuid + '\\.[a-z0-9]{1,8}$'));

export class UploadError extends Error {
  constructor(
    readonly code:
      'too_large' | 'empty' | 'invalid_length' | 'unsupported_type' | 'consent_required',
  ) {
    super(code);
  }
}

export interface PutOptions {
  maxBytes: number;
  expectedBytes?: number;
  inspectPrefix?: (bytes: Buffer) => void;
}

export interface StoredFile {
  sizeBytes: number;
  sha256: string;
}

export interface FileStorage {
  put(key: string, body: ReadableStream<Uint8Array>, options: PutOptions): Promise<StoredFile>;
  get(key: string, range?: ByteRange): Promise<ReadableStream<Uint8Array> | null>;
  stat(key: string): Promise<{ sizeBytes: number } | null>;
  delete(key: string): Promise<void>;
}

/** Count and hash actual bytes while retaining at most 4 KiB for format recognition. */
export async function consumeUpload(
  body: ReadableStream<Uint8Array>,
  options: PutOptions,
  write: (chunk: Uint8Array) => Promise<void> | void,
): Promise<StoredFile> {
  const { maxBytes, expectedBytes, inspectPrefix } = options;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
    throw new RangeError('Invalid file size limit.');
  if (expectedBytes !== undefined && expectedBytes > maxBytes) throw new UploadError('too_large');
  const reader = body.getReader();
  const hash = createHash('sha256');
  const prefix = Buffer.alloc(inspectPrefix ? Math.min(maxBytes, 4096) : 0);
  let filled = 0;
  let sizeBytes = 0;
  try {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      const chunk = next.value;
      sizeBytes += chunk.byteLength;
      if (sizeBytes > maxBytes) throw new UploadError('too_large');
      if (expectedBytes !== undefined && sizeBytes > expectedBytes)
        throw new UploadError('invalid_length');
      if (filled < prefix.length) {
        const part = chunk.subarray(0, prefix.length - filled);
        prefix.set(part, filled);
        filled += part.byteLength;
        if (filled === prefix.length) inspectPrefix?.(prefix);
      }
      hash.update(chunk);
      await write(chunk);
    }
    if (sizeBytes === 0) throw new UploadError('empty');
    if (expectedBytes !== undefined && sizeBytes !== expectedBytes)
      throw new UploadError('invalid_length');
    if (filled < prefix.length) inspectPrefix?.(prefix.subarray(0, filled));
    return { sizeBytes, sha256: hash.digest('hex') };
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}
