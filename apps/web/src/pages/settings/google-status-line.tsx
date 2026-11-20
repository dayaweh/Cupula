import type { GoogleStatus } from '@cupula/contracts';
import { formatDateTime, type MessageKey, type Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Spinner } from '@cupula/ui';
import { useState, type ReactNode } from 'react';
import type { GoogleConflictView } from '../../api/google-hooks.ts';

const MINUTE_MS = 60 * 1_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function googleErrorLabelKey(code: string): MessageKey {
  switch (code) {
    case 'not_configured':
      return 'settings.integrations.errors.not_configured';
    case 'unauthorized':
      return 'settings.integrations.errors.unauthorized';
    case 'insufficient_permissions':
      return 'settings.integrations.errors.insufficient_permissions';
    case 'not_found':
      return 'settings.integrations.errors.not_found';
    case 'rate_limited':
      return 'settings.integrations.errors.rate_limited';
    case 'quota':
      return 'settings.integrations.errors.quota';
    case 'sync_token_expired':
      return 'settings.integrations.errors.sync_token_expired';
    case 'invalid_request':
      return 'settings.integrations.errors.invalid_request';
    case 'network':
      return 'settings.integrations.errors.network';
    case 'timeout':
      return 'settings.integrations.errors.timeout';
    case 'revoked':
      return 'settings.integrations.errors.revoked';
    case 'server_error':
      return 'settings.integrations.errors.server_error';
    case 'full_sync_incomplete':
      return 'settings.integrations.errors.full_sync_incomplete';
    default:
      return 'settings.integrations.errors.generic';
  }
}

function ageLabel(at: number, now: number, t: Translate): string {
  const elapsed = Math.max(0, now - at);
  if (elapsed < MINUTE_MS) return t('settings.integrations.status.justNow');
  if (elapsed < HOUR_MS) {
    return t('settings.integrations.status.minutes', {
      count: Math.max(1, Math.floor(elapsed / MINUTE_MS)),
    });
  }
  if (elapsed < DAY_MS) {
    return t('settings.integrations.status.hours', {
      count: Math.floor(elapsed / HOUR_MS),
    });
  }
  return t('settings.integrations.status.days', {
    count: Math.floor(elapsed / DAY_MS),
  });
}

export interface GoogleStatusLineProps {
  readonly status: GoogleStatus;
  readonly syncing: boolean;
  readonly now?: number;
  readonly conflicts?: readonly GoogleConflictView[] | undefined;
}

const CONFLICT_LIST_LIMIT = 10;

export interface GoogleConflictsProps {
  readonly items: readonly GoogleConflictView[];
  readonly now?: number | undefined;
}

export function GoogleConflicts({ items, now }: GoogleConflictsProps) {
  const t = useT();
  const [renderedAt] = useState(() => Date.now());
  const clock = now ?? renderedAt;
  const recent = items.filter((item) => {
    const age = clock - item.resolvedAt;
    return age < DAY_MS;
  });
  if (recent.length === 0) return null;
  const shown = recent.slice(0, CONFLICT_LIST_LIMIT);

  return (
    <details className="min-w-0 text-md text-ink-2">
      <summary className="flex cursor-pointer items-center gap-2 rounded-md py-0.5">
        <Badge tone="warning" size="sm">
          {t('settings.integrations.conflicts.count', { count: recent.length })}
        </Badge>
        <span className="text-sm text-ink-3">{t('settings.integrations.conflicts.open')}</span>
      </summary>
      <ul
        aria-label={t('settings.integrations.conflicts.listLabel')}
        className="mt-1.5 grid gap-1.5 pl-1"
      >
        {shown.map((item) => (
          <li key={item.id} className="text-sm">
            <bdi className="font-medium text-ink">
              {item.title ?? t('settings.integrations.conflicts.unknownTitle')}
            </bdi>{' '}
            <span>
              {item.winner === 'remote'
                ? t('settings.integrations.conflicts.remoteWon')
                : t('settings.integrations.conflicts.localWon')}
            </span>
            {', '}
            <span title={formatDateTime(item.resolvedAt)}>
              {t('settings.integrations.conflicts.when', {
                date: formatDateTime(item.resolvedAt),
              })}
            </span>
          </li>
        ))}
      </ul>
      {recent.length > shown.length ? (
        <p className="mt-1 text-sm text-ink-3">
          {t('settings.integrations.conflicts.more', { count: recent.length - shown.length })}
        </p>
      ) : null}
    </details>
  );
}

export function GoogleStatusLine({ status, syncing, now, conflicts }: GoogleStatusLineProps) {
  const t = useT();
  const [renderedAt] = useState(() => Date.now());
  const clock = now ?? renderedAt;

  const lastSyncBadge = (): ReactNode => {
    if (status.lastSyncResult === null) return null;
    if (status.lastSyncResult === 'partial') {
      return (
        <Badge tone="warning" size="sm">
          {t('settings.integrations.status.badge.partial')}
        </Badge>
      );
    }
    if (status.lastSyncResult === 'error') {
      return (
        <Badge tone="danger" size="sm">
          {t('settings.integrations.status.badge.error')}
        </Badge>
      );
    }
    return (
      <Badge tone="success" size="sm">
        {t('settings.integrations.status.badge.synced')}
      </Badge>
    );
  };

  const main = (): ReactNode => {
    if (status.status === 'reconnect_required') {
      return (
        <Badge tone="warning" size="sm">
          {t('settings.integrations.status.reconnect')}
        </Badge>
      );
    }
    if (status.status === 'disconnected') {
      return (
        <Badge tone="neutral" size="sm">
          {t('settings.integrations.status.disconnected')}
        </Badge>
      );
    }
    if (syncing) {
      return (
        <>
          <Spinner size="sm" tone="action" />
          <span>{t('settings.integrations.status.syncing')}</span>
          <Badge tone="info" size="sm">
            {t('settings.integrations.status.badge.syncing')}
          </Badge>
        </>
      );
    }
    if (status.error !== null) {
      return (
        <>
          <Badge tone="danger" size="sm">
            {t('settings.integrations.status.badge.error')}
          </Badge>
          <span title={formatDateTime(status.error.at)}>
            {t('settings.integrations.status.failed', {
              reason: t(googleErrorLabelKey(status.error.code)),
            })}
          </span>
        </>
      );
    }
    if (status.lastSyncAt !== null) {
      return (
        <>
          {lastSyncBadge()}
          <span
            title={t('settings.integrations.status.lastSyncTitle', {
              date: formatDateTime(status.lastSyncAt),
            })}
          >
            {t('settings.integrations.status.lastSync', {
              when: ageLabel(status.lastSyncAt, clock, t),
            })}
          </span>
        </>
      );
    }
    return <span>{t('settings.integrations.status.never')}</span>;
  };

  return (
    <div className="grid min-w-0 gap-1.5">
      <div
        role="status"
        aria-live="polite"
        aria-label={t('settings.integrations.status.label')}
        className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-md text-ink-2"
      >
        {main()}
        {status.pendingPushes > 0 ? (
          <Badge tone="info" size="sm">
            {t('settings.integrations.pendingPushes', { count: status.pendingPushes })}
          </Badge>
        ) : null}
        {status.unsupportedSeries > 0 ? (
          <Badge tone="warning" size="sm">
            {t('settings.integrations.unsupportedSeries', { count: status.unsupportedSeries })}
          </Badge>
        ) : null}
      </div>
      <GoogleConflicts items={conflicts ?? []} now={clock} />
    </div>
  );
}
