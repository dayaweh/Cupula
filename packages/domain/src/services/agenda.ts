import { agendaRangeBounds, agendaRangeErrorMessage, AGENDA_LIMITS } from '@cupula/contracts';
import type {
  AgendaFeed,
  AgendaFeedQuery,
  AgendaOccurrence,
  AgendaSourceList,
} from '@cupula/contracts';
import {
  AGENDA_ITERATION_BUDGET,
  AGENDA_MIN_SOURCE_ITERATIONS,
  AgendaRegistry,
  compareAgendaOccurrences,
} from '../agenda/registry.ts';
import type { AgendaProvider, AgendaRange } from '../agenda/registry.ts';
import { createEventsProvider } from '../agenda/providers/events.ts';
import { createFinanceProvider } from '../agenda/providers/finance.ts';
import { createHabitsProvider } from '../agenda/providers/habits.ts';
import { createProjectsProvider } from '../agenda/providers/projects.ts';
import { createRemindersProvider } from '../agenda/providers/reminders.ts';
import { createRoutinesProvider } from '../agenda/providers/routines.ts';
import { createTasksProvider } from '../agenda/providers/tasks.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ValidationError } from '../errors.ts';
import { createRecurrenceWork } from '../recurrence.ts';

/**
 * `AgendaService` (contrato da fase 2, seções 2.6, 2.7, 4.6, 5.1 e 6.4).
 *
 * `feed` é o **único** caminho para "o que tem neste intervalo". Ele não conhece fonte
 * nenhuma: valida a janela, resolve as fontes no registro, distribui o orçamento
 * (400 itens por fonte, 1 000 no total e 2 000 candidatos agregados — SEG-2-01), junta,
 * ordena por `(start, id)`, pagina por cursor e marca `truncated` quando o orçamento cortou.
 *
 * A ordem da junção é a mesma da grade e do leitor de tela: início crescente, id como
 * desempate e, para duas ocorrências da mesma entidade no mesmo instante, `occurrenceAt`
 * e `kind` fecham a ordem para o cursor nunca repetir nem pular item.
 */

export interface AgendaService {
  /** `GET /agenda/feed`: itens da janela, com `truncated` e cursor (5.1). */
  feed(ctx: Ctx, query: AgendaFeedQuery): AgendaFeed;
  /** `GET /agenda/sources`: identidade visual de cada fonte registrada (5.1). */
  sources(ctx: Ctx): AgendaSourceList;
}

/**
 * Ganchos de observação do serviço, usados **só por teste** desde a SEG-2-01.
 *
 * O teste do orçamento precisa provar trabalho (quantos candidatos o `rrule` percorreu), não
 * relógio: cronometrar a consulta mede a máquina, e sob carga o mesmo trabalho "leva" 10x mais.
 * Produção chama `createAgendaService(core)` e não informa nada — o comportamento é o mesmo.
 */
export interface AgendaServiceOptions {
  /** Recebe, por série expandida, quantos candidatos o `rrule` percorreu nesta consulta. */
  readonly onSeriesWork?: (candidates: number) => void;
}

/** Chave do cursor do feed: a mesma tupla da ordenação (4.6). */
interface FeedCursor {
  readonly start: number;
  readonly id: string;
  readonly occurrenceAt: number;
  readonly kind: string;
}

const CURSOR_PATTERN =
  /^(\d{1,16})\.([0-9a-f-]{36})\.(\d{1,16})\.(event|task|routine|reminder|habit|bill|project)$/;

function encodeFeedCursor(item: AgendaOccurrence): string {
  return Buffer.from(`${item.start}.${item.id}.${item.occurrenceAt}.${item.kind}`, 'utf8').toString(
    'base64url',
  );
}

function decodeFeedCursor(raw: string): FeedCursor {
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  const match = CURSOR_PATTERN.exec(text);
  const start = Number(match?.[1]);
  const id = match?.[2];
  const occurrenceAt = Number(match?.[3]);
  const kind = match?.[4];
  if (
    id === undefined ||
    kind === undefined ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(occurrenceAt)
  ) {
    throw new ValidationError('Cursor de paginação inválido.');
  }
  return { start, id, occurrenceAt, kind };
}

/** Verdadeiro quando o item fica estritamente depois do cursor na ordenação do feed. */
function isAfterCursor(item: AgendaOccurrence, cursor: FeedCursor): boolean {
  if (item.start !== cursor.start) {
    return item.start > cursor.start;
  }
  if (item.id !== cursor.id) {
    return item.id > cursor.id;
  }
  if (item.occurrenceAt !== cursor.occurrenceAt) {
    return item.occurrenceAt > cursor.occurrenceAt;
  }
  return item.kind > cursor.kind;
}

/**
 * Resolve a lista de fontes pedida. Ausente = todas, na ordem de registro. Fonte
 * desconhecida é `400` (4.6); repetida é deduplicada para o orçamento não contar duas
 * vezes a mesma fonte. A entrada é `string[]` de propósito: é aqui que o texto vindo da
 * query é validado contra o registro.
 */
export function resolveAgendaProviders(
  registry: AgendaRegistry,
  sources: readonly string[] | undefined,
): readonly AgendaProvider[] {
  if (sources === undefined) {
    return registry.list();
  }
  const seen = new Set<string>();
  const providers: AgendaProvider[] = [];
  for (const id of sources) {
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    providers.push(registry.get(id));
  }
  return providers;
}

/** As sete fontes desta fase, na ordem em que aparecem na barra lateral (2.7 e 2.8). */
export function createDefaultAgendaRegistry(core: Core): AgendaRegistry {
  const registry = new AgendaRegistry();
  registry.register(createEventsProvider(core));
  registry.register(createTasksProvider(core));
  registry.register(createRoutinesProvider(core));
  registry.register(createRemindersProvider(core));
  registry.register(createHabitsProvider(core));
  // Fase 5 (I1): vencimentos de recorrência, lançamento previsto e fatura de cartão.
  registry.register(createFinanceProvider(core));
  // Fase 6 (2.7): prazo final e marcos dos projetos, ligáveis na barra lateral.
  registry.register(createProjectsProvider(core));
  return registry;
}

/**
 * O registro é parâmetro para que uma fase futura (ou um teste) acrescente um provedor
 * sem tocar no serviço (I11). Em produção, `services/index.ts` usa o padrão.
 */
export function createAgendaService(
  core: Core,
  registry: AgendaRegistry = createDefaultAgendaRegistry(core),
  options: AgendaServiceOptions = {},
): AgendaService {
  return {
    feed(ctx, query) {
      const bounds = agendaRangeBounds(query.from, query.to);
      if (!bounds.ok) {
        throw new ValidationError(agendaRangeErrorMessage(bounds.reason));
      }
      const range: AgendaRange = { from: bounds.from, to: bounds.to };
      const providers = resolveAgendaProviders(registry, query.sources);
      const collected: AgendaOccurrence[] = [];
      let remaining: number = AGENDA_LIMITS.items;
      let workRemaining = AGENDA_ITERATION_BUDGET;
      let truncated = false;

      for (const [index, provider] of providers.entries()) {
        if (remaining <= 0) {
          truncated = true;
          break;
        }
        // Orçamento agregado de candidatos (SEG-2-01): zerado, o resto da consulta fica de
        // fora e o truncamento é de trabalho, não só de itens.
        if (workRemaining <= 0) {
          truncated = true;
          break;
        }
        const limit = Math.min(AGENDA_LIMITS.itemsPerSource, remaining);
        // Fatia desta fonte: o orçamento inteiro menos um piso para cada fonte que ainda vai
        // rodar. Uma fonte barata devolve o que não gastou às seguintes; uma cara não as deixa
        // sem trabalho (SEG-2-01).
        const reserve = (providers.length - index - 1) * AGENDA_MIN_SOURCE_ITERATIONS;
        const share = Math.max(1, workRemaining - reserve);
        const work = createRecurrenceWork(share, options.onSeriesWork);
        let items: AgendaOccurrence[];
        try {
          items = provider.expand(ctx, range, { limit, remaining, work });
        } catch (error) {
          // Erro de programação do provedor não vira grade vazia silenciosa (4.6). O log
          // registra só o id da fonte, nunca dado do usuário.
          core.logger.error('Provedor da agenda falhou.', { provider: provider.id });
          throw error;
        }
        // Uma fonte que precisou de mais candidatos do que a fatia é corte de trabalho.
        if (work.exhausted) {
          truncated = true;
        }
        workRemaining = Math.max(0, workRemaining - (share - work.remaining));
        if (items.length > limit) {
          // O item extra é a sonda de `truncated` (ver `AgendaBudget`).
          truncated = true;
          items = items.slice(0, limit);
        }
        collected.push(...items);
        remaining -= items.length;
        if (remaining <= 0 && index < providers.length - 1) {
          truncated = true;
        }
      }

      collected.sort(compareAgendaOccurrences);
      const cursor = query.cursor === undefined ? null : decodeFeedCursor(query.cursor);
      const after =
        cursor === null ? collected : collected.filter((item) => isAfterCursor(item, cursor));
      const items = after.slice(0, query.limit);
      const last = items.at(-1);
      return {
        items,
        truncated,
        nextCursor:
          after.length > query.limit && last !== undefined ? encodeFeedCursor(last) : null,
      };
    },

    sources() {
      return { items: registry.sources() };
    },
  };
}
