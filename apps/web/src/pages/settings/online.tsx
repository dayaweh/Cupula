import type { Settings } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Switch, useToast } from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useErrorToast } from '../../api/feedback.ts';
import { usePatchSettings } from '../../api/hooks.ts';
import { travelKeys } from '../../api/travel-hooks.ts';
import { SettingsCard } from './parts.tsx';

export function OnlineSection({ settings }: { settings: Settings }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const client = useQueryClient();
  const patch = usePatchSettings();
  const enabled = settings.online.enabled;

  return (
    <SettingsCard title={t('settings.online.title')} description={t('settings.online.description')}>
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Switch
            id="recursos-online"
            checked={enabled}
            disabled={patch.isPending}
            onCheckedChange={(checked) => {
              if (checked === enabled) return;
              patch.mutate(
                { online: { enabled: checked } },
                {
                  onSuccess: () => {
                    toast({ tone: 'success', title: t('settings.saved') });
                    void client.invalidateQueries({ queryKey: travelKeys.all });
                  },
                  onError: (error) => {
                    notifyError(error, t('errors.saveFailed'));
                  },
                },
              );
            }}
          />
          <label htmlFor="recursos-online" className="text-md font-medium text-ink">
            {t('settings.online.title')}
          </label>
          <p aria-live="polite" className="text-sm font-medium text-ink-2">
            {enabled ? t('settings.online.stateOn') : t('settings.online.stateOff')}
          </p>
        </div>
        <p className="text-md text-pretty text-ink-2">{t('settings.online.on')}</p>
        <p className="text-md text-pretty text-ink-2">{t('settings.online.off')}</p>
        <p className="text-md text-pretty text-ink-2">{t('settings.online.stays')}</p>
        <p className="text-sm text-pretty text-ink-3">{t('settings.online.privacy')}</p>
      </div>
    </SettingsCard>
  );
}
