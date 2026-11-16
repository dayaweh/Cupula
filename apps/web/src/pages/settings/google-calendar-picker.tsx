import {
  CALENDAR_PALETTES,
  calendarPaletteSchema,
  type CalendarPalette,
  type GoogleCalendar,
  type GoogleCalendarChoice,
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
  ScrollArea,
  Select,
  type AreaId,
} from '@cupula/ui';
import { useId, useState, type RefObject } from 'react';
import { describeError } from '../../api/feedback.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';

/*
 * Escolha dos calendários do Google (contrato da fase 3, seções 2.9, 7.2, 7.3 e 7.5).
 *
 * A lista é a viva da conta, com `Checkbox` por calendário e a paleta da Cúpula em cada um —
 * nunca `#RRGGBB` do Google. Calendário compartilhado aparece desabilitado, com o motivo
 * escrito (o escopo mínimo só alcança calendário em que você é dono, 2.1).
 *
 * O envio é a lista **inteira**, como `PUT /calendars/order`: os calendários não marcados
 * também vão, para o servidor saber o que parar de sincronizar. O diálogo vira folha inferior
 * no celular (`max-sm:self-end`) e a lista rola dentro de si, com o foco preso pelo Radix.
 */

/** Paleta do contrato → área do design system cujos tokens carregam a cor (2.3 da fase 2). */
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

/** Nome de cada paleta, os mesmos rótulos da barra lateral do calendário. */
export const PALETTE_LABEL_KEY = {
  blue: 'calendar.shell.palettes.blue',
  amber: 'calendar.shell.palettes.amber',
  orange: 'calendar.shell.palettes.orange',
  green: 'calendar.shell.palettes.green',
  violet: 'calendar.shell.palettes.violet',
  red: 'calendar.shell.palettes.red',
  teal: 'calendar.shell.palettes.teal',
  magenta: 'calendar.shell.palettes.magenta',
} as const satisfies Record<CalendarPalette, MessageKey>;

interface ChoiceDraft {
  readonly isSelected: boolean;
  readonly palette: CalendarPalette;
}

function draftOf(calendar: GoogleCalendar): ChoiceDraft {
  return { isSelected: calendar.isSelected, palette: calendar.palette };
}

export interface GoogleCalendarPickerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly calendars: readonly GoogleCalendar[];
  readonly loading: boolean;
  readonly error: unknown;
  readonly onRetry: () => void;
  /** Recebe a lista completa; rejeita quando o servidor recusa (o diálogo continua aberto). */
  readonly onSave: (items: GoogleCalendarChoice[]) => Promise<void>;
  /** Botão que abriu o diálogo: recebe o foco de volta ao fechar (7.5). */
  readonly returnFocusTo?: RefObject<HTMLElement | null>;
}

export function GoogleCalendarPicker({
  open,
  onOpenChange,
  calendars,
  loading,
  error,
  onRetry,
  onSave,
  returnFocusTo,
}: GoogleCalendarPickerProps) {
  const t = useT();
  const listId = useId();
  const [draft, setDraft] = useState<Readonly<Record<string, ChoiceDraft>>>(() => {
    const next: Record<string, ChoiceDraft> = {};
    for (const calendar of calendars) next[calendar.googleCalendarId] = draftOf(calendar);
    return next;
  });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  const choiceOf = (calendar: GoogleCalendar): ChoiceDraft =>
    draft[calendar.googleCalendarId] ?? draftOf(calendar);

  const update = (calendar: GoogleCalendar, change: Partial<ChoiceDraft>): void => {
    const current = choiceOf(calendar);
    setDraft((previous) => ({
      ...previous,
      [calendar.googleCalendarId]: { ...current, ...change },
    }));
  };

  const selectedCount = calendars.filter((calendar) => choiceOf(calendar).isSelected).length;

  /** Lista inteira, com `palette` só nos escolhidos (nos outros ela fica como está). */
  const choices = (): GoogleCalendarChoice[] =>
    calendars.map((calendar): GoogleCalendarChoice => {
      const choice = choiceOf(calendar);
      if (!choice.isSelected) {
        return { googleCalendarId: calendar.googleCalendarId, isSelected: false };
      }
      return {
        googleCalendarId: calendar.googleCalendarId,
        isSelected: true,
        palette: choice.palette,
      };
    });

  const save = async (): Promise<void> => {
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(choices());
      onOpenChange(false);
    } catch (failure) {
      setSaveError(failure);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="md"
        className="max-sm:max-h-[85dvh] max-sm:w-full max-sm:max-w-none max-sm:self-end max-sm:rounded-b-none"
        onCloseAutoFocus={(event) => {
          const target = returnFocusTo?.current ?? null;
          if (target === null) return;
          event.preventDefault();
          target.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('settings.integrations.picker.title')}</DialogTitle>
          <DialogDescription>{t('settings.integrations.picker.description')}</DialogDescription>
        </DialogHeader>

        <div className="mt-4 grid min-h-0 gap-2">
          <p className="text-sm text-ink-3 tabular-nums" aria-live="polite">
            {t('settings.integrations.picker.selectedCount', {
              count: selectedCount,
              total: calendars.length,
            })}
          </p>

          {saveError !== null ? (
            <p
              role="alert"
              className="rounded-md border border-danger-mid bg-danger-soft p-2.5 text-sm text-danger-ink"
            >
              {describeError(saveError, t)}
            </p>
          ) : null}

          {loading ? (
            <LoadingRows label={t('settings.integrations.calendarsLoading')} rows={3} />
          ) : error !== null ? (
            <LoadError
              size="sm"
              title={t('settings.integrations.calendarsError')}
              error={error}
              onRetry={onRetry}
            />
          ) : calendars.length === 0 ? (
            <p className="rounded-md border border-line bg-surface-2 p-3 text-md text-ink-2">
              {t('settings.integrations.noCalendarsTitle')}{' '}
              {t('settings.integrations.noCalendarsDescription')}
            </p>
          ) : (
            <ScrollArea
              axis="y"
              label={t('settings.integrations.picker.listLabel')}
              className="max-h-64 sm:max-h-80"
            >
              <ul id={listId} aria-label={t('settings.integrations.picker.listLabel')}>
                {calendars.map((calendar) => {
                  const choice = choiceOf(calendar);
                  const checkboxId = `${listId}-${calendar.googleCalendarId}`;
                  return (
                    <li
                      key={calendar.googleCalendarId}
                      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line py-2.5 last:border-b-0 max-sm:min-h-11"
                    >
                      <Checkbox
                        id={checkboxId}
                        size="sm"
                        checked={choice.isSelected}
                        disabled={!calendar.selectable || saving}
                        onCheckedChange={(checked) => {
                          update(calendar, { isSelected: checked === true });
                        }}
                      />
                      <label
                        htmlFor={checkboxId}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2"
                      >
                        <span
                          aria-hidden="true"
                          data-area={PALETTE_AREA[choice.palette]}
                          className="size-2.5 shrink-0 rounded-full bg-area-mid"
                        />
                        <span className="min-w-0 truncate text-md text-ink">
                          <bdi>{calendar.summary}</bdi>
                        </span>
                      </label>
                      {!calendar.selectable ? (
                        <Badge tone="warning" size="sm">
                          {t('settings.integrations.picker.shared')}
                        </Badge>
                      ) : null}
                      <Select
                        size="sm"
                        aria-label={t('settings.integrations.picker.paletteOf', {
                          name: calendar.summary,
                        })}
                        value={choice.palette}
                        disabled={!calendar.selectable || !choice.isSelected || saving}
                        className="w-32 max-sm:w-full"
                        onChange={(event) => {
                          const palette = calendarPaletteSchema.safeParse(event.target.value);
                          if (palette.success) update(calendar, { palette: palette.data });
                        }}
                      >
                        {CALENDAR_PALETTES.map((palette) => (
                          <option key={palette} value={palette}>
                            {t(PALETTE_LABEL_KEY[palette])}
                          </option>
                        ))}
                      </Select>
                      {!calendar.selectable ? (
                        <p className="w-full pl-8 text-sm text-ink-3">
                          {t('settings.integrations.picker.sharedReason')}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </ScrollArea>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="secondary"
            disabled={saving}
            className="max-sm:h-11"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button
            loading={saving}
            disabled={saving || loading || error !== null || calendars.length === 0}
            className="max-sm:h-11"
            onClick={() => {
              void save();
            }}
          >
            {t('settings.integrations.picker.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
