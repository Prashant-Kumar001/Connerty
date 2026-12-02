import { api } from './api';
import type { MediaItem } from './types';

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'] as const;
export const MAX_IMAGE_MB = 10;
export const MAX_VIDEO_MB = 100;
export const ACCEPT_MEDIA = [...IMAGE_TYPES, ...VIDEO_TYPES].join(',');
export const ACCEPT_IMAGES = IMAGE_TYPES.join(',');

export const isVideo = (file: File) => (VIDEO_TYPES as readonly string[]).includes(file.type);
export const isImage = (file: File) => (IMAGE_TYPES as readonly string[]).includes(file.type);

/** A friendly reason a file can't be uploaded, or null if it's fine. The server re-checks everything. */
export function validateMediaFile(file: File, opts: { imagesOnly?: boolean } = {}): string | null {
  if (!isImage(file) && !(isVideo(file) && !opts.imagesOnly)) {
    return opts.imagesOnly ? `${file.name} isn't a supported image. Use JPEG, PNG, WebP or GIF.` : `${file.name} isn't supported. Use JPEG, PNG, WebP, GIF, MP4, WebM or MOV.`;
  }
  const limit = isVideo(file) ? MAX_VIDEO_MB : MAX_IMAGE_MB;
  if (file.size > limit * 1024 * 1024) return `${file.name} is too large. ${isVideo(file) ? 'Videos' : 'Images'} can be up to ${limit} MB.`;
  return null;
}

/** Uploads files to POST /media and returns the descriptors to attach to a post or message. */
export async function uploadMedia(files: File[], purpose: 'post' | 'message', onProgress?: (percent: number) => void): Promise<MediaItem[]> {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  const { data } = await api.post<{ media: MediaItem[] }>(`/media?purpose=${purpose}`, form, {
    timeout: 5 * 60_000,
    ...(onProgress ? { onUploadProgress: (e) => e.total && onProgress(Math.round((e.loaded / e.total) * 100)) } : {}),
  });
  return data.media;
}

/** Uploads one image (avatar or cover) to an endpoint that expects the multipart field `file`. */
export async function uploadImageTo<T>(url: string, file: File, onProgress?: (percent: number) => void): Promise<T> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post<T>(url, form, {
    timeout: 2 * 60_000,
    ...(onProgress ? { onUploadProgress: (e) => e.total && onProgress(Math.round((e.loaded / e.total) * 100)) } : {}),
  });
  return data;
}
