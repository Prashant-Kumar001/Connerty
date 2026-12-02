import { open } from 'node:fs/promises';
import type { MediaType } from '../constants';

export interface SniffedFile {
  kind: MediaType;
  mime: string;
}

const startsWith = (buf: Buffer, bytes: number[], offset = 0) => bytes.every((b, i) => buf[offset + i] === b);

/**
 * Identifies a file by its magic bytes. The browser-supplied mimetype and file
 * extension are user-controlled, so they are never trusted on their own.
 */
export async function sniffFile(path: string): Promise<SniffedFile | null> {
  const handle = await open(path, 'r');
  try {
    const buf = Buffer.alloc(16);
    await handle.read(buf, 0, 16, 0);

    if (startsWith(buf, [0xff, 0xd8, 0xff])) return { kind: 'image', mime: 'image/jpeg' };
    if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: 'image', mime: 'image/png' };
    if (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a') {
      return { kind: 'image', mime: 'image/gif' };
    }
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      return { kind: 'image', mime: 'image/webp' };
    }
    if (buf.toString('ascii', 4, 8) === 'ftyp') {
      const brand = buf.toString('ascii', 8, 12);
      return { kind: 'video', mime: brand === 'qt  ' ? 'video/quicktime' : 'video/mp4' };
    }
    if (startsWith(buf, [0x1a, 0x45, 0xdf, 0xa3])) return { kind: 'video', mime: 'video/webm' };
    return null;
  } finally {
    await handle.close();
  }
}
