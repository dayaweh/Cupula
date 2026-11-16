import { and, asc, eq, max, sql } from 'drizzle-orm';
import { CALENDAR_PALETTES, LIMITS } from '@cupula/contracts';
import type {
  CalendarCreateInput,
  CalendarDeleteResult,
  CalendarList,
  CalendarOrderInput,
  CalendarPalette,
  CalendarSummary,
  CalendarUpdateInput,
} from '@cupula/contracts';
import {
  calendarAccountCalendars,
  calendars,
  events,
  newId,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type { Calendar as CalendarRow, CupulaDatabase, JsonObject } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { assertBelowLimit } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';

/**
 * `CalendarsService` (contrato da fase 2, seção 4.2).
 *
 * Calendário local com nome, paleta, ordem, visibilidade e padrão. O teto é de 20 e a
 * lista é curta, sem paginação. Apagar exige calendário vazio: um arrastão na barra
 * lateral não pode levar 300 eventos junto.
 */

/** Tipo da entrada de log da reordenação: a ordem inteira, não um calendário. */
export const CALENDAR_ORDER_TYPE = 'calendar_order';

function toCalendar(row: CalendarRow): CalendarSummary {
  return {
    id: row.id,
    name: row.name,
    palette: row.palette,
    position: row.position,
    isVisible: row.isVisible,
    isDefault: row.isDefault,
    origin: row.origin,
    googleCalendarId: row.googleCalendarId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Nome e paleta vêm validados da rota, mas o serviço confere de novo (defesa em profundidade). */
function assertName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > LIMITS.calendarName) {
    throw new ValidationError('Nome do calendário inválido.');
  }
  if (/\p{Cc}/u.test(trimmed)) {
    throw new ValidationError('Caracteres de controle não são aceitos.');
  }
  return trimmed;
}

function assertPalette(palette: CalendarPalette): CalendarPalette {
  if (!CALENDAR_PALETTES.includes(palette)) {
    throw new ValidationError('Paleta de calendário inválida.');
  }
  return palette;
}

function liveCalendarsInOrder(db: CupulaDatabase, userId: string): CalendarRow[] {
  return db
    .select()
    .from(calendars)
    .where(scoped(calendars, userId))
    .orderBy(asc(calendars.position), asc(calendars.createdAt), asc(calendars.id))
    .all();
}

/** Grava `position = índice` nos calendários cuja posição mudou. */
function applyOrder(db: CupulaDatabase, userId: string, ids: readonly string[], now: number): void {
  const positions = new Map(liveCalendarsInOrder(db, userId).map((row) => [row.id, row.position]));
  ids.forEach((id, position) => {
    if (positions.get(id) !== position) {
      db.update(calendars)
        .set({ position, ...touch(now) })
        .where(and(scoped(calendars, userId), eq(calendars.id, id)))
        .run();
    }
  });
}

function readIds(snapshot: JsonObject): string[] {
  const { ids } = snapshot;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
    throw new ValidationError('Retrato da ordem dos calendários inválido.');
  }
  return ids.filter((id): id is string => typeof id === 'string');
}

/**
 * Desfazer da reordenação: o retrato é a lista de ids dos calendários vivos na ordem da
 * tela, como no desfazer das áreas da vida. Calendário criado, excluído ou movido depois
 * faz o desfazer recusar em vez de embaralhar a ordem.
 */
export const calendarOrderUndo: UndoHandler = {
  type: CALENDAR_ORDER_TYPE,
  snapshot(db, userId) {
    return { ids: liveCalendarsInOrder(db, userId).map((row) => row.id) };
  },
  restore(db, userId, _entityId, snapshot, now) {
    applyOrder(db, userId, readIds(snapshot), now);
  },
};

/**
 * Calendários que podem ser o padrão da tela. Espelho do Google **desmarcado** fica de fora:
 * ele não sincroniza e está escondido, então apontar "novo evento" para ele seria um destino
 * que some da grade (contrato da fase 3, 4.4).
 */
function defaultCandidates(db: CupulaDatabase, userId: string): CalendarRow[] {
  const selected = new Set(
    db
      .select({ googleCalendarId: calendarAccountCalendars.googleCalendarId })
      .from(calendarAccountCalendars)
      .where(
        and(
          scoped(calendarAccountCalendars, userId),
          eq(calendarAccountCalendars.isSelected, true),
        ),
      )
      .all()
      .map((row) => row.googleCalendarId),
  );
  return liveCalendarsInOrder(db, userId).filter(
    (row) =>
      row.origin !== 'google' ||
      (row.googleCalendarId !== null && selected.has(row.googleCalendarId)),
  );
}

export interface CalendarsService {
  /**
   * Lista curta, sem paginação (teto de `LIMITS.calendars`). É **só leitura** (SEG-2-10); o
   * "Pessoal" do primeiro uso nasce na abertura do cofre (`Vault`), não aqui.
   */
  list(ctx: Ctx): CalendarList;
  create(ctx: Ctx, input: CalendarCreateInput): CalendarSummary;
  update(ctx: Ctx, id: string, input: CalendarUpdateInput): CalendarSummary;
  /** Recusa (`409`) o calendário que ainda tem evento, informando a contagem. */
  delete(ctx: Ctx, id: string): CalendarDeleteResult;
  /** A lista precisa ser exatamente o conjunto atual, cada calendário uma vez. */
  reorder(ctx: Ctx, input: CalendarOrderInput): CalendarList;
  /** Devolve o calendário padrão ou cria "Pessoal" no primeiro uso. */
  ensureDefault(ctx: Ctx): CalendarSummary;
}

export function createCalendarsService(core: Core): CalendarsService {
  const { db } = core;

  function find(ctx: Ctx, id: string): CalendarRow {
    const row = db
      .select()
      .from(calendars)
      .where(and(scoped(calendars, ctx.userId), eq(calendars.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Calendário não encontrado.');
    }
    return row;
  }

  /** No máximo um padrão por usuário: desmarca os demais na mesma transação (4.2). */
  function clearDefault(ctx: Ctx, exceptId: string, now: number): void {
    db.update(calendars)
      .set({ isDefault: false, ...touch(now) })
      .where(
        and(
          scoped(calendars, ctx.userId),
          eq(calendars.isDefault, true),
          sql`${calendars.id} <> ${exceptId}`,
        ),
      )
      .run();
  }

  function create(ctx: Ctx, input: CalendarCreateInput): CalendarSummary {
    const id = newId();
    const now = ctx.now();
    return core.mutate(
      ctx,
      { action: 'create', entityType: 'calendar', entityId: id, summary: 'Calendário criado' },
      () => {
        assertBelowLimit(
          db,
          calendars,
          ctx.userId,
          LIMITS.calendars,
          'Limite de calendários atingido.',
        );
        const last = db
          .select({ value: max(calendars.position) })
          .from(calendars)
          .where(scoped(calendars, ctx.userId))
          .get();
        const hasAny = (last?.value ?? null) !== null;
        // O primeiro calendário nasce padrão mesmo sem `isDefault` no corpo: o app precisa
        // de um destino para "novo evento" desde o primeiro uso (4.2, `ensureDefault`).
        const isDefault = input.isDefault === true || !hasAny;
        if (isDefault) {
          clearDefault(ctx, id, now);
        }
        db.insert(calendars)
          .values({
            id,
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            name: assertName(input.name),
            palette: assertPalette(input.palette),
            position: (last?.value ?? -1) + 1,
            isVisible: true,
            isDefault,
            origin: 'local',
          })
          .run();
        return toCalendar(find(ctx, id));
      },
    );
  }

  function ensureDefault(ctx: Ctx): CalendarSummary {
    const rows = defaultCandidates(db, ctx.userId);
    const existing = rows.find((row) => row.isDefault) ?? rows[0];
    if (existing !== undefined) {
      return toCalendar(existing);
    }
    return create(ctx, { name: 'Pessoal', palette: 'blue', isDefault: true });
  }

  return {
    list(ctx) {
      // Só leitura (SEG-2-10): o "Pessoal" do primeiro uso nasce na abertura do cofre, não
      // aqui. Uma leitura nunca grava histórico de atividade.
      return { items: liveCalendarsInOrder(db, ctx.userId).map(toCalendar) };
    },

    create,

    update(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'calendar', entityId: id, summary: 'Calendário alterado' },
        () => {
          const row = find(ctx, id);
          const now = ctx.now();
          if (input.isDefault === true) {
            clearDefault(ctx, id, now);
          }
          db.update(calendars)
            .set({
              ...(input.name === undefined ? {} : { name: assertName(input.name) }),
              ...(input.palette === undefined ? {} : { palette: assertPalette(input.palette) }),
              ...(input.isVisible === undefined ? {} : { isVisible: input.isVisible }),
              ...(input.isDefault === undefined ? {} : { isDefault: input.isDefault }),
              ...touch(now),
            })
            .where(and(scoped(calendars, ctx.userId), eq(calendars.id, row.id)))
            .run();
          return toCalendar(find(ctx, id));
        },
      );
    },

    delete(ctx, id) {
      return core.mutate(
        ctx,
        { action: 'delete', entityType: 'calendar', entityId: id, summary: 'Calendário excluído' },
        () => {
          const row = find(ctx, id);
          // 2.9 e I21: calendário do Google não se apaga pela Cúpula; a operação inversa é
          // desmarcar em Configurações › Integrações.
          if (row.origin === 'google') {
            throw new ConflictError(
              'Este calendário é do Google. Desmarque-o em Configurações › Integrações.',
            );
          }
          const count = db
            .select({ n: sql<number>`count(*)` })
            .from(events)
            .where(and(scoped(events, ctx.userId), eq(events.calendarId, id)))
            .get();
          const total = count?.n ?? 0;
          if (total > 0) {
            throw new ConflictError(
              total === 1
                ? 'Este calendário tem 1 evento. Mova ou apague o evento antes.'
                : `Este calendário tem ${String(total)} eventos. Mova ou apague os eventos antes.`,
              { events: total },
            );
          }
          db.update(calendars)
            .set(softDelete(ctx.now()))
            .where(and(scoped(calendars, ctx.userId), eq(calendars.id, id)))
            .run();
          return { ok: true as const, events: 0 };
        },
      );
    },

    reorder(ctx, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: CALENDAR_ORDER_TYPE,
          entityId: ctx.userId,
          summary: 'Calendários reordenados',
          snapshot: () => calendarOrderUndo.snapshot(db, ctx.userId, ctx.userId),
        },
        () => {
          const live = new Set(liveCalendarsInOrder(db, ctx.userId).map((row) => row.id));
          const given = new Set(input.ids);
          if (
            given.size !== input.ids.length ||
            given.size !== live.size ||
            input.ids.some((id) => !live.has(id))
          ) {
            throw new ValidationError(
              'A nova ordem precisa conter todos os seus calendários, cada um uma vez só.',
            );
          }
          applyOrder(db, ctx.userId, input.ids, ctx.now());
          return { items: liveCalendarsInOrder(db, ctx.userId).map(toCalendar) };
        },
      );
    },

    ensureDefault(ctx) {
      return ensureDefault(ctx);
    },
  };
}
