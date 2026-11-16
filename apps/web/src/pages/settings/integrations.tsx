import type {
  GoogleCalendar,
  GoogleCalendarChoice,
  GoogleDisconnectResult,
} from '@cupula/contracts';
import type { MessageKey, Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { cn, Spinner, useToast } from '@cupula/ui';
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { isApiError } from '../../api/client.ts';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useDisconnectGoogle,
  useGoogleCalendars,
  useGoogleStatus,
  useSetGoogleCalendars,
  useStartGoogleConnect,
  useSyncNow,
} from '../../api/google-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { GoogleCard, GoogleDisconnectNotice } from './google-card.tsx';
import { googleErrorLabelKey } from './google-status-line.tsx';
import { SettingsCard } from './parts.tsx';

/*
 * Seção Integrações das Configurações (contrato da fase 3, seções 7.1, 7.3 e 7.5).
 *
 * É a dona das consultas e mutações do Google; o cartão é só apresentação. A tela inteira é
 * o interruptor da integração: sem `.env`, não há botão; desconectada, nada sai da máquina;
 * `reconnect_required`, o acesso parou e a tela pede a conexão de novo.
 *
 * O retorno do OAuth chega aqui como `?google=<resultado>`, um código fechado. A mensagem é
 * traduzida a partir dele; o estado da conta vem sempre de `GET …/status`, nunca do
 * parâmetro (7.3).
 */

const CALLBACK_RESULT = {
  conectado: 'settings.integrations.callback.conectado',
  recusado: 'settings.integrations.callback.recusado',
  expirado: 'settings.integrations.callback.expirado',
  erro: 'settings.integrations.callback.erro',
  fechado: 'settings.integrations.callback.fechado',
} as const satisfies Record<string, MessageKey>;

type CallbackResult = keyof typeof CALLBACK_RESULT;

type NoticeTone = 'success' | 'warning' | 'danger';

const CALLBACK_TONES = {
  conectado: 'success',
  recusado: 'warning',
  expirado: 'warning',
  erro: 'danger',
  fechado: 'warning',
} as const satisfies Record<CallbackResult, NoticeTone>;

const NOTICE_CLASSES = {
  success: 'border-success-mid bg-success-soft text-success-ink',
  warning: 'border-warning-mid bg-warning-soft text-warning-ink',
  danger: 'border-danger-mid bg-danger-soft text-danger-ink',
} as const satisfies Record<NoticeTone, string>;

const EMPTY_CALENDARS: readonly GoogleCalendar[] = [];

/** Só os cinco resultados que o callback pode devolver entram; o resto é ignorado. */
function readCallbackResult(value: string | null): CallbackResult | null {
  switch (value) {
    case 'conectado':
    case 'recusado':
    case 'expirado':
    case 'erro':
    case 'fechado':
      return value;
    default:
      return null;
  }
}

/**
 * Falha de "sincronizar agora" em texto fechado. O `429` da trava de 10 s traz o
 * `retryAfterMs` em `details`; a mensagem do servidor não ecoa nada do Google.
 */
function syncErrorMessage(error: unknown, t: Translate): string {
  if (!isApiError(error)) return t('settings.integrations.errors.generic');
  if (error.code === 'network_error') return t('errors.network');
  if (error.code === 'rate_limited') {
    const raw = error.details?.['retryAfterMs'];
    const retryAfterMs = typeof raw === 'number' ? raw : error.retryAfterMs;
    if (typeof retryAfterMs === 'number' && retryAfterMs > 0) {
      return t('settings.integrations.syncRateLimited', {
        seconds: Math.ceil(retryAfterMs / 1_000),
      });
    }
    return t('settings.integrations.errors.rate_limited');
  }
  return t(googleErrorLabelKey(error.code));
}

export function IntegrationsSection() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const [params] = useSearchParams();
  const callbackParam = params.get('google');
  const callbackResult = readCallbackResult(callbackParam);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [disconnectResult, setDisconnectResult] = useState<GoogleDisconnectResult | null>(null);

  const status = useGoogleStatus();
  const connected = status.data?.status === 'connected';
  const calendarsQuery = useGoogleCalendars(connected);
  const connect = useStartGoogleConnect();
  const sync = useSyncNow();
  const choose = useSetGoogleCalendars();
  const disconnect = useDisconnectGoogle();

  const startConnect = (): void => {
    setDisconnectResult(null);
    setSyncError(null);
    connect.mutate(undefined, {
      onSuccess: (result) => {
        // Navegação de documento, nunca `fetch`: nenhum token chega ao front (2.4).
        window.location.assign(result.authorizationUrl);
      },
      onError: (error) => {
        notifyError(error, t('settings.integrations.connectFailed'));
      },
    });
  };

  const startSync = (): void => {
    setSyncError(null);
    sync.mutate(undefined, {
      onSuccess: (result) => {
        toast({
          tone: result.errors > 0 ? 'danger' : 'success',
          title: t('settings.integrations.syncDoneTitle'),
          description: t('settings.integrations.syncDone', {
            pulled: result.pulled,
            pushed: result.pushed,
          }),
        });
      },
      onError: (error) => {
        setSyncError(syncErrorMessage(error, t));
      },
    });
  };

  const disconnectAccount = (keepEvents: boolean): void => {
    setDisconnectResult(null);
    disconnect.mutate(
      { keepEvents },
      {
        onSuccess: (result) => {
          setDisconnectResult(result);
        },
        onError: (error) => {
          notifyError(error, t('settings.integrations.disconnectFailed'));
        },
      },
    );
  };

  const saveCalendars = async (items: GoogleCalendarChoice[]): Promise<void> => {
    await choose.mutateAsync({ items });
    toast({ tone: 'success', title: t('settings.integrations.picker.saved') });
  };

  const retryStatus = (): void => {
    if (connected) {
      startSync();
      return;
    }
    void status.refetch();
  };

  const notice =
    callbackResult === null
      ? null
      : { tone: CALLBACK_TONES[callbackResult], text: t(CALLBACK_RESULT[callbackResult]) };

  const body = (): ReactNode => {
    if (status.isError) {
      return (
        <LoadError
          title={t('errors.loadTitle')}
          error={status.error}
          onRetry={() => {
            void status.refetch();
          }}
        />
      );
    }
    if (status.isPending) {
      return (
        <SettingsCard description={t('settings.integrations.description')}>
          {callbackParam !== null ? (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-3 text-md text-ink-2"
            >
              <Spinner size="sm" tone="action" />
              {t('settings.integrations.connecting')}
            </div>
          ) : (
            <LoadingRows label={t('settings.integrations.loading')} rows={3} />
          )}
        </SettingsCard>
      );
    }
    const data = status.data;
    return (
      <GoogleCard
        status={data}
        calendars={calendarsQuery.data?.items ?? EMPTY_CALENDARS}
        calendarsLoading={connected && calendarsQuery.isPending}
        calendarsError={calendarsQuery.error}
        connecting={connect.isPending}
        syncing={sync.isPending}
        syncError={syncError}
        disconnectPending={disconnect.isPending}
        onConnect={startConnect}
        onSync={startSync}
        onDisconnect={disconnectAccount}
        onSaveCalendars={saveCalendars}
        onRetry={retryStatus}
        onRetryCalendars={() => {
          void calendarsQuery.refetch();
        }}
      />
    );
  };

  return (
    <div className="grid gap-4">
      {notice !== null ? (
        <p
          role="status"
          aria-label={t('settings.integrations.noticeLabel')}
          className={cn('rounded-lg border p-3 text-md', NOTICE_CLASSES[notice.tone])}
        >
          {notice.text}
        </p>
      ) : null}
      {body()}
      {disconnectResult !== null ? <GoogleDisconnectNotice result={disconnectResult} /> : null}
    </div>
  );
}
