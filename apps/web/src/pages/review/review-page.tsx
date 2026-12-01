import { DEFAULT_REVIEW_QUESTIONS } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, PageHeader, useToast } from '@cupula/ui';
import { ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useSettings } from '../../api/hooks.ts';
import {
  useCompleteReview,
  useReview,
  useReviewSummary,
  useReviews,
} from '../../api/reviews-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError } from '../query-state.tsx';
import { StepChanges } from './step-changes.tsx';
import { StepFocus } from './step-focus.tsx';
import { StepMoney } from './step-money.tsx';
import { StepNumbers } from './step-numbers.tsx';
import { StepQuestions } from './step-questions.tsx';
import { isMonday, weekNumber, weekRangeLabel } from './week.ts';

interface StepDefinition {
  readonly id: number;
  readonly title: MessageKey;
  readonly hint: MessageKey;
}

const STEPS: readonly StepDefinition[] = [
  { id: 1, title: 'review.step1.title', hint: 'review.step1.hint' },
  { id: 2, title: 'review.step2.title', hint: 'review.step2.hint' },
  { id: 3, title: 'review.step3.title', hint: 'review.step3.hint' },
  { id: 4, title: 'review.step4.title', hint: 'review.step4.hint' },
  { id: 5, title: 'review.step5.title', hint: 'review.step5.hint' },
];

const FIRST_STEP: StepDefinition = {
  id: 1,
  title: 'review.step1.title',
  hint: 'review.step1.hint',
};

export function ReviewPage() {
  const t = useT();
  const params = useParams();
  const weekStart = params.weekStart ?? '';
  const valid = isMonday(weekStart);
  const summary = useReviewSummary(weekStart, valid);
  const yearReviews = useReviews(weekStart.slice(0, 4), valid);
  const exists = yearReviews.data?.items.some((item) => item.weekStart === weekStart) === true;
  const review = useReview(weekStart, valid && exists);
  const settings = useSettings();
  const complete = useCompleteReview();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const [step, setStep] = useState(1);
  const [answers, setAnswers] = useState<Record<string, string> | null>(null);
  const [keep, setKeep] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState<readonly string[]>([]);
  useDocumentTitle(
    valid ? t('review.title', { week: weekNumber(weekStart) }) : t('review.invalidTitle'),
  );

  const definition = STEPS[step - 1] ?? FIRST_STEP;
  const questions = settings.data?.review.questions ?? DEFAULT_REVIEW_QUESTIONS;
  const savedAnswers = answers ?? review.data?.answers ?? {};

  const keepFocus = (summary.data?.focusLeft ?? [])
    .filter((item) => item.status !== 'done')
    .filter((item) => keep[item.id] !== false)
    .map((item) => item.id);

  const submit = () => {
    complete.mutate(
      {
        weekStart,
        input: { answers: savedAnswers, keepFocus, newFocus: [...picked] },
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('review.completed') });
        },
        onError: (error) => {
          notifyError(error, t('review.completeFailed'));
        },
      },
    );
  };

  if (!valid) {
    return (
      <div data-area="notes" className="grid gap-5">
        <PageHeader title={t('review.invalidTitle')} description={t('review.invalidDescription')} />
      </div>
    );
  }

  return (
    <div data-area="notes" className="grid gap-6">
      <header className="grid gap-2">
        <h1 className="font-display text-3xl font-normal tracking-snug text-ink sm:text-4xl">
          {t('review.title', { week: weekNumber(weekStart) })}
        </h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
          <span>{weekRangeLabel(weekStart)}</span>
          <Badge tone={review.data?.status === 'done' ? 'success' : 'warning'} size="sm">
            <Clock aria-hidden="true" />
            {t(
              review.data?.status === 'done'
                ? 'review.status.done'
                : review.data?.status === 'skipped'
                  ? 'review.status.skipped'
                  : 'review.status.pending',
            )}
          </Badge>
          <span>{t('review.weekly')}</span>
          <span>{t('review.personal')}</span>
        </div>
      </header>

      {summary.isError ? (
        <LoadError
          title={t('review.errorTitle')}
          error={summary.error}
          onRetry={() => {
            void summary.refetch();
          }}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[238px_minmax(0,1fr)] lg:items-start">
          <nav aria-label={t('review.steps.label')} className="grid gap-3 lg:sticky lg:top-4">
            <h2 className="text-2xs font-semibold tracking-wide text-ink-3 uppercase">
              {t('review.steps.title')}
            </h2>
            <ol className="grid gap-1">
              {STEPS.map((item) => {
                const current = item.id === step;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-current={current ? 'step' : undefined}
                      onClick={() => {
                        setStep(item.id);
                      }}
                      className={
                        current
                          ? 'flex w-full items-start gap-2 rounded-lg bg-action-soft px-2.5 py-2 text-left text-action-ink'
                          : 'flex w-full items-start gap-2 rounded-lg border border-line px-2.5 py-2 text-left hover:bg-surface-2'
                      }
                    >
                      <span
                        aria-hidden="true"
                        className="grid size-7 shrink-0 place-items-center rounded-full border border-current text-xs font-semibold"
                      >
                        {item.id}
                      </span>
                      <span className="grid gap-0.5">
                        <strong className="text-sm font-medium">{t(item.title)}</strong>
                        <span className="text-2xs text-ink-3">{t(item.hint)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <p className="text-xs text-pretty text-ink-3">{t('review.steps.foot')}</p>
          </nav>

          <div className="grid min-w-0 gap-4">
            <div className="flex items-center gap-3 lg:hidden">
              <strong aria-current="step" className="text-sm text-action-ink">
                {t('review.steps.current', { current: step, total: STEPS.length })}
              </strong>
              <span aria-hidden="true" className="flex flex-1 gap-1">
                {STEPS.map((item) => (
                  <span
                    key={item.id}
                    className={
                      item.id === step
                        ? 'h-1 flex-1 rounded-full bg-action'
                        : item.id < step
                          ? 'h-1 flex-1 rounded-full bg-action-soft'
                          : 'h-1 flex-1 rounded-full bg-surface-3'
                    }
                  />
                ))}
              </span>
            </div>

            <section
              aria-labelledby={`review-step-${definition.id}`}
              className="grid gap-4 rounded-xl border border-line bg-surface p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id={`review-step-${definition.id}`}
                  className="font-display text-2xl font-normal text-ink"
                >
                  {t(definition.title)}
                </h2>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setStep((current) => Math.min(STEPS.length, current + 1));
                  }}
                >
                  {t('review.steps.skip')}
                </Button>
              </div>
              <p className="text-sm text-ink-3">{t(definition.hint)}</p>
              {step === 1 && summary.data !== undefined ? (
                <StepNumbers summary={summary.data} />
              ) : step === 2 && summary.data !== undefined ? (
                <StepMoney summary={summary.data} />
              ) : step === 3 && summary.data !== undefined ? (
                <StepChanges summary={summary.data} />
              ) : step === 4 ? (
                <StepQuestions
                  questions={questions}
                  answers={savedAnswers}
                  onChange={(id, value) => {
                    setAnswers({ ...savedAnswers, [id]: value });
                  }}
                />
              ) : step === 5 && summary.data !== undefined ? (
                <StepFocus
                  weekEnd={summary.data.weekEnd}
                  focusLeft={summary.data.focusLeft.filter((item) => item.status !== 'done')}
                  keep={keep}
                  picked={picked}
                  onKeepChange={(taskId, kept) => {
                    setKeep((current) => ({ ...current, [taskId]: kept }));
                  }}
                  onKeepAll={() => {
                    setKeep(
                      Object.fromEntries(
                        summary.data.focusLeft
                          .filter((item) => item.status !== 'done')
                          .map((item) => [item.id, true]),
                      ),
                    );
                  }}
                  onPick={(taskId, chosen) => {
                    setPicked((current) =>
                      chosen
                        ? current.includes(taskId)
                          ? current
                          : [...current, taskId]
                        : current.filter((id) => id !== taskId),
                    );
                  }}
                />
              ) : summary.isPending ? (
                <p className="text-sm text-ink-3">{t('review.loading')}</p>
              ) : null}
            </section>

            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
              <Button
                type="button"
                variant="secondary"
                iconStart={<ChevronLeft aria-hidden="true" />}
                disabled={step === 1}
                onClick={() => {
                  setStep((current) => Math.max(1, current - 1));
                }}
              >
                {t('review.steps.back')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                iconStart={<ChevronRight aria-hidden="true" />}
                disabled={step === STEPS.length}
                onClick={() => {
                  setStep((current) => Math.min(STEPS.length, current + 1));
                }}
              >
                {t('review.steps.next')}
              </Button>
              <span className="text-xs text-ink-3">
                {t('review.steps.current', { current: step, total: STEPS.length })} ·{' '}
                {t('review.steps.onlyOnComplete')}
              </span>
              <Button
                type="button"
                className="ml-auto"
                loading={complete.isPending}
                onClick={submit}
              >
                {t('review.complete')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
