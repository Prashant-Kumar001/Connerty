import type {} from 'pino-http'; // brings in the `req.id` / `req.log` typings
import type { UserDocument } from '../models/User';

declare global {
  namespace Express {
    interface Request {
      /** Set by `authenticate` / `optionalAuth`. */
      user?: UserDocument;
      /** Session row id embedded in the access token. */
      sessionId?: string;
      /** Device family of the current session (groups rotated refresh tokens). */
      sessionFamily?: string;
    }
  }
}

export {};
