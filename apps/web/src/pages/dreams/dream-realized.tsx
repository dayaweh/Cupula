import type { Dream } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Card, EmptyState, Field, PageHeader, Select, useToast } from '@cupula/ui';
import { Check, Sparkles, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useRealizedDreams, useUnrealizeDream } from '../../api/dream-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useLifeAreas } from '../../api/hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { dreamFileSrc, formatDreamDayLong } from './dream-format.tsx';
import { DreamForm, NEW_DREAM_SHORTCUT, useNewDreamShortcut } from './dream-form.tsx';
import { undoLatestActivity } from './dream-undo.ts';
import { DreamsNav } from './dreams-nav.tsx';

function RealizedCard({ dream }: { readonly dream: Dream }) {
  const t = useT();
  const unrealize = useUnrealizeDream();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const src = dreamFileSrc(dream.realized?.photo?.fileId ?? dream.image?.thumbFileId ?? null);

  return (
    <Card role="article" padding="none" className="grid gap-0 sm:grid-cols-[186px_minmax(0,1fr)]">
      {src === undefined ? null : (
        <span className="block overflow-hidden bg-surface-3">
          <img src={src} alt={dream.title} className="h-36 w-full object-cover sm:h-full" />
        </span>
      )}
      <div className="grid content-start gap-2 p-card">
        <p className="text-xs text-area-deep">
          {dream.realized === null ? null : formatDreamDayLong(dream.realized.day)}
        </p>
        <h3 className="font-display text-lg leading-snug font-medium text-ink">
          <Link to={`/sonhos/sonho/${dream.id}`} className="underline-offset-4 hover:underline">
            <bdi>{dream.title}</bdi>
          </Link>
        </h3>
        {dream.realized?.note === null || dream.realized?.note === undefined ? null : (
          <p className="text-sm text-ink-2">
            <bdi>{dream.realized.note}</bdi>
          </p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Badge tone="success" shape="pill">
            <Check aria-hidden="true" className="size-3.5" />
            {t('dreams.realized.realizedBadge')}
          </Badge>
          <Button
            size="sm"
            variant="ghost"
            iconStart={<Undo2 aria-hidden="true" />}
            loading={unrealize.isPending}
            onClick={() => {
              unrealize.mutate(dream.id, {
                onSuccess: () => {
                  toast({
                    tone: 'success',
                    title: t('dreams.realized.carriedBack'),
                    description: dream.title,
                    action: {
                      label: t('dreams.realized.undo'),
                      altText: t('dreams.realized.undoAlt', { title: dream.title }),
                      onClick: () => {
                        void (async () => {
                          try {
                            const restored = await undoLatestActivity(
                              ['dream_unrealize'],
                              dream.id,
                            );
                            if (!restored) {
                              toast({ tone: 'danger', title: t('dreams.realized.undoFailed') });
                              return;
                            }
                            toast({ tone: 'success', title: t('dreams.realized.undone') });
                          } catch (error) {
                            notifyError(error, t('dreams.realized.undoFailed'));
                          }
                        })();
                      },
                    },
                  });
                },
                onError: (error) => {
                  notifyError(error, t('dreams.realized.carryBackFailed'));
                },
              });
            }}
          >
            {t('dreams.realized.carryBack')}
          </Button>
        </div>
      </div>
    </Card>
  );
}

export function DreamRealizedPage() {
  const t = useT();
  useDocumentTitle(t('dreams.realized.title'));
  const cupolas = useCupolas();
  const areas = useLifeAreas();
  const [cupolaId, setCupolaId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [formOpen, setFormOpen] = useState(false);

  useNewDreamShortcut(() => {
    setFormOpen(true);
  }, !formOpen);
  const timeline = useRealizedDreams({
    ...(cupolaId === '' ? {} : { cupolaId }),
    ...(areaId === '' ? {} : { areaId }),
  });
  const hasFilters = cupolaId !== '' || areaId !== '';
  const years = timeline.data?.years ?? [];

  return (
    <div data-area="dreams" className="grid gap-5">
      <PageHeader
        title={t('dreams.realized.title')}
        description={t('dreams.realized.description')}
        icon={<Sparkles aria-hidden="true" />}
        actions={
          <>
            <Button variant="secondary" className="max-sm:min-h-11" asChild>
              <Link to="/sonhos/todos">{t('dreams.library.title')}</Link>
            </Button>
            <Button
              className="max-sm:min-h-11"
              aria-keyshortcuts={NEW_DREAM_SHORTCUT}
              iconStart={<Sparkles aria-hidden="true" />}
              onClick={() => {
                setFormOpen(true);
              }}
            >
              {t('dreams.realized.newDream')}
            </Button>
          </>
        }
      />

      <DreamsNav active="realized" />

      <div role="region" aria-label={t('dreams.realized.title')} className="grid gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <p className="text-sm text-ink-3" aria-live="polite">
            {t('dreams.realized.count', { count: timeline.data?.total ?? 0 })}
          </p>
          <div className="grid w-full gap-2 sm:w-auto sm:grid-cols-2">
            <Field label={t('dreams.realized.cupola')}>
              <Select
                value={cupolaId}
                onChange={(event) => {
                  setCupolaId(event.target.value);
                }}
              >
                <option value="">{t('dreams.realized.allCupolas')}</option>
                {(cupolas.data?.items ?? [])
                  .filter((cupola) => !cupola.isPersonal)
                  .map((cupola) => (
                    <option key={cupola.id} value={cupola.id}>
                      {cupola.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label={t('dreams.realized.area')}>
              <Select
                value={areaId}
                onChange={(event) => {
                  setAreaId(event.target.value);
                }}
              >
                <option value="">{t('dreams.realized.allAreas')}</option>
                {(areas.data?.items ?? []).map((area) => (
                  <option key={area.id} value={area.id}>
                    {area.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </div>

        {timeline.isPending ? (
          <LoadingRows label={t('dreams.realized.loading')} rows={4} />
        ) : timeline.isError ? (
          <LoadError
            title={t('dreams.realized.errorTitle')}
            error={timeline.error}
            onRetry={() => {
              void timeline.refetch();
            }}
          />
        ) : years.length === 0 ? (
          <EmptyState
            title={
              hasFilters ? t('dreams.realized.filteredEmptyTitle') : t('dreams.realized.emptyTitle')
            }
            description={
              hasFilters
                ? t('dreams.realized.filteredEmptyDescription')
                : t('dreams.realized.emptyDescription')
            }
            size="sm"
          />
        ) : (
          <ol className="grid gap-8">
            {years.map((group) => (
              <li key={group.year} className="grid gap-3">
                <div className="flex items-baseline gap-4">
                  <h2 className="font-display text-3xl font-medium text-area-deep tabular-nums">
                    {String(group.year)}
                  </h2>
                  <span aria-hidden="true" className="h-px flex-1 bg-line-strong" />
                </div>
                <ul className="grid gap-3 sm:pl-8">
                  {group.dreams.map((dream) => (
                    <li key={dream.id} className="min-w-0">
                      <RealizedCard dream={dream} />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </div>

      <DreamForm open={formOpen} onOpenChange={setFormOpen} />
    </div>
  );
}
