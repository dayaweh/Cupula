import type { z } from 'zod';
import { errorEnvelopeSchema } from '@cupula/contracts';
import type { Ok } from '@cupula/contracts';

export const OK: Ok = Object.freeze({ ok: true });

/** Resposta JSON de uma rota, no formato que o gerador do OpenAPI espera. */
export function jsonContent<T extends z.ZodType>(schema: T, description: string) {
  return { description, content: { 'application/json': { schema } } };
}

/** Corpo JSON obrigatório: sem `required`, a biblioteca pula a validação se faltar o tipo. */
export function jsonBody<T extends z.ZodType>(schema: T) {
  return { required: true, content: { 'application/json': { schema } } };
}

/** Corpo JSON que pode faltar (rotas cujo schema é um objeto vazio). */
export function optionalJsonBody<T extends z.ZodType>(schema: T) {
  return { required: false, content: { 'application/json': { schema } } };
}

/** Todo erro sai no mesmo envelope, qualquer que seja o status. */
export const errorResponse = jsonContent(
  errorEnvelopeSchema,
  'Erro, no envelope { error: { code, message, details? } }.',
);
