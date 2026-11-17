import { and, asc, gte, lte } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type { AgendaOccurrence, AgendaOccurrenceMeta, Habit } from '@cupula/contracts';
import { habitLogs, habits, scoped } from '@cupula/db';
import { addDays, dayStartMs, formatDay } from '../../calendar-time.ts';
import type { Core } from '../../core.ts';
import { archivedDay, isScheduledOn } from '../../habits/schedule.ts';
import { isDone } from '../../habits/stats.ts';
import { toHabit } from '../../services/habits.ts';
import { userTimeZone } from '../../services/settings.ts';
import type { AgendaBudget, AgendaProvider, AgendaRange } from '../registry.ts';
import { compareAgendaOccurrences } from '../registry.ts';

/**
 * Provedor de hábitos do feed (contrato da fase 4, seções 2.4, 2.8, 2.10 e 4.5; I1).
 *
 * Um item por hábito **agendado** no dia, de dia inteiro, com o valor do dia, a meta, a
 * unidade e o cumprido em `meta` — a Agenda de hoje e o chip da grade leem o progresso sem
 * outra consulta. `daily` e `weekly` agendam todo dia; `weekdays` só os dias marcados;
 * hábito arquivado não aparece depois do dia do arquivamento (2.4).
 *
 * Onde aparece na tela é a pergunta 1 da decisão 14: na visão Agenda e na Agenda de hoje
 * sempre, na grade de mês/semana/dia escondido por padrão (a fonte liga na barra lateral).
 *
 * Orçamento (SEG-2-01): cada dia emitido consome um candidato da fatia da fonte e a
 * varredura para no item `limit + 1`, que é a sonda de truncamento do serviço. A varredura é
 * por dia e depois por hábito, então o corte tira dias do fim da janela, nunca hábitos
 * intercalados.
 */

/** Identidade visual da fonte: área de metas e hábitos (pêssego), na paleta `orange` (7.1). */
const HABIT_PALETTE = 'orange' as const;

interface PreparedHabit {
  readonly habit: Habit;
  /** Dia do arquivamento já resolvido no fuso do usuário: uma vez por hábito, não por dia. */
  readonly archived: string | null;
}

function toMeta(habit: Habit, value: number): AgendaOccurrenceMeta {
  return {
    habitId: habit.id,
    value,
    target: habit.target,
    unit: habit.unit,
    done: isDone(habit, value),
  };
}

export function createHabitsProvider(core: Core): AgendaProvider {
  const { db } = core;

  return {
    id: 'habits',
    label: 'Hábitos',
    palettes: [HABIT_PALETTE],
    icon: 'list-checks',

    expand(ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[] {
      if (budget.limit <= 0) {
        return [];
      }
      const timeZone = userTimeZone(db, ctx.userId);
      // `range.to` é exclusivo: o último dia coberto é o dia anterior ao instante final.
      const firstDay = formatDay(range.from, timeZone);
      const lastDay = formatDay(range.to - 1, timeZone);

      const rows = db
        .select()
        .from(habits)
        .where(scoped(habits, ctx.userId))
        .orderBy(asc(habits.position), asc(habits.id))
        .limit(LIMITS.habits)
        .all();
      if (rows.length === 0) {
        return [];
      }

      const prepared: PreparedHabit[] = rows.map((row) => {
        const habit = toHabit(row);
        return { habit, archived: archivedDay(habit, timeZone) };
      });

      // Valor do dia de todos os hábitos da janela em uma consulta só.
      const values = new Map<string, number>();
      const logs = db
        .select({ habitId: habitLogs.habitId, day: habitLogs.day, value: habitLogs.value })
        .from(habitLogs)
        .where(
          and(
            scoped(habitLogs, ctx.userId),
            gte(habitLogs.day, firstDay),
            lte(habitLogs.day, lastDay),
          ),
        )
        .all();
      for (const log of logs) {
        values.set(`${log.habitId}|${log.day}`, log.value);
      }

      const result: AgendaOccurrence[] = [];
      let exhausted = false;
      for (let day = firstDay; day <= lastDay; day = addDays(day, 1)) {
        const start = dayStartMs(day, timeZone);
        if (start >= range.to) {
          break;
        }
        const end = dayStartMs(addDays(day, 1), timeZone);
        for (const item of prepared) {
          if (!isScheduledOn(item.habit, day, item.archived)) {
            continue;
          }
          // Fatia de candidatos da fonte esgotada: a sonda de truncamento já foi marcada.
          if (budget.work.remaining <= 0) {
            budget.work.exhausted = true;
            exhausted = true;
            break;
          }
          budget.work.remaining -= 1;
          const value = values.get(`${item.habit.id}|${day}`) ?? 0;
          result.push({
            kind: 'habit',
            id: item.habit.id,
            occurrenceAt: start,
            title: item.habit.title,
            start,
            end,
            allDay: true,
            timeZone,
            palette: HABIT_PALETTE,
            icon: 'list-checks',
            sourceId: null,
            navigable: true,
            meta: toMeta(item.habit, value),
          });
        }
        if (exhausted || result.length > budget.limit) {
          break;
        }
      }

      // A varredura é por dia; a grade é por início. Ordena antes de cortar (2.7).
      result.sort(compareAgendaOccurrences);
      return result.slice(0, budget.limit + 1);
    },
  };
}
