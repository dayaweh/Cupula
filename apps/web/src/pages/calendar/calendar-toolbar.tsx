import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  IconButton,
  Kbd,
  TabsList,
  TabsTrigger,
} from '@cupula/ui';
import {
  CalendarClock,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Keyboard,
  List,
  PanelLeft,
  Plus,
  type LucideIcon,
} from 'lucide-react';
import type { CalendarViewId } from './fullcalendar-adapter.tsx';

export const CALENDAR_VIEW_ORDER = [
  'month',
  'week',
  'day',
  'agenda',
] as const satisfies readonly CalendarViewId[];

const VIEW_ICON: Readonly<Record<CalendarViewId, LucideIcon>> = {
  month: CalendarDays,
  week: CalendarRange,
  day: CalendarClock,
  agenda: List,
};

export const VIEW_LABEL_KEY = {
  month: 'calendar.shell.viewMonth',
  week: 'calendar.shell.viewWeek',
  day: 'calendar.shell.viewDay',
  agenda: 'calendar.shell.viewAgenda',
} as const satisfies Record<CalendarViewId, MessageKey>;

const VIEW_SHORTCUT: Readonly<Record<CalendarViewId, string>> = {
  month: 'M',
  week: 'S',
  day: 'D',
  agenda: 'A',
};

interface ShortcutRow {
  readonly labelKey: MessageKey;
  readonly keys: readonly string[];
}

const SHORTCUTS: readonly ShortcutRow[] = [
  { labelKey: 'calendar.shell.shortcutPrevious', keys: ['PageUp'] },
  { labelKey: 'calendar.shell.shortcutNext', keys: ['PageDown'] },
  { labelKey: 'calendar.shell.shortcutToday', keys: ['T'] },
  { labelKey: 'calendar.shell.shortcutViewMonth', keys: ['M'] },
  { labelKey: 'calendar.shell.shortcutViewWeek', keys: ['S'] },
  { labelKey: 'calendar.shell.shortcutViewDay', keys: ['D'] },
  { labelKey: 'calendar.shell.shortcutViewAgenda', keys: ['A'] },
  { labelKey: 'calendar.shell.shortcutNewEvent', keys: ['N'] },
];

export interface CalendarToolbarProps {
  readonly periodLabel: string;
  readonly onPrevious: () => void;
  readonly onToday: () => void;
  readonly onNext: () => void;
  readonly onCreateEvent: () => void;
  readonly onOpenSidebar: () => void;
}

const mobileTarget = 'max-sm:size-11';

export function CalendarToolbar({
  periodLabel,
  onPrevious,
  onToday,
  onNext,
  onCreateEvent,
  onOpenSidebar,
}: CalendarToolbarProps) {
  const t = useT();

  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2">
        <div className="flex items-center gap-1">
          <IconButton
            label={t('calendar.shell.previous')}
            aria-keyshortcuts="PageUp"
            onClick={onPrevious}
            className={mobileTarget}
          >
            <ChevronLeft aria-hidden="true" />
          </IconButton>
          <Button
            variant="secondary"
            size="sm"
            aria-keyshortcuts="T"
            onClick={onToday}
            className="max-sm:min-h-11"
          >
            {t('calendar.shell.today')}
          </Button>
          <IconButton
            label={t('calendar.shell.next')}
            aria-keyshortcuts="PageDown"
            onClick={onNext}
            className={mobileTarget}
          >
            <ChevronRight aria-hidden="true" />
          </IconButton>
        </div>

        <p
          title={periodLabel}
          className="min-w-0 flex-1 truncate px-1 text-md font-medium text-ink first-letter:uppercase"
        >
          {periodLabel}
        </p>

        <Button
          onClick={onCreateEvent}
          aria-label={t('calendar.shell.newEvent')}
          aria-keyshortcuts="N"
          iconStart={<Plus aria-hidden="true" />}
          className="max-sm:fixed max-sm:right-4 max-sm:bottom-4 max-sm:z-40 max-sm:h-12 max-sm:rounded-full max-sm:px-5 max-sm:shadow-3"
        >
          <span aria-hidden="true" className="max-sm:hidden">
            {t('calendar.shell.newEvent')}
          </span>
          <span aria-hidden="true" className="sm:hidden">
            {t('calendar.shell.newEventShort')}
          </span>
        </Button>
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <TabsList aria-label={t('calendar.shell.viewsLabel')} className="min-w-0">
          {CALENDAR_VIEW_ORDER.map((id) => {
            const Icon = VIEW_ICON[id];
            return (
              <TabsTrigger
                key={id}
                value={id}
                aria-keyshortcuts={VIEW_SHORTCUT[id]}
                className="max-sm:h-11"
              >
                <Icon aria-hidden="true" />
                {t(VIEW_LABEL_KEY[id])}
              </TabsTrigger>
            );
          })}
        </TabsList>

        <div className="ml-auto flex items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton label={t('calendar.shell.shortcuts')} className={mobileTarget}>
                <Keyboard aria-hidden="true" />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              <DropdownMenuLabel>{t('calendar.shell.shortcutsTitle')}</DropdownMenuLabel>
              <div className="grid gap-0.5 px-1 pb-1">
                {SHORTCUTS.map((row) => (
                  <div
                    key={row.labelKey}
                    className="flex min-h-7 items-center justify-between gap-4 rounded-sm px-2 text-sm text-ink-2"
                  >
                    <span>{t(row.labelKey)}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {row.keys.map((key) => (
                        <Kbd key={key}>{key}</Kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </DropdownMenuContent>
          </DropdownMenu>

          <IconButton
            label={t('calendar.shell.openSidebar')}
            onClick={onOpenSidebar}
            className={`lg:hidden ${mobileTarget}`}
          >
            <PanelLeft aria-hidden="true" />
          </IconButton>
        </div>
      </div>
    </div>
  );
}
