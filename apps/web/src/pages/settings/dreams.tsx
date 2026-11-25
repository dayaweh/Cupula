import type { DreamRevisit, Settings } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { RadioGroup, RadioGroupItem, useToast } from '@cupula/ui';
import { useId } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { usePatchSettings } from '../../api/hooks.ts';
import { SettingsCard } from './parts.tsx';

const REVISIT_LABELS = {
  off: 'settings.dreams.off',
  monthly: 'settings.dreams.monthly',
  quarterly: 'settings.dreams.quarterly',
} as const satisfies Record<DreamRevisit, MessageKey>;

const REVISIT_OPTIONS: readonly DreamRevisit[] = ['off', 'monthly', 'quarterly'];

export function DreamsSection({ settings }: { settings: Settings }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const patch = usePatchSettings();
  const titleId = useId();
  const revisit = settings.dreams.revisit;

  return (
    <SettingsCard title={t('settings.dreams.title')} description={t('settings.dreams.description')}>
      <div className="grid gap-3">
        <p id={titleId} className="text-md font-medium text-ink">
          {t('settings.dreams.revisit')}
        </p>
        <RadioGroup
          aria-labelledby={titleId}
          value={revisit}
          disabled={patch.isPending}
          className="gap-x-6 gap-y-2.5 sm:grid-flow-col sm:justify-start"
          onValueChange={(next) => {
            const option = REVISIT_OPTIONS.find((item) => item === next);
            if (option === undefined || option === revisit) return;
            patch.mutate(
              { dreams: { revisit: option } },
              {
                onSuccess: () => {
                  toast({ tone: 'success', title: t('settings.saved') });
                },
                onError: (error) => {
                  notifyError(error, t('errors.saveFailed'));
                },
              },
            );
          }}
        >
          {REVISIT_OPTIONS.map((option) => {
            const id = `${titleId}-${option}`;
            return (
              <div key={option} className="flex items-center gap-2.5">
                <RadioGroupItem id={id} value={option} />
                <label htmlFor={id} className="text-md text-ink">
                  {t(REVISIT_LABELS[option])}
                </label>
              </div>
            );
          })}
        </RadioGroup>
        <p className="text-sm text-pretty text-ink-3">{t('settings.dreams.help')}</p>
      </div>
    </SettingsCard>
  );
}
