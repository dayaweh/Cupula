import { useT } from '@cupula/i18n/react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@cupula/ui';
import { useCallback } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useTravelTrip } from '../../api/travel-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { GlobeTrip } from './globe/globe-trip.tsx';
import { useNewTripShortcut } from './travel-form.tsx';
import { TripBudget } from './trip-budget.tsx';
import { TripChecklists } from './trip-checklists.tsx';
import { TripDream } from './trip-dream.tsx';
import { TripHeader } from './trip-header.tsx';
import { TripItinerary } from './trip-itinerary.tsx';
import { TripOverview } from './trip-overview.tsx';
import { TripPhotos } from './trip-photos.tsx';
import { TripPlaces } from './trip-places.tsx';
import { TripReservations } from './trip-reservations.tsx';

const TABS = [
  'visao',
  'roteiro',
  'reservas',
  'orcamento',
  'checklists',
  'fotos',
  'lugares',
  'mapa',
] as const;

type TripTab = (typeof TABS)[number];

const TAB_LABEL_KEY = {
  visao: 'travel.tabs.overview',
  roteiro: 'travel.tabs.itinerary',
  reservas: 'travel.tabs.reservations',
  orcamento: 'travel.tabs.budget',
  checklists: 'travel.tabs.checklists',
  fotos: 'travel.tabs.photos',
  lugares: 'travel.tabs.places',
  mapa: 'travel.tabs.map',
} as const;

function tabOf(value: string | null): TripTab {
  return TABS.includes(value as TripTab) ? (value as TripTab) : 'visao';
}

export function TripPage() {
  const t = useT();
  const navigate = useNavigate();
  const { tripId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const trip = useTravelTrip(tripId);
  const active = tabOf(params.get('aba'));
  useDocumentTitle(trip.data?.name ?? t('travel.list.title'));
  useNewTripShortcut(() => {
    void navigate('/viagens/nova');
  });

  const changeTab = useCallback(
    (value: string) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set('aba', value);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  if (trip.isPending) {
    return (
      <div data-area="travel" className="grid gap-4">
        <LoadingRows label={t('travel.detail.loading')} rows={4} />
      </div>
    );
  }

  if (trip.isError) {
    return (
      <div data-area="travel" className="grid gap-4">
        <LoadError
          title={t('travel.detail.errorTitle')}
          error={trip.error}
          onRetry={() => {
            void trip.refetch();
          }}
        />
        <p>
          <Link to="/viagens">{t('travel.detail.back')}</Link>
        </p>
      </div>
    );
  }

  return (
    <div data-area="travel" className="grid min-w-0 gap-6">
      <TripHeader trip={trip.data} />

      <TripDream dream={trip.data.dream ?? null} />

      <Tabs value={active} onValueChange={changeTab} className="min-w-0">
        <TabsList aria-label={t('travel.tabs.label')}>
          {TABS.map((tab) => (
            <TabsTrigger key={tab} value={tab}>
              {t(TAB_LABEL_KEY[tab])}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="visao">
          <TripOverview trip={trip.data} />
        </TabsContent>
        <TabsContent value="roteiro">
          <TripItinerary trip={trip.data} />
        </TabsContent>
        <TabsContent value="reservas">
          <TripReservations trip={trip.data} />
        </TabsContent>
        <TabsContent value="orcamento">
          <TripBudget trip={trip.data} />
        </TabsContent>
        <TabsContent value="checklists">
          <TripChecklists trip={trip.data} />
        </TabsContent>
        <TabsContent value="fotos">
          <TripPhotos trip={trip.data} />
        </TabsContent>
        <TabsContent value="lugares">
          <TripPlaces trip={trip.data} />
        </TabsContent>
        <TabsContent value="mapa">
          <GlobeTrip trip={trip.data} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
