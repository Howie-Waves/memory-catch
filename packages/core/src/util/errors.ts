import type { ErrorCode } from '@memory-catch/contract';

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  not_found: 404,
  forbidden: 403,
  conflict: 409,
  payload_too_large: 413,
  unsupported_media_type: 415,
  llm_not_configured: 409,
  llm_error: 502,
  conversation_too_long: 409,
  extension_not_paired: 403,
  internal: 500,
};

/** An error that maps to an API error body. Messages are user-facing (Chinese). */
export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = STATUS[code];
  }
}

export const notFound = (what: string) => new AppError('not_found', `${what}不存在`);
export const conflict = (message: string) => new AppError('conflict', message);
export const badRequest = (message: string, details?: unknown) => new AppError('bad_request', message, details);

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
