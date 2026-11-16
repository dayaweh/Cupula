import type { Settings } from '@cupula/contracts';
import { TIME_ZONE, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Field, Select, useToast } from '@cupula/ui';
import { useState } from 'react';
import { useCalendars } from '../../api/agenda-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { usePatchSettings } from '../../api/hooks.ts';
import { calendarChoices } from '../calendar/event-dialog.tsx';
import { TimezoneSelect } from '../calendar/timezone-select.tsx';
import { SettingsCard } from './parts.tsx';

/*
 * Seção Calendário das Configurações (contrato da fase 2, seções 2.2, 3.6 e QA-2-05; fase 3,
 * QA-3-05).
 *
 * O bloco `calendar` já existia na API — `weekStartsOn`, `hiddenSources`, `defaultCalendarId` e
 * `timeZone` —, mas nenhuma tela o editava. Aqui ficam as três preferências que mudam o desenho
 * da grade e o destino do evento novo: o dia em que a semana começa, o fuso do usuário (que é
 * gravado em `users.timezone` pelo serviço de settings, uma verdade só) e o **calendário
 * padrão** do diálogo de evento. `hiddenSources` continua na barra lateral do calendário, onde
 * as fontes são listadas.
 */

/** Índices de `Date#getDay()` na ordem em que aparecem no seletor (0 = domingo). */
const WEEK_START_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

const WEEKDAY_LABEL_KEY = {
  SU: 'calendar.recurrence.weekdays.SU',
  MO: 'calendar.recurrence.weekdays.MO',
  TU: 'calendar.recurrence.weekdays.TU',
  WE: 'calendar.recurrence.weekdays.WE',
  TH: 'calendar.recurrence.weekdays.TH',
  FR: 'calendar.recurrence.weekdays.FR',
  SA: 'calendar.recurrence.weekdays.SA',
} as const satisfies Record<(typeof WEEK_START_CODES)[number], MessageKey>;

/** Fuso do navegador; sem `Intl` quebrado, cai no fuso do produto (6.2). */
function systemTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone.length > 0 ? zone : TIME_ZONE;
  } catch {
    return TIME_ZONE;
  }
}

export function CalendarSettingsSection({ settings }: { settings: Settings }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const patch = usePatchSettings();
  const [zone] = useState(systemTimeZone);
  const currentZone = settings.calendar.timeZone ?? zone;
  const weekStartsOn = settings.calendar.weekStartsOn;
  const defaultCalendarId = settings.calendar.defaultCalendarId;
  const calendarsQuery = useCalendars();
  const calendars = calendarsQuery.data?.items ?? [];
  // Mesmo filtro do diálogo: espelho desmarcado (escondido) não recebe evento, e o calendário
  // que já é o padrão aparece mesmo que esteja escondido, para a escolha não sumir da tela.
  const calendarOptions = calendarChoices(calendars, defaultCalendarId, 'any');

  const saved = () => {
    toast({ tone: 'success', title: t('settings.saved') });
  };

  return (
    <SettingsCard description={t('settings.calendar.description')}>
      <div className="grid max-w-md gap-6">
        <Field label={t('settings.calendar.weekStart')} help={t('settings.calendar.weekStartHelp')}>
          <Select
            value={String(weekStartsOn)}
            disabled={patch.isPending}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (!Number.isInteger(next) || next < 0 || next > 6 || next === weekStartsOn) return;
              patch.mutate(
                { calendar: { weekStartsOn: next } },
                {
                  onSuccess: saved,
                  onError: (error) => {
                    notifyError(error, t('errors.saveFailed'));
                  },
                },
              );
            }}
          >
            {WEEK_START_CODES.map((code, index) => (
              <option key={code} value={index}>
                {t(WEEKDAY_LABEL_KEY[code])}
              </option>
            ))}
          </Select>
        </Field>

        {/* QA-3-05: o calendário do "novo evento" agora tem tela; nulo = primeiro da lista. */}
        <Field
          label={t('settings.calendar.defaultCalendar')}
          help={t('settings.calendar.defaultCalendarHelp')}
        >
          <Select
            value={
              calendarOptions.some((option) => option.id === defaultCalendarId)
                ? (defaultCalendarId ?? '')
                : ''
            }
            disabled={patch.isPending || calendarsQuery.isPending}
            onChange={(event) => {
              const next = event.target.value;
              const nextId = next === '' ? null : next;
              if (nextId === defaultCalendarId) return;
              patch.mutate(
                { calendar: { defaultCalendarId: nextId } },
                {
                  onSuccess: saved,
                  onError: (error) => {
                    notifyError(error, t('errors.saveFailed'));
                  },
                },
              );
            }}
          >
            <option value="">{t('settings.calendar.defaultCalendarFirst')}</option>
            {calendarOptions.map((calendar) => (
              <option key={calendar.id} value={calendar.id}>
                {calendar.origin === 'google'
                  ? t('settings.calendar.defaultCalendarOption', {
                      name: calendar.name,
                      source: t('settings.calendar.defaultCalendarGoogle'),
                    })
                  : calendar.name}
              </option>
            ))}
          </Select>
        </Field>

        {/* O mesmo seletor do evento: lista IANA curta, com o fuso do sistema no topo (7.2). */}
        <TimezoneSelect
          label={t('settings.calendar.timeZone')}
          help={t('settings.calendar.timeZoneHelp')}
          value={currentZone}
          systemTimeZone={zone}
          disabled={patch.isPending}
          onChange={(timeZone) => {
            if (timeZone === currentZone) return;
            patch.mutate(
              { calendar: { timeZone } },
              {
                onSuccess: saved,
                onError: (error) => {
                  notifyError(error, t('errors.saveFailed'));
                },
              },
            );
          }}
        />
      </div>
    </SettingsCard>
  );
}
