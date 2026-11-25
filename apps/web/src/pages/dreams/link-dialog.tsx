import type { DreamLinkTarget } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  RadioGroup,
  RadioGroupItem,
  useToast,
} from '@cupula/ui';
import { useState } from 'react';
import { useGoals } from '../../api/goals-hooks.ts';
import { useLinkDream, useDream } from '../../api/dream-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useProjectList } from '../../api/projects-hooks.ts';
import { useTravelPlaces } from '../../api/travel-place-hooks.ts';
import { useTravelTrips } from '../../api/travel-hooks.ts';

export interface LinkDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly dreamId: string;
}

interface Candidate {
  readonly targetType: DreamLinkTarget;
  readonly targetId: string;
  readonly title: string;
  readonly detail: string | null;
}

const GROUPS = [
  { type: 'goal', key: 'dreamLink.link.groupGoal' },
  { type: 'project', key: 'dreamLink.link.groupProject' },
  { type: 'travel_trip', key: 'dreamLink.link.groupTrip' },
  { type: 'travel_place', key: 'dreamLink.link.groupPlace' },
] as const;

function normalize(text: string): string {
  return text.toLocaleLowerCase('pt-BR');
}

export function LinkDialog({ open, onOpenChange, dreamId }: LinkDialogProps) {
  if (!open) return null;
  return <LinkDialogBody onOpenChange={onOpenChange} dreamId={dreamId} />;
}

interface LinkDialogBodyProps {
  readonly onOpenChange: (open: boolean) => void;
  readonly dreamId: string;
}

function LinkDialogBody({ onOpenChange, dreamId }: LinkDialogBodyProps) {
  const t = useT();
  const dream = useDream(dreamId);
  const goals = useGoals();
  const projects = useProjectList();
  const trips = useTravelTrips({});
  const places = useTravelPlaces({});
  const link = useLinkDream();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const [term, setTerm] = useState('');
  const [selected, setSelected] = useState('');
  const [error, setError] = useState<string | null>(null);

  const linked = new Set(
    (dream.data?.progress ?? []).map((item) => `${item.targetType}:${item.targetId}`),
  );
  const needle = normalize(term.trim());

  const candidates: readonly Candidate[] = [
    ...(goals.data?.items ?? []).map((goal) => ({
      targetType: 'goal' as const,
      targetId: goal.id,
      title: goal.title,
      detail: null,
    })),
    ...(projects.data?.items ?? []).map((project) => ({
      targetType: 'project' as const,
      targetId: project.id,
      title: project.name,
      detail: null,
    })),
    ...(trips.data?.pages.flatMap((page) => page.items) ?? []).map((trip) => ({
      targetType: 'travel_trip' as const,
      targetId: trip.id,
      title: trip.name,
      detail: null,
    })),
    ...(places.data?.items ?? []).map((place) => ({
      targetType: 'travel_place' as const,
      targetId: place.id,
      title: place.name,
      detail: `${place.city}, ${place.country}`,
    })),
  ].filter((candidate) => {
    if (linked.has(`${candidate.targetType}:${candidate.targetId}`)) return false;
    if (needle === '') return true;
    return normalize(`${candidate.title} ${candidate.detail ?? ''}`).includes(needle);
  });

  const loading = goals.isPending || projects.isPending || trips.isPending || places.isPending;

  const submit = () => {
    const chosen = candidates.find(
      (candidate) => `${candidate.targetType}:${candidate.targetId}` === selected,
    );
    if (chosen === undefined) {
      setError(t('dreamLink.link.empty'));
      return;
    }
    setError(null);
    link.mutate(
      {
        id: dreamId,
        input: { targetType: chosen.targetType, targetId: chosen.targetId },
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('dreamLink.link.done') });
          setSelected('');
          setTerm('');
          onOpenChange(false);
        },
        onError: (failure) => {
          notifyError(failure, t('dreamLink.link.failed'));
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} data-area="dreams">
        <DialogHeader>
          <DialogTitle>{t('dreamLink.link.title')}</DialogTitle>
          <DialogDescription>{t('dreamLink.link.description')}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <Field label={t('dreamLink.link.search')}>
            <Input
              type="search"
              value={term}
              placeholder={t('dreamLink.link.searchPlaceholder')}
              onChange={(event) => {
                setTerm(event.target.value);
                setSelected('');
              }}
            />
          </Field>

          {loading ? (
            <p className="text-sm text-ink-3">{t('dreamLink.link.loading')}</p>
          ) : candidates.length === 0 ? (
            <p className="text-sm text-ink-3">{t('dreamLink.link.empty')}</p>
          ) : (
            <RadioGroup
              value={selected}
              aria-label={t('dreamLink.link.title')}
              onValueChange={(value) => {
                setSelected(value);
                setError(null);
              }}
              className="max-h-80 gap-3 overflow-y-auto"
            >
              {GROUPS.map((group) => {
                const items = candidates.filter((item) => item.targetType === group.type);
                if (items.length === 0) return null;
                return (
                  <section key={group.type} aria-label={t(group.key)} className="grid gap-1.5">
                    <h3 className="text-xs font-medium text-ink-3">{t(group.key)}</h3>
                    <ul className="grid gap-1.5">
                      {items.map((item) => {
                        const id = `link-${group.type}-${item.targetId}`;
                        return (
                          <li key={id} className="flex items-start gap-2">
                            <RadioGroupItem id={id} value={`${item.targetType}:${item.targetId}`} />
                            <div className="grid min-w-0 gap-0.5">
                              <label htmlFor={id} className="text-sm text-ink">
                                <bdi>{item.title}</bdi>
                              </label>
                              {item.detail === null ? null : (
                                <span className="text-xs text-ink-3">
                                  <bdi>{item.detail}</bdi>
                                </span>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </RadioGroup>
          )}

          {error === null ? null : (
            <p role="alert" className="text-sm font-medium text-danger-ink">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button disabled={selected === ''} loading={link.isPending} onClick={submit}>
            {t('dreamLink.link.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
