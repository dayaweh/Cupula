import type { z } from 'zod';
import { errorEnvelopeSchema } from '@cupula/contracts';
import type { Ok } from '@cupula/contracts';

export const OK: Ok = Object.freeze({ ok: true });

export function jsonContent<T extends z.ZodType>(schema: T, description: string) {
  return { description, content: { 'application/json': { schema } } };
}

/** Corpo JSON obrigatório: sem `required`, a biblioteca pula a validação se faltar o tipo. */
export function jsonBody<T extends z.ZodType>(schema: T) {
  return { required: true, content: { 'application/json': { schema } } };
}

export const errorResponse = jsonContent(
  errorEnvelopeSchema,
  'Erro, no envelope { error: { code, message, details? } }.',
);
