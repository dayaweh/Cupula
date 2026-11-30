import { useT } from '@cupula/i18n/react';
import { Button, useToast } from '@cupula/ui';
import { CalendarCheck2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useUndoActivity } from '../../api/hooks.ts';
import { usePendingReview, useSkipReview, reviewKeys } from '../../api/reviews-hooks.ts';
import { listActivity } from '../../api/resources.ts';

export function ReviewPendingBanner() {
  const t = useT();
  const pending = usePendingReview();
  const skip = useSkipReview();
  const undo = useUndoActivity();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();

  if (pending.data === null || pending.data === undefined) return null;
  const weekStart = pending.data.weekStart;

  const offerUndo = () => {
    void listActivity(undefined, 10)
      .then((page) => {
        const entry = page.items.find(
          (item) =>
            item.entityType === 'review_skip' &&
            item.entityId === weekStart &&
            item.undoneAt === null,
        );
        toast({
          tone: 'success',
          title: t('home.review.skipped'),
          ...(entry === undefined
            ? {}
            : {
                action: {
                  label: t('home.review.undo'),
                  altText: t('home.review.undoAlt'),
                  onClick: () => {
                    void undo
                      .mutateAsync(entry.id)
                      .then(async () => {
                        await client.cancelQueries({ queryKey: reviewKeys.pending });
                        client.setQueryData(reviewKeys.pending, { weekStart });
                        toast({ tone: 'success', title: t('home.review.undone') });
                      })
                      .catch((error: unknown) => {
                        notifyError(error, t('home.review.undoFailed'));
                      });
                  },
                },
              }),
        });
      })
      .catch(() => {
        toast({ tone: 'success', title: t('home.review.skipped') });
      });
  };

  const skipWeek = () => {
    skip.mutate(weekStart, {
      onSuccess: offerUndo,
      onError: (error) => {
        notifyError(error, t('home.review.skipFailed'));
      },
    });
  };

  return (
    <section
      aria-labelledby="inicio-revisao-titulo"
      data-area="notes"
      className="flex flex-col gap-4 rounded-lg border border-line border-l-[3px] border-l-notes-mid bg-notes-soft px-4 py-3.5 sm:flex-row sm:items-center"
    >
      <span
        aria-hidden="true"
        className="grid size-9 shrink-0 place-items-center rounded-md bg-surface/70 text-notes-ink"
      >
        <CalendarCheck2 className="size-5" />
      </span>
      <div className="grid min-w-0 flex-1 gap-0.5">
        <h2 id="inicio-revisao-titulo" className="font-display text-base font-semibold text-ink">
          {t('home.review.title')}
        </h2>
        <p className="text-sm text-ink-2">{t('home.review.description')}</p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button
          type="button"
          variant="secondary"
          loading={skip.isPending}
          onClick={skipWeek}
          className="max-sm:w-full"
        >
          {t('home.review.skip')}
        </Button>
        <Button asChild className="max-sm:w-full">
          <Link to={`/revisao/${weekStart}`}>{t('home.review.now')}</Link>
        </Button>
      </div>
    </section>
  );
}
