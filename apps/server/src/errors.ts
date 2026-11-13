import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';
import { ERROR_HTTP_STATUS } from '@cupula/contracts';
import type { ErrorCode, ErrorEnvelope } from '@cupula/contracts';
import { DomainError, RateLimitedError, sanitizeError } from '@cupula/domain';
import type { Logger } from '@cupula/domain';

/** Erro da própria camada HTTP, para status que o domínio não conhece (ex.: 415). */
export class HttpError extends Error {
  readonly status: number;
  readonly code: ErrorCode;

  constructor(status: number, code: ErrorCode, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

/** Uma só mensagem para toda recusa de Host, Origin e CSRF: não ensina o que faltou. */
export function refused(): HttpError {
  return new HttpError(403, 'forbidden', 'Requisição recusada.');
}

export function unsupportedMediaType(expected: string): HttpError {
  return new HttpError(415, 'validation_error', `Envie o corpo como ${expected}.`);
}

/** Falha de validação de params, query ou corpo contra o schema da rota. */
export class RequestValidationError extends Error {
  readonly target: string;
  readonly issues: readonly z.core.$ZodIssue[];

  constructor(target: string, issues: readonly z.core.$ZodIssue[]) {
    super('Dados inválidos.');
    this.name = 'RequestValidationError';
    this.target = target;
    this.issues = issues;
  }
}

const MAX_REPORTED_FIELDS = 20;
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
// As mensagens padrão do Zod são em inglês e algumas repetem o que foi enviado (nomes de
// chave, por exemplo). Só passam adiante as mensagens escritas nos contratos.
const ZOD_DEFAULT_MESSAGE = /^(Invalid|Too big|Too small|Unrecognized|Expected|Required)/;

const GENERIC_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  invalid_type: 'Campo obrigatório ou de tipo inválido.',
  too_big: 'Valor acima do limite.',
  too_small: 'Valor abaixo do mínimo.',
  invalid_format: 'Formato inválido.',
  not_multiple_of: 'Valor inválido.',
  unrecognized_keys: 'Há campos que esta rota não aceita.',
  invalid_union: 'Valor inválido.',
  invalid_key: 'Chave inválida.',
  invalid_element: 'Item inválido.',
  invalid_value: 'Valor fora da lista aceita.',
  custom: 'Valor inválido.',
});

function fieldPath(issuePath: readonly PropertyKey[]): string {
  return issuePath
    .map((part) => {
      if (typeof part === 'number') {
        return String(part);
      }
      // Chave livre (de um registro, por exemplo) veio do cliente: não é repetida.
      return typeof part === 'string' && SAFE_KEY.test(part) ? part : '?';
    })
    .join('.');
}

function fieldMessage(issue: z.core.$ZodIssue): string {
  if (!ZOD_DEFAULT_MESSAGE.test(issue.message)) {
    return issue.message;
  }
  return GENERIC_MESSAGES[issue.code] ?? 'Valor inválido.';
}

/** Detalhes dos campos com problema. Nunca inclui o valor enviado. */
function validationDetails(error: RequestValidationError): Record<string, unknown> {
  return {
    target: error.target,
    fields: error.issues.slice(0, MAX_REPORTED_FIELDS).map((issue) => ({
      path: fieldPath(issue.path),
      message: fieldMessage(issue),
    })),
  };
}

function envelope(
  status: number,
  code: ErrorCode,
  message: string,
  details?: Readonly<Record<string, unknown>>,
  headers?: Record<string, string>,
): Response {
  const body: ErrorEnvelope = {
    error: { code, message, ...(details === undefined ? {} : { details }) },
  };
  return Response.json(body, { status, ...(headers === undefined ? {} : { headers }) });
}

export function notFoundResponse(): Response {
  return envelope(404, 'not_found', 'Rota não encontrada.');
}

const INTERNAL_MESSAGE = 'Erro interno. Tente de novo.';

/**
 * Tratador único de erros. O que não for erro conhecido vira `500` genérico; o motivo vai
 * só para o log, já saneado (nome e código do erro, nunca a mensagem nem a pilha).
 */
export function createErrorHandler(logger: Logger) {
  return (error: unknown, c: Context): Response => {
    if (error instanceof RequestValidationError) {
      return envelope(400, 'validation_error', error.message, validationDetails(error));
    }
    if (error instanceof RateLimitedError) {
      const seconds = Math.max(1, Math.ceil(error.retryAfterMs / 1000));
      return envelope(429, error.code, error.message, error.details, {
        'Retry-After': String(seconds),
      });
    }
    if (error instanceof DomainError) {
      const status = ERROR_HTTP_STATUS[error.code];
      if (status >= 500) {
        logger.error('Erro de domínio.', {
          error: sanitizeError(error),
          requestId: requestIdOf(c),
        });
      }
      return envelope(status, error.code, error.message, error.details);
    }
    if (error instanceof HttpError) {
      return envelope(error.status, error.code, error.message);
    }
    if (error instanceof HTTPException) {
      // O Hono lança isto para corpo JSON malformado e tipo de mídia não aceito.
      if (error.status === 400) {
        return envelope(400, 'validation_error', 'O corpo da requisição não é um JSON válido.');
      }
      if (error.status === 415) {
        return envelope(415, 'validation_error', 'Tipo de conteúdo não aceito.');
      }
      if (error.status === 413) {
        return envelope(413, 'payload_too_large', 'O corpo da requisição passa do limite.');
      }
    }
    logger.error('Erro interno.', { error: sanitizeError(error), requestId: requestIdOf(c) });
    return envelope(500, 'internal_error', INTERNAL_MESSAGE);
  };
}

function requestIdOf(c: Context): string {
  const value: unknown = c.get('requestId');
  return typeof value === 'string' ? value : '-';
}
