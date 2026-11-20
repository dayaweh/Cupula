import type { ErrorCode } from '@cupula/contracts';

export const AUTH_FAILED_MESSAGE = 'Não foi possível autenticar. Confira a senha e tente de novo.';

export abstract class DomainError extends Error {
  abstract readonly code: ErrorCode;
  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(message: string, details?: Readonly<Record<string, unknown>>) {
    super(message);
    this.name = new.target.name;
    this.details = details;
  }
}

export class NotFoundError extends DomainError {
  readonly code = 'not_found';
  constructor(message = 'Registro não encontrado.') {
    super(message);
  }
}

export class ValidationError extends DomainError {
  readonly code = 'validation_error';
}

export class ConflictError extends DomainError {
  readonly code = 'conflict';
}

export class ForbiddenError extends DomainError {
  readonly code = 'forbidden';
  constructor(message = 'Ação não permitida.') {
    super(message);
  }
}

export class LockedError extends DomainError {
  readonly code = 'locked';
  constructor(message = 'Sessão bloqueada. Digite a senha para continuar.') {
    super(message);
  }
}

export class UnauthorizedError extends DomainError {
  readonly code = 'unauthorized';
  constructor(message = 'Sessão inválida ou expirada.') {
    super(message);
  }
}

export class RateLimitedError extends DomainError {
  readonly code = 'rate_limited';
  readonly retryAfterMs: number;

  constructor(retryAfterMs: number) {
    super('Muitas tentativas. Aguarde antes de tentar de novo.', { retryAfterMs });
    this.retryAfterMs = retryAfterMs;
  }
}

export class SealedError extends DomainError {
  readonly code = 'sealed';
  constructor(message = 'O cofre está fechado. Faça login para abrir.') {
    super(message);
  }
}

export class InvalidStateError extends DomainError {
  readonly code = 'invalid_state';
}

export class PayloadTooLargeError extends DomainError {
  readonly code = 'payload_too_large';
}

export class IntegrityError extends DomainError {
  readonly code = 'integrity_error';
}

function readCode(error: unknown): string | undefined {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return undefined;
}

/** Violação de índice único do SQLite, direta ou embrulhada pelo Drizzle. */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth += 1) {
    const code = readCode(current);
    if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
      return true;
    }
    current = current.cause;
  }
  return false;
}

export function errorCodeOf(error: unknown): string | undefined {
  return readCode(error);
}

const MAX_SANITIZED_LENGTH = 200;

export function sanitizeError(error: unknown): string {
  if (error instanceof DomainError) {
    return `${error.code}: ${error.message}`.slice(0, MAX_SANITIZED_LENGTH);
  }
  if (error instanceof Error) {
    const name = /^[A-Za-z]{1,60}$/.test(error.name) ? error.name : 'Error';
    const code = readCode(error);
    const suffix = code !== undefined && /^[A-Z0-9_]{1,40}$/.test(code) ? ` (${code})` : '';
    return `Erro interno: ${name}${suffix}`;
  }
  return 'Erro interno.';
}
