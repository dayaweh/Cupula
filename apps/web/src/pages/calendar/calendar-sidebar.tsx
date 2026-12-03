import {
  CALENDAR_PALETTES,
  LIMITS,
  calendarPaletteSchema,
  type AgendaSourceId,
  type CalendarPalette,
  type CalendarSummary,
  type GoogleStatus,
} from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  IconButton,
  Input,
  Select,
  Separator,
  Skeleton,
  type AreaId,
} from '@cupula/ui';
import {
  AlarmClock,
  CalendarDays,
  FolderKanban,
  ListChecks,
  Palette,
  Pencil,
  Plane,
  Plus,
  Sprout,
  SquareCheck,
  Trash2,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useId, useState, type ReactNode, type SyntheticEvent } from 'react';
import type { GoogleConflictView } from '../../api/google-hooks.ts';
import { GoogleStatusLine } from '../settings/google-status-line.tsx';
import { GoogleMirrorMark } from './google-mirror-mark.tsx';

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

export const SOURCE_ICON: Readonly<Record<AgendaSourceId, LucideIcon>> = {
  events: CalendarDays,
  tasks: SquareCheck,
  routines: ListChecks,
  reminders: AlarmClock,
  habits: Sprout,
  finance: Wallet,
  projects: FolderKanban,
  people: UsersRound,
  travel: Plane,
};

export const SOURCE_AREA: Readonly<Record<AgendaSourceId, AreaId>> = {
  events: 'calendar',
  tasks: 'goals',
  routines: 'finance',
  reminders: 'notes',
  habits: 'goals',
  finance: 'finance',
  projects: 'projects',
  people: 'people',
  travel: 'travel',
};

export const SOURCE_LABEL_KEY = {
  events: 'calendar.shell.sourceEvents',
  tasks: 'calendar.shell.sourceTasks',
  routines: 'calendar.shell.sourceRoutines',
  reminders: 'calendar.shell.sourceReminders',
  habits: 'calendar.shell.sourceHabits',
  finance: 'finance.calendar.source',
  projects: 'projetos.calendar.sourceProjects',
  people: 'people.calendar.source',
  travel: 'travel.agenda.source',
} as const satisfies Record<AgendaSourceId, MessageKey>;

const SOURCE_IDS: readonly AgendaSourceId[] = [
  'events',
  'tasks',
  'routines',
  'reminders',
  'habits',
  'finance',
  'projects',
  'people',
  'travel',
];

export interface CalendarGoogleSidebar {
  readonly status: GoogleStatus;
  readonly syncing: boolean;
  readonly onSyncNow: () => void;
  readonly conflicts?: readonly GoogleConflictView[] | undefined;
}

export interface CalendarSidebarProps {
  readonly calendars: readonly CalendarSummary[];
  readonly calendarsLoading: boolean;
  readonly calendarsError: boolean;
  readonly onRetryCalendars: () => void;
  readonly onCreateCalendar: () => void;
  readonly onEditCalendar: (calendar: CalendarSummary) => void;
  readonly onDeleteCalendar: (calendar: CalendarSummary) => void;
  readonly busyCalendarId: string | null;
  readonly onToggleCalendar: (calendar: CalendarSummary, visible: boolean) => void;
  readonly onChangePalette: (calendar: CalendarSummary, palette: CalendarPalette) => void;
  readonly hiddenSources: readonly AgendaSourceId[];
  readonly sourcesBusy: boolean;
  readonly onToggleSource: (source: AgendaSourceId) => void;
  readonly habitsInGrid: boolean;
  readonly onToggleHabitsInGrid: () => void;
  readonly google?: CalendarGoogleSidebar | null | undefined;
  readonly schedulePanel?: ReactNode | undefined;
}

const rowClass =
  'flex min-h-9 items-center gap-2 rounded-md px-1 transition-[background-color] duration-(--dur-1) ease-soft hover:bg-surface-2';

export function CalendarSidebar({
  calendars,
  calendarsLoading,
  calendarsError,
  onRetryCalendars,
  onCreateCalendar,
  onEditCalendar,
  onDeleteCalendar,
  busyCalendarId,
  onToggleCalendar,
  onChangePalette,
  hiddenSources,
  sourcesBusy,
  onToggleSource,
  habitsInGrid,
  onToggleHabitsInGrid,
  google = null,
  schedulePanel,
}: CalendarSidebarProps) {
  const t = useT();
  const prefix = useId();
  const calendarsTitleId = `${prefix}-calendarios`;
  const googleTitleId = `${prefix}-google`;
  const googleHelpId = `${prefix}-google-ajuda`;
  const sourcesTitleId = `${prefix}-fontes`;

  const googleActive = google !== null && google.status.status === 'connected';
  const syncHelp =
    google === null
      ? ''
      : !googleActive
        ? t('calendar.google.status.blocked')
        : google.syncing
          ? t('calendar.google.status.busy')
          : t('calendar.google.status.help');

  return (
    <div className="grid grid-cols-1 gap-4">
      <section aria-labelledby={calendarsTitleId} className="grid grid-cols-1 gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2
            id={calendarsTitleId}
            className="px-1 text-2xs font-medium tracking-wide text-ink-3 uppercase"
          >
            {t('calendar.shell.calendars')}
          </h2>
          <IconButton
            label={t('calendar.shell.newCalendar')}
            size="sm"
            className="size-8 max-sm:size-11"
            onClick={onCreateCalendar}
          >
            <Plus aria-hidden="true" />
          </IconButton>
        </div>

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
          <div className="grid justify-items-start gap-2 px-1 py-1">
            <p className="text-sm text-ink-2">{t('calendar.shell.calendarsEmpty')}</p>
            <p className="text-sm text-ink-3">{t('calendar.shell.calendarsEmptyHint')}</p>
            <Button variant="secondary" size="sm" onClick={onCreateCalendar}>
              {t('calendar.shell.calendarsEmptyAction')}
            </Button>
          </div>
        ) : (
          <ul className="grid gap-0.5">
            {calendars.map((calendar) => {
              const checkboxId = `${prefix}-cal-${calendar.id}`;
              const mirrored = calendar.origin === 'google';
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
                    <span className="min-w-0 truncate text-md text-ink">
                      <bdi>{calendar.name}</bdi>
                    </span>
                  </label>
                  <GoogleMirrorMark origin={calendar.origin} className="shrink-0" />
                  {mirrored && (!calendar.isVisible || !googleActive) ? (
                    <Badge tone="outline" size="sm">
                      {t('calendar.google.notSyncing')}
                    </Badge>
                  ) : null}
                  {calendar.isDefault ? (
                    <Badge tone="neutral" size="sm">
                      {t('calendar.shell.calendarDefault')}
                    </Badge>
                  ) : null}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <IconButton
                        label={t('calendar.shell.calendarActions', { name: calendar.name })}
                        size="sm"
                        className="size-8 max-sm:size-11"
                      >
                        <Palette aria-hidden="true" />
                      </IconButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onSelect={() => {
                          onEditCalendar(calendar);
                        }}
                      >
                        <Pencil aria-hidden="true" className="size-4" />
                        {t('calendar.shell.calendarRename')}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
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
                      <DropdownMenuSeparator />
                      {mirrored ? (
                        <p className="max-w-64 px-2.5 py-1.5 text-sm text-ink-3">
                          {t('calendar.shell.calendarDeleteGoogle')}
                        </p>
                      ) : (
                        <DropdownMenuItem
                          tone="danger"
                          onSelect={() => {
                            onDeleteCalendar(calendar);
                          }}
                        >
                          <Trash2 aria-hidden="true" className="size-4" />
                          {t('calendar.shell.calendarDelete')}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {google === null ? null : (
        <>
          <Separator />
          <section aria-labelledby={googleTitleId} className="grid justify-items-start gap-2">
            <h2
              id={googleTitleId}
              className="px-1 text-2xs font-medium tracking-wide text-ink-3 uppercase"
            >
              {t('calendar.google.status.title')}
            </h2>
            <div className="min-w-0 px-1">
              <GoogleStatusLine
                status={google.status}
                syncing={google.syncing}
                conflicts={google.conflicts ?? []}
              />
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="min-h-9 max-sm:min-h-11"
              loading={google.syncing}
              disabled={google.syncing || !googleActive}
              aria-describedby={googleHelpId}
              onClick={google.onSyncNow}
            >
              {google.syncing
                ? t('calendar.google.status.syncing')
                : t('calendar.google.status.syncNow')}
            </Button>
            <p id={googleHelpId} className="px-1 text-sm text-ink-3">
              {syncHelp}
            </p>
          </section>
        </>
      )}

      <Separator />

      <section aria-labelledby={sourcesTitleId} className="grid grid-cols-1 gap-2">
        <h2
          id={sourcesTitleId}
          className="px-1 text-2xs font-medium tracking-wide text-ink-3 uppercase"
        >
          {t('calendar.shell.sources')}
        </h2>
        <ul className="grid grid-cols-1 gap-0.5">
          {SOURCE_IDS.map((source) => {
            const checkboxId = `${prefix}-fonte-${source}`;
            const Icon = SOURCE_ICON[source];
            const label = t(SOURCE_LABEL_KEY[source]);
            const checked = source === 'habits' ? habitsInGrid : !hiddenSources.includes(source);
            return (
              <li key={source} className={rowClass}>
                <Checkbox
                  id={checkboxId}
                  size="sm"
                  checked={checked}
                  disabled={sourcesBusy}
                  onCheckedChange={() => {
                    if (source === 'habits') onToggleHabitsInGrid();
                    else onToggleSource(source);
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
                  {source === 'habits' ? (
                    <span className="shrink-0 text-2xs text-ink-3">
                      {t('goals.habits.gridHint')}
                    </span>
                  ) : null}
                </label>
              </li>
            );
          })}
        </ul>
      </section>

      {schedulePanel === undefined ? null : (
        <>
          <Separator />
          {schedulePanel}
        </>
      )}
    </div>
  );
}

export interface CalendarFormValues {
  readonly name: string;
  readonly palette: CalendarPalette;
}

export interface CalendarFormDialogProps {
  readonly mode: 'create' | 'rename';
  readonly initial: CalendarFormValues;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (values: CalendarFormValues) => void;
}

export function CalendarFormDialog({
  mode,
  initial,
  busy,
  onOpenChange,
  onSubmit,
}: CalendarFormDialogProps) {
  const t = useT();
  const [name, setName] = useState(initial.name);
  const [palette, setPalette] = useState<CalendarPalette>(initial.palette);
  const [error, setError] = useState<string | null>(null);

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError(t('calendar.shell.calendarNameRequired'));
      return;
    }
    setError(null);
    onSubmit({ name: trimmed, palette });
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        <form noValidate onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              {mode === 'create'
                ? t('calendar.shell.calendarCreateTitle')
                : t('calendar.shell.calendarRenameTitle')}
            </DialogTitle>
            <DialogDescription>{t('calendar.shell.calendarFormHint')}</DialogDescription>
          </DialogHeader>

          <Field label={t('calendar.shell.calendarName')} error={error ?? undefined}>
            <Input
              autoFocus
              value={name}
              maxLength={LIMITS.calendarName}
              dir="auto"
              placeholder={t('calendar.shell.calendarNamePlaceholder')}
              disabled={busy}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>

          <Field label={t('calendar.shell.calendarPalette')}>
            <Select
              value={palette}
              disabled={busy}
              onChange={(event) => {
                const parsed = calendarPaletteSchema.safeParse(event.target.value);
                if (parsed.success) setPalette(parsed.data);
              }}
            >
              {CALENDAR_PALETTES.map((item) => (
                <option key={item} value={item}>
                  {t(PALETTE_LABEL_KEY[item])}
                </option>
              ))}
            </Select>
          </Field>

          <DialogFooter>
            <Button
              variant="secondary"
              type="button"
              disabled={busy}
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={busy} disabled={busy}>
              {t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
