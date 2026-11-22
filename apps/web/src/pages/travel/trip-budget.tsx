import { formatCurrency, formatNumber } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Progress,
  Select,
  useToast,
} from '@cupula/ui';
import type { TravelBudgetSummary, TravelTripDetail } from '@cupula/contracts';
import { Pencil } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useGoals } from '../../api/goals-hooks.ts';
import {
  useSetTravelBudget,
  useSetTravelTripGoal,
  useTravelBudget,
} from '../../api/travel-hooks.ts';
import { centsToInput, parseBrl } from '../finance/money-input.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { BudgetCategoryRow, budgetCategoryLabel } from './budget-category-row.tsx';
import { ExpenseList } from './expense-list.tsx';

export interface TripBudgetProps {
  readonly trip: TravelTripDetail;
}

export function TripBudget({ trip }: TripBudgetProps) {
  const t = useT();
  const budgetQuery = useTravelBudget(trip.id);
  const [editing, setEditing] = useState(false);

  if (budgetQuery.isPending) {
    return <LoadingRows label={t('travel.money.loading')} rows={4} />;
  }

  if (budgetQuery.isError && budgetQuery.data === undefined) {
    return (
      <LoadError
        title={t('travel.money.errorTitle')}
        error={budgetQuery.error}
        onRetry={() => {
          void budgetQuery.refetch();
        }}
      />
    );
  }

  const budget = budgetQuery.data;
  const difference = budget.totalCents - budget.plannedCents;
  const canEdit = trip.myRole === null || trip.myRole !== 'viewer';

  return (
    <section aria-labelledby="trip-budget-title" data-area="travel" className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="trip-budget-title"
          className="font-display text-xl leading-snug font-medium text-ink"
        >
          {t('travel.money.title')}
        </h2>
        {canEdit ? (
          <Button
            variant="secondary"
            className="max-sm:min-h-11"
            iconStart={<Pencil aria-hidden="true" />}
            onClick={() => {
              setEditing(true);
            }}
          >
            {t('travel.money.editBudget')}
          </Button>
        ) : null}
      </div>

      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card padding="md" className="grid gap-1">
          <dt className="text-xs text-ink-3 uppercase">{t('travel.money.summary.planned')}</dt>
          <dd className="text-lg font-medium text-ink tabular-nums">
            {formatCurrency(budget.plannedCents)}
          </dd>
        </Card>
        <Card padding="md" className="grid gap-1">
          <dt className="text-xs text-ink-3 uppercase">{t('travel.money.summary.predicted')}</dt>
          <dd className="text-lg font-medium text-ink-2 tabular-nums">
            {formatCurrency(budget.predictedCents)}
          </dd>
        </Card>
        <Card padding="md" className="grid gap-1">
          <dt className="text-xs text-ink-3 uppercase">{t('travel.money.summary.realized')}</dt>
          <dd className="text-lg font-medium text-ink tabular-nums">
            {formatCurrency(budget.realizedCents)}
          </dd>
        </Card>
        <Card padding="md" className="grid gap-1">
          <dt className="text-xs text-ink-3 uppercase">{t('travel.money.summary.remaining')}</dt>
          <dd className="text-lg font-medium text-ink tabular-nums">
            {formatCurrency(budget.remainingCents)}
          </dd>
        </Card>
      </dl>

      <Progress value={budget.percent} max={100} label={t('travel.money.progressLabel')} />

      {budget.percent > 100 ? (
        <p role="status" className="text-sm font-medium text-danger-ink">
          {t('travel.money.summary.over')}
        </p>
      ) : null}

      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-3">
        <span>
          {t('travel.money.summary.total')}: {formatCurrency(budget.totalCents)}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {t('travel.money.summary.categoriesTotal')}: {formatCurrency(budget.plannedCents)}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {t('travel.money.summary.difference')}: {formatCurrency(difference)}
        </span>
      </p>

      <div className="overflow-x-auto rounded-xl border border-line">
        <table
          className="w-full min-w-0 border-collapse"
          aria-label={t('travel.money.table.label')}
        >
          <thead>
            <tr className="bg-surface-2 text-left">
              <th scope="col" className="px-3 py-2 text-xs text-ink-3 uppercase">
                {t('travel.money.table.category')}
              </th>
              <th scope="col" className="px-3 py-2 text-right text-xs text-ink-3 uppercase">
                {t('travel.money.table.planned')}
              </th>
              <th scope="col" className="px-3 py-2 text-right text-xs text-ink-3 uppercase">
                {t('travel.money.table.predicted')}
              </th>
              <th scope="col" className="px-3 py-2 text-right text-xs text-ink-3 uppercase">
                {t('travel.money.table.realized')}
              </th>
              <th scope="col" className="px-3 py-2 text-right text-xs text-ink-3 uppercase">
                {t('travel.money.table.remaining')}
              </th>
            </tr>
          </thead>
          <tbody>
            {budget.categories.map((category) => (
              <BudgetCategoryRow
                key={category.category}
                summary={category}
                label={budgetCategoryLabel(t, category.category)}
              />
            ))}
          </tbody>
        </table>
      </div>

      {budget.goal === null ? null : (
        <section
          aria-label={t('travel.money.goal.title')}
          className="grid gap-2 rounded-xl border border-line bg-surface p-card"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-display text-lg font-medium text-ink">
              <bdi>{budget.goal.title}</bdi>
            </h3>
            <Link
              to={`/metas/${budget.goal.id}`}
              className="text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
            >
              {t('travel.money.goal.open')}
            </Link>
          </div>
          <Progress
            value={budget.goal.percent}
            max={100}
            label={t('travel.money.goal.percent', { percent: budget.goal.percent })}
          />
          <p className="text-sm text-ink-2">
            <span className="font-medium text-ink">
              {t('travel.money.goal.percent', { percent: budget.goal.percent })}
            </span>
            {' · '}
            {t('travel.money.goal.values', {
              current: formatNumber(budget.goal.currentValue),
              target: formatNumber(budget.goal.targetValue),
            })}
          </p>
        </section>
      )}

      <GoalLinkSection trip={trip} linked={trip.goalId !== null} />

      <section
        aria-label={t('travel.money.payers.title')}
        className="grid gap-2 rounded-xl border border-line bg-surface p-card"
      >
        <h3 className="font-display text-lg font-medium text-ink">
          {t('travel.money.payers.title')}
        </h3>
        {budget.payers.length === 0 ? (
          <p className="text-sm text-ink-3">{t('travel.money.payers.empty')}</p>
        ) : (
          <ul className="grid gap-1">
            {budget.payers.map((payer) => (
              <li
                key={payer.userId}
                className="flex flex-wrap items-baseline justify-between gap-2 text-md text-ink"
              >
                <bdi>{payer.name}</bdi>
                <span className="tabular-nums">{formatCurrency(payer.brlCents)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {editing ? <BudgetDialog trip={trip} budget={budget} onOpenChange={setEditing} /> : null}

      <ExpenseList trip={trip} />
    </section>
  );
}

interface GoalLinkSectionProps {
  readonly trip: TravelTripDetail;
  readonly linked: boolean;
}

function GoalLinkSection({ trip, linked }: GoalLinkSectionProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const goals = useGoals();
  const setGoal = useSetTravelTripGoal();
  const [goalId, setGoalId] = useState('');
  const options = goals.data?.items ?? [];

  const link = () => {
    if (goalId === '') return;
    setGoal.mutate(
      { id: trip.id, input: { goalId } },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('travel.money.goal.linked') });
        },
        onError: (error) => {
          notifyError(error, t('travel.money.goal.linkFailed'));
        },
      },
    );
  };

  const unlink = () => {
    setGoal.mutate(
      { id: trip.id, input: { goalId: null } },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('travel.money.goal.unlinked') });
        },
        onError: (error) => {
          notifyError(error, t('travel.money.goal.linkFailed'));
        },
      },
    );
  };

  return (
    <section
      aria-label={t('travel.money.goal.section')}
      className="grid gap-2 rounded-xl border border-line bg-surface p-card"
    >
      <h3 className="font-display text-lg font-medium text-ink">
        {t('travel.money.goal.section')}
      </h3>
      {linked ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-ink-2">{t('travel.money.goal.linkedHint')}</p>
          <Button
            size="sm"
            variant="secondary"
            className="max-sm:min-h-11"
            loading={setGoal.isPending}
            onClick={unlink}
          >
            {t('travel.money.goal.unlink')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t('travel.money.goal.select')}>
            <Select
              value={goalId}
              onChange={(event) => {
                setGoalId(event.target.value);
              }}
            >
              <option value="">{t('travel.money.goal.none')}</option>
              {options.map((goal) => (
                <option key={goal.id} value={goal.id}>
                  {goal.title}
                </option>
              ))}
            </Select>
          </Field>
          <Button
            size="sm"
            className="max-sm:min-h-11"
            disabled={goalId === ''}
            loading={setGoal.isPending}
            onClick={link}
          >
            {t('travel.money.goal.link')}
          </Button>
        </div>
      )}
    </section>
  );
}

interface BudgetDialogProps {
  readonly trip: TravelTripDetail;
  readonly budget: TravelBudgetSummary;
  readonly onOpenChange: (open: boolean) => void;
}

function BudgetDialog({ trip, budget, onOpenChange }: BudgetDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const save = useSetTravelBudget();
  const [totalText, setTotalText] = useState(() => centsToInput(budget.totalCents));
  const [planned, setPlanned] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      budget.categories.map((category) => [category.category, centsToInput(category.plannedCents)]),
    ),
  );
  const [error, setError] = useState<string | null>(null);

  const changePlanned = (category: string, value: string) => {
    setPlanned((current) => ({ ...current, [category]: value }));
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const totalCents = parseBrl(totalText, { allowZero: true });
    if (totalCents === null) {
      setError(t('travel.money.budgetDialog.invalid'));
      return;
    }
    const categories = [];
    for (const category of budget.categories) {
      const text = planned[category.category] ?? '';
      const plannedCents = parseBrl(text, { allowZero: true });
      if (plannedCents === null) {
        setError(t('travel.money.budgetDialog.invalid'));
        return;
      }
      categories.push({ category: category.category, plannedCents });
    }
    setError(null);
    save.mutate(
      { tripId: trip.id, input: { totalCents, categories } },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('travel.money.budgetDialog.saved') });
          onOpenChange(false);
        },
        onError: (cause) => {
          notifyError(cause, t('travel.money.budgetDialog.saveFailed'));
        },
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        onOpenChange(open);
      }}
    >
      <DialogContent
        closeLabel={t('common.close')}
        size="lg"
        className="max-sm:mt-auto max-sm:max-h-[92vh] max-sm:max-w-none max-sm:rounded-b-none max-lg:[&_button]:min-h-11"
      >
        <form noValidate onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t('travel.money.budgetDialog.title')}</DialogTitle>
            <DialogDescription>{t('travel.money.budgetDialog.description')}</DialogDescription>
          </DialogHeader>

          <div className="grid max-h-[60vh] gap-4 overflow-y-auto pr-1">
            <Field label={t('travel.money.budgetDialog.total')} error={error ?? undefined} required>
              <Input
                inputMode="decimal"
                autoFocus
                value={totalText}
                onChange={(event) => {
                  setTotalText(event.target.value);
                }}
              />
            </Field>

            <div className="grid gap-3 sm:grid-cols-2">
              {budget.categories.map((category) => (
                <Field key={category.category} label={budgetCategoryLabel(t, category.category)}>
                  <Input
                    inputMode="decimal"
                    value={planned[category.category] ?? ''}
                    onChange={(event) => {
                      changePlanned(category.category, event.target.value);
                    }}
                  />
                </Field>
              ))}
            </div>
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
            <Button type="submit" loading={save.isPending}>
              {t('travel.money.budgetDialog.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
