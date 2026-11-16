import { LIMITS, safeEventLink, type CalendarSummary, type EventScope } from '@cupula/contracts';
import { TIME_ZONE, formatDateTime, type Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
  Textarea,
} from '@cupula/ui';
import { useId, useState, type SyntheticEvent } from 'react';
import { PALETTE_AREA } from './calendar-sidebar.tsx';
import { ConflictBar, type ConflictAction } from './conflict-bar.tsx';
import { RecurrenceEditor } from './recurrence-editor.tsx';
import { GoogleMirrorMark, type GoogleMirror } from './google-mirror-mark.tsx';
import { ScopeDialog } from './scope-dialog.tsx';
import {
  TimezoneSelect,
  dayParts,
  parseZonedDateTimeInput,
  zonedDateTimeInputValue,
} from './timezone-select.tsx';

/**
 * Diálogo de evento (contrato da fase 2, seções 2.2, 2.8, 2.10, 6.3, 7.2, 7.5–7.7 e 9.4/D4;
 * fase 3, seções 7.4 e 7.5).
 *
 * O componente recebe o evento e devolve a escrita por `onSubmit`; não conhece o
 * cliente HTTP. A ordem do contrato aparece toda aqui:
 *
 * - dia inteiro usa datas locais inclusivas; com horário usa hora de parede do fuso do
 *   evento, convertida para instante UTC só na saída (2.2);
 * - o link só passa por `safeEventLink` — `http`/`https`, sem usuário/senha (6.3);
 * - série pergunta o escopo ao salvar e ao apagar (2.10); arrastar já assume "só este"
 *   na pista D3, então a pergunta fica só no caminho de quem digita;
 * - evento do Google ganha a linha de espelhado (fase 3, 7.4); a ocorrência de série com
 *   regra fora da gramática só edita e apaga a si mesma, porque a regra mora no Google (2.8);
 * - o calendário de destino é escolhido aqui na criação e só muda em evento local único
 *   (fase 3, QA-3-05); o link de evento importado é leitura, porque quem manda nele é o Google
 *   (REV-3-15);
 * - conflito de revisão vira a barra de duas saídas (2.8), nunca erro de página.
 *
 * Celular (7.7): a folha encosta embaixo, os controles têm 44–48 px e a rolagem fica
 * dentro do diálogo — a página nunca rola de lado.
 */

export type EventDialogMode = 'create' | 'edit';

/** Nota ligada ao evento (2.13), já resolvida por quem abriu o diálogo. */
export interface EventLinkedPage {
  readonly id: string;
  readonly title: string;
}

/** O evento como o diálogo devolve: vazio vira `null`, para o cliente não adivinhar. */
export interface EventFormValues {
  /**
   * Calendário de destino (fase 3, QA-3-05). Em criação começa no padrão das
   * Configurações; em edição é o calendário em que o evento já está.
   */
  readonly calendarId: string | null;
  readonly title: string;
  readonly allDay: boolean;
  readonly startAt: number | null;
  readonly endAt: number | null;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly timeZone: string;
  readonly description: string | null;
  readonly location: string | null;
  readonly linkUrl: string | null;
  readonly travelMinutes: number | null;
  readonly reminderMinutes: readonly number[];
  readonly rrule: string | null;
  readonly page: EventLinkedPage | null;
}

export interface EventSaveInput {
  readonly values: EventFormValues;
  /** `null` em criação e em evento sem série; senão o escopo escolhido (2.10). */
  readonly scope: EventScope | null;
  /** Instante da ocorrência editada; `null` em criação e em evento único. */
  readonly occurrence: number | null;
}

export interface EventDialogConflict {
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly busy: ConflictAction | null;
}

export interface EventDialogProps {
  readonly open: boolean;
  readonly mode: EventDialogMode;
  readonly initial: EventFormValues;
  /** Ocorrência em edição (chave de 2.1); `null` em criação ou evento único. */
  readonly occurrence: number | null;
  /**
   * Revisão da série carregada. Quando muda (por exemplo, depois de "usar a do
   * servidor"), o formulário recarrega a partir de `initial` sem fechar o diálogo.
   */
  readonly revision?: number | undefined;
  /** Fuso do sistema, oferecido no seletor de fuso. */
  readonly systemTimeZone: string;
  readonly submitting?: boolean | undefined;
  readonly conflict?: EventDialogConflict | null | undefined;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (input: EventSaveInput) => void;
  readonly onDelete?: ((scope: EventScope) => void) | undefined;
  /** "Duplicar este" (4.3): a ocorrência vira um evento único. Só em edição. */
  readonly onDuplicate?: (() => void) | undefined;
  readonly onKeepMine?: (() => void) | undefined;
  readonly onUseServer?: (() => void) | undefined;
  /**
   * Abre o seletor de nota (2.13) e devolve a nota escolhida; `null` quando a pessoa fecha
   * o seletor sem escolher. Sem ele, o diálogo só mostra a nota ligada.
   */
  readonly onPickPage?: (() => Promise<EventLinkedPage | null>) | undefined;
  /**
   * Evento espelhado do Google (fase 3, 7.4): `null` ou ausente em evento local. Em `instance`
   * — ocorrência de série com regra fora da gramática da Cúpula (2.8) — a regra e os escopos
   * de série ficam desabilitados: só esta ocorrência se edita e se apaga.
   */
  readonly mirror?: GoogleMirror | null | undefined;
  /**
   * Calendários oferecidos no campo "Calendário" (fase 3, QA-3-05). O diálogo não consulta a
   * API: recebe a lista já filtrada por quem conhece os hooks. Ausente ou vazia, o campo não
   * aparece (e a escrita continua com o calendário padrão da casca).
   */
  readonly calendars?: readonly CalendarSummary[] | undefined;
}

/** Lembretes oferecidos (2.11): até três offsets, em minutos. */
const REMINDER_PRESETS: readonly number[] = [0, 5, 10, 15, 30, 60, 120, 1_440];

const NOOP = () => undefined;

interface EventFormState {
  readonly calendarId: string | null;
  readonly title: string;
  readonly allDay: boolean;
  readonly startText: string;
  readonly endText: string;
  readonly timeZone: string;
  readonly location: string;
  readonly description: string;
  readonly linkInput: string;
  readonly travelInput: string;
  readonly reminders: readonly number[];
  readonly rrule: string | null;
  readonly page: EventLinkedPage | null;
}

interface EventFormErrors {
  when?: string;
  link?: string;
  travel?: string;
}

function isDayText(value: string): boolean {
  return dayParts(value) !== null;
}

function stateFromValues(initial: EventFormValues): EventFormState {
  const startText = initial.allDay
    ? (initial.startDate ?? '')
    : initial.startAt === null
      ? ''
      : zonedDateTimeInputValue(initial.startAt, initial.timeZone);
  const endText = initial.allDay
    ? (initial.endDate ?? '')
    : initial.endAt === null
      ? ''
      : zonedDateTimeInputValue(initial.endAt, initial.timeZone);
  return {
    calendarId: initial.calendarId,
    title: initial.title,
    allDay: initial.allDay,
    startText,
    endText,
    timeZone: initial.timeZone,
    location: initial.location ?? '',
    description: initial.description ?? '',
    linkInput: initial.linkUrl ?? '',
    travelInput: initial.travelMinutes === null ? '' : String(initial.travelMinutes),
    reminders: initial.reminderMinutes,
    rrule: initial.rrule,
    page: initial.page,
  };
}

function cleanText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

interface TravelResult {
  readonly value: number | null;
  readonly invalid: boolean;
}

function parseTravelMinutes(text: string): TravelResult {
  const clean = text.trim();
  if (clean.length === 0) return { value: null, invalid: false };
  if (!/^\d{1,4}$/.test(clean)) return { value: null, invalid: true };
  const minutes = Number(clean);
  if (minutes < 0 || minutes > LIMITS.eventTravelMinutes) return { value: null, invalid: true };
  return { value: minutes, invalid: false };
}

/**
 * Calendários que o diálogo pode oferecer (fase 3, QA-3-05).
 *
 * Só entram os que recebem evento gravável: um espelho desmarcado em Configurações fica
 * escondido e deixa de sincronizar (2.9), então criar evento nele seria criar evento que nunca
 * chega ao Google. Calendário escondido da barra lateral também sai; o calendário atual vem
 * sempre, mesmo escondido, para o campo mostrar a verdade do evento aberto.
 */
export function calendarChoices(
  calendars: readonly CalendarSummary[],
  currentId: string | null,
  scope: 'any' | 'local',
): readonly CalendarSummary[] {
  const available = calendars.filter(
    (calendar) => calendar.isVisible && (scope === 'any' || calendar.origin === 'local'),
  );
  const current = calendars.find((calendar) => calendar.id === currentId);
  if (current === undefined || available.some((calendar) => calendar.id === current.id)) {
    return available;
  }
  return [current, ...available];
}

function reminderLabel(minutes: number, t: Translate): string {
  if (minutes === 0) return t('calendar.event.reminderOnTime');
  if (minutes % 1_440 === 0) return t('calendar.event.reminderDays', { count: minutes / 1_440 });
  if (minutes % 60 === 0) return t('calendar.event.reminderHours', { count: minutes / 60 });
  return t('calendar.event.reminderMinutes', { count: minutes });
}

/** Ocorrência formatada no fuso do evento, para o diálogo de escopo. */
function occurrenceLabel(instant: number, timeZone: string): string {
  const options: Intl.DateTimeFormatOptions = { dateStyle: 'long', timeStyle: 'short' };
  try {
    return new Intl.DateTimeFormat('pt-BR', { ...options, timeZone }).format(new Date(instant));
  } catch {
    return new Intl.DateTimeFormat('pt-BR', { ...options, timeZone: TIME_ZONE }).format(
      new Date(instant),
    );
  }
}

/** Diálogo controlado: o pai decide quando abre e o que fazer com a escrita. */
export function EventDialog(props: EventDialogProps) {
  const t = useT();
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="lg"
        className="max-sm:mt-auto max-sm:max-w-none max-sm:rounded-b-none max-lg:[&_input]:h-12 max-lg:[&_select]:h-12 max-lg:[&_button]:min-h-12"
      >
        {/* Revisão nova = "usar a do servidor": remonta o formulário com o evento do servidor (2.8). */}
        <EventDialogForm key={`${props.mode}:${props.revision ?? 0}`} {...props} />
      </DialogContent>
    </Dialog>
  );
}

function EventDialogForm({
  mode,
  initial,
  occurrence,
  systemTimeZone,
  submitting = false,
  conflict,
  onOpenChange,
  onSubmit,
  onDelete,
  onDuplicate,
  onKeepMine,
  onUseServer,
  onPickPage,
  mirror = null,
  calendars,
}: EventDialogProps) {
  const t = useT();
  const baseId = useId();
  const [form, setForm] = useState<EventFormState>(() => stateFromValues(initial));
  const [errors, setErrors] = useState<EventFormErrors>({});
  const [recurrenceValid, setRecurrenceValid] = useState(true);
  const [scopeIntent, setScopeIntent] = useState<'edit' | 'delete' | null>(null);
  const [pending, setPending] = useState<EventFormValues | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [todayDay] = useState(() =>
    zonedDateTimeInputValue(Date.now(), initial.timeZone).slice(0, 10),
  );

  const update = (patch: Partial<EventFormState>) => {
    setForm((previous) => ({ ...previous, ...patch }));
  };

  const series = initial.rrule !== null;
  /**
   * Ocorrência de série do Google com regra fora da gramática da Cúpula (2.8 e decisão 12/5):
   * a regra é do Google, então não há "este e os próximos" aqui — só esta ocorrência, editável
   * e apagável, e a explicação no lugar da pergunta de escopo.
   */
  const mirrorInstance = mirror?.kind === 'instance';
  const mirrored = mirror !== null;
  /**
   * Calendário (fase 3, QA-3-05). Em criação a escolha é livre entre locais e espelhos
   * graváveis; em edição só evento local e único muda de calendário, e só entre locais — mover
   * para dentro ou para fora de um espelho não é suportado pelo motor de sincronização, e o
   * escopo "só este" não carrega calendário. Evento espelhado mostra o calendário em leitura.
   */
  const calendarEditable = mode === 'create' || (mirror === null && !series);
  const calendarOptions =
    calendars === undefined || calendars.length === 0
      ? []
      : calendarChoices(calendars, form.calendarId, mode === 'create' ? 'any' : 'local');
  const currentCalendar = calendars?.find((calendar) => calendar.id === form.calendarId) ?? null;
  // Link exibido só depois de passar por `safeEventLink` (6.3): o href é o canônico, não o
  // texto digitado, e o protocolo fica restrito a http/https.
  const linkPreview =
    form.linkInput.trim().length === 0 ? null : safeEventLink(form.linkInput.trim());
  const fallbackDay = todayDay;
  const startDay = isDayText(form.startText.slice(0, 10))
    ? form.startText.slice(0, 10)
    : fallbackDay;

  const toggleAllDay = (checked: boolean) => {
    const currentDay = form.startText.slice(0, 10);
    const day = isDayText(currentDay) ? currentDay : fallbackDay;
    if (checked) {
      const currentEnd = form.endText.slice(0, 10);
      const endDay = isDayText(currentEnd) && currentEnd >= day ? currentEnd : day;
      update({ allDay: true, startText: day, endText: endDay });
    } else {
      const currentEnd = form.endText.slice(0, 10);
      const endDay = isDayText(currentEnd) && currentEnd >= day ? currentEnd : day;
      update({ allDay: false, startText: `${day}T09:00`, endText: `${endDay}T10:00` });
    }
    setErrors({});
  };

  const toggleReminder = (minutes: number, checked: boolean) => {
    if (checked) {
      if (form.reminders.includes(minutes) || form.reminders.length >= LIMITS.eventReminders) {
        return;
      }
      update({ reminders: [...form.reminders, minutes] });
      return;
    }
    update({ reminders: form.reminders.filter((item) => item !== minutes) });
  };

  /**
   * O seletor de nota é do pai (ele é quem conhece a API de páginas) e devolve a escolha
   * por promessa: a nota entra no formulário sem fechar o diálogo nem perder o que já foi
   * digitado (2.13).
   */
  const pickPage = () => {
    if (onPickPage === undefined) return;
    void Promise.resolve<EventLinkedPage | null | undefined>(onPickPage()).then(
      (page) => {
        // Seletor fechado sem escolha devolve `null`; o resto é a nota que fica ligada.
        if (page === null || page === undefined) return;
        update({ page });
      },
      () => undefined,
    );
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found: EventFormErrors = {};

    const trimmedLink = form.linkInput.trim();
    // 7.4 e REV-3-15: o link de evento importado é do Google (`hangoutLink`), que a Cúpula não
    // envia no `PATCH`; o formulário não o edita e devolve o valor que veio do servidor.
    const linkUrl = mirrored
      ? initial.linkUrl
      : trimmedLink.length === 0
        ? null
        : safeEventLink(trimmedLink);
    if (!mirrored && trimmedLink.length > 0 && linkUrl === null) {
      found.link = t('calendar.event.linkInvalid');
    }

    const travel = parseTravelMinutes(form.travelInput);
    if (travel.invalid) found.travel = t('calendar.event.travelRange');

    let startAt: number | null = null;
    let endAt: number | null = null;
    let startDate: string | null = null;
    let endDate: string | null = null;

    if (form.allDay) {
      if (!isDayText(form.startText) || !isDayText(form.endText)) {
        found.when = t('calendar.event.dateRequired');
      } else if (form.endText < form.startText) {
        found.when = t('calendar.event.dateOrder');
      } else {
        startDate = form.startText;
        endDate = form.endText;
      }
    } else {
      startAt = parseZonedDateTimeInput(form.startText, form.timeZone);
      endAt = parseZonedDateTimeInput(form.endText, form.timeZone);
      if (startAt === null || endAt === null) {
        found.when = t('calendar.event.timeRequired');
      } else if (endAt <= startAt) {
        found.when = t('calendar.event.timeOrder');
      }
    }

    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const values: EventFormValues = {
      calendarId: form.calendarId,
      title: form.title.trim(),
      allDay: form.allDay,
      startAt,
      endAt,
      startDate,
      endDate,
      timeZone: form.timeZone,
      description: cleanText(form.description),
      location: cleanText(form.location),
      linkUrl,
      travelMinutes: travel.value,
      reminderMinutes: [...form.reminders].sort((left, right) => left - right),
      rrule: form.rrule,
      page: form.page,
    };

    if (mode === 'edit' && mirrorInstance) {
      // Série espelho (2.8): a regra e os escopos de série são do Google. A gravação vale só
      // para esta ocorrência — o evento materializado tem id próprio e aceita `PATCH`/`DELETE`.
      onSubmit({ values, scope: occurrence === null ? null : 'this', occurrence });
      return;
    }

    if (mode === 'edit' && series) {
      if (occurrence !== null) {
        setPending(values);
        setScopeIntent('edit');
        return;
      }
      // Sem uma ocorrência em foco, o único escopo válido é a série inteira (2.10).
      onSubmit({ values, scope: 'all', occurrence: null });
      return;
    }

    onSubmit({ values, scope: null, occurrence });
  };

  const confirmScope = (scope: EventScope) => {
    const intent = scopeIntent;
    setScopeIntent(null);
    if (intent === 'delete') {
      onDelete?.(scope);
      return;
    }
    if (pending !== null) {
      onSubmit({ values: pending, scope, occurrence });
      setPending(null);
    }
  };

  const requestDelete = () => {
    if (onDelete === undefined) return;
    // Ocorrência espelho não tem escopo a perguntar: apagar é apagar esta ocorrência (2.8).
    if (!mirrorInstance && series && occurrence !== null) {
      setScopeIntent('delete');
      return;
    }
    setConfirmDeleteOpen(true);
  };

  const scopeLabel = occurrence === null ? '' : occurrenceLabel(occurrence, form.timeZone);

  return (
    <>
      <form noValidate onSubmit={submit} className="grid gap-4">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? t('calendar.event.createTitle') : t('calendar.event.editTitle')}
          </DialogTitle>
          {series ? (
            <DialogDescription>{t('calendar.event.seriesDescription')}</DialogDescription>
          ) : null}
        </DialogHeader>

        {/* Fase 3, 7.4: linha informativa de evento espelhado. Em série fora da gramática
            (2.8), a linha explica que a regra se edita no Google e o que ainda dá para fazer. */}
        {mirror === null ? null : (
          <div className="grid gap-1 rounded-md border border-line bg-surface-2 px-3 py-2 text-ink-2">
            <GoogleMirrorMark origin="google" label={t('calendar.google.mirrored')} />
            {mirrorInstance ? (
              <>
                <p className="text-sm">{t('calendar.google.mirrorSeries')}</p>
                <p className="text-sm text-ink-3">{t('calendar.google.mirrorSeriesHint')}</p>
              </>
            ) : (
              <p className="text-sm text-ink-3">
                {t('calendar.google.mirrorUpdated', { date: formatDateTime(mirror.updatedAt) })}
              </p>
            )}
          </div>
        )}

        {conflict ? (
          <ConflictBar
            currentRevision={conflict.currentRevision}
            updatedAt={conflict.updatedAt}
            busy={conflict.busy}
            onKeepMine={onKeepMine ?? NOOP}
            onUseServer={onUseServer ?? NOOP}
          />
        ) : null}

        <div className="grid max-h-[68vh] gap-4 overflow-y-auto pr-1">
          <Field label={t('calendar.event.title')}>
            <Input
              autoFocus
              value={form.title}
              maxLength={LIMITS.eventTitle}
              dir="auto"
              placeholder={t('calendar.event.titlePlaceholder')}
              disabled={submitting}
              onChange={(event) => {
                update({ title: event.target.value });
              }}
            />
          </Field>

          {/* Fase 3, QA-3-05: calendário de destino. A criação pode ir direto a um espelho do
              Google; a edição só muda evento local único, e só entre calendários locais. */}
          {calendarOptions.length === 0 ? null : (
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-md font-medium text-ink">
                {t('calendar.event.calendar')}
              </legend>
              {calendarEditable ? (
                <>
                  <RadioGroup
                    value={form.calendarId ?? ''}
                    disabled={submitting}
                    className="max-h-44 gap-0.5 overflow-y-auto pr-1"
                    onValueChange={(value) => {
                      update({ calendarId: value });
                    }}
                  >
                    {calendarOptions.map((calendar) => {
                      const id = `${baseId}-calendario-${calendar.id}`;
                      return (
                        <div
                          key={calendar.id}
                          className="flex items-center gap-2.5 rounded-md px-1 hover:bg-surface-2"
                        >
                          <RadioGroupItem value={calendar.id} id={id} size="sm" />
                          <label
                            htmlFor={id}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5"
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
                        </div>
                      );
                    })}
                  </RadioGroup>
                  {currentCalendar?.origin === 'google' ? (
                    <p className="text-sm text-ink-3">{t('calendar.event.calendarGoogleHint')}</p>
                  ) : null}
                </>
              ) : (
                <div className="grid gap-1">
                  <div className="flex min-w-0 items-center gap-2.5 rounded-md border border-line bg-surface-2 px-3 py-2">
                    {currentCalendar === null ? null : (
                      <span
                        aria-hidden="true"
                        data-area={PALETTE_AREA[currentCalendar.palette]}
                        className="size-2.5 shrink-0 rounded-full bg-area-mid"
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate text-md text-ink">
                      <bdi>{currentCalendar?.name ?? t('calendar.event.calendarUnknown')}</bdi>
                    </span>
                    <GoogleMirrorMark origin={currentCalendar?.origin} className="shrink-0" />
                  </div>
                  <p className="text-sm text-ink-3">{t('calendar.event.calendarLocked')}</p>
                </div>
              )}
            </fieldset>
          )}

          <div className="flex items-center gap-3">
            <Checkbox
              id={`${baseId}-all-day`}
              checked={form.allDay}
              disabled={submitting}
              onCheckedChange={(checked) => {
                toggleAllDay(checked === true);
              }}
            />
            <Label htmlFor={`${baseId}-all-day`} className="font-normal">
              {t('calendar.event.allDay')}
            </Label>
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-md font-medium text-ink">
              {t('calendar.event.when')}
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label={form.allDay ? t('calendar.event.startDate') : t('calendar.event.start')}
              >
                <Input
                  type={form.allDay ? 'date' : 'datetime-local'}
                  value={form.startText}
                  disabled={submitting}
                  onChange={(event) => {
                    update({ startText: event.target.value });
                  }}
                />
              </Field>
              <Field label={form.allDay ? t('calendar.event.endDate') : t('calendar.event.end')}>
                <Input
                  type={form.allDay ? 'date' : 'datetime-local'}
                  value={form.endText}
                  disabled={submitting}
                  onChange={(event) => {
                    update({ endText: event.target.value });
                  }}
                />
              </Field>
            </div>
            {errors.when === undefined ? null : (
              <p role="alert" className="text-sm font-medium text-danger-ink">
                {errors.when}
              </p>
            )}
          </fieldset>

          <TimezoneSelect
            value={form.timeZone}
            systemTimeZone={systemTimeZone}
            disabled={submitting}
            onChange={(timeZone) => {
              update({ timeZone });
            }}
          />

          <Field label={t('calendar.event.location')}>
            <Input
              value={form.location}
              maxLength={LIMITS.eventLocation}
              dir="auto"
              placeholder={t('calendar.event.locationPlaceholder')}
              disabled={submitting}
              onChange={(event) => {
                update({ location: event.target.value });
              }}
            />
          </Field>

          <Field label={t('calendar.event.description')}>
            <Textarea
              rows={3}
              value={form.description}
              maxLength={LIMITS.eventDescription}
              dir="auto"
              placeholder={t('calendar.event.descriptionPlaceholder')}
              disabled={submitting}
              onChange={(event) => {
                update({ description: event.target.value });
              }}
            />
          </Field>

          {mirrored ? (
            /* REV-3-15 (metade de tela): o link de evento importado vem do Google
               (`hangoutLink`) e a Cúpula não o envia de volta — aqui ele é leitura, para o
               dono não digitar um valor que a puxada seguinte sobrescreveria. */
            <Field label={t('calendar.event.link')} help={t('calendar.event.linkGoogleHelp')}>
              <p className="text-md text-ink-2">
                {linkPreview === null
                  ? t('calendar.event.linkGoogleNone')
                  : t('calendar.event.linkGoogleValue')}
              </p>
            </Field>
          ) : (
            <Field
              label={t('calendar.event.link')}
              help={t('calendar.event.linkHelp')}
              error={errors.link}
            >
              <Input
                type="url"
                inputMode="url"
                value={form.linkInput}
                maxLength={LIMITS.eventLink}
                placeholder={t('calendar.event.linkPlaceholder')}
                disabled={submitting}
                onChange={(event) => {
                  update({ linkInput: event.target.value });
                }}
              />
            </Field>
          )}

          {/* O link do evento, clicável (6.3 e SEG-2-07): âncora com `rel`/`target`, nunca
              `iframe`/imagem, e só depois de `safeEventLink` aceitar http/https. */}
          {linkPreview === null ? null : (
            <a
              href={linkPreview}
              rel="noopener noreferrer"
              target="_blank"
              className="justify-self-start text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
            >
              {t('calendar.event.openLink')}
            </a>
          )}

          <Field
            label={t('calendar.event.travel')}
            hint={t('calendar.event.travelHint')}
            error={errors.travel}
          >
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={LIMITS.eventTravelMinutes}
              value={form.travelInput}
              disabled={submitting}
              onChange={(event) => {
                update({ travelInput: event.target.value });
              }}
            />
          </Field>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-md font-medium text-ink">
              {t('calendar.event.reminders')}
            </legend>
            <p className="text-sm text-ink-3">
              {t('calendar.event.remindersHint', { count: form.reminders.length })}
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {REMINDER_PRESETS.map((minutes) => {
                const id = `${baseId}-reminder-${minutes}`;
                const checked = form.reminders.includes(minutes);
                return (
                  <div key={minutes} className="flex items-center gap-2">
                    <Checkbox
                      id={id}
                      checked={checked}
                      disabled={
                        submitting || (!checked && form.reminders.length >= LIMITS.eventReminders)
                      }
                      onCheckedChange={(next) => {
                        toggleReminder(minutes, next === true);
                      }}
                    />
                    <Label htmlFor={id} className="font-normal">
                      {reminderLabel(minutes, t)}
                    </Label>
                  </div>
                );
              })}
            </div>
            {form.reminders.length >= LIMITS.eventReminders ? (
              <p className="text-sm text-ink-3">{t('calendar.event.remindersFull')}</p>
            ) : null}
          </fieldset>

          <RecurrenceEditor
            value={form.rrule}
            startDay={startDay}
            timeZone={form.timeZone}
            disabled={submitting || mirrorInstance}
            onChange={(rrule) => {
              update({ rrule });
            }}
            onValidityChange={setRecurrenceValid}
          />

          {/* 2.8: na série espelho a repetição é do Google; a Cúpula não reescreve a regra. */}
          {mirrorInstance ? (
            <p className="text-sm text-ink-3">{t('calendar.google.mirrorSeriesRecurrence')}</p>
          ) : null}

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-md font-medium text-ink">
              {t('calendar.event.page')}
            </legend>
            {form.page === null ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 text-sm text-ink-3">{t('calendar.event.pageNone')}</p>
                {onPickPage === undefined ? null : (
                  <Button variant="secondary" size="sm" disabled={submitting} onClick={pickPage}>
                    {t('calendar.event.pageLink')}
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 text-sm text-ink-2">
                  {t('calendar.event.pageLinked', { title: form.page.title })}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={submitting}
                  onClick={() => {
                    update({ page: null });
                  }}
                >
                  {t('calendar.event.pageUnlink')}
                </Button>
              </div>
            )}
          </fieldset>
        </div>

        <DialogFooter>
          {mode === 'edit' ? (
            <div className="mr-auto flex flex-wrap gap-2">
              {onDuplicate === undefined ? null : (
                <Button variant="ghost" disabled={submitting} onClick={onDuplicate}>
                  {t('calendar.event.duplicate')}
                </Button>
              )}
              {onDelete === undefined ? null : (
                <Button
                  variant="ghost"
                  className="text-danger-ink"
                  disabled={submitting}
                  onClick={requestDelete}
                >
                  {t('calendar.event.delete')}
                </Button>
              )}
            </div>
          ) : null}
          <Button
            variant="secondary"
            disabled={submitting}
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={submitting} disabled={submitting || !recurrenceValid}>
            {t('common.save')}
          </Button>
        </DialogFooter>
      </form>

      <ScopeDialog
        open={scopeIntent !== null}
        intent={scopeIntent === 'delete' ? 'delete' : 'edit'}
        occurrenceLabel={scopeLabel}
        onConfirm={confirmScope}
        onOpenChange={(next) => {
          if (!next) {
            setScopeIntent(null);
            setPending(null);
          }
        }}
      />

      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('calendar.event.deleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {mirrorInstance
              ? t('calendar.google.mirrorSeriesDelete')
              : t('calendar.event.deleteDescription')}
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button
                variant="danger"
                onClick={() => {
                  setConfirmDeleteOpen(false);
                  onDelete?.('all');
                }}
              >
                {t('common.delete')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
