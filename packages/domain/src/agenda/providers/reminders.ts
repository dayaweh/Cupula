import { and, asc, eq, gte, isNotNull, isNull, lt, ne, or } from 'drizzle-orm';
import type { AgendaOccurrence, AgendaOccurrenceMeta } from '@cupula/contracts';
import { reminders, scoped } from '@cupula/db';
import type { Reminder as ReminderRow } from '@cupula/db';
import type { Core } from '../../core.ts';
import { ValidationError } from '../../errors.ts';
import { defaultRecurrenceLimits, expandSeries } from '../../recurrence.ts';
import { standaloneReminderLink } from '../../services/reminders.ts';
import { userTimeZone } from '../../services/settings.ts';
import type { AgendaBudget, AgendaProvider, AgendaRange } from '../registry.ts';
import { compareAgendaOccurrences } from '../registry.ts';

/**
 * Provedor de lembretes do feed (contrato da fase 2, seções 2.6, 2.7, 2.12 e 5.1; I1–I4).
 *
 * Regra do 2.6: lembrete é **canal**, não item. Só vira linha na grade o lembrete avulso
 * (sem `entity_type`) e o preso a uma nota (`entity_type='page'`). Lembrete de evento,
 * tarefa ou rotina é o aviso daquele item e ficaria duplicado — quem o exibe é o próprio
 * item, na fonte dele.
 *
 * Lembrete avulso com `rrule` é expandido como qualquer série (2.12): o `due_at` é o
 * início da série, e cada ocorrência aparece no dia dela. Regra antiga e inválida, gravada
 * antes da validação da fase 2, é ignorada com `warn` — sem o texto da regra e sem dado do
 * usuário — em vez de derrubar o feed.
 */

const MINUTE_MS = 60_000;

/** Duração desenhada de um lembrete: é um aviso, não um bloco de compromisso. */
const REMINDER_DURATION_MS = MINUTE_MS;

/** Identidade visual da fonte: área de notas (7.4), na cor `amber` (2.3). */
const REMINDER_PALETTE = 'amber' as const;

/**
 * Link do lembrete no feed (2.6 e 2.14), montado no servidor a partir dos ids. Com bloco,
 * abre a nota no bloco (`/anotacoes/<pageId>#b-<blockId>`, I2); sem bloco, abre a nota; e o
 * lembrete **avulso** abre o cartão de lembretes da Início, que é a tela onde ele pode ser
 * concluído ou excluído (QA-2-08).
 */
function reminderLink(row: ReminderRow): string | null {
  if (row.entityType === null) {
    return standaloneReminderLink(row.id);
  }
  if (row.entityType !== 'page' || row.entityId === null) {
    return null;
  }
  const page = encodeURIComponent(row.entityId);
  if (row.blockId === null) {
    return `/anotacoes/${page}`;
  }
  return `/anotacoes/${page}#b-${encodeURIComponent(row.blockId)}`;
}

function toOccurrence(
  row: ReminderRow,
  start: number,
  end: number,
  occurrenceAt: number,
  timeZone: string,
): AgendaOccurrence {
  const pageId = row.entityType === 'page' ? row.entityId : null;
  const link = reminderLink(row);
  const meta: AgendaOccurrenceMeta = {};
  if (pageId !== null) {
    meta.pageId = pageId;
  }
  if (row.blockId !== null) {
    meta.blockId = row.blockId;
  }
  if (link !== null) {
    meta.link = link;
  }
  return {
    kind: 'reminder',
    id: row.id,
    occurrenceAt,
    title: row.title,
    start,
    end,
    allDay: false,
    timeZone,
    palette: REMINDER_PALETTE,
    icon: 'alarm-clock',
    sourceId: null,
    // Nota abre no bloco; lembrete avulso abre o cartão de lembretes da Início (QA-2-08).
    navigable: row.entityType === null || pageId !== null,
    meta,
  };
}

export function createRemindersProvider(core: Core): AgendaProvider {
  const { db } = core;

  return {
    id: 'reminders',
    label: 'Lembretes',
    palettes: [REMINDER_PALETTE],
    icon: 'alarm-clock',

    expand(ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[] {
      if (budget.limit <= 0) {
        return [];
      }
      const timeZone = userTimeZone(db, ctx.userId);
      const rows = db
        .select()
        .from(reminders)
        .where(
          and(
            scoped(reminders, ctx.userId),
            // S12 (2.6): lembrete de item não vira item; avulso e de nota viram.
            or(isNull(reminders.entityType), eq(reminders.entityType, 'page')),
            ne(reminders.status, 'dismissed'),
            lt(reminders.dueAt, range.to),
            // Avulso precisa vencer dentro da janela; com `rrule`, o `due_at` é o início
            // da série e o expansor decide as ocorrências.
            or(isNotNull(reminders.rrule), gte(reminders.dueAt, range.from)),
          ),
        )
        .orderBy(asc(reminders.dueAt), asc(reminders.id))
        .limit(budget.limit + 1)
        .all();

      const limits = defaultRecurrenceLimits(ctx.now());
      const result: AgendaOccurrence[] = [];
      let skipped = 0;

      for (const row of rows) {
        // Orçamento agregado de candidatos da consulta (SEG-2-01): a fatia desta fonte acabou.
        if (budget.work.exhausted) {
          break;
        }
        if (row.rrule === null) {
          result.push(
            toOccurrence(row, row.dueAt, row.dueAt + REMINDER_DURATION_MS, row.dueAt, timeZone),
          );
        } else {
          try {
            const occurrences = expandSeries(
              {
                startAt: row.dueAt,
                endAt: row.dueAt + REMINDER_DURATION_MS,
                allDay: false,
                timeZone,
                rrule: row.rrule,
                exceptions: [],
              },
              range,
              limits,
              budget.work,
            );
            for (const occurrence of occurrences) {
              result.push(
                toOccurrence(
                  row,
                  occurrence.startAt,
                  occurrence.endAt,
                  occurrence.recurrenceAt,
                  timeZone,
                ),
              );
            }
          } catch (error) {
            if (!(error instanceof ValidationError)) {
              throw error;
            }
            // Dado da fase 0 gravado sem validação. Log sem o texto da regra (6.2).
            skipped += 1;
          }
        }
      }

      if (skipped > 0) {
        core.logger.warn('Regra de lembrete inválida ignorada no feed da agenda.', {
          provider: 'reminders',
          skipped,
        });
      }
      // Série recorrente pode intercalar com o próximo lembrete: ordena antes da sonda.
      result.sort(compareAgendaOccurrences);
      return result.slice(0, budget.limit + 1);
    },
  };
}
