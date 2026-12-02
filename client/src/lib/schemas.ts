import { z } from 'zod';
import { ApiError } from './api';
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';

/** Mirrors the server's password rules so people see problems before submitting. */
export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use 128 characters or fewer')
  .refine((v) => new TextEncoder().encode(v).length <= 72, 'That password is too long (72 bytes at most)')
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), 'Include an uppercase letter, a lowercase letter and a number');

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,20}$/, 'Use 3-20 letters, numbers or underscores');

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address'));

/**
 * Puts the server's field-level validation messages next to the right inputs.
 * Returns true when at least one field message was shown.
 */
export function applyServerErrors<T extends FieldValues>(err: unknown, setError: UseFormSetError<T>, fields: readonly Path<T>[]): boolean {
  if (!(err instanceof ApiError) || !err.details?.length) return false;
  let shown = false;
  for (const field of fields) {
    const message = err.fieldError(field);
    if (message) {
      setError(field, { type: 'server', message });
      shown = true;
    }
  }
  return shown;
}
