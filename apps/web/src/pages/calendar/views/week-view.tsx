import type { AgendaOccurrence } from '@cupula/contracts';
import { formatDate, formatDateLong, type Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, Skeleton, cn } from '@cupula/ui';
import { useCallback, useId, useMemo, useState } from 'react';
import { LoadError } from '../../query-state.tsx';
import {
  AgendaItem,
  agendaItemLabel,
  agendaSummary,
  occurrenceSourceLabel,
  shortZoneLabel,
  timeInZone,
} from '../agenda-item.tsx';
import {
  CalendarSurface,
  localDay,
  type ExternalDrop,
  type OccurrenceRef,
  type SelectedRange,
} from '../fullcalendar-adapter.tsx';
import { occurrenceFromRef, useCalendarDrag, type MoveHandler } from '../use-calendar-drag.ts';
import { dayInstant, groupByDay } from './agenda-view.tsx';

/**
 * Grade de semana (contrato da fase 2, seções 2.2, 2.5, 7.2, 7.3, 7.4, 7.5, 7.6 e 7.7).
 *
 * A grade é o FullCalendar pelo adaptador da D1 (`fullcalendar-adapter.tsx`): a visão só
 * traduz `AgendaOccurrence` e repassa gestos — nenhuma chamada de API mora aqui. Como o
 * spike P1 mostrou que a grade do FullCalendar não entrega teclado nem `aria-live` próprios
 * (`docs/seguranca/fase-2-spike-csp.md`, seção 7), esta tela acrescenta:
 *
 * - **deslocamento desenhado antes do evento**: bloco de fundo do fim do deslocamento até o
 *   início do evento (o `travelMinutes` do evento, 2.2), na cor da fonte;
 * - **arrastar e redimensionar** pelo hook `use-calendar-drag` (escopo "só este" na série,
 *   `409` sem diálogo, anúncio do novo horário). O gesto nunca é o único caminho: a lista
 *   abaixo e o diálogo do evento continuam valendo (7.6);
 * - **conflito de fuso**: item de outro fuso chega com o globo e o `title` do fuso
 *   (`AgendaItem`), e a hora mostrada é a do evento, não a do processo (2.2);
 * - **rotina como bloco**: rotina é item com hora no feed (decisão 4 do dono, 2.5), então
 *   cai na grade igual a um evento, com a paleta da fonte;
 * - **360 px**: abaixo de `sm` a grade dá lugar à lista de dias (um bloco por dia), que é
 *   também a via de teclado; a visão de agenda segue como visão acessível oficial (7.6).
 *
 * O adaptador entrega o fuso do usuário ao FullCalendar (QA-2-09), então a hora que a
 * biblioteca desenha é a mesma do título; ela fica oculta pelo CSS porque o título traz o
 * intervalo em pt-BR com a marca do fuso de origem.
 */

/* ---------- Datas de calendário ---------- */

const DAY_MS = 86_400_000;
const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Soma dias de calendário sem passar por fuso: a conta é feita em UTC sobre a data. */
export function shiftDay(day: string, amount: number): string {
  const match = DAY_KEY.exec(day);
  if (match === null) return day;
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) + amount * DAY_MS,
  );
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Primeiro dia da semana que contém `day`, conforme `weekStartsOn` (3.6, domingo padrão). */
export function weekStart(day: string, weekStartsOn: number): string {
  const weekday = new Date(dayInstant(day)).getUTCDay();
  return shiftDay(day, -(((weekday - weekStartsOn + 7) % 7) + 7) % 7);
}

/** Os sete dias da semana de `day`, na ordem da grade. */
export function weekDays(day: string, weekStartsOn: number): string[] {
  const start = weekStart(day, weekStartsOn);
  return Array.from({ length: 7 }, (_, index) => shiftDay(start, index));
}

/* ---------- Tema da grade por tokens (7.4) ---------- */

/*
 * O adaptador marca cada evento com `fc-agenda-item`, `fc-agenda-<tipo>` e
 * `fc-agenda-palette-<paleta>`, e pede fundo transparente de propósito. Aqui as classes do
 * adaptador viram as variáveis `--area-*` do design system (2.3): nada de cor fixa e nada de
 * `<style>` — o CSS sai do Tailwind, que lê estes literais. O bloco de deslocamento usa a
 * mesma paleta, com opacidade, para não competir com o evento.
 */
const TIME_GRID_THEME_CLASSES = [
  '[--fc-border-color:var(--line)]',
  '[--fc-page-bg-color:var(--surface)]',
  '[--fc-neutral-bg-color:var(--surface-2)]',
  '[--fc-today-bg-color:var(--area-calendar-wash)]',
  '[--fc-highlight-color:var(--area-calendar-wash)]',
  '[--fc-now-indicator-color:var(--area-calendar-deep)]',
  '[&_.fc-agenda-item]:bg-area-soft!',
  '[&_.fc-agenda-item]:[--fc-event-text-color:var(--area-deep)]',
  '[&_.fc-agenda-item]:[--fc-event-border-color:var(--area-deep)]',
  '[&_.fc-agenda-palette-blue]:[--area-soft:var(--area-calendar-soft)]',
  '[&_.fc-agenda-palette-blue]:[--area-deep:var(--area-calendar-deep)]',
  '[&_.fc-agenda-palette-amber]:[--area-soft:var(--area-notes-soft)]',
  '[&_.fc-agenda-palette-amber]:[--area-deep:var(--area-notes-deep)]',
  '[&_.fc-agenda-palette-orange]:[--area-soft:var(--area-goals-soft)]',
  '[&_.fc-agenda-palette-orange]:[--area-deep:var(--area-goals-deep)]',
  '[&_.fc-agenda-palette-green]:[--area-soft:var(--area-finance-soft)]',
  '[&_.fc-agenda-palette-green]:[--area-deep:var(--area-finance-deep)]',
  '[&_.fc-agenda-palette-violet]:[--area-soft:var(--area-projects-soft)]',
  '[&_.fc-agenda-palette-violet]:[--area-deep:var(--area-projects-deep)]',
  '[&_.fc-agenda-palette-red]:[--area-soft:var(--area-people-soft)]',
  '[&_.fc-agenda-palette-red]:[--area-deep:var(--area-people-deep)]',
  '[&_.fc-agenda-palette-teal]:[--area-soft:var(--area-travel-soft)]',
  '[&_.fc-agenda-palette-teal]:[--area-deep:var(--area-travel-deep)]',
  '[&_.fc-agenda-palette-magenta]:[--area-soft:var(--area-dreams-soft)]',
  '[&_.fc-agenda-palette-magenta]:[--area-deep:var(--area-dreams-deep)]',
  // Deslocamento: bloco antes do evento, com a discretude de um aviso.
  '[&_.fc-timegrid-slot-label-cushion]:px-1 [&_.fc-timegrid-slot-label-cushion]:text-2xs',
  '[&_.fc-timegrid-slot-label-cushion]:text-ink-3',
  '[&_.fc-col-header-cell-cushion]:py-1 [&_.fc-col-header-cell-cushion]:text-xs',
  '[&_.fc-col-header-cell-cushion]:font-medium [&_.fc-col-header-cell-cushion]:text-ink-3',
  '[&_.fc-event]:rounded-sm [&_.fc-event]:text-2xs',
  '[&_.fc-event-main]:px-1 [&_.fc-event-main]:py-0.5',
  // A hora do FullCalendar sai em inglês; a hora de parede em pt-BR vai no título (acima).
  '[&_.fc-event-time]:hidden',
].join(' ');

/* ---------- Itens da grade ---------- */

const MINUTE_MS = 60_000;

function occurrenceKey(occurrence: AgendaOccurrence): string {
  return `${occurrence.kind}:${occurrence.id}:${occurrence.occurrenceAt}`;
}

/** Minutos de deslocamento desenháveis: só evento com hora e valor positivo (2.2). */
function travelMinutesOf(occurrence: AgendaOccurrence): number | null {
  if (occurrence.kind !== 'event' || occurrence.allDay) return null;
  const minutes = occurrence.meta.travelMinutes;
  return minutes === undefined || minutes <= 0 ? null : minutes;
}

/**
 * Blocos de deslocamento: uma ocorrência **decorativa** que ocupa o intervalo imediatamente
 * antes do evento (do fim do deslocamento até o início), na cor do evento (2.2 e 7.3). O
 * adaptador só aceita `AgendaOccurrence` (é ele que monta o `EventInput`), então o bloco
 * viaja pelo mesmo contrato, com `occurrenceAt` no início do deslocamento — a chave da
 * ocorrência é o par id + instante, e assim ele não colide com o evento.
 *
 * O bloco não é entidade do feed: clicar nele abre o evento (o id é o mesmo) e arrastá-lo
 * não grava nada (o hook não acha a ocorrência real e desfaz o gesto).
 */
export function travelOccurrences(
  items: readonly AgendaOccurrence[],
  t: Translate,
): AgendaOccurrence[] {
  const blocks: AgendaOccurrence[] = [];
  for (const occurrence of items) {
    const minutes = travelMinutesOf(occurrence);
    if (minutes === null) continue;
    const start = occurrence.start - minutes * MINUTE_MS;
    blocks.push({
      kind: 'event',
      id: occurrence.id,
      occurrenceAt: start,
      title: t('calendar.timeGrid.travelTitle', { minutes }),
      start,
      end: occurrence.start,
      allDay: false,
      timeZone: occurrence.timeZone,
      // A cor de Viagens é a da área de deslocamento: o bloco não se confunde com o evento.
      palette: 'teal',
      icon: occurrence.icon,
      sourceId: occurrence.sourceId,
      navigable: false,
      meta: {},
    });
  }
  return blocks;
}

/**
 * Itens que a grade desenha: as ocorrências do feed com a hora de parede do **fuso do usuário**
 * em pt-BR no título (o adaptador não expõe `eventTimeFormat`) mais os blocos de deslocamento.
 * A hora é a mesma em que o FullCalendar posiciona o bloco; item de outro fuso leva a marca
 * curta da origem (QA-2-09), para o rótulo e a posição concordarem. Dia inteiro vai sem hora.
 */
export function timeGridItems(
  items: readonly AgendaOccurrence[],
  displayTimeZone: string,
  t: Translate,
): AgendaOccurrence[] {
  const timed = items
    .filter((occurrence) => !occurrence.allDay)
    .map((occurrence) => {
      const zone =
        occurrence.timeZone === displayTimeZone ? '' : ` · ${shortZoneLabel(occurrence.timeZone)}`;
      return {
        ...occurrence,
        title: `${timeInZone(occurrence.start, displayTimeZone)}–${timeInZone(
          occurrence.end,
          displayTimeZone,
        )} ${occurrence.title}${zone}`,
      };
    });
  const allDay = items.filter((occurrence) => occurrence.allDay);
  return [...travelOccurrences(items, t), ...allDay, ...timed];
}

/* ---------- Props ---------- */

export interface WeekViewProps {
  readonly items: readonly AgendaOccurrence[];
  /** Dia de referência (`AAAA-MM-DD`): define a semana que a grade mostra. */
  readonly date: string;
  /** Fuso do usuário, para a lista de 360 px e a marca de fuso (2.2 e 7.5). */
  readonly timeZone: string;
  /** `weekStartsOn` de Configurações (3.6); domingo como padrão. */
  readonly weekStartsOn?: number | undefined;
  /** Rótulo do período no anúncio; sem ele, o período é montado daqui. */
  readonly periodLabel?: string | undefined;
  readonly loading?: boolean | undefined;
  readonly error?: unknown;
  readonly onRetry?: (() => void) | undefined;
  readonly truncated?: boolean | undefined;
  readonly onOpenAgenda?: (() => void) | undefined;
  /** Abre o diálogo de novo evento no dia pedido (clique num horário vazio). */
  readonly onCreate?: ((day: string) => void) | undefined;
  /** Abre um dia na visão de dia (7.7: o bloco do dia no celular). */
  readonly onOpenDay?: ((day: string) => void) | undefined;
  readonly onOpen?: ((occurrence: AgendaOccurrence) => void) | undefined;
  /** Nomes dos calendários, para o nome acessível do evento (7.6). */
  readonly sourceLabels?: ReadonlyMap<string, string> | undefined;
  /** Escrita do arrastar/redimensionar, ligada pela casca ao `useMoveEvent` (2.8, 2.10). */
  readonly onMove?: MoveHandler | undefined;
  /** Tarefa solta no painel vira bloco: a casca abre o diálogo (fase 6, 2.7). */
  readonly onDropTask?: ((drop: ExternalDrop) => void) | undefined;
}

export interface TimeGridViewProps extends WeekViewProps {
  readonly mode: 'week' | 'day';
  readonly weekStartsOn: number;
}

/* ---------- Lista de 360 px e de teclado (7.6 e 7.7) ---------- */

interface DayItemsProps {
  readonly items: readonly AgendaOccurrence[];
  readonly timeZone: string;
  readonly sourceLabels: ReadonlyMap<string, string> | undefined;
  readonly onOpen: ((occurrence: AgendaOccurrence) => void) | undefined;
  /** No dia a lista é de horários: cada hora ganha o seu título (7.7). */
  readonly withHours: boolean;
}

interface DayRow {
  readonly occurrence: AgendaOccurrence;
  /** Hora de parede do início (`HH`), quando a lista é de horários e o item tem hora. */
  readonly hour: string | null;
  /** Verdadeiro no primeiro item de cada hora: é onde o título da hora entra. */
  readonly startsHour: boolean;
  readonly travel: string | null;
}

function buildRows(
  items: readonly AgendaOccurrence[],
  timeZone: string,
  withHours: boolean,
  t: Translate,
): DayRow[] {
  let previous: string | null = null;
  return items.map((occurrence) => {
    const minutes = travelMinutesOf(occurrence);
    // A hora é a do relógio do usuário, como o dia do agrupamento (2.2).
    const hour =
      withHours && !occurrence.allDay ? timeInZone(occurrence.start, timeZone).slice(0, 2) : null;
    const startsHour = hour !== null && hour !== previous;
    if (hour !== null) previous = hour;
    return {
      occurrence,
      hour,
      startsHour,
      travel:
        minutes === null
          ? null
          : t('calendar.timeGrid.travelBefore', { minutes, title: occurrence.title }),
    };
  });
}

function DayItems({ items, timeZone, sourceLabels, onOpen, withHours }: DayItemsProps) {
  const t = useT();
  if (items.length === 0) {
    return <p className="pl-1 text-2xs text-ink-3">{t('calendar.timeGrid.emptyDay')}</p>;
  }

  const rows = buildRows(items, timeZone, withHours, t);
  return (
    <ul className="grid min-w-0 gap-1.5">
      {rows.map((row) => (
        <li key={occurrenceKey(row.occurrence)} className="grid min-w-0 gap-0.5">
          {row.startsHour && row.hour !== null ? (
            <h4 className="text-2xs font-medium tracking-wide text-ink-3 tabular-nums uppercase">
              {t('calendar.timeGrid.hourHeading', { hour: Number(row.hour) })}
            </h4>
          ) : null}
          {row.travel === null ? null : <p className="pl-1 text-2xs text-ink-3">{row.travel}</p>}
          <AgendaItem
            occurrence={row.occurrence}
            displayTimeZone={timeZone}
            sourceLabel={occurrenceSourceLabel(row.occurrence, sourceLabels)}
            onOpen={onOpen}
          />
        </li>
      ))}
    </ul>
  );
}

/* ---------- Grade ---------- */

function periodOf(days: readonly string[]): string {
  const first = days[0];
  const last = days[days.length - 1];
  if (first === undefined) return '';
  if (last === undefined || last === first) {
    return formatDateLong(dayInstant(first), { weekday: true });
  }
  return `${formatDate(dayInstant(first))} – ${formatDate(dayInstant(last))}`;
}

export function TimeGridView({
  mode,
  items,
  date,
  timeZone,
  weekStartsOn,
  periodLabel: label,
  loading = false,
  error,
  onRetry,
  truncated = false,
  onOpenAgenda,
  onCreate,
  onOpenDay,
  onOpen,
  sourceLabels,
  onMove,
  onDropTask,
}: TimeGridViewProps) {
  const t = useT();
  const days = useMemo(
    () => (mode === 'week' ? weekDays(date, weekStartsOn) : [date]),
    [mode, date, weekStartsOn],
  );
  const byDay = useMemo(() => {
    const map = new Map<string, readonly AgendaOccurrence[]>();
    for (const group of groupByDay(items, timeZone)) map.set(group.day, group.items);
    return map;
  }, [items, timeZone]);
  const gridInputs = useMemo(() => timeGridItems(items, timeZone, t), [items, timeZone, t]);
  const drag = useCalendarDrag({ items, timeZone, onMove });
  const gridHintId = useId();

  // Nome acessível dos eventos da grade (7.6, REV-2-07): o FullCalendar não gera nenhum.
  const eventLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const occurrence of items) {
      map.set(
        `${occurrence.kind}:${occurrence.id}:${occurrence.occurrenceAt}`,
        agendaItemLabel({
          occurrence,
          displayTimeZone: timeZone,
          sourceLabel: occurrenceSourceLabel(occurrence, sourceLabels),
          t,
        }),
      );
    }
    return map;
  }, [items, sourceLabels, t, timeZone]);
  const eventLabel = useCallback(
    (ref: OccurrenceRef) => eventLabels.get(`${ref.kind}:${ref.id}:${ref.occurrenceAt}`) ?? null,
    [eventLabels],
  );

  // "Agora" fixado na montagem, como na grade de mês: o dia de hoje não muda sozinho.
  const [today] = useState(() => localDay(Date.now(), timeZone));

  const heading =
    mode === 'week' ? t('calendar.timeGrid.week.label') : t('calendar.timeGrid.day.label');
  const period = label ?? periodOf(days);
  const announcement = t('calendar.views.announce', {
    period,
    summary: agendaSummary(items, t),
  });
  const emptyHint =
    mode === 'week' ? t('calendar.timeGrid.week.emptyHint') : t('calendar.timeGrid.day.emptyHint');

  const handleEventClick = (ref: OccurrenceRef): void => {
    const found = occurrenceFromRef(ref, items);
    if (found !== null) {
      onOpen?.(found);
      return;
    }
    // Bloco de deslocamento: não é ocorrência do feed, mas o clique abre o evento que ele
    // antecede (o id é o mesmo e o deslocamento diz quanto antes ele começa).
    const ahead = items.find(
      (item) =>
        item.kind === ref.kind &&
        item.id === ref.id &&
        item.start - (item.meta.travelMinutes ?? 0) * MINUTE_MS === ref.occurrenceAt,
    );
    if (ahead !== undefined) onOpen?.(ahead);
  };

  const handleSelect = (range: SelectedRange): void => {
    onCreate?.(localDay(range.from, timeZone));
  };

  return (
    <section
      aria-label={heading}
      aria-busy={loading || drag.pending || undefined}
      aria-describedby={gridHintId}
      data-view={mode}
      className="grid min-w-0 gap-3"
    >
      {/* Período e contagem no aria-live, como o contrato pede (7.6). */}
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
      {/* Depois de arrastar: onde o evento ficou, ou que o gesto foi descartado. */}
      <p aria-live="polite" aria-atomic="true" className="sr-only" data-drag-announcement>
        {drag.announcement}
      </p>

      {error !== undefined ? (
        <LoadError
          title={t('calendar.views.errorTitle')}
          error={error}
          onRetry={() => {
            onRetry?.();
          }}
        />
      ) : loading && items.length === 0 ? (
        <div role="status" aria-label={t('calendar.views.loading')} className="grid gap-1.5">
          {Array.from({ length: 6 }, (_, row) => (
            <Skeleton key={row} shape="block" className="h-12" />
          ))}
        </div>
      ) : (
        <>
          {items.length === 0 ? (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-dashed border-line-strong bg-surface-2 px-3 py-2">
              <span className="min-w-0 flex-1 text-sm text-ink-2">{emptyHint}</span>
              {onCreate === undefined ? null : (
                <Button
                  size="sm"
                  onClick={() => {
                    onCreate(date);
                  }}
                >
                  {t('calendar.views.emptyAction')}
                </Button>
              )}
            </div>
          ) : null}

          {loading ? (
            <span role="status" className="text-sm text-ink-3">
              {t('calendar.views.loading')}
            </span>
          ) : null}

          {/* Grade do FullCalendar: de sm para cima (7.7). A altura vem da opção `height`
              (`auto`, QA-2-02); o `min-h` garante painel visível e o teto evita uma página
              de 24 h inteira. */}
          <div
            className={cn(
              'hidden min-w-0 rounded-lg border border-line bg-surface p-2 sm:block sm:min-h-96 sm:max-h-[75dvh] sm:overflow-y-auto',
              TIME_GRID_THEME_CLASSES,
            )}
          >
            <CalendarSurface
              items={gridInputs}
              view={mode}
              date={date}
              timeZone={timeZone}
              weekStartsOn={weekStartsOn}
              editable={drag.editable}
              selectable={onCreate !== undefined}
              eventLabel={eventLabel}
              {...(onOpen === undefined ? {} : { onEventClick: handleEventClick })}
              {...(drag.editable ? { onEventChange: drag.handleChange } : {})}
              {...(onCreate === undefined ? {} : { onSelect: handleSelect })}
              {...(onDropTask === undefined ? {} : { droppable: true, onDrop: onDropTask })}
            />
          </div>

          {/* 360 px: semana como lista de dias, dia como lista de horários (7.7). */}
          <div className="grid min-w-0 gap-4 sm:hidden">
            {days.map((day) => {
              const dayItems = byDay.get(day) ?? [];
              const dayLabel = formatDateLong(dayInstant(day), { weekday: true });
              const summary = agendaSummary(dayItems, t);
              return (
                <section
                  key={day}
                  aria-label={t('calendar.timeGrid.dayBlockLabel', { date: dayLabel, summary })}
                  data-day={day}
                  data-today={day === today ? 'true' : undefined}
                  className="grid min-w-0 gap-1.5 rounded-md border border-line bg-surface px-2 py-2 data-[today=true]:border-area-deep"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 className="min-w-0 flex-1 text-sm font-medium text-ink">{dayLabel}</h3>
                    <span className="text-2xs text-ink-3">{summary}</span>
                    {onOpenDay === undefined || mode === 'day' ? null : (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          onOpenDay(day);
                        }}
                      >
                        {t('calendar.timeGrid.openDay')}
                      </Button>
                    )}
                  </div>
                  <DayItems
                    items={dayItems}
                    timeZone={timeZone}
                    sourceLabels={sourceLabels}
                    onOpen={onOpen}
                    withHours={mode === 'day'}
                  />
                </section>
              );
            })}
          </div>

          {truncated ? (
            <p className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-ink-2">
              <span className="min-w-0 flex-1">{t('calendar.views.truncated')}</span>
              {onOpenAgenda === undefined ? null : (
                <Button variant="ghost" size="sm" onClick={onOpenAgenda}>
                  {t('calendar.views.truncatedAction')}
                </Button>
              )}
            </p>
          ) : null}

          {/* O gesto nunca é o único caminho: teclado e celular têm o que fazer (7.6/7.7). */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-ink-3">
            <p className="min-w-0 flex-1">
              {drag.editable ? t('calendar.timeGrid.dragHint') : t('calendar.timeGrid.touchHint')}
            </p>
            <p id={gridHintId} className="min-w-0">
              {t('calendar.timeGrid.gridHint')}
            </p>
            {onOpenAgenda === undefined ? null : (
              <Button variant="ghost" size="sm" onClick={onOpenAgenda}>
                {t('calendar.views.openAgenda')}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** Semana: `timeGridWeek` pelo adaptador, com o período recebido da casca. */
export function WeekView({ weekStartsOn = 0, ...rest }: WeekViewProps) {
  return <TimeGridView {...rest} mode="week" weekStartsOn={weekStartsOn} />;
}
