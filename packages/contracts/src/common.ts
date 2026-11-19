import { z } from 'zod';

/**
 * Limites de tamanho compartilhados pelos schemas. Os valores da fase 2 são os da
 * seção 6.4 do contrato; os da fase 0/1 continuam iguais.
 */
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

  // Fase 2 — calendário, tarefas e rotinas (seção 6.4).
  /** Nome de calendário local. */
  calendarName: 60,
  /** Calendários por usuário; lista curta, sem paginação. */
  calendars: 20,
  /** Paletas do design system (2.3): a lista fechada de `CALENDAR_PALETTES`. */
  calendarPalettes: 8,
  eventTitle: 300,
  eventDescription: 10_000,
  eventLocation: 300,
  /** Link do evento: `http`/`https`, seção 6.3. */
  eventLink: 2_048,
  /** Exceções por série (2.1). */
  eventExceptions: 500,
  /** Offsets de lembrete por evento (2.11). */
  eventReminders: 3,
  /** Deslocamento máximo de lembrete e de tempo de deslocamento, em minutos. */
  eventReminderMinutes: 10_080,
  eventTravelMinutes: 1_440,
  /** Duração máxima de um evento (6.4). */
  eventDurationDays: 365,
  /** `COUNT` máximo de uma regra de repetição (6.1). */
  rruleCount: 500,
  /** Ocorrências por série em uma consulta e iterações do expansor (6.4). */
  occurrencesPerSeries: 400,
  recurrenceIterations: 1_000,
  /** Janela máxima do feed em dias (2.1 e 6.4). */
  agendaWindowDays: 62,
  /** Itens por consulta do feed e por provedor (6.4). */
  agendaItems: 1_000,
  agendaItemsPerSource: 400,
  /** Fontes do feed (`AGENDA_SOURCE_IDS`) e ícones (`AGENDA_ICONS`). */
  agendaSources: 7,
  agendaIcons: 6,
  taskTitle: 300,
  taskNotes: 10_000,
  /** Tarefas vivas por usuário (`assertBelowLimit`, 4.4). */
  tasks: 50_000,
  /** Subtarefas por tarefa, profundidade 2 (4.4). */
  subtasksPerTask: 50,
  /** Estimativa de tempo de uma tarefa, em minutos. */
  taskEstimateMinutesMin: 1,
  taskEstimateMinutesMax: 10_080,
  routineTitle: 120,
  routineStepTitle: 200,
  /** Rotinas por usuário e passos por rotina (4.5). */
  routines: 50,
  routineSteps: 30,
  /** Duração de rotina e de passo, em minutos (5–720). */
  routineDurationMinutesMin: 5,
  routineDurationMinutesMax: 720,
  /** Deslocamento de lembrete de rotina e de tarefa, em minutos. */
  routineReminderMinutes: 1_440,
  /** Lembretes de item pendentes por usuário, teto do job do horizonte (2.11). */
  pendingItemReminders: 2_000,
  /** Histórico de marcações e conclusões guardado pelo job de poda, em anos. */
  historyYears: 2,
  /** Corpo JSON aceito pelo middleware (fase 0). */
  jsonBodyBytes: 1_048_576,

  // Fase 4 — metas, hábitos e Roda da Vida (contrato da fase 4, seção 6.3).
  /** Título de hábito, de meta e de marco. */
  habitTitle: 120,
  goalTitle: 120,
  goalMilestoneTitle: 120,
  /** Unidade de medida do hábito e da meta numérica. */
  unit: 24,
  /** Um emoji (um grafema) ou um nome de ícone do design system. */
  iconName: 16,
  /** Descrição curta da meta. */
  goalDescription: 2_000,
  /** Nota de check-in de meta e de avaliação da Roda da Vida. */
  note: 500,
  /** Hábitos ativos e total (arquivados incluídos). */
  activeHabits: 100,
  habits: 300,
  /** Metas por usuário; lista curta, sem paginação. */
  goals: 200,
  /** Marcos por meta e check-ins por meta. */
  goalMilestones: 50,
  goalCheckins: 2_000,
  /** Valor do dia, incremento e meta de um hábito. */
  habitValue: 1_000_000,
  /** Valor de meta (`start_value`, `target_value`, check-in), em módulo (3.1). */
  goalValue: 1_000_000_000,
  /** Janela máxima de estatística de hábito, em dias: três anos (6.3). */
  habitStatsWindowDays: 1_095,
  /** Meses por leitura da Roda da Vida (6.3). */
  lifeWheelMonths: 24,

  // Fase 5 — finanças (contrato da fase 5, seção 6.4).
  /** Contas por usuário; inclui as arquivadas (2.2). */
  financeAccounts: 50,
  /** Categorias por usuário, mães e filhas somadas (2.3). */
  financeCategories: 200,
  /** Recorrências por usuário; lista curta, sem paginação (2.5). */
  financeRecurrences: 300,
  /** Lançamentos vivos por usuário (6.4). */
  financeTransactions: 200_000,
  /** Parcelas por compra (2.4). */
  financeInstallments: 48,
  /** Linhas por importação de extrato (2.9 e 6.4). */
  financeImportRows: 10_000,
  /** Anexos por lançamento (6.4). */
  financeAttachmentsPerTransaction: 5,
  /** Meses por leitura de painel financeiro (6.4). */
  financeReportMonths: 60,
  /** Dias do fluxo de caixa futuro; o padrão é 90 (2.8 e 6.4). */
  financeCashFlowDays: 365,
  /** Faturas por consulta da lista do cartão (2.4). */
  financeStatements: 24,
  /** Descrição de lançamento ou de recorrência (2.3). */
  financeDescription: 200,
  /** Nome de conta (3.1). */
  financeAccountName: 80,
  /** Nome de categoria (3.1). */
  financeCategoryName: 60,
  /** Nota do lançamento (2.3); maior que a nota de meta e de check-in. */
  financeNote: 1_000,

  // Fase 6 — projetos e cúpulas (contrato da fase 6, seção 5.7).
  /** Nome da cúpula, do projeto, da descrição curta e do status. */
  cupolaName: 80,
  projectName: 120,
  projectDescription: 280,
  projectStatusName: 40,
  /** Listas curtas, sem paginação: o serviço recusa criar além do teto. */
  cupolas: 20,
  cupolaMembers: 20,
  projectStatuses: 50,
  projects: 200,
  projectsPerCupola: 100,
  projectMilestones: 50,
  /** Tarefas de primeiro nível por projeto. */
  projectTasks: 1_000,
  /** Duração de um bloco de tempo ligado a tarefa, em minutos (2.7). */
  projectBlockMinutesMin: 5,
  projectBlockMinutesMax: 480,
});

/** Lista de um dia da semana: 0 = domingo, como `Date#getUTCDay`. */
export const WEEKDAY_MIN = 0;
export const WEEKDAY_MAX = 6;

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

/**
 * O mesmo instante vindo da query string (`URLSearchParams` entrega texto) ou de chamada
 * direta. É a variante de **entrada das rotas** de um schema de contrato: quem monta a rota
 * usa esta, e não um schema próprio, para a query nunca divergir do contrato (REV-2-13).
 */
export const timestampQuerySchema = z.coerce.number().int().min(0).max(8_640_000_000_000_000);

function isRealDay(value: string): boolean {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** Dia sem hora, `AAAA-MM-DD`. */
export const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida: use AAAA-MM-DD.')
  .refine(isRealDay, 'Data inválida: esse dia não existe.');

/**
 * Piso do dia de início de hábito e de meta (fase 4, SEG-4-01): sem ele, `0100-01-01` faria
 * sequência, recorde e a métrica `days` varrerem ~700 mil dias por chamada.
 */
export const MIN_START_DAY = '2000-01-01';

/**
 * Mês sem dia, `AAAA-MM` (contrato da fase 4, 2.7). O intervalo do mês está no próprio
 * regex: `2026-13` e `2026-00` não passam, e não há calendário a conferir além disso.
 */
export const monthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido: use AAAA-MM, de 01 a 12.');

/** Hora do dia, `HH:MM` (24 horas). */
export const timeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida: use HH:MM.');

/**
 * Fuso IANA (fase 2, 6.2). O formato é conferido antes e o nome precisa ser **resolvido**
 * pelo `Intl.DateTimeFormat` do processo. A lista de `Intl.supportedValuesOf('timeZone')` é
 * só a dos canônicos do ICU do Node e recusava nomes IANA válidos e atuais que Firefox,
 * Safari e o Google mandam (`Asia/Kolkata`, `Europe/Kyiv`, `America/Argentina/Buenos_Aires`,
 * `Etc/UTC`); o `Intl` é o mesmo que formata as datas, então é ele quem decide.
 *
 * O domínio valida o mesmo nome pelo seu próprio módulo de tempo; aqui a cópia existe
 * só para o contrato recusar cedo, sem que `packages/contracts` importe `packages/domain`.
 */
const TIME_ZONE_PATTERN = /^[A-Za-z][A-Za-z0-9_+\-/]{1,63}$/;

function isKnownTimeZone(name: string): boolean {
  if (!TIME_ZONE_PATTERN.test(name)) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** Fuso IANA aceito pelo processo. A mensagem não ecoa o valor recebido (6.2). */
export const timeZoneSchema = z.string().max(64).refine(isKnownTimeZone, 'Fuso inválido.');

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

/**
 * Códigos fechados da integração com o Google que o envelope de erro também aceita (fase 3,
 * 5.1 e 6.7): a falha do Google responde `502` com o código da própria integração, e a tela
 * já traduz os treze. `GOOGLE_ERROR_CODES` nasce em `google.ts` (5.2); esta lista é o mínimo
 * para o envelope não depender dele (import cruzado entre `common.ts` e `google.ts`). O teste
 * de `apps/server/src/routes/google.test.ts` confere que todos os códigos do Google passam
 * por `errorEnvelopeSchema` — acrescentar um lá sem acrescentar aqui falha.
 */
const GOOGLE_ENVELOPE_ERROR_CODES = [
  'not_configured',
  'insufficient_permissions',
  'quota',
  'sync_token_expired',
  'invalid_request',
  'network',
  'timeout',
  'revoked',
  'server_error',
  'full_sync_incomplete',
] as const;

/**
 * Lista fechada de códigos de erro da API. Os de `GOOGLE_ENVELOPE_ERROR_CODES` só aparecem
 * na resposta `502` da integração (os três que já estavam aqui — `unauthorized`, `not_found`
 * e `rate_limited` — coincidem com `GOOGLE_ERROR_CODES` e não se repetem).
 */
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
  ...GOOGLE_ENVELOPE_ERROR_CODES,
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
  // Falha do Google: o contrato 5.1 fixa `502` para a integração fora do ar.
  not_configured: 502,
  insufficient_permissions: 502,
  quota: 502,
  sync_token_expired: 502,
  invalid_request: 502,
  network: 502,
  timeout: 502,
  revoked: 502,
  server_error: 502,
  full_sync_incomplete: 502,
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
