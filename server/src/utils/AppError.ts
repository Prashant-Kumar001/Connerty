/** An expected, client-facing error. Anything else that reaches the error handler is a 500. */
export class AppError extends Error {
  readonly isOperational = true;

  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code: string = 'ERROR',
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message = 'Bad request', code = 'BAD_REQUEST', details?: unknown) =>
  new AppError(400, message, code, details);
export const unauthorized = (message = 'Authentication required', code = 'UNAUTHORIZED') =>
  new AppError(401, message, code);
export const forbidden = (message = 'You do not have permission to do that', code = 'FORBIDDEN') =>
  new AppError(403, message, code);
export const notFound = (message = 'Not found', code = 'NOT_FOUND') => new AppError(404, message, code);
export const conflict = (message = 'Conflict', code = 'CONFLICT') => new AppError(409, message, code);
