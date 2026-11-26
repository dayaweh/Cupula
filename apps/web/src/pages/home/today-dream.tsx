import { useT } from '@cupula/i18n/react';
import { Sparkles } from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { useDreamToday } from '../../api/dream-hooks.ts';
import { dreamFileSrc, horizonLabel } from '../dreams/dream-format.tsx';

const VEIL =
  'linear-gradient(to bottom, color-mix(in oklab, var(--area-dreams-mid) 10%, transparent), color-mix(in oklab, var(--area-dreams-soft) 30%, transparent) 46%, color-mix(in oklab, var(--area-dreams-soft) 58%, transparent))';

export function msUntilLocalMidnight(now: number): number {
  const date = new Date(now);
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return next.getTime() - now;
}

export function TodayDream() {
  const t = useT();
  const today = useDreamToday();
  const refetch = today.refetch;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      timer = setTimeout(() => {
        void refetch();
        schedule();
      }, msUntilLocalMidnight(Date.now()));
    };
    schedule();
    return () => {
      if (timer !== null) clearTimeout(timer);
    };
  }, [refetch]);

  const data = today.data;
  if (data === undefined || data === null) return null;

  const { dream, boardId } = data;
  const phrase = dream.phrase?.trim() ?? '';
  const text = phrase.length > 0 ? phrase : dream.title;
  const src = dreamFileSrc(dream.image?.fileId ?? null);

  return (
    <article
      role="region"
      aria-labelledby="inicio-sonho-titulo"
      data-area="dreams"
      className="@container relative max-w-[420px] overflow-hidden rounded-[20px] border border-line bg-surface p-2 text-ink shadow-raised"
    >
      <h2 id="inicio-sonho-titulo" className="sr-only">
        {t('home.dream.title')}
      </h2>
      {src === undefined ? null : (
        <figure className="relative m-0 aspect-[4/3] overflow-hidden rounded-[12px] bg-area-soft">
          <img
            src={src}
            alt={t('home.dream.imageAlt', { title: dream.title })}
            className="absolute inset-0 size-full object-cover"
          />
          <span
            aria-hidden="true"
            data-testid="today-dream-veil"
            className="absolute inset-0"
            style={{ backgroundImage: VEIL }}
          />
        </figure>
      )}
      <div className="grid gap-3 px-1 pt-3 pb-1">
        <p className="font-display text-xl leading-[1.32] text-pretty text-ink italic">
          <bdi>{text}</bdi>
        </p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-ink-3">
          <span
            aria-hidden="true"
            className="grid size-[22px] place-items-center rounded-[5px] bg-area-soft text-area-deep"
          >
            <Sparkles className="size-3.5" />
          </span>
          <span>{t('home.dream.label', { horizon: horizonLabel(dream.horizon, t) })}</span>
          <Link
            to={`/sonhos/quadros/${encodeURIComponent(boardId)}`}
            className="ml-auto rounded-sm px-0.5 py-1 text-sm font-medium whitespace-nowrap text-action-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            {t('home.dream.open')}
          </Link>
        </p>
      </div>
    </article>
  );
}
