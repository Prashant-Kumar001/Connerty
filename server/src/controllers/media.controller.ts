import { LIMITS } from '../constants';
import { removeTempFiles } from '../middleware/upload';
import { uploadFile, deleteMedia, type UploadedMedia } from '../services/upload.service';
import { badRequest } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { ok } from '../utils/response';

/**
 * POST /api/media?purpose=post|message - uploads up to 10 files and returns the
 * media descriptors the client then attaches to a post or message. Files are
 * validated by their real content (magic bytes), not by the extension.
 */
export const uploadMedia = asyncHandler(async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!files.length) throw badRequest('Choose at least one file', 'NO_FILE');

  const purpose = req.query['purpose'] === 'message' ? 'message' : 'post';
  const limit = purpose === 'message' ? LIMITS.MAX_ATTACHMENTS_PER_MESSAGE : LIMITS.MAX_MEDIA_PER_POST;
  const uploaded: UploadedMedia[] = [];

  try {
    if (files.length > limit) throw badRequest(`You can upload at most ${limit} files at once`, 'TOO_MANY_FILES');

    for (const file of files) uploaded.push(await uploadFile(file, req.user!.id as string, purpose));

    if (uploaded.some((m) => m.type === 'video') && uploaded.length > 1) {
      throw badRequest('Upload either up to 10 images or a single video', 'MIXED_MEDIA');
    }
    ok(res, { media: uploaded });
  } catch (err) {
    await deleteMedia(uploaded); // don't leave half a batch behind
    throw err;
  } finally {
    await removeTempFiles(files);
  }
});
