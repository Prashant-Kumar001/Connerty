import type { ErrorRequestHandler, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import multer from 'multer';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { AppError } from '../utils/AppError';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, `Route not found: ${req.method} ${req.originalUrl.split('?')[0]}`, 'ROUTE_NOT_FOUND'));
};

/** Translates any thrown value into a safe, consistent AppError. */
function normalize(err: unknown): AppError {
  if (err instanceof AppError) return err;

  if (err instanceof ZodError) {
    return new AppError(
      400,
      'Validation failed',
      'VALIDATION_ERROR',
      err.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
    );
  }

  if (err instanceof mongoose.Error.ValidationError) {
    return new AppError(
      400,
      'Validation failed',
      'VALIDATION_ERROR',
      Object.values(err.errors).map((e) => ({ field: e.path, message: e.message })),
    );
  }

  if (err instanceof mongoose.Error.CastError) {
    return new AppError(400, `Invalid ${err.path}`, 'INVALID_ID');
  }

  if (err instanceof jwt.TokenExpiredError) return new AppError(401, 'Session expired', 'TOKEN_EXPIRED');
  if (err instanceof jwt.JsonWebTokenError) return new AppError(401, 'Invalid token', 'INVALID_TOKEN');

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') return new AppError(413, 'File is too large', 'FILE_TOO_LARGE');
    return new AppError(400, 'Invalid file upload', 'UPLOAD_ERROR');
  }

  const e = err as { code?: number; keyPattern?: Record<string, unknown>; type?: string; status?: number };

  // MongoDB duplicate key (race on a unique index). Never echo the duplicate value back.
  if (e?.code === 11000) {
    const field = Object.keys(e.keyPattern ?? {})[0] ?? 'value';
    return new AppError(409, `That ${field} is already in use`, 'DUPLICATE');
  }

  // body-parser errors
  if (e?.type === 'entity.too.large') return new AppError(413, 'Request body is too large', 'PAYLOAD_TOO_LARGE');
  if (e?.type === 'entity.parse.failed') return new AppError(400, 'Malformed JSON body', 'INVALID_JSON');

  return new AppError(500, 'Something went wrong on our side', 'INTERNAL_ERROR');
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const appError = normalize(err);

  // Expected operational errors (e.g. 503 "uploads not configured") are not bugs, so they log as warnings.
  if (appError.statusCode >= 500) {
    if (err instanceof AppError) req.log?.warn({ code: err.code }, err.message);
    else req.log?.error({ err }, 'Unhandled error');
  }

  if (res.headersSent) return;

  res.status(appError.statusCode).json({
    success: false,
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details ? { details: appError.details } : {}),
      requestId: req.id,
      // Stack traces never leave the server in production.
      ...(env.isDev && appError.statusCode >= 500 && err instanceof Error ? { stack: err.stack } : {}),
    },
  });
};
