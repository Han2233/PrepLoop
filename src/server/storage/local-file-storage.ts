import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, realpath, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import type { ByteRange } from '../domain/byte-range';
import { consumeUpload, storageKeySchema, type FileStorage, type PutOptions } from './file-storage';

function missing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

function requirePrivateRoot(root: string) {
  const fromPublic = relative(resolve('public'), root);
  if (fromPublic !== '..' && !fromPublic.startsWith('..' + sep) && !isAbsolute(fromPublic)) {
    throw new Error('Choose a private storage directory outside public.');
  }
}

export class LocalFileStorage implements FileStorage {
  private readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
    requirePrivateRoot(this.root);
  }

  private async filePath(key: string, create = false) {
    const [owner, project, name] = storageKeySchema.parse(key).split('/') as [
      string,
      string,
      string,
    ];
    if (create) await mkdir(this.root, { recursive: true, mode: 0o700 });
    let directory = await realpath(this.root);
    requirePrivateRoot(directory);
    for (const component of [owner, project]) {
      directory = join(directory, component);
      if (create) await mkdir(directory, { recursive: true, mode: 0o700 });
      if (!(await lstat(directory)).isDirectory()) throw new Error('Invalid storage directory.');
    }
    return join(directory, name);
  }

  async put(key: string, body: ReadableStream<Uint8Array>, options: PutOptions) {
    const path = await this.filePath(key, true);
    const temporary = join(dirname(path), '.' + randomUUID() + '.part');
    const file = await open(temporary, 'wx', 0o600);
    try {
      const result = await consumeUpload(body, options, (chunk) => file.writeFile(chunk)).finally(
        () => file.close(),
      );
      // Both paths are on the same volume. Publish the complete file without replacing an existing key.
      await link(temporary, path);
      return result;
    } finally {
      await unlink(temporary);
    }
  }

  async get(key: string, range?: ByteRange) {
    try {
      const path = await this.filePath(key);
      if (!(await lstat(path)).isFile()) throw new Error('Expected a regular stored file.');
      const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        return Readable.toWeb(file.createReadStream(range), {
          strategy: { highWaterMark: 1 },
        }) as ReadableStream<Uint8Array>;
      } catch (error) {
        await file.close();
        throw error;
      }
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }

  async stat(key: string) {
    try {
      const file = await lstat(await this.filePath(key));
      if (!file.isFile()) throw new Error('Expected a regular stored file.');
      return { sizeBytes: file.size };
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }

  async delete(key: string) {
    try {
      await unlink(await this.filePath(key));
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }
}
