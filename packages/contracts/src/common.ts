import { z } from 'zod';

/** Limites de tamanho compartilhados pelos schemas. */
export const LIMITS = Object.freeze({
  name: 120,
  title: 300,
  body: 20_000,
  searchQuery: 200,
  relation: 64,
  entityType: 64,
  cursor: 200,
  rrule: 500,
  link: 2_000,
  path: 1_024,
  /** Teto de toda página paginada por cursor e de toda lista com `limit`. */
  pageSize: 100,
  tagIdsPerEntity: 100,
  metaJsonBytes: 4_096,
  /**
   * Listas naturalmente pequenas, devolvidas inteiras e sem paginação: o serviço recusa
   * criar além do teto, então a lista nunca passa dele.
   */
  lifeAreas: 200,
  tags: 1_000,
  /** Páginas da fase 1 (seção 6.4): título, ícone, rótulo de versão e modelo. */
  pageTitle: 300,
  pageIcon: 64,
  versionLabel: 120,
  templateName: 120,
  templateDescription: 300,
  /** Banco de dados do bloco: chave e rótulo de campo e opções de seleção. */
  dbFieldKey: 40,
  dbFieldLabel: 120,
  dbSelectOptions: 50,
  /** Nós do grafo de vínculos (seção 2.15). */
  graphNodes: 500,
  graphEdges: 2_000,
});

/** Tamanho padrão de página quando o cliente não informa `limit`. */
export const DEFAULT_PAGE_SIZE = 50;

// UUID em minúsculas: é a forma que o banco gera e a única que o armazenamento aceita.
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const idSchema = z.string().regex(ID_PATTERN, 'Identificador inválido.');
export type Id = z.infer<typeof idSchema>;

/**
 * `blockId` de um nó do documento não é id de entidade: o editor gera UUID v4
 * (`crypto.randomUUID`) e o banco, v7 (`newId`). A única regra comum é o UUID canônico em
 * minúsculas, de qualquer versão (SEG-1-05). Usar `idSchema` aqui recusaria todo bloco criado
 * pelo editor.
 */
export const blockIdSchema = z.string().regex(ID_PATTERN, 'Identificador de bloco inválido.');
export type BlockId = z.infer<typeof blockIdSchema>;

export const idParamsSchema = z.strictObject({ id: idSchema });
export type IdParams = z.infer<typeof idParamsSchema>;

/** Instante em milissegundos UTC. O teto é o maior valor aceito por `Date`. */
export const timestampSchema = z.int().min(0).max(8_640_000_000_000_000);

function isRealDay(value: string): boolean {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** Dia sem hora, `AAAA-MM-DD`. */
export const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida: use AAAA-MM-DD.')
  .refine(isRealDay, 'Data inválida: esse dia não existe.');

/** Hora do dia, `HH:MM` (24 horas). */
export const timeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida: use HH:MM.');

export const entityTypeSchema = z
  .string()
  .max(LIMITS.entityType)
  .regex(/^[a-z][a-z0-9_]*$/, 'Tipo de entidade inválido.');

export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida: use #RRGGBB.');

/** Texto de uma linha, sem espaços nas pontas e sem caracteres de controle. */
export function singleLineText(max: number) {
  return z
    .string()
    .trim()
    .min(1, 'Campo obrigatório.')
    .max(max, `Use no máximo ${max} caracteres.`)
    .refine((value) => !/\p{Cc}/u.test(value), 'Caracteres de controle não são aceitos.');
}

/** Tamanho de página vindo da query string (texto) ou de chamada direta (número). */
export const pageLimitSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(LIMITS.pageSize)
  .default(DEFAULT_PAGE_SIZE);

/** Query de listas curtas que só aceitam um teto (`GET /backups`, `GET /system/jobs`). */
export const limitQuerySchema = z.strictObject({ limit: pageLimitSchema });
export type LimitQuery = z.infer<typeof limitQuerySchema>;

export const cursorSchema = z.string().min(1).max(LIMITS.cursor);

export const cursorQuerySchema = z.strictObject({
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type CursorQuery = z.infer<typeof cursorQuerySchema>;

/** Página de resultados: `nextCursor` nulo indica que acabou. */
export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: cursorSchema.nullable() });
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Lista fechada de códigos de erro da API. */
export const ERROR_CODES = [
  'validation_error',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'locked',
  'rate_limited',
  'sealed',
  'invalid_state',
  'payload_too_large',
  'integrity_error',
  'internal_error',
] as const;
export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

/** Status HTTP sugerido para cada código; o servidor é quem responde. */
export const ERROR_HTTP_STATUS: Readonly<Record<ErrorCode, number>> = Object.freeze({
  validation_error: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  locked: 423,
  rate_limited: 429,
  sealed: 409,
  invalid_state: 409,
  payload_too_large: 413,
  integrity_error: 500,
  internal_error: 500,
});

export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

export const okSchema = z.object({ ok: z.literal(true) });
export type Ok = z.infer<typeof okSchema>;
