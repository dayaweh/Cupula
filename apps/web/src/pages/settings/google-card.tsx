import type {
  GoogleCalendar,
  GoogleCalendarChoice,
  GoogleDisconnectResult,
  GoogleStatus,
} from '@cupula/contracts';
import { formatDateTime, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  ErrorState,
  Separator,
} from '@cupula/ui';
import { Check, ExternalLink } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useGoogleConflictItems } from '../../api/google-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import {
  GoogleCalendarPicker,
  PALETTE_AREA,
  PALETTE_LABEL_KEY,
} from './google-calendar-picker.tsx';
import { googleErrorLabelKey, GoogleStatusLine } from './google-status-line.tsx';
import { SettingsCard } from './parts.tsx';

/*
 * Cartão do Google Calendar nas Configurações (contrato da fase 3, seções 7.2, 7.3 e 7.5).
 *
 * Todos os estados da 7.3 moram aqui: sem `.env`, desconectado, conectando, conectado,
 * sincronizando, erro e `reconnect_required`; mais o caso de nenhum calendário escolhido.
 * As consultas e mutações de conexão ficam na seção (`integrations.tsx`), que é quem conhece
 * os hooks do Google; a única consulta daqui é a dos conflitos resolvidos (2.6 e REV-3-10),
 * porque a linha de status é deste cartão e a seção não a monta.
 *
 * Regras que valem teste: nenhum texto vindo do Google vira HTML (tudo é texto React, com
 * `<bdi>` no nome do calendário); nenhum token aparece na tela; a cor é sempre a paleta da
 * Cúpula (`data-area` sobre `--area-*`), nunca `#RRGGBB` do Google.
 */

/** Link de revogação manual, o mesmo da seção 10 do README (7.3 e 2.11). */
const GOOGLE_PERMISSIONS_URL = 'https://myaccount.google.com/permissions';

const codeClass = 'rounded-sm bg-surface-3 px-1 py-0.5 font-mono text-sm text-ink';

/** Os dois escopos concedidos viram texto claro; qualquer outro fica genérico. */
function scopeLabelKey(scope: string): MessageKey {
  if (scope.endsWith('calendar.events.owned')) {
    return 'settings.integrations.scopes.eventsOwned';
  }
  if (scope.endsWith('calendar.calendarlist.readonly')) {
    return 'settings.integrations.scopes.calendarList';
  }
  return 'settings.integrations.scopes.otherScope';
}

function PermissionsLink() {
  const t = useT();
  return (
    <a
      href={GOOGLE_PERMISSIONS_URL}
      target="_blank"
      rel="noreferrer noopener"
      className="inline-flex items-center gap-1 text-action-ink underline underline-offset-2"
    >
      {t('settings.integrations.disconnectDialog.revokeLink')}
      <ExternalLink aria-hidden="true" className="size-3.5" />
    </a>
  );
}

/** Aviso depois de desconectar, com a contagem real que o servidor devolveu (2.11). */
export function GoogleDisconnectNotice({ result }: { result: GoogleDisconnectResult }) {
  const t = useT();
  return (
    <div
      role="status"
      className="grid gap-1 rounded-lg border border-line bg-surface-2 p-3 text-md text-ink-2"
    >
      <p>
        {t(
          result.kept
            ? 'settings.integrations.disconnectDialog.kept'
            : 'settings.integrations.disconnectDialog.deleted',
          { count: result.events },
        )}
      </p>
      {result.revoked ? (
        <p>{t('settings.integrations.disconnectDialog.revoked')}</p>
      ) : (
        <p>
          {t('settings.integrations.disconnectDialog.revokeFailed')} <PermissionsLink />
          {t('settings.integrations.disconnectDialog.revokeSuffix')}
        </p>
      )}
    </div>
  );
}

export interface GoogleCardProps {
  readonly status: GoogleStatus;
  readonly calendars: readonly GoogleCalendar[];
  readonly calendarsLoading: boolean;
  readonly calendarsError: unknown;
  readonly connecting: boolean;
  readonly syncing: boolean;
  /** Falha da última tentativa manual, já em texto fechado (nunca a mensagem do Google). */
  readonly syncError: string | null;
  readonly disconnectPending: boolean;
  readonly onConnect: () => void;
  readonly onSync: () => void;
  readonly onDisconnect: (keepEvents: boolean) => void;
  readonly onSaveCalendars: (items: GoogleCalendarChoice[]) => Promise<void>;
  readonly onRetry: () => void;
  readonly onRetryCalendars: () => void;
}

function NotConfiguredCard() {
  const t = useT();
  const helpId = useId();
  return (
    <SettingsCard
      title={t('settings.integrations.title')}
      description={t('settings.integrations.description')}
    >
      <div className="grid gap-3">
        <p className="text-md text-ink">{t('settings.integrations.notConfigured.missing')}</p>
        <p className="text-md text-ink-2">
          {t('settings.integrations.notConfigured.wherePrefix')}{' '}
          <code className={codeClass}>{t('settings.integrations.notConfigured.whereFile')}</code>
          {t('settings.integrations.notConfigured.whereSuffix')}
        </p>
        <p id={helpId} className="text-sm text-ink-3">
          {t('settings.integrations.notConfigured.help')}
        </p>
        <div>
          <Button disabled aria-describedby={helpId} className="max-sm:h-11">
            {t('settings.integrations.connect')}
          </Button>
        </div>
      </div>
    </SettingsCard>
  );
}

interface DisconnectedCardProps {
  readonly connecting: boolean;
  readonly onConnect: () => void;
}

function DisconnectedCard({ connecting, onConnect }: DisconnectedCardProps) {
  const t = useT();
  return (
    <SettingsCard
      title={t('settings.integrations.title')}
      description={t('settings.integrations.description')}
    >
      <div className="grid gap-4">
        <p className="text-md text-ink-2">{t('settings.integrations.disconnected.description')}</p>
        <ul className="grid gap-2 text-md text-ink-2">
          <li className="flex gap-2">
            <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success-ink" />
            {t('settings.integrations.disconnected.dataOut')}
          </li>
          <li className="flex gap-2">
            <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success-ink" />
            {t('settings.integrations.disconnected.dataStay')}
          </li>
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            loading={connecting}
            disabled={connecting}
            className="max-sm:h-11"
            onClick={onConnect}
          >
            {connecting
              ? t('settings.integrations.connecting')
              : t('settings.integrations.connect')}
          </Button>
        </div>
      </div>
    </SettingsCard>
  );
}

interface ConnectedCardProps extends Omit<GoogleCardProps, 'status'> {
  readonly status: GoogleStatus;
}

function ConnectedCard({
  status,
  calendars,
  calendarsLoading,
  calendarsError,
  connecting,
  syncing,
  syncError,
  disconnectPending,
  onConnect,
  onSync,
  onDisconnect,
  onSaveCalendars,
  onRetry,
  onRetryCalendars,
}: ConnectedCardProps) {
  const t = useT();
  const calendarsId = useId();
  const scopesId = useId();
  const syncHelpId = useId();
  const deleteCheckboxId = useId();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerRevision, setPickerRevision] = useState(0);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [deleteEvents, setDeleteEvents] = useState(false);

  const connected = status.status === 'connected';
  // REV-3-10 e 2.6: o resultado dos conflitos mora na linha de status; o cartão é quem tem o
  // status e os hooks. A lista é curta e só existe quando há conflito resolvido.
  const conflicts = useGoogleConflictItems(20, connected);
  const selected = calendars.filter((calendar) => calendar.isSelected);
  const syncHelp = !connected
    ? t('settings.integrations.syncBlockedHelp')
    : syncing
      ? t('settings.integrations.syncBusyHelp')
      : t('settings.integrations.syncHelp');

  return (
    <SettingsCard
      title={t('settings.integrations.title')}
      description={t('settings.integrations.description')}
    >
      <div className="grid gap-5">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="grid min-w-0 gap-1">
            <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-md text-ink">
              <span className="text-ink-3">{t('settings.integrations.account')}</span>
              <bdi className="min-w-0 truncate font-medium">
                {status.accountEmail ?? t('settings.integrations.noEmail')}
              </bdi>
            </p>
            {status.connectedAt !== null ? (
              <p className="text-sm text-ink-3">
                {t('settings.integrations.connectedAt', {
                  date: formatDateTime(status.connectedAt),
                })}
              </p>
            ) : null}
          </div>
          <Badge tone={connected ? 'success' : 'warning'}>
            {connected
              ? t('settings.integrations.connectedBadge')
              : t('settings.integrations.reconnectBadge')}
          </Badge>
        </div>

        <GoogleStatusLine
          key={status.lastSyncAt ?? 'never'}
          status={status}
          syncing={syncing}
          conflicts={conflicts.items}
        />

        {status.status === 'reconnect_required' ? (
          <div
            role="status"
            className="grid gap-2 rounded-lg border border-warning-mid bg-warning-soft p-3 text-warning-ink"
          >
            <p className="font-medium">{t('settings.integrations.reconnectNotice.title')}</p>
            <p className="text-sm">{t('settings.integrations.reconnectNotice.description')}</p>
            <p className="text-sm">
              {t('settings.integrations.reconnectNotice.checkPermissions')} <PermissionsLink />
            </p>
            <div>
              <Button
                size="sm"
                loading={connecting}
                disabled={connecting}
                className="max-sm:h-11"
                onClick={onConnect}
              >
                {t('settings.integrations.reconnect')}
              </Button>
            </div>
          </div>
        ) : null}

        {status.error !== null && status.status !== 'reconnect_required' ? (
          <ErrorState
            size="sm"
            title={t('settings.integrations.errorTitle')}
            description={t(googleErrorLabelKey(status.error.code))}
            action={
              <Button variant="secondary" onClick={onRetry}>
                {t('common.retry')}
              </Button>
            }
          />
        ) : null}

        {syncError !== null ? (
          <p
            role="alert"
            className="rounded-md border border-danger-mid bg-danger-soft p-3 text-md text-danger-ink"
          >
            {syncError}
          </p>
        ) : null}

        <Separator />

        <section aria-labelledby={calendarsId} className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h4 id={calendarsId} className="text-md font-medium text-ink">
              {t('settings.integrations.calendarsTitle')}
            </h4>
            <Button
              ref={chooseButton}
              variant="secondary"
              size="sm"
              disabled={!connected}
              className="max-sm:h-11"
              onClick={() => {
                // Remonta o seletor com o estado atual do servidor; aberto, o foco fica preso.
                setPickerRevision((current) => current + 1);
                setPickerOpen(true);
              }}
            >
              {t('settings.integrations.chooseCalendars')}
            </Button>
          </div>

          {calendarsLoading ? (
            <LoadingRows label={t('settings.integrations.calendarsLoading')} rows={2} />
          ) : calendarsError !== null ? (
            <LoadError
              size="sm"
              title={t('settings.integrations.calendarsError')}
              error={calendarsError}
              onRetry={onRetryCalendars}
            />
          ) : selected.length === 0 ? (
            <EmptyState
              size="sm"
              title={t('settings.integrations.calendarsEmptyTitle')}
              description={t('settings.integrations.calendarsEmptyDescription')}
            />
          ) : (
            <ul aria-label={t('settings.integrations.calendarsLabel')} className="grid gap-1.5">
              {selected.map((calendar) => (
                <li key={calendar.googleCalendarId} className="flex min-w-0 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    data-area={PALETTE_AREA[calendar.palette]}
                    className="size-2.5 shrink-0 rounded-full bg-area-mid"
                  />
                  <span className="min-w-0 flex-1 truncate text-md text-ink">
                    <bdi>{calendar.summary}</bdi>
                  </span>
                  {calendar.isPrimary ? (
                    <Badge tone="neutral" size="sm">
                      {t('settings.integrations.primaryCalendar')}
                    </Badge>
                  ) : null}
                  <Badge tone="area" size="sm" data-area={PALETTE_AREA[calendar.palette]}>
                    {t(PALETTE_LABEL_KEY[calendar.palette])}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </section>

        <Separator />

        <section aria-labelledby={scopesId} className="grid gap-2">
          <h4 id={scopesId} className="text-md font-medium text-ink">
            {t('settings.integrations.scopesTitle')}
          </h4>
          <p className="text-sm text-ink-3">{t('settings.integrations.scopesHelp')}</p>
          {status.scopes.length === 0 ? (
            <p className="text-md text-ink-2">{t('settings.integrations.scopes.none')}</p>
          ) : (
            <ul className="grid gap-1.5">
              {status.scopes.map((scope) => (
                <li key={scope} className="flex gap-2 text-md text-ink-2">
                  <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success-ink" />
                  {t(scopeLabelKey(scope))}
                </li>
              ))}
            </ul>
          )}
        </section>

        <Separator />

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <Button
            loading={syncing}
            disabled={syncing || !connected}
            aria-describedby={syncHelpId}
            className="max-sm:h-11"
            onClick={onSync}
          >
            {syncing ? t('settings.integrations.syncing') : t('settings.integrations.syncNow')}
          </Button>
          <Button
            variant="secondary"
            disabled={disconnectPending}
            className="max-sm:h-11"
            onClick={() => {
              setDeleteEvents(false);
              setDisconnectOpen(true);
            }}
          >
            {t('settings.integrations.disconnectDialog.action')}
          </Button>
          <p id={syncHelpId} className="sr-only">
            {syncHelp}
          </p>
        </div>
      </div>

      <GoogleCalendarPicker
        key={pickerRevision}
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        calendars={calendars}
        loading={calendarsLoading}
        error={calendarsError}
        onRetry={onRetryCalendars}
        onSave={onSaveCalendars}
        returnFocusTo={chooseButton}
      />

      <AlertDialog open={disconnectOpen} onOpenChange={setDisconnectOpen}>
        <AlertDialogContent>
          <div className="grid gap-3">
            <AlertDialogTitle>{t('settings.integrations.disconnectDialog.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('settings.integrations.disconnectDialog.description')}
            </AlertDialogDescription>
            <div className="grid gap-1 rounded-md border border-line bg-surface-2 p-3">
              <p className="text-md font-medium text-ink">
                {t('settings.integrations.disconnectDialog.keepTitle')}
              </p>
              <p className="text-sm text-ink-2">
                {t('settings.integrations.disconnectDialog.keepHelp')}
              </p>
            </div>
            <div className="flex items-start gap-2.5">
              <Checkbox
                id={deleteCheckboxId}
                checked={deleteEvents}
                disabled={disconnectPending}
                aria-describedby={`${deleteCheckboxId}-help`}
                onCheckedChange={(checked) => {
                  setDeleteEvents(checked === true);
                }}
              />
              <div className="grid gap-1">
                <label htmlFor={deleteCheckboxId} className="text-md text-ink">
                  {t('settings.integrations.disconnectDialog.deleteLabel')}
                </label>
                <p id={`${deleteCheckboxId}-help`} className="text-sm text-ink-3">
                  {t('settings.integrations.disconnectDialog.deleteHelp')}
                </p>
              </div>
            </div>
            <p className="text-sm text-ink-3 tabular-nums">
              {t('settings.integrations.disconnectDialog.calendars', {
                count: status.calendars.selected,
              })}
            </p>
          </div>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary" className="max-sm:h-11">
                {t('common.cancel')}
              </Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button
                variant={deleteEvents ? 'danger' : 'primary'}
                loading={disconnectPending}
                disabled={disconnectPending}
                className="max-sm:h-11"
                onClick={() => {
                  onDisconnect(!deleteEvents);
                }}
              >
                {t('settings.integrations.disconnectDialog.confirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsCard>
  );
}

export function GoogleCard(props: GoogleCardProps) {
  if (!props.status.configured) return <NotConfiguredCard />;
  if (props.status.status === 'disconnected') {
    return <DisconnectedCard connecting={props.connecting} onConnect={props.onConnect} />;
  }
  return <ConnectedCard {...props} />;
}
