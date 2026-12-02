import type { UploadApiResponse } from 'cloudinary';
import { cloudinary } from '../config/cloudinary';
import { env } from '../config/env';
import { logger } from '../config/logger';
import type { MediaType } from '../constants';
import { AppError } from '../utils/AppError';
import { sniffFile } from '../utils/fileSniff';

export interface UploadedMedia {
  url: string;
  publicId: string;
  type: MediaType;
  width?: number;
  height?: number;
  duration?: number;
}

type Preset = 'post' | 'message' | 'avatar' | 'cover';

/** Every user's uploads live under their own folder - that prefix is how ownership is proven. */
export const userFolder = (userId: string, preset: Preset): string =>
  `${env.CLOUDINARY_FOLDER}/users/${userId}/${preset}`;

export function isOwnedMedia(media: { url: string; publicId: string }, userId: string): boolean {
  return (
    media.publicId.startsWith(`${env.CLOUDINARY_FOLDER}/users/${userId}/`) &&
    media.url.startsWith(`https://res.cloudinary.com/${env.CLOUDINARY_CLOUD_NAME}/`)
  );
}

const TRANSFORMS: Partial<Record<Preset, object[]>> = {
  avatar: [{ width: 400, height: 400, crop: 'fill', gravity: 'face', quality: 'auto' }],
  cover: [{ width: 1500, height: 500, crop: 'fill', gravity: 'auto', quality: 'auto' }],
};

/**
 * Validates the real file type (magic bytes) and size, then uploads to Cloudinary.
 * `imagesOnly` is used for avatars and covers.
 */
export async function uploadFile(
  file: Express.Multer.File,
  userId: string,
  preset: Preset,
  imagesOnly = false,
): Promise<UploadedMedia> {
  if (!env.cloudinaryEnabled) {
    throw new AppError(503, 'Media uploads are not configured on this server', 'UPLOADS_DISABLED');
  }

  const sniffed = await sniffFile(file.path);
  if (!sniffed) {
    throw new AppError(415, 'That file does not look like a supported image or video', 'UNSUPPORTED_MEDIA');
  }
  if (imagesOnly && sniffed.kind !== 'image') {
    throw new AppError(415, 'Please choose an image', 'UNSUPPORTED_MEDIA');
  }

  const maxMb = sniffed.kind === 'image' ? env.MAX_IMAGE_SIZE_MB : env.MAX_VIDEO_SIZE_MB;
  if (file.size > maxMb * 1024 * 1024) {
    throw new AppError(413, `${sniffed.kind === 'image' ? 'Images' : 'Videos'} must be under ${maxMb}MB`, 'FILE_TOO_LARGE');
  }

  const options = {
    folder: userFolder(userId, preset),
    resource_type: sniffed.kind,
    overwrite: false,
    unique_filename: true,
    use_filename: false,
    ...(TRANSFORMS[preset] ? { transformation: TRANSFORMS[preset] } : {}),
  } as const;

  const result: UploadApiResponse =
    sniffed.kind === 'video' && file.size > 90 * 1024 * 1024
      ? await new Promise<UploadApiResponse>((resolve, reject) => {
          cloudinary.uploader.upload_large(file.path, { ...options, chunk_size: 6_000_000 }, (err, res) =>
            err || !res ? reject(err ?? new Error('Upload failed')) : resolve(res),
          );
        })
      : await cloudinary.uploader.upload(file.path, options);

  return {
    url: result.secure_url,
    publicId: result.public_id,
    type: sniffed.kind,
    ...(result.width ? { width: result.width } : {}),
    ...(result.height ? { height: result.height } : {}),
    ...(typeof result.duration === 'number' ? { duration: result.duration } : {}),
  };
}

/** Best-effort cleanup; orphaned assets are logged, never thrown. */
export async function deleteMedia(items: { publicId: string; type?: MediaType }[]): Promise<void> {
  if (!env.cloudinaryEnabled || items.length === 0) return;
  await Promise.all(
    items.map((item) =>
      cloudinary.uploader
        .destroy(item.publicId, { resource_type: item.type ?? 'image', invalidate: true })
        .catch((err: unknown) => logger.warn({ err, publicId: item.publicId }, 'Could not delete Cloudinary asset')),
    ),
  );
}
