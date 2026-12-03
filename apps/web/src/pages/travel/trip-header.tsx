import type { TravelTripDetail } from '@cupula/contracts';
import { formatCurrency } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Ban, MoreHorizontal, Pencil, Share2, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { undoActivity, listActivity } from '../../api/resources.ts';
import {
  useDeleteTravelTrip,
  useTravelTripImpact,
  useUpdateTravelTrip,
} from '../../api/travel-hooks.ts';
import {
  TRAVEL_STATUS_TONE,
  formatTripRange,
  travelStatusLabel,
  tripDestination,
} from './travel-format.ts';
import { TravelForm } from './travel-form.tsx';
import { TripCover } from './trip-cover.tsx';

async function undoTravelTripDelete(tripId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) =>
      item.entityType === 'travel_trip_delete' &&
      item.entityId === tripId &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

interface TravelDeleteDialogProps {
  readonly open: boolean;
  readonly tripId: string;
  readonly tripName: string;
  readonly onOpenChange: (open: boolean) => void;
}

function TravelDeleteDialog({ open, tripId, tripName, onOpenChange }: TravelDeleteDialogProps) {
  const t = useT();
  const navigate = useNavigate();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const impact = useTravelTripImpact(tripId, open);
  const remove = useDeleteTravelTrip();

  const confirm = () => {
    remove.mutate(tripId, {
      onSuccess: () => {
        onOpenChange(false);
        void navigate('/viagens', { replace: true });
        toast({
          tone: 'neutral',
          title: t('travel.remove.deleted'),
          description: tripName,
          action: {
            label: t('travel.remove.undo'),
            altText: t('travel.remove.undoAlt', { name: tripName }),
            onClick: () => {
              void (async () => {
                try {
                  const restored = await undoTravelTripDelete(tripId);
                  if (!restored) {
                    toast({ tone: 'danger', title: t('travel.remove.undoFailed') });
                    return;
                  }
                  await client.invalidateQueries();
                  toast({ tone: 'success', title: t('travel.remove.undone') });
                } catch (error) {
                  notifyError(error, t('travel.remove.undoFailed'));
                }
              })();
            },
          },
        });
      },
      onError: (error) => {
        notifyError(error, t('travel.remove.deleteFailed'));
      },
    });
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-lg:[&_button]:min-h-12">
        <AlertDialogTitle>{t('travel.remove.title')}</AlertDialogTitle>
        <AlertDialogDescription>
          <bdi>{t('travel.remove.description', { name: tripName })}</bdi>
        </AlertDialogDescription>
        {impact.data === undefined ? null : (
          <div className="grid gap-2 text-sm text-ink-2">
            <ul className="grid gap-1">
              <li>{t('travel.remove.reservations', { count: impact.data.reservations })}</li>
              <li>{t('travel.remove.expenses', { count: impact.data.expenses })}</li>
              <li>{t('travel.remove.photos', { count: impact.data.photos })}</li>
              <li>{t('travel.remove.itineraryItems', { count: impact.data.itineraryItems })}</li>
              <li>{t('travel.remove.checklists', { count: impact.data.checklists })}</li>
            </ul>
            <p>{t('travel.remove.total', { total: formatCurrency(impact.data.expensesCents) })}</p>
            <p>{t('travel.remove.warning')}</p>
          </div>
        )}
        <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <AlertDialogCancel asChild>
            <Button variant="secondary">{t('common.cancel')}</Button>
          </AlertDialogCancel>
          <Button variant="danger" loading={remove.isPending} onClick={confirm}>
            {t('travel.remove.confirm')}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export interface TripHeaderProps {
  readonly trip: TravelTripDetail;
}

export function TripHeader({ trip }: TripHeaderProps) {
  const t = useT();
  const cupolas = useCupolas();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const update = useUpdateTravelTrip();
  const [, setParams] = useSearchParams();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const destination = tripDestination(trip.stops);
  const range = formatTripRange(trip.startDay, trip.endDay);
  const canEdit = trip.myRole === null || trip.myRole !== 'viewer';
  const canOwn = trip.myRole === null || trip.myRole === 'owner';
  const cancelled = trip.status === 'cancelled';
  const cupola =
    trip.cupolaId === null
      ? null
      : (cupolas.data?.items.find((item) => item.id === trip.cupolaId) ?? null);

  const changeStatus = () => {
    update.mutate(
      {
        id: trip.id,
        input: {
          baseRevision: trip.revision,
          status: cancelled ? 'planning' : 'cancelled',
        },
      },
      {
        onSuccess: () => {
          toast({
            tone: 'success',
            title: cancelled ? t('travel.detail.uncancelled') : t('travel.detail.cancelled'),
          });
        },
        onError: (error) => {
          notifyError(error, t('travel.detail.statusFailed'));
        },
      },
    );
  };

  const openGlobe = () => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set('aba', 'mapa');
        return next;
      },
      { replace: true },
    );
  };

  return (
    <header className="grid min-w-0 grid-cols-1 gap-4">
      <div className="overflow-hidden rounded-xl border border-line">
        <TripCover name={trip.name} coverFileId={trip.coverFileId} size="header" />
      </div>

      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="grid min-w-0 flex-1 basis-80 grid-cols-1 gap-1.5">
          <h1 className="font-display text-3xl leading-snug font-normal [overflow-wrap:anywhere] text-ink sm:text-4xl">
            <bdi>{trip.name}</bdi>
          </h1>
          <p className="text-md text-ink-2">
            {destination === null ? (
              <span className="text-ink-3">{t('travel.detail.noDestination')}</span>
            ) : (
              <>
                <bdi>{destination.city}</bdi>
                {' · '}
                <bdi>{destination.country}</bdi>
              </>
            )}
          </p>
          <p className="text-md text-ink-2">
            {range === null ? travelStatusLabel(t, trip.status) : <bdi>{range}</bdi>}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={TRAVEL_STATUS_TONE[trip.status]} shape="pill">
              {travelStatusLabel(t, trip.status)}
            </Badge>
            <span className="text-sm text-ink-3">
              {cupola === null ? t('travel.detail.cupolaPersonal') : <bdi>{cupola.name}</bdi>}
            </span>
            <span className="text-sm text-ink-3">
              {t('travel.detail.days', { count: trip.days })}
            </span>
          </div>
        </div>

        <div
          role="group"
          aria-label={t('travel.detail.actions')}
          className="flex flex-wrap items-center gap-2"
        >
          {canEdit ? (
            <Button
              variant="secondary"
              className="max-sm:min-h-11"
              iconStart={<Pencil aria-hidden="true" />}
              onClick={() => {
                setEditing(true);
              }}
            >
              {t('travel.detail.edit')}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            className="max-sm:min-h-11"
            iconStart={<Share2 aria-hidden="true" />}
            onClick={openGlobe}
          >
            {t('travel.detail.globe')}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton label={t('travel.detail.actions')} variant="secondary">
                <MoreHorizontal aria-hidden="true" />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {canEdit ? (
                <DropdownMenuItem disabled={update.isPending} onSelect={changeStatus}>
                  {cancelled ? <Undo2 aria-hidden="true" /> : <Ban aria-hidden="true" />}
                  {cancelled ? t('travel.detail.uncancel') : t('travel.detail.cancel')}
                </DropdownMenuItem>
              ) : null}
              {canOwn ? (
                <DropdownMenuItem
                  tone="danger"
                  onSelect={() => {
                    setDeleting(true);
                  }}
                >
                  <Trash2 aria-hidden="true" />
                  {t('travel.detail.delete')}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <p>
        <Link
          to="/viagens"
          className="text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
        >
          {t('travel.detail.back')}
        </Link>
      </p>

      <TravelForm
        open={editing}
        tripId={trip.id}
        onOpenChange={(open) => {
          setEditing(open);
        }}
      />
      <TravelDeleteDialog
        open={deleting}
        tripId={trip.id}
        tripName={trip.name}
        onOpenChange={setDeleting}
      />
    </header>
  );
}
