import type { Translate } from '@cupula/i18n';

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export function ageLabel(at: number, now: number, t: Translate): string {
  const elapsed = Math.max(0, now - at);
  if (elapsed < MINUTE_MS) return t('settings.integrations.status.justNow');
  if (elapsed < HOUR_MS) {
    return t('settings.integrations.status.minutes', {
      count: Math.max(1, Math.floor(elapsed / MINUTE_MS)),
    });
  }
  if (elapsed < DAY_MS) {
    return t('settings.integrations.status.hours', { count: Math.floor(elapsed / HOUR_MS) });
  }
  return t('settings.integrations.status.days', { count: Math.floor(elapsed / DAY_MS) });
}

export function expiresLabel(expiresAt: number, now: number, t: Translate): string {
  const remaining = expiresAt - now;
  if (remaining <= MINUTE_MS) return t('ai.approvals.expiresNow');
  if (remaining < HOUR_MS) {
    return t('ai.approvals.expiresMinutes', { count: Math.ceil(remaining / MINUTE_MS) });
  }
  return t('ai.approvals.expiresHours', { count: Math.ceil(remaining / HOUR_MS) });
}
