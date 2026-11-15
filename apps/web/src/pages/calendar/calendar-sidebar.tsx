import {
  CALENDAR_PALETTES,
  calendarPaletteSchema,
  type AgendaSourceId,
  type CalendarPalette,
  type CalendarSummary,
} from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
  Button,
  Checkbox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  IconButton,
  Separator,
  Skeleton,
  type AreaId,
} from '@cupula/ui';
import {
  AlarmClock,
  CalendarDays,
  ListChecks,
  Palette,
  SquareCheck,
  type LucideIcon,
} from 'lucide-react';
import { useId } from 'react';

/*
 * Barra lateral do calendário (contrato da fase 2, seções 2.3, 3.6, 7.2 e 7.4).
 *
 * Duas listas curtas: os **calendários** do usuário (visibilidade e cor) e as
 * **fontes** do feed (o `hiddenSources` das preferências). A cor nunca é o único
 * indício: cada paleta vira `data-area` sobre os tokens `--area-*` que já existem,
 * e cada fonte carrega o seu ícone (7.4).
 *
 * O componente é só de apresentação: as mutações ficam na casca, que é quem
 * conhece os hooks e os avisos de erro.
 */

/**
 * Paletas do contrato → área do design system cujos tokens carregam a cor. É o
 * mapa que evita `#RRGGBB` no dado e reaproveita o contraste já validado (2.3).
 */
export const PALETTE_AREA: Readonly<Record<CalendarPalette, AreaId>> = {
  blue: 'calendar',
  amber: 'notes',
  orange: 'goals',
  green: 'finance',
  violet: 'projects',
  red: 'people',
  teal: 'travel',
  magenta: 'dreams',
};

const PALETTE_LABEL_KEY = {
  blue: 'calendar.shell.palettes.blue',
  amber: 'calendar.shell.palettes.amber',
  orange: 'calendar.shell.palettes.orange',
  green: 'calendar.shell.palettes.green',
  violet: 'calendar.shell.palettes.violet',
  red: 'calendar.shell.palettes.red',
  teal: 'calendar.shell.palettes.teal',
  magenta: 'calendar.shell.palettes.magenta',
} as const satisfies Record<CalendarPalette, MessageKey>;

/** Identidade das fontes do feed: ícone por fonte e área que dá a cor (7.4). */
export const SOURCE_ICON: Readonly<Record<AgendaSourceId, LucideIcon>> = {
  events: CalendarDays,
  tasks: SquareCheck,
  routines: ListChecks,
  reminders: AlarmClock,
};

export const SOURCE_AREA: Readonly<Record<AgendaSourceId, AreaId>> = {
  events: 'calendar',
  tasks: 'goals',
  routines: 'finance',
  reminders: 'notes',
};

export const SOURCE_LABEL_KEY = {
  events: 'calendar.shell.sourceEvents',
  tasks: 'calendar.shell.sourceTasks',
  routines: 'calendar.shell.sourceRoutines',
  reminders: 'calendar.shell.sourceReminders',
} as const satisfies Record<AgendaSourceId, MessageKey>;

const SOURCE_IDS: readonly AgendaSourceId[] = ['events', 'tasks', 'routines', 'reminders'];

export interface CalendarSidebarProps {
  readonly calendars: readonly CalendarSummary[];
  readonly calendarsLoading: boolean;
  readonly calendarsError: boolean;
  readonly onRetryCalendars: () => void;
  /** Calendário com escrita em andamento: só ele fica desabilitado. */
  readonly busyCalendarId: string | null;
  readonly onToggleCalendar: (calendar: CalendarSummary, visible: boolean) => void;
  readonly onChangePalette: (calendar: CalendarSummary, palette: CalendarPalette) => void;
  readonly hiddenSources: readonly AgendaSourceId[];
  readonly sourcesBusy: boolean;
  readonly onToggleSource: (source: AgendaSourceId) => void;
}

const rowClass =
  'flex min-h-9 items-center gap-2 rounded-md px-1 transition-[background-color] duration-(--dur-1) ease-soft hover:bg-surface-2';

export function CalendarSidebar({
  calendars,
  calendarsLoading,
  calendarsError,
  onRetryCalendars,
  busyCalendarId,
  onToggleCalendar,
  onChangePalette,
  hiddenSources,
  sourcesBusy,
  onToggleSource,
}: CalendarSidebarProps) {
  const t = useT();
  // Duas instâncias convivem (coluna fixa e gaveta do celular): os ids precisam ser únicos.
  const prefix = useId();
  const calendarsTitleId = `${prefix}-calendarios`;
  const sourcesTitleId = `${prefix}-fontes`;

  return (
    <div className="grid gap-4">
      <section aria-labelledby={calendarsTitleId} className="grid gap-2">
        <h2
          id={calendarsTitleId}
          className="px-1 text-2xs font-medium tracking-wide text-ink-3 uppercase"
        >
          {t('calendar.shell.calendars')}
        </h2>

        {calendarsLoading ? (
          <div
            role="status"
            aria-label={t('calendar.shell.calendarsLoading')}
            className="grid gap-2"
          >
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : calendarsError ? (
          <div role="alert" className="grid justify-items-start gap-2 px-1 py-1 text-sm text-ink-2">
            <p>{t('calendar.shell.calendarsError')}</p>
            <Button variant="secondary" size="sm" onClick={onRetryCalendars}>
              {t('common.retry')}
            </Button>
          </div>
        ) : calendars.length === 0 ? (
          <p className="px-1 text-sm text-ink-2">{t('calendar.shell.calendarsEmpty')}</p>
        ) : (
          <ul className="grid gap-0.5">
            {calendars.map((calendar) => {
              const checkboxId = `${prefix}-cal-${calendar.id}`;
              return (
                <li key={calendar.id} className={rowClass}>
                  <Checkbox
                    id={checkboxId}
                    size="sm"
                    checked={calendar.isVisible}
                    disabled={busyCalendarId === calendar.id}
                    onCheckedChange={(checked) => {
                      onToggleCalendar(calendar, checked === true);
                    }}
                  />
                  <label
                    htmlFor={checkboxId}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1"
                  >
                    <span
                      aria-hidden="true"
                      data-area={PALETTE_AREA[calendar.palette]}
                      className="size-2.5 shrink-0 rounded-full bg-area-mid"
                    />
                    <span className="min-w-0 truncate text-md text-ink">{calendar.name}</span>
                  </label>
                  {calendar.isDefault ? (
                    <Badge tone="neutral" size="sm">
                      {t('calendar.shell.calendarDefault')}
                    </Badge>
                  ) : null}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <IconButton
                        label={t('calendar.shell.calendarColor', { name: calendar.name })}
                        size="sm"
                        className="size-8 max-sm:size-11"
                      >
                        <Palette aria-hidden="true" />
                      </IconButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuLabel>
                        {t('calendar.shell.calendarColorTitle')}
                      </DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        value={calendar.palette}
                        onValueChange={(value) => {
                          const palette = calendarPaletteSchema.safeParse(value);
                          if (palette.success) onChangePalette(calendar, palette.data);
                        }}
                      >
                        {CALENDAR_PALETTES.map((palette) => (
                          <DropdownMenuRadioItem key={palette} value={palette}>
                            <span
                              aria-hidden="true"
                              data-area={PALETTE_AREA[palette]}
                              className="size-2.5 shrink-0 rounded-full bg-area-mid"
                            />
                            {t(PALETTE_LABEL_KEY[palette])}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Separator />

      <section aria-labelledby={sourcesTitleId} className="grid gap-2">
        <h2
          id={sourcesTitleId}
          className="px-1 text-2xs font-medium tracking-wide text-ink-3 uppercase"
        >
          {t('calendar.shell.sources')}
        </h2>
        <ul className="grid gap-0.5">
          {SOURCE_IDS.map((source) => {
            const checkboxId = `${prefix}-fonte-${source}`;
            const Icon = SOURCE_ICON[source];
            const label = t(SOURCE_LABEL_KEY[source]);
            return (
              <li key={source} className={rowClass}>
                <Checkbox
                  id={checkboxId}
                  size="sm"
                  checked={!hiddenSources.includes(source)}
                  disabled={sourcesBusy}
                  onCheckedChange={() => {
                    onToggleSource(source);
                  }}
                />
                <label
                  htmlFor={checkboxId}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1"
                >
                  <span
                    aria-hidden="true"
                    data-area={SOURCE_AREA[source]}
                    className="grid size-6 shrink-0 place-items-center rounded-[7px] bg-area-soft text-area-deep [&_svg]:size-3.5"
                  >
                    <Icon />
                  </span>
                  <span className="min-w-0 truncate text-md text-ink">{label}</span>
                </label>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
