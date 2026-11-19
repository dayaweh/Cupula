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
  Plus,
  Sprout,
  SquareCheck,
  Trash2,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useId, useState, type ReactNode, type SyntheticEvent } from 'react';
import type { GoogleConflictView } from '../../api/google-hooks.ts';
import { GoogleStatusLine } from '../settings/google-status-line.tsx';
import { GoogleMirrorMark } from './google-mirror-mark.tsx';

/*
 * Barra lateral do calendário (contrato da fase 2, seções 2.3, 3.6, 7.2 e 7.4; fase 3, 7.4 e 7.5).
 *
 * Duas listas curtas: os **calendários** do usuário (visibilidade e cor) e as
 * **fontes** do feed (o `hiddenSources` das preferências). A cor nunca é o único
 * indício: cada paleta vira `data-area` sobre os tokens `--area-*` que já existem,
 * e cada fonte carrega o seu ícone (7.4).
 *
 * Na fase 3, o calendário-espelho do Google ganha a nuvem ao lado do nome (7.4) e a
 * seção do Google mostra o status curto da sincronização e o botão "sincronizar agora"
 * (7.1). A linha de status é a mesma das Configurações (`GoogleStatusLine`): um só lugar
 * traduz os treze códigos de erro fechados e anuncia a mudança em `aria-live` (7.5).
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
  // Fase 4: hábito é constância que cresce; o broto o distingue das outras fontes.
  habits: Sprout,
  // Fase 5: vencimento de conta e de fatura usa a carteira das Finanças.
  finance: Wallet,
  // Fase 6, I2: a fonte "Projetos" veste o ícone e a área de Projetos (7.7).
  projects: FolderKanban,
};

export const SOURCE_AREA: Readonly<Record<AgendaSourceId, AreaId>> = {
  events: 'calendar',
  tasks: 'goals',
  routines: 'finance',
  reminders: 'notes',
  // A área de Metas e Hábitos (pêssego) também veste a fonte nova (contrato 7.1).
  habits: 'goals',
  // Fase 5, decisão 15: a fonte `finance` veste a área das Finanças (sálvia).
  finance: 'finance',
  // Fase 6, I2: prazo e marco de projeto vestem a área de Projetos (violeta).
  projects: 'projects',
};

export const SOURCE_LABEL_KEY = {
  events: 'calendar.shell.sourceEvents',
  tasks: 'calendar.shell.sourceTasks',
  routines: 'calendar.shell.sourceRoutines',
  reminders: 'calendar.shell.sourceReminders',
  habits: 'calendar.shell.sourceHabits',
  finance: 'finance.calendar.source',
  projects: 'projetos.calendar.sourceProjects',
} as const satisfies Record<AgendaSourceId, MessageKey>;

const SOURCE_IDS: readonly AgendaSourceId[] = [
  'events',
  'tasks',
  'routines',
  'reminders',
  'habits',
  'finance',
  // Fase 6, I2: prazo e marco de projeto na fonte "Projetos", ligada por padrão (2.7 e 7.7).
  'projects',
];

/**
 * Integração com o Google na barra lateral (fase 3, 7.4 e 7.5). Nulo quando não há conta
 * conectada nem conta pedindo reconexão: aí a barra continua só local, como na fase 2.
 */
export interface CalendarGoogleSidebar {
  readonly status: GoogleStatus;
  /** Uma rodada manual ou do polling está em andamento. */
  readonly syncing: boolean;
  readonly onSyncNow: () => void;
  /** Conflitos resolvidos nas últimas 24 h, com o título do evento (2.6 e REV-3-10). */
  readonly conflicts?: readonly GoogleConflictView[] | undefined;
}

export interface CalendarSidebarProps {
  readonly calendars: readonly CalendarSummary[];
  readonly calendarsLoading: boolean;
  readonly calendarsError: boolean;
  readonly onRetryCalendars: () => void;
  /** Abre o formulário de novo calendário (REV-2-02): primeiro uso e "mais um". */
  readonly onCreateCalendar: () => void;
  /** Abre o formulário de renomear/cor do calendário existente. */
  readonly onEditCalendar: (calendar: CalendarSummary) => void;
  /** Pede a exclusão do calendário (a casca confirma; o servidor recusa calendário com evento). */
  readonly onDeleteCalendar: (calendar: CalendarSummary) => void;
  /** Calendário com escrita em andamento: só ele fica desabilitado. */
  readonly busyCalendarId: string | null;
  readonly onToggleCalendar: (calendar: CalendarSummary, visible: boolean) => void;
  readonly onChangePalette: (calendar: CalendarSummary, palette: CalendarPalette) => void;
  readonly hiddenSources: readonly AgendaSourceId[];
  readonly sourcesBusy: boolean;
  readonly onToggleSource: (source: AgendaSourceId) => void;
  /**
   * Hábitos na grade de mês/semana/dia (fase 4, decisão 14, pergunta 1). Fora da grade por
   * padrão; a fonte "Hábitos" aqui liga e desliga **a grade**, sem esconder a visão Agenda.
   */
  readonly habitsInGrid: boolean;
  readonly onToggleHabitsInGrid: () => void;
  /** Estado da conexão com o Google; ausente ou nulo, a seção não aparece (7.4). */
  readonly google?: CalendarGoogleSidebar | null | undefined;
  /**
   * Painel "Tarefas para agendar" (fase 6, 7.7), montado pela casca porque ele conhece as
   * tarefas, o `Draggable` e o diálogo do bloco. A barra lateral só reserva o lugar.
   */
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
  // Duas instâncias convivem (coluna fixa e gaveta do celular): os ids precisam ser únicos.
  const prefix = useId();
  const calendarsTitleId = `${prefix}-calendarios`;
  const googleTitleId = `${prefix}-google`;
  const googleHelpId = `${prefix}-google-ajuda`;
  const sourcesTitleId = `${prefix}-fontes`;

  // O botão só roda com a conta conectada; o motivo do bloqueio vai no `aria-describedby` (7.5).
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
    <div className="grid gap-4">
      <section aria-labelledby={calendarsTitleId} className="grid gap-2">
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
                  {/* 7.4: o calendário espelho do Google mostra a nuvem ao lado do nome. */}
                  <GoogleMirrorMark origin={calendar.origin} className="shrink-0" />
                  {/* 2.9 e 7.4: escondido, ou sem conta conectada, ele continua na barra
                      dizendo que não está sincronizando. */}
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
                      {/* 2.9: calendário do Google não se apaga pela Cúpula; o caminho certo é
                          desmarcar em Configurações › Integrações (REV-3-21). */}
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

      {/* Fase 3, 7.4 e 7.5: status curto e "sincronizar agora" na barra lateral. */}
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
            // O hábito é a exceção da fase 4: a caixa dele não esconde a fonte, liga a fonte
            // **na grade** (a visão Agenda mostra sempre, decisão 14).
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

      {/* Fase 6, 7.7: painel "Tarefas para agendar" no fim da barra, depois das fontes. */}
      {schedulePanel === undefined ? null : (
        <>
          <Separator />
          {schedulePanel}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Formulário de calendário (REV-2-02)
 *
 * O contrato 4.2 e 5.2 têm o CRUD inteiro; a barra lateral é o lugar de criar e renomear, como a
 * 7.2 já previa para o `DropdownMenu`. O formulário é só de apresentação: a casca é dona dos
 * hooks (`useCreateCalendar`/`useUpdateCalendar`) e dos avisos. Nome e cor são o mínimo que a
 * pessoa precisa para o primeiro uso; visibilidade continua no `Checkbox` de cada linha.
 * ---------------------------------------------------------------------------------------------- */

export interface CalendarFormValues {
  readonly name: string;
  readonly palette: CalendarPalette;
}

export interface CalendarFormDialogProps {
  /** `create` cria do zero; `rename` edita nome e cor do calendário em foco. */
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
