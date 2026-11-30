import type { Settings } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Field, Input, Switch, useToast } from '@cupula/ui';
import { useErrorToast } from '../../api/feedback.ts';
import { usePatchSettings } from '../../api/hooks.ts';
import { SettingsCard } from './parts.tsx';

export function JournalSection({ settings }: { settings: Settings }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const patch = usePatchSettings();
  const reminder = settings.journal.reminder;

  const save = (enabled: boolean, time: string) => {
    patch.mutate(
      { journal: { reminder: { enabled, time } } },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('settings.saved') });
        },
        onError: (error) => {
          notifyError(error, t('errors.saveFailed'));
        },
      },
    );
  };

  return (
    <SettingsCard
      title={t('settings.journal.title')}
      description={t('settings.journal.description')}
    >
      <div className="grid gap-4">
        <div className="flex items-center gap-3">
          <Switch
            checked={reminder.enabled}
            aria-label={t('settings.journal.reminder')}
            disabled={patch.isPending}
            onCheckedChange={(checked) => {
              save(checked, reminder.time);
            }}
          />
          <span className="text-md text-ink">{t('settings.journal.reminder')}</span>
        </div>
        <p className="text-sm text-pretty text-ink-3">{t('settings.journal.reminderHelp')}</p>
        <Field
          label={t('settings.journal.time')}
          hint={t('settings.journal.timeHelp')}
          className="max-w-xs"
        >
          <Input
            type="time"
            value={reminder.time}
            disabled={patch.isPending}
            onChange={(event) => {
              if (event.target.value === '') return;
              save(reminder.enabled, event.target.value);
            }}
          />
        </Field>
      </div>
    </SettingsCard>
  );
}
