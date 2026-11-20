import type { ByteRange } from '../domain/byte-range';
import { consumeUpload, storageKeySchema, type FileStorage, type PutOptions } from './file-storage';

export class MemoryFileStorage implements FileStorage {
  private readonly files = new Map<string, Buffer>();
  async put(key: string, body: ReadableStream<Uint8Array>, options: PutOptions) {
    storageKeySchema.parse(key);
    const chunks: Buffer[] = [];
    const result = await consumeUpload(body, options, (chunk) => {
      chunks.push(Buffer.from(chunk));
    });
    if (this.files.has(key)) throw new Error('Storage key already exists.');
    this.files.set(key, Buffer.concat(chunks, result.sizeBytes));
    return result;
  }

  async get(key: string, range?: ByteRange) {
    const file = this.files.get(storageKeySchema.parse(key));
    if (!file) return null;
    const bytes = range ? file.subarray(range.start, range.end + 1) : file;
    return new Blob([Uint8Array.from(bytes)]).stream();
  }

  async stat(key: string) {
    const file = this.files.get(storageKeySchema.parse(key));
    return file ? { sizeBytes: file.byteLength } : null;
  }

  async delete(key: string) {
    this.files.delete(storageKeySchema.parse(key));
  }
}
