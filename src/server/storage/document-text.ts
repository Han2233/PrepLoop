import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { buffer as readBuffer } from 'node:stream/consumers';
import { SaxesParser } from 'saxes';
import { fromBufferPromise, type Entry, type ZipFile } from 'yauzl';
import { documentMime, maxDocumentChars } from '../../lib/project-documents';
import { AppError } from '../errors';

async function pdfText(bytes: Buffer) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const root = dirname(
    createRequire(join(process.cwd(), 'package.json')).resolve('pdfjs-dist/package.json'),
  );
  const task = getDocument({
    data: Uint8Array.from(bytes),
    // PDF.js requires a trailing forward slash, including for local paths on Windows.
    cMapUrl: join(root, 'cmaps') + '/',
    cMapPacked: true,
    standardFontDataUrl: join(root, 'standard_fonts') + '/',
    useSystemFonts: false,
    useWorkerFetch: false,
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 150) throw new AppError('document_limit');
    const pages: string[] = [];
    let size = 0;
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      const parts: string[] = [];
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const str = item.str + (item.hasEOL ? '\n' : '');
        size += str.length;
        if (size > maxDocumentChars) throw new AppError('document_limit');
        parts.push(str);
      }
      pages.push(parts.join('').trim());
      page.cleanup();
    }
    return pages.join('\n\n');
  } finally {
    await task.destroy();
  }
}

function xmlParser() {
  const parser = new SaxesParser({ xmlns: true });
  parser.on('doctype', () => {
    throw new AppError('document_unreadable');
  });
  return parser;
}

async function xmlPart(zip: ZipFile, entry: Entry | undefined, limit: number) {
  if (!entry) throw new AppError('document_format');
  if (entry.uncompressedSize > limit) throw new AppError('document_limit');
  // yauzl also verifies the actual inflated size while reading the selected entry.
  const bytes = await readBuffer(await zip.openReadStreamPromise(entry));
  const encoding = bytes[0] === 0xff ? 'utf-16le' : bytes[0] === 0xfe ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding, { fatal: true }).decode(bytes);
}

async function docxText(bytes: Buffer) {
  const zip = await fromBufferPromise(bytes);
  try {
    if (zip.entryCount > 4096) throw new AppError('document_limit');
    const parts = new Map<string, Entry>();
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName.endsWith('.xml')) parts.set(entry.fileName, entry);
    }
    let mainPart: string | undefined;
    const manifest = xmlParser();
    manifest.on('opentag', (t) => {
      if (
        t.local === 'Override' &&
        t.attributes.ContentType?.value ===
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'
      ) {
        mainPart = t.attributes.PartName?.value.replace(/^\//, '');
      }
    });
    manifest.write(await xmlPart(zip, parts.get('[Content_Types].xml'), 512 * 1024)).close();
    if (!mainPart) throw new AppError('document_format');
    const wordNamespaces = new Set([
      'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
      'http://purl.oclc.org/ooxml/wordprocessingml/main',
    ]);
    const parser = xmlParser();
    const text: string[] = [];
    let body = false;
    let run = false;
    parser.on('opentag', (tag) => {
      if (!wordNamespaces.has(tag.uri)) return;
      if (tag.local === 'body') body = true;
      if (!body) return;
      if (tag.local === 't') run = true;
      if (tag.local === 'tab') text.push('\t');
      if (tag.local === 'br' || tag.local === 'cr') text.push('\n');
    });
    parser.on('text', (value) => {
      if (run) text.push(value);
    });
    parser.on('closetag', (tag) => {
      if (!wordNamespaces.has(tag.uri)) return;
      if (tag.local === 't') run = false;
      if (tag.local === 'p' && body) text.push('\n');
      if (tag.local === 'body') body = false;
    });
    parser.write(await xmlPart(zip, parts.get(mainPart), 4 * 1024 * 1024)).close();
    return text.join('');
  } finally {
    zip.close();
  }
}

export async function extractDocument(file: File) {
  const fileName = file.name.split(/[\\/]/).pop()?.trim();
  const extension = fileName?.split('.').pop()?.toLowerCase();
  if (
    !fileName ||
    fileName.length > 255 ||
    fileName.includes('\0') ||
    (extension !== 'pdf' && extension !== 'docx')
  )
    throw new AppError('document_format');
  const bytes = Buffer.from(await file.arrayBuffer());
  const mime = documentMime[extension];
  const isPdf = extension === 'pdf';
  const headerMatches = isPdf
    ? bytes.subarray(0, 1024).includes('%PDF-')
    : bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]));
  if (!headerMatches) throw new AppError('document_format');
  try {
    const text = (await (isPdf ? pdfText(bytes) : docxText(bytes))).trim();
    if (!text || !text.replace(/[\s\u200b\ufeff]/gu, '')) throw new AppError('document_no_text');
    if (text.includes('\0')) throw new AppError('document_unreadable');
    if (text.length > maxDocumentChars) throw new AppError('document_limit');
    return { fileName, extension, mime, text };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('document_unreadable');
  }
}
