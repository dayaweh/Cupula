import type { AgendaOccurrence } from '@cupula/contracts';
import { TIME_ZONE } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Card, CardHeader, CardTitle, EmptyState } from '@cupula/ui';
import { CalendarDays } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { selectAgendaItems, useAgendaFeed, useCalendars } from '../../api/agenda-hooks.ts';
import { useSettings } from '../../api/hooks.ts';
import {
  AgendaItem,
  agendaSummary,
  billDestination,
  internalOccurrenceLink,
} from '../calendar/agenda-item.tsx';
import { LoadError, LoadingRows } from '../query-state.tsx';

/*
 * "Agenda de hoje" da Tela Inicial (contrato da fase 2, seções 2.7, 7.8 e 9.5/E5).
 *
 * A Início não consulta evento, tarefa, rotina e lembrete em quatro rotas: ela lê o **feed**
 * (`GET /agenda/feed`), o mesmo caminho do calendário (2.7). Cada item chega como
 * `AgendaOccurrence` e é desenhado pelo chip unificado (`AgendaItem`), com ícone e cor da
 * fonte, então o que aparece aqui é exatamente o que a grade mostra no dia.
 *
 * Regra da 7.8: a agenda mostra "tarefas com hora"; a tarefa que é só um dia fica no cartão
 * "Tarefas e rotinas do dia", onde a caixa de marcar faz sentido. Rotina e lembrete aparecem
 * nos dois lugares de propósito: aqui como bloco do dia, lá com os passos marcáveis.
 *
 * As datas vivem em `AAAA-MM-DD` local e o feed fala em instante UTC. A conversão é local a
 * este arquivo de propósito: importar a casca do calendário arrastaria o bloco lazy de
 * `/calendario/*` para o pacote inicial da Início (7.1).
 */

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

interface DayParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const dayKeyFormatters = new Map<string, Intl.DateTimeFormat>();
const wallClockFormatters = new Map<string, Intl.DateTimeFormat>();

/** `AAAA-MM-DD` de um instante no fuso pedido; fuso inválido cai para UTC (6.2). */
function dayKeyFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = dayKeyFormatters.get(timeZone);
  if (cached !== undefined) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  }
  dayKeyFormatters.set(timeZone, formatter);
  return formatter;
}

/** O mesmo instante lido como se o relógio do fuso pedido fosse UTC. */
function wallClockFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = wallClockFormatters.get(timeZone);
  if (cached !== undefined) return cached;
  const options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  };
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
  } catch {
    formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
  }
  wallClockFormatters.set(timeZone, formatter);
  return formatter;
}

function wallClockAsUtc(instant: number, timeZone: string): number {
  const parts: Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number> = {
    year: 0,
    month: 1,
    day: 1,
    hour: 0,
    minute: 0,
    second: 0,
  };
  for (const part of wallClockFormatter(timeZone).formatToParts(new Date(instant))) {
    if (
      part.type === 'year' ||
      part.type === 'month' ||
      part.type === 'day' ||
      part.type === 'hour' ||
      part.type === 'minute' ||
      part.type === 'second'
    ) {
      parts[part.type] = Number(part.value);
    }
  }
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

function parseDayKey(day: string): DayParts | null {
  const match = DAY_KEY.exec(day);
  if (match === null) return null;
  const [, year, month, date] = match;
  if (year === undefined || month === undefined || date === undefined) return null;
  return { year: Number(year), month: Number(month), day: Number(date) };
}

/** O dia local (`AAAA-MM-DD`) de um instante no fuso do usuário. */
export function dayKeyOf(instant: number, timeZone: string): string {
  return dayKeyFormatter(timeZone).format(new Date(instant));
}

/** Soma dias a uma chave `AAAA-MM-DD` (aritmética de calendário, sem fuso). */
export function addDays(day: string, days: number): string {
  const parts = parseDayKey(day);
  if (parts === null) return day;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days))
    .toISOString()
    .slice(0, 10);
}

/**
 * Meia-noite local do dia, em UTC ms. Duas passadas acertam o deslocamento e o horário de
 * verão; hora que não existe (adiantamento) cai no primeiro instante válido depois do buraco.
 */
export function dayStartOf(day: string, timeZone: string): number {
  const parts = parseDayKey(day);
  if (parts === null) return Number.NaN;
  const target = Date.UTC(parts.year, parts.month - 1, parts.day);
  let guess = target;
  for (let pass = 0; pass < 3; pass += 1) {
    const offset = target - wallClockAsUtc(guess, timeZone);
    if (offset === 0) break;
    guess += offset;
  }
  return guess;
}

/** O dia de hoje e a janela do feed que o cobre (meia-noite a meia-noite local). */
export interface TodayClock {
  readonly day: string;
  readonly from: number;
  readonly to: number;
}

export function todayClock(now: number, timeZone: string): TodayClock {
  const day = dayKeyOf(now, timeZone);
  return { day, from: dayStartOf(day, timeZone), to: dayStartOf(addDays(day, 1), timeZone) };
}

/**
 * Destino de um item do feed (2.14). Quando o servidor já montou o destino interno em
 * `meta.link` (lembrete avulso → `/?lembrete=<id>`, lembrete de nota → `/anotacoes/<id>#b-…`),
 * ele manda. Sem isso, o tipo decide: evento abre o dia dele no calendário, tarefa abre a aba
 * de tarefas com o id, rotina abre a aba de rotinas com o dia e lembrete de bloco abre a nota
 * no bloco — o mesmo formato que o servidor monta no `link` da notificação (I9).
 */
export function occurrenceDestination(occurrence: AgendaOccurrence, day: string): string | null {
  if (!occurrence.navigable) return null;
  const fromServer = internalOccurrenceLink(occurrence);
  if (fromServer !== null) return fromServer;
  switch (occurrence.kind) {
    case 'event':
      return `/calendario?view=day&evento=${encodeURIComponent(occurrence.id)}&data=${day}`;
    case 'task':
      return `/calendario/tarefas?tarefa=${encodeURIComponent(occurrence.id)}`;
    case 'routine':
      return `/calendario/rotinas?rotina=${encodeURIComponent(occurrence.id)}&dia=${day}`;
    case 'reminder': {
      const pageId = occurrence.meta.pageId;
      if (pageId === null || pageId === undefined) return null;
      const blockId = occurrence.meta.blockId;
      const hash =
        blockId === null || blockId === undefined ? '' : `#b-${encodeURIComponent(blockId)}`;
      return `/anotacoes/${encodeURIComponent(pageId)}${hash}`;
    }
    // Fase 4, I1: o hábito abre o detalhe dele, onde ficam o calor e o histórico.
    case 'habit':
      return `/metas/habitos/${encodeURIComponent(occurrence.id)}`;
    // Fase 5, I1: fatura abre o cartão no mês; ocorrência de recorrência abre a recorrência;
    // conta prevista abre a conta. O item também leva a ação "Pagar"/"Receber" (agenda-item).
    case 'bill':
      return billDestination(occurrence);
    // Fase 6, I2: prazo ou marco de projeto abre o detalhe do projeto (7.9).
    case 'project': {
      const projectId = occurrence.meta.projectId;
      if (projectId === undefined) return null;
      return `/projetos/${encodeURIComponent(projectId)}`;
    }
  }
}

/**
 * A tarefa de dia inteiro fica no cartão de tarefas; a agenda mostra a que tem hora (7.8).
 * Evento, rotina e lembrete entram sempre.
 */
export function belongsInAgenda(occurrence: AgendaOccurrence): boolean {
  return occurrence.kind !== 'task' || !occurrence.allDay;
}

/** Chave estável de um item na lista (a mesma ocorrência pode repetir o id da entidade). */
function occurrenceKey(occurrence: AgendaOccurrence): string {
  return `${occurrence.kind}:${occurrence.id}:${String(occurrence.occurrenceAt)}`;
}

/** O fuso do usuário (3.6); sem preferência gravada, o fuso do produto. */
export function useUserTimeZone(): string {
  const settings = useSettings();
  return settings.data?.calendar.timeZone ?? TIME_ZONE;
}

/** "Agenda de hoje": o dia inteiro pelo feed único, com ícone e cor de cada fonte. */
export function TodayAgenda() {
  const t = useT();
  const navigate = useNavigate();
  const timeZone = useUserTimeZone();
  // Fixado na montagem: a lista não reordena sozinha enquanto a pessoa lê.
  const [now] = useState(() => Date.now());
  const clock = useMemo(() => todayClock(now, timeZone), [now, timeZone]);
  const feed = useAgendaFeed({ from: clock.from, to: clock.to });
  const calendars = useCalendars();

  const items = selectAgendaItems(feed.data).filter(belongsInAgenda);
  const sourceLabels = useMemo(
    () => new Map((calendars.data?.items ?? []).map((calendar) => [calendar.id, calendar.name])),
    [calendars.data],
  );
  const truncated = feed.data?.pages.some((page) => page.truncated) ?? false;
  const dayDestination = `/calendario?view=day&data=${clock.day}`;

  return (
    <Card padding="lg" role="region" aria-labelledby="inicio-agenda-titulo">
      <CardHeader>
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep">
          <CalendarDays aria-hidden="true" className="size-5" />
        </span>
        <CardTitle id="inicio-agenda-titulo">{t('home.agenda.title')}</CardTitle>
        {feed.isSuccess ? (
          <span className="text-sm text-ink-3">{agendaSummary(items, t)}</span>
        ) : null}
      </CardHeader>

      {feed.isPending ? (
        <LoadingRows label={t('home.agenda.loading')} />
      ) : feed.isError ? (
        <LoadError
          size="sm"
          title={t('home.agenda.errorTitle')}
          error={feed.error}
          onRetry={() => {
            void feed.refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('home.agenda.emptyTitle')}
          description={t('home.agenda.emptyDescription')}
        />
      ) : (
        <>
          <ul className="grid gap-1.5">
            {items.map((occurrence) => {
              const destination = occurrenceDestination(occurrence, clock.day);
              return (
                <li key={occurrenceKey(occurrence)} className="min-w-0">
                  <AgendaItem
                    occurrence={occurrence}
                    displayTimeZone={timeZone}
                    sourceLabel={
                      occurrence.sourceId === null
                        ? null
                        : (sourceLabels.get(occurrence.sourceId) ?? null)
                    }
                    onOpen={
                      destination === null
                        ? undefined
                        : () => {
                            void navigate(destination);
                          }
                    }
                  />
                </li>
              );
            })}
          </ul>
          {truncated ? (
            <p className="mt-3 text-sm text-ink-3">
              {t('home.agenda.truncated')}{' '}
              <Link to={dayDestination} className="rounded-sm underline hover:text-ink">
                {t('home.agenda.openDay')}
              </Link>
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}
