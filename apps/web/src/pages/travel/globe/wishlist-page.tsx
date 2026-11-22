import { useT } from '@cupula/i18n/react';
import { TravelNav } from '../travel-page.tsx';

export function WishlistPage() {
  const t = useT();
  return (
    <div data-area="travel" className="grid gap-5">
      <div className="grid gap-1.5">
        <h1 className="font-display text-3xl font-normal text-ink sm:text-4xl">
          {t('travel.nav.wishlist')}
        </h1>
        <p className="text-base text-ink-2">{t('travel.placeholder.text')}</p>
      </div>
      <TravelNav active="wishlist" />
    </div>
  );
}
