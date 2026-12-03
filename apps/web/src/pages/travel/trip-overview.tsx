import { LIMITS, type TravelTripDetail } from '@cupula/contracts';
import { formatCurrency } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, Progress, Switch, useToast } from '@cupula/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useCupolaMembers } from '../../api/cupolas-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useLifeAreas, useTags } from '../../api/hooks.ts';
import { useCreatePage } from '../../api/notes-hooks.ts';
import { listActivity, undoActivity } from '../../api/resources.ts';
import {
  travelKeys,
  useAddTravelCompanion,
  useRemoveTravelCompanion,
  useTravelItinerary,
  useUpdateTravelTrip,
} from '../../api/travel-hooks.ts';
import { PersonPicker } from '../people/person-picker.tsx';
import {
  formatDayShort,
  formatTripDay,
  formatTripRange,
  formatZonedClock,
  formatZonedDay,
  reservationTypeLabel,
  travelStatusLabel,
} from './travel-format.ts';

async function undoDiaryUnlink(tripId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) =>
      item.entityType === 'travel_trip_edit' && item.entityId === tripId && item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

const MEMBER_ROLE_KEY = {
  owner: 'travel.overview.roleOwner',
  editor: 'travel.overview.roleEditor',
  viewer: 'travel.overview.roleViewer',
} as const;

function Section({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <section
      aria-label={label}
      className="grid grid-cols-1 gap-2 rounded-xl border border-line bg-surface p-card"
    >
      <h2 className="font-display text-xl leading-snug font-medium text-ink">{label}</h2>
      {children}
    </section>
  );
}

export interface TripOverviewProps {
  readonly trip: TravelTripDetail;
}

export function TripOverview({ trip }: TripOverviewProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const addCompanion = useAddTravelCompanion();
  const removeCompanion = useRemoveTravelCompanion();
  const itinerary = useTravelItinerary(trip.id);
  const areas = useLifeAreas();
  const tags = useTags();
  const members = useCupolaMembers(trip.cupolaId ?? '', trip.cupolaId !== null);
  const update = useUpdateTravelTrip();
  const client = useQueryClient();
  const createPage = useCreatePage();
  const range = formatTripRange(trip.startDay, trip.endDay);
  const companions = trip.companions ?? [];
  const undatedCount = itinerary.data?.undated.items.length ?? 0;
  const next = trip.nextReservation;
  const canEdit = trip.myRole === null || trip.myRole !== 'viewer';
  const areaName =
    trip.lifeAreaId === null
      ? null
      : ((areas.data?.items ?? []).find((area) => area.id === trip.lifeAreaId)?.name ?? null);
  const tagNames = (tags.data?.items ?? [])
    .filter((tag) => trip.tagIds.includes(tag.id))
    .map((tag) => tag.name);

  const toggleReminder = (checked: boolean) => {
    if (checked === trip.remindEnabled) return;
    update.mutate(
      { id: trip.id, input: { baseRevision: trip.revision, remindEnabled: checked } },
      {
        onSuccess: () => {
          toast({
            tone: 'success',
            title: checked ? t('travel.overview.reminderOn') : t('travel.overview.reminderOff'),
          });
        },
        onError: (error) => {
          notifyError(error, t('travel.overview.reminderFailed'));
        },
      },
    );
  };

  const createDiary = () => {
    createPage.mutate(
      { title: trip.name, templateRef: 'b.trip' },
      {
        onSuccess: (page) => {
          update.mutate(
            { id: trip.id, input: { baseRevision: trip.revision, pageId: page.id } },
            {
              onSuccess: () => {
                toast({ tone: 'success', title: t('travel.overview.diaryCreated') });
              },
              onError: (error) => {
                notifyError(error, t('travel.overview.diaryFailed'));
              },
            },
          );
        },
        onError: (error) => {
          notifyError(error, t('travel.overview.diaryFailed'));
        },
      },
    );
  };

  const unlinkDiary = () => {
    update.mutate(
      { id: trip.id, input: { baseRevision: trip.revision, pageId: null } },
      {
        onSuccess: () => {
          toast({
            tone: 'success',
            title: t('travel.overview.diaryUnlinked'),
            action: {
              label: t('travel.overview.diaryUndo'),
              altText: t('travel.overview.diaryUndoAlt'),
              onClick: () => {
                void (async () => {
                  try {
                    const undone = await undoDiaryUnlink(trip.id);
                    if (!undone) {
                      toast({ tone: 'danger', title: t('travel.overview.diaryFailed') });
                      return;
                    }
                    await client.invalidateQueries({ queryKey: travelKeys.detail(trip.id) });
                    toast({ tone: 'success', title: t('travel.overview.diaryRelinked') });
                  } catch (error) {
                    notifyError(error, t('travel.overview.diaryFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('travel.overview.diaryFailed'));
        },
      },
    );
  };

  const changeCompanions = (nextPeople: readonly { id: string }[]) => {
    const before = new Set(companions.map((person) => person.id));
    const after = new Set(nextPeople.map((person) => person.id));
    for (const person of nextPeople) {
      if (!before.has(person.id)) {
        addCompanion.mutate({ tripId: trip.id, input: { personId: person.id } });
      }
    }
    for (const person of companions) {
      if (!after.has(person.id)) {
        removeCompanion.mutate({ tripId: trip.id, personId: person.id });
      }
    }
  };

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <Section label={t('travel.overview.summary')}>
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">{t('travel.overview.dates')}</dt>
            <dd className="text-md text-ink">
              {range === null ? travelStatusLabel(t, trip.status) : <bdi>{range}</bdi>}
            </dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">{t('travel.overview.daysCount')}</dt>
            <dd className="text-md text-ink">{t('travel.detail.days', { count: trip.days })}</dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">{t('travel.overview.stopsCount')}</dt>
            <dd className="text-md text-ink">{trip.stops.length}</dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">{t('travel.overview.budget')}</dt>
            <dd className="text-md text-ink">{formatCurrency(trip.budget.totalCents)}</dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">{t('travel.overview.area')}</dt>
            <dd className="text-md text-ink">
              {areaName === null ? (
                <span className="text-ink-3">{t('travel.overview.noArea')}</span>
              ) : (
                <bdi>{areaName}</bdi>
              )}
            </dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">{t('travel.overview.tags')}</dt>
            <dd className="text-md text-ink">
              {tagNames.length === 0 ? (
                <span className="text-ink-3">{t('travel.overview.noTags')}</span>
              ) : (
                <span className="flex flex-wrap gap-x-2">
                  {tagNames.map((name) => (
                    <bdi key={name}>{name}</bdi>
                  ))}
                </span>
              )}
            </dd>
          </div>
        </dl>

        {trip.budget.totalCents === 0 && trip.budget.plannedCents === 0 ? (
          <p className="text-sm text-ink-3">{t('travel.overview.budgetEmpty')}</p>
        ) : (
          <div className="grid gap-3">
            <dl className="grid gap-3 sm:grid-cols-3">
              <div className="grid gap-0.5">
                <dt className="text-xs text-ink-3 uppercase">{t('travel.overview.planned')}</dt>
                <dd className="text-md text-ink">{formatCurrency(trip.budget.plannedCents)}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-ink-3 uppercase">{t('travel.overview.realized')}</dt>
                <dd className="text-md text-ink">{formatCurrency(trip.budget.realizedCents)}</dd>
              </div>
              <div className="grid gap-0.5">
                <dt className="text-xs text-ink-3 uppercase">{t('travel.overview.remaining')}</dt>
                <dd className="text-md text-ink">{formatCurrency(trip.budget.remainingCents)}</dd>
              </div>
            </dl>
            <Progress value={trip.budget.percent} max={100} label={t('travel.overview.realized')} />
          </div>
        )}
      </Section>

      <Section label={t('travel.overview.nextReservation')}>
        {next === null ? (
          <p className="text-sm text-ink-3">{t('travel.overview.noReservation')}</p>
        ) : (
          <div className="grid gap-1">
            <p className="text-md font-medium text-ink">
              <bdi>{next.title}</bdi>
            </p>
            <p className="text-sm text-ink-2">
              {reservationTypeLabel(t, next.type)}
              {' · '}
              <bdi>
                {formatDayShort(formatZonedDay(next.startAt, next.timeZone))} ·{' '}
                {formatZonedClock(next.startAt, next.timeZone)}
              </bdi>
            </p>
          </div>
        )}
      </Section>

      <Section label={t('travel.overview.stops')}>
        {trip.stops.length === 0 ? (
          <p className="text-sm text-ink-3">{t('travel.overview.noStops')}</p>
        ) : (
          <ol className="grid gap-2">
            {trip.stops.map((stop) => (
              <li
                key={stop.id}
                className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2 last:border-0 last:pb-0"
              >
                <span className="min-w-0">
                  <span className="text-md font-medium text-ink">
                    <bdi>{stop.city}</bdi>
                  </span>
                  <span className="text-sm text-ink-3">
                    {' · '}
                    <bdi>{stop.country}</bdi>
                  </span>
                  <span className="block text-sm text-ink-2">
                    {t('travel.overview.stopDates', {
                      start: formatTripDay(stop.startDay),
                      end: formatTripDay(stop.endDay),
                    })}
                  </span>
                </span>
                <Link
                  to={`/viagens/${trip.id}?aba=mapa&parada=${encodeURIComponent(stop.id)}`}
                  className="text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
                >
                  {t('travel.overview.seeOnGlobe')}
                </Link>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Section label={t('travel.overview.companions')}>
        {companions.length === 0 ? (
          <p className="text-sm text-ink-3">{t('travel.overview.noCompanions')}</p>
        ) : null}
        <PersonPicker
          value={companions}
          onChange={changeCompanions}
          max={LIMITS.travelCompanionsPerTrip}
          label={t('travel.overview.companions')}
        />
      </Section>

      {trip.cupolaId === null ? null : (
        <Section label={t('travel.overview.cupola')}>
          {members.data === undefined ? (
            <p className="text-sm text-ink-3">{t('travel.overview.membersLoading')}</p>
          ) : (
            <ul className="grid gap-1">
              {members.data.items.map((member) => (
                <li
                  key={member.userId}
                  className="flex flex-wrap items-baseline justify-between gap-2 text-md text-ink"
                >
                  <bdi>{member.displayName}</bdi>
                  <span className="text-sm text-ink-3">{t(MEMBER_ROLE_KEY[member.role])}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      <Section label={t('travel.overview.reminder')}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Switch
            id="trip-remind-enabled"
            checked={trip.remindEnabled}
            disabled={!canEdit || update.isPending}
            onCheckedChange={toggleReminder}
          />
          <label htmlFor="trip-remind-enabled" className="text-md font-medium text-ink">
            {t('travel.overview.reminderLabel')}
          </label>
          <p aria-live="polite" className="text-sm text-ink-2">
            {trip.remindEnabled
              ? t('travel.overview.reminderStateOn')
              : t('travel.overview.reminderStateOff')}
          </p>
        </div>
      </Section>

      <Section label={t('travel.overview.diary')}>
        {trip.page === null ? (
          <p className="text-sm text-ink-3">{t('travel.overview.diaryEmpty')}</p>
        ) : (
          <div className="grid grid-cols-1 gap-1">
            <p className="text-md [overflow-wrap:anywhere] text-ink">
              <bdi>{trip.page.title}</bdi>
            </p>
            <Link
              to={`/anotacoes/${trip.page.id}`}
              className="text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
            >
              {t('travel.overview.diaryOpen')}
            </Link>
          </div>
        )}
        {canEdit ? (
          <div>
            {trip.page === null ? (
              <Button
                size="sm"
                variant="secondary"
                className="max-sm:min-h-11"
                loading={createPage.isPending || update.isPending}
                onClick={createDiary}
              >
                {t('travel.overview.diaryCreate')}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                className="max-sm:min-h-11"
                loading={update.isPending}
                onClick={unlinkDiary}
              >
                {t('travel.overview.diaryUnlink')}
              </Button>
            )}
          </div>
        ) : null}
      </Section>

      {undatedCount === 0 ? null : (
        <Section label={t('travel.overview.alerts')}>
          <p className="text-md font-medium text-ink">
            {t('travel.overview.undatedItems', { count: undatedCount })}
          </p>
          <p className="text-sm text-ink-2">{t('travel.overview.undatedHint')}</p>
        </Section>
      )}
    </div>
  );
}
