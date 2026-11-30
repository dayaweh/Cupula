import { DEFAULT_SETTINGS, type Settings } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, useToast } from '@cupula/ui';
import { LayoutGrid, Pencil } from 'lucide-react';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { usePatchSettings } from '../../api/hooks.ts';
import { SettingsCard } from './parts.tsx';

export function HomeSection({ settings }: { settings: Settings }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const patch = usePatchSettings();
  const defaultOrder =
    JSON.stringify(settings.home.cards) === JSON.stringify(DEFAULT_SETTINGS.home.cards);

  return (
    <SettingsCard title={t('settings.home.title')} description={t('settings.home.description')}>
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="secondary" iconStart={<Pencil aria-hidden="true" />}>
          <Link to="/?editar=inicio">{t('settings.home.edit')}</Link>
        </Button>
        <Button
          variant="ghost"
          iconStart={<LayoutGrid aria-hidden="true" />}
          loading={patch.isPending}
          disabled={
            defaultOrder && settings.home.cards.length === DEFAULT_SETTINGS.home.cards.length
          }
          onClick={() => {
            patch.mutate(
              { home: { cards: DEFAULT_SETTINGS.home.cards.map((card) => ({ ...card })) } },
              {
                onSuccess: () => {
                  toast({ tone: 'success', title: t('settings.home.restored') });
                },
                onError: (error) => {
                  notifyError(error, t('settings.home.restoreFailed'));
                },
              },
            );
          }}
        >
          {t('settings.home.restore')}
        </Button>
      </div>
      <p className="mt-3 text-sm text-pretty text-ink-3">{t('settings.home.editHelp')}</p>
      <p className="text-sm text-pretty text-ink-3">{t('settings.home.restoreHelp')}</p>
    </SettingsCard>
  );
}
