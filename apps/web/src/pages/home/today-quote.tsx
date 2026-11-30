import { useT } from '@cupula/i18n/react';
import { Quote as QuoteIcon } from 'lucide-react';
import { useTodayQuote } from '../../api/quotes-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { HomeCardShell } from './home-card-shell.tsx';

export function TodayQuote() {
  const t = useT();
  const quote = useTodayQuote();

  if (quote.isPending) {
    return (
      <HomeCardShell
        id="frase"
        title={t('home.quote.title')}
        icon={<QuoteIcon aria-hidden="true" className="size-5" />}
        area="dreams"
      >
        <LoadingRows label={t('home.quote.loading')} rows={2} />
      </HomeCardShell>
    );
  }

  if (quote.isError) {
    return (
      <HomeCardShell
        id="frase"
        title={t('home.quote.title')}
        icon={<QuoteIcon aria-hidden="true" className="size-5" />}
        area="dreams"
      >
        <LoadError
          size="sm"
          title={t('home.quote.errorTitle')}
          error={quote.error}
          onRetry={() => {
            void quote.refetch();
          }}
        />
      </HomeCardShell>
    );
  }

  if (quote.data === null) return null;

  return (
    <HomeCardShell
      id="frase"
      title={t('home.quote.title')}
      icon={<QuoteIcon aria-hidden="true" className="size-5" />}
      area="dreams"
    >
      <figure className="grid gap-2">
        <blockquote className="font-display text-lg italic leading-snug text-ink">
          <span aria-hidden="true">“</span>
          <bdi>{quote.data.text}</bdi>
          <span aria-hidden="true">”</span>
        </blockquote>
        {quote.data.author === null ? null : (
          <figcaption className="text-sm text-ink-3">
            <bdi>{t('home.quote.author', { author: quote.data.author })}</bdi>
          </figcaption>
        )}
      </figure>
    </HomeCardShell>
  );
}
