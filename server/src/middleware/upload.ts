import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import multer from 'multer';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { LIMITS } from '../constants';
import { AppError } from '../utils/AppError';

const UPLOAD_DIR = path.join(os.tmpdir(), 'connectly-uploads');
mkdirSync(UPLOAD_DIR, { recursive: true, mode: 0o700 });

const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

/**
 * Files stream to disk (not memory) so a few 100MB videos can't exhaust RAM.
 * Names are random UUIDs: the client-supplied filename is never used on disk.
 */
export const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, _file, cb) => cb(null, randomUUID()),
  }),
  limits: {
    fileSize: env.MAX_VIDEO_SIZE_MB * 1024 * 1024,
    files: LIMITS.MAX_MEDIA_PER_POST,
    fields: 10,
    parts: 30,
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME.has(file.mimetype)) return cb(null, true);
    cb(new AppError(415, 'Only JPEG, PNG, WebP, GIF, MP4, WebM and MOV files are allowed', 'UNSUPPORTED_MEDIA'));
  },
});

/** Temp files are always removed once Cloudinary has them (or the request failed). */
export async function removeTempFiles(files: Express.Multer.File[] | undefined): Promise<void> {
  if (!files?.length) return;
  await Promise.all(
    files.map((file) =>
      unlink(file.path).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') logger.warn({ err, file: file.filename }, 'Could not remove temp upload');
      }),
    ),
  );
}
