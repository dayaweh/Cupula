import type { AgendaOccurrence } from '@cupula/contracts';
import { FORMAT_LOCALE, TIME_ZONE, formatDateLong } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, Skeleton, cn } from '@cupula/ui';
import { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { LoadError } from '../../query-state.tsx';
import {
  AREA_BY_PALETTE,
  agendaItemLabel,
  agendaSummary,
  occurrenceSourceLabel,
  shortZoneLabel,
  timeInZone,
} from '../agenda-item.tsx';
import {
  CalendarSurface,
  localDay,
  type CalendarWindow,
  type ExternalDrop,
  type OccurrenceRef,
  type SelectedRange,
} from '../fullcalendar-adapter.tsx';
import { dayInstant, groupByDay } from './agenda-view.tsx';

/**
 * Grade de mês (contrato da fase 2, seções 7.2, 7.3, 7.4, 7.5, 7.6 e 7.7).
 *
 * A grade em si é o FullCalendar, montado pelo adaptador da D1 (`fullcalendar-adapter.tsx`):
 * nenhuma chamada de API aqui, só tradução de `AgendaOccurrence` e repasse de gestos. O
 * spike P1 mostrou que o FullCalendar **não** entrega teclado nem `aria-live` próprios
 * (`docs/seguranca/fase-2-spike-csp.md`, seção 7), então esta tela acrescenta:
 *
 * - anúncio `aria-live` do período (`Novembro de 2026, 12 eventos, 4 tarefas`);
 * - a lista de dias do mês em 360 px (7.7) com navegação por setas/Home/End e foco
 *   roving — é a via de teclado do mês enquanto a grade do FullCalendar não aceita
 *   `tabindex` nas células (a visão de agenda continua sendo a visão acessível oficial);
 * - identidade por fonte (7.4) sobre as classes que o adaptador põe em cada evento:
 *   paleta vira `data-area` e as cores saem de `--area-*` (nunca `#RRGGBB`). A grade
 *   do FullCalendar não aceita conteúdo próprio pelo adaptador, então o ícone da fonte
 *   viaja no chip da visão de agenda (`AgendaItem`), que é a visão acessível oficial;
 *   na grade, a cor nunca aparece sozinha porque cada chip leva o tipo no nome lido e a
 *   hora de parede em pt-BR no título.
 *
 * O dia inteiro chega como data local (nunca como instante cru, 2.2) e a rotina, que é
 * bloco de horário (decisão do dono, pergunta 4), cai no chip com hora igual a um evento.
 */

/* ---------- CSS de token para os eventos do FullCalendar (7.4) ---------- */
/*
 * O adaptador marca cada evento com `fc-agenda-item`, `fc-agenda-<tipo>` e
 * `fc-agenda-palette-<paleta>`, e pede fundo transparente de propósito. Aqui as classes
 * do adaptador viram as variáveis `--area-*` do design system (2.3): nada de cor fixa e
 * nada de `<style>` inline — o CSS sai do Tailwind, que lê estes literais.
 */
const GRID_THEME_CLASSES = [
  '[--fc-border-color:var(--line)]',
  '[--fc-page-bg-color:var(--surface)]',
  '[--fc-neutral-bg-color:var(--surface-2)]',
  '[--fc-today-bg-color:var(--area-calendar-wash)]',
  '[--fc-highlight-color:var(--area-calendar-wash)]',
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
  '[&_.fc-daygrid-day-number]:px-1.5 [&_.fc-daygrid-day-number]:text-xs',
  '[&_.fc-daygrid-day-number]:text-ink-2',
  '[&_.fc-col-header-cell-cushion]:py-1 [&_.fc-col-header-cell-cushion]:text-xs',
  '[&_.fc-col-header-cell-cushion]:font-medium [&_.fc-col-header-cell-cushion]:text-ink-3',
  '[&_.fc-event]:rounded-sm [&_.fc-event]:text-2xs',
  '[&_.fc-more-link]:text-2xs',
  // A grade recebe o fuso do usuário (QA-2-09), então a hora que o FullCalendar desenha é a
  // mesma do título; ela fica oculta porque o título já traz a hora em pt-BR com o fuso de
  // origem — repetir aqui duplicaria o horário no chip.
  '[&_.fc-event-time]:hidden',
].join(' ');

/* ---------- Datas do mês ---------- */

const MONTH_YEAR_FORMAT = new Intl.DateTimeFormat(FORMAT_LOCALE, {
  month: 'long',
  year: 'numeric',
  timeZone: TIME_ZONE,
});

const SHORT_WEEKDAY_FORMAT = new Intl.DateTimeFormat(FORMAT_LOCALE, {
  weekday: 'short',
  timeZone: TIME_ZONE,
});

interface MonthParts {
  readonly year: number;
  readonly month: number;
}

function monthParts(day: string): MonthParts {
  const match = /^(\d{4})-(\d{2})/.exec(day);
  if (match === null) {
    const now = new Date();
    return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
  }
  return { year: Number(match[1]), month: Number(match[2]) };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Todos os dias do mês de `date`, de `AAAA-MM-01` ao último dia (7.7). */
export function monthDays(date: string): string[] {
  const { year, month } = monthParts(date);
  const total = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: total }, (_, index) => `${year}-${pad(month)}-${pad(index + 1)}`);
}

function monthLabel(day: string): string {
  return MONTH_YEAR_FORMAT.format(new Date(dayInstant(day)));
}

/* ---------- Props ---------- */

export interface MonthViewProps {
  readonly items: readonly AgendaOccurrence[];
  /** Dia de referência (`AAAA-MM-DD`): define o mês que a grade mostra. */
  readonly date: string;
  /** Fuso do usuário, para agrupar e para a marca de fuso (7.5). */
  readonly timeZone: string;
  /** `weekStartsOn` de Configurações (3.6); domingo como padrão. */
  readonly weekStartsOn?: number | undefined;
  /** Rótulo do período no anúncio; sem ele, "novembro de 2026" é montado daqui. */
  readonly periodLabel?: string | undefined;
  readonly loading?: boolean | undefined;
  readonly error?: unknown;
  readonly onRetry?: (() => void) | undefined;
  readonly truncated?: boolean | undefined;
  readonly onOpenAgenda?: (() => void) | undefined;
  /** Abre o diálogo de novo evento no dia pedido (clique na célula ou no estado vazio). */
  readonly onCreate?: ((day: string) => void) | undefined;
  /** Abre um dia na visão de dia (7.7: o toque no dia no celular). */
  readonly onOpenDay?: ((day: string) => void) | undefined;
  readonly onOpen?: ((occurrence: AgendaOccurrence) => void) | undefined;
  readonly onWindowChange?: ((window: CalendarWindow) => void) | undefined;
  /** Nomes dos calendários, para o nome acessível do evento (7.6). */
  readonly sourceLabels?: ReadonlyMap<string, string> | undefined;
  /** Tarefa solta no mês cai às 09:00: a casca abre o diálogo do bloco (fase 6, 7.7). */
  readonly onDropTask?: ((drop: ExternalDrop) => void) | undefined;
}

function occurrenceFromRef(
  ref: OccurrenceRef,
  items: readonly AgendaOccurrence[],
): AgendaOccurrence | null {
  return (
    items.find(
      (item) =>
        item.kind === ref.kind && item.id === ref.id && item.occurrenceAt === ref.occurrenceAt,
    ) ?? null
  );
}

const MAX_DOTS = 6;

export function MonthView({
  items,
  date,
  timeZone,
  weekStartsOn = 0,
  periodLabel,
  loading = false,
  error,
  onRetry,
  truncated = false,
  onOpenAgenda,
  onCreate,
  onOpenDay,
  onOpen,
  onWindowChange,
  sourceLabels,
  onDropTask,
}: MonthViewProps) {
  const t = useT();
  const groups = useMemo(() => groupByDay(items, timeZone), [items, timeZone]);
  const days = useMemo(() => monthDays(date), [date]);
  /*
   * A grade do FullCalendar recebe o mesmo fuso do usuário (QA-2-09) e por isso posiciona o
   * bloco na hora do título em pt-BR. Item de outro fuso leva a marca curta da origem
   * ("· Lisbon"), então o rótulo e a posição concordam e a hora não parece local.
   * Dia inteiro não recebe prefixo.
   */
  const gridItems = useMemo(
    () =>
      items.map((occurrence) => {
        if (occurrence.allDay) return occurrence;
        const when = timeInZone(occurrence.start, timeZone);
        const zone =
          occurrence.timeZone === timeZone ? '' : ` · ${shortZoneLabel(occurrence.timeZone)}`;
        return { ...occurrence, title: `${when} ${occurrence.title}${zone}` };
      }),
    [items, timeZone],
  );
  const byDay = useMemo(() => {
    const map = new Map<string, readonly AgendaOccurrence[]>();
    for (const group of groups) map.set(group.day, group.items);
    return map;
  }, [groups]);

  // "Agora" fixado na montagem, como no cartão de lembretes: o dia de hoje não muda
  // sozinho enquanto a pessoa olha o mês.
  const [today] = useState(() => localDay(Date.now(), timeZone));

  const [focusDay, setFocusDay] = useState<string>(() =>
    days.includes(today) ? today : (days[0] ?? date),
  );
  const dayButtons = useRef(new Map<string, HTMLButtonElement>());
  const rovingDay = days.includes(focusDay) ? focusDay : (days[0] ?? date);
  const gridHintId = useId();

  /*
   * Nomes acessíveis da grade do FullCalendar (7.6, REV-2-07): o evento leva o rótulo do
   * contrato ("10:00–11:00, Dentista, evento do calendário Pessoal") e a célula do dia leva o
   * resumo do dia. O `calendar.views.month.dayLabel` é o mesmo da lista de 360 px.
   */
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

  const dayCellLabel = useCallback(
    (day: string) =>
      t('calendar.views.month.dayLabel', {
        date: formatDateLong(dayInstant(day), { weekday: true }),
        summary: agendaSummary(byDay.get(day) ?? [], t),
      }),
    [byDay, t],
  );

  const announcement = t('calendar.views.announce', {
    period: periodLabel ?? monthLabel(date),
    summary: agendaSummary(items, t),
  });

  const moveFocus = (next: string | undefined): void => {
    if (next === undefined) return;
    setFocusDay(next);
    dayButtons.current.get(next)?.focus();
  };

  const handleDayKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      event.preventDefault();
      moveFocus(days[index + 1]);
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      event.preventDefault();
      moveFocus(days[index - 1]);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      moveFocus(days[0]);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      moveFocus(days[days.length - 1]);
    }
  };

  const handleEventClick = (ref: OccurrenceRef): void => {
    const found = occurrenceFromRef(ref, items);
    if (found !== null) onOpen?.(found);
  };

  const handleSelect = (range: SelectedRange): void => {
    onCreate?.(localDay(range.from, timeZone));
  };

  return (
    <section
      aria-label={t('calendar.views.month.label')}
      aria-busy={loading || undefined}
      aria-describedby={gridHintId}
      className="grid min-w-0 gap-3"
    >
      {/* Período e contagem no aria-live, como o contrato pede (7.6). */}
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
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
          {Array.from({ length: 5 }, (_, row) => (
            <div key={row} className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: 7 }, (_, column) => (
                <Skeleton key={column} shape="block" className="h-16" />
              ))}
            </div>
          ))}
        </div>
      ) : (
        <>
          {items.length === 0 ? (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-dashed border-line-strong bg-surface-2 px-3 py-2">
              <span className="min-w-0 flex-1 text-sm text-ink-2">
                {t('calendar.views.month.emptyHint')}
              </span>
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
              (`auto`, QA-2-02); o `min-h` garante painel visível mesmo com o mês vazio. */}
          <div
            className={cn(
              'hidden min-w-0 rounded-lg border border-line bg-surface p-2 sm:block sm:min-h-96',
              GRID_THEME_CLASSES,
            )}
          >
            <CalendarSurface
              items={gridItems}
              view="month"
              date={date}
              timeZone={timeZone}
              weekStartsOn={weekStartsOn}
              selectable={onCreate !== undefined}
              eventLabel={eventLabel}
              dayCellLabel={dayCellLabel}
              {...(onWindowChange === undefined ? {} : { onWindowChange })}
              {...(onOpen === undefined ? {} : { onEventClick: handleEventClick })}
              {...(onCreate === undefined ? {} : { onSelect: handleSelect })}
              {...(onDropTask === undefined ? {} : { droppable: true, onDrop: onDropTask })}
            />
          </div>

          {/* Atalho explícito para a visão acessível: a grade não tem setas por célula (7.6). */}
          <div className="hidden flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-ink-3 sm:flex">
            <p id={gridHintId} className="min-w-0 flex-1">
              {t('calendar.views.month.gridHint')}
            </p>
            {onOpenAgenda === undefined ? null : (
              <Button variant="ghost" size="sm" onClick={onOpenAgenda}>
                {t('calendar.views.openAgenda')}
              </Button>
            )}
          </div>

          {/* Mês em 360 px: um dia por linha, com pontos de cor (7.7). */}
          <div className="grid min-w-0 gap-1 sm:hidden">
            {days.map((day, index) => {
              const dayItems = byDay.get(day) ?? [];
              const label = t('calendar.views.month.dayLabel', {
                date: formatDateLong(dayInstant(day), { weekday: true }),
                summary: agendaSummary(dayItems, t),
              });
              return (
                <button
                  key={day}
                  type="button"
                  ref={(node) => {
                    if (node === null) dayButtons.current.delete(day);
                    else dayButtons.current.set(day, node);
                  }}
                  tabIndex={day === rovingDay ? 0 : -1}
                  aria-label={label}
                  aria-current={day === today ? 'date' : undefined}
                  data-day={day}
                  data-today={day === today ? 'true' : undefined}
                  onClick={() => {
                    setFocusDay(day);
                    onOpenDay?.(day);
                  }}
                  onFocus={() => {
                    setFocusDay(day);
                  }}
                  onKeyDown={(event) => {
                    handleDayKeyDown(event, index);
                  }}
                  className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left text-sm text-ink-2 tabular-nums transition-colors duration-(--dur-1) ease-soft hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-action aria-[current=date]:bg-area-soft aria-[current=date]:font-semibold aria-[current=date]:text-area-deep"
                >
                  <span aria-hidden="true" className="w-7 shrink-0 text-2xs text-ink-3 uppercase">
                    {SHORT_WEEKDAY_FORMAT.format(new Date(dayInstant(day))).replace('.', '')}
                  </span>
                  <span aria-hidden="true" className="w-6 shrink-0 text-right">
                    {Number(day.slice(8, 10))}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    {dayItems.length === 0 ? (
                      <span aria-hidden="true" className="text-2xs text-ink-3">
                        {t('calendar.views.month.emptyDay')}
                      </span>
                    ) : (
                      <>
                        {dayItems.slice(0, MAX_DOTS).map((occurrence) => (
                          <span
                            key={`${occurrence.kind}:${occurrence.id}:${occurrence.occurrenceAt}`}
                            aria-hidden="true"
                            data-kind={occurrence.kind}
                            data-palette={occurrence.palette}
                            data-area={AREA_BY_PALETTE[occurrence.palette]}
                            className="size-2.5 shrink-0 rounded-full bg-area-mid"
                          />
                        ))}
                        {dayItems.length > MAX_DOTS ? (
                          <span aria-hidden="true" className="text-2xs text-ink-3">
                            {t('calendar.views.month.more', { count: dayItems.length - MAX_DOTS })}
                          </span>
                        ) : null}
                      </>
                    )}
                  </span>
                </button>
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

          {/* Dica de teclado: a grade aceita Tab nos eventos, mas o dia é aberto pela lista. */}
          <p className="text-2xs text-ink-3 sm:hidden">{t('calendar.views.month.compactHint')}</p>
        </>
      )}
    </section>
  );
}
