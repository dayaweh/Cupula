import {
  GOAL_FINANCE_ACCOUNTS_MAX,
  GOAL_FINANCE_METRICS,
  LIMITS,
  type Goal,
  type GoalCreateInput,
  type GoalFinanceMetric,
  type GoalHabitMetric,
  type GoalKind,
  type GoalSource,
  type GoalUpdateInput,
} from '@cupula/contracts';
import { formatDateTime } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
  Select,
  Textarea,
  useToast,
} from '@cupula/ui';
import { TriangleAlert } from 'lucide-react';
import { useId, useMemo, useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { useQueries } from '@tanstack/react-query';
import { useHabits } from '../../api/habits-hooks.ts';
import { useLifeAreas } from '../../api/hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { getGoal, isGoalConflict } from '../../api/goals.ts';
import { useCreateGoal, useUpdateGoal } from '../../api/goals-hooks.ts';
import { usePage } from '../../api/notes-hooks.ts';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { getProjectList } from '../../api/projects.ts';
import { projectsKeys } from '../../api/projects-hooks.ts';
import { NotePickerDialog, type NoteTarget } from '../calendar/note-picker.tsx';
import { accountKindLabel } from '../finance/finance-labels.ts';
import { formatBrlInput, parseBrl } from '../finance/money-input.ts';
import { useGoalFinanceAccounts } from './goal-finance-accounts.ts';
import { useUserTimeZone } from './habit-time-zone.ts';
import {
  FINANCE_UNIT,
  KINDS,
  goalFinanceMetricText,
  goalKindText,
  goalMetricText,
  goalSourceText,
  isGoalDay,
  parseGoalNumber,
  todayDay,
} from './goal-status.tsx';

/**
 * Formulário de meta em diálogo (contrato da fase 4, seções 2.6, 4.3, 7.2 e 7.5).
 *
 * Tipo, fonte e as regras cruzadas do contrato ficam aqui, com mensagem em cada campo:
 * alvo igual ao inicial, fonte por hábito só em meta numérica, hábito e métrica obrigatórios,
 * prazo nunca antes do início. A edição leva `baseRevision` e o `409` vira a barra de duas
 * saídas — "manter a minha" ou "usar a do servidor" —, como no editor de rotina.
 *
 * A nota ligada (`pageId`, I5) usa o mesmo `NotePickerDialog` do editor de hábito: a meta
 * não tem seletor próprio e o painel da nota já lista metas (REV-4-15).
 *
 * Texto é sempre texto: nada de HTML, e a descrição aceita quebras de linha sem interpretação.
 */

export interface GoalFormProps {
  readonly open: boolean;
  /** Meta em edição; `null` cria uma nova. */
  readonly goal: Goal | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved?: ((goal: Goal) => void) | undefined;
}

interface ConflictState {
  readonly currentRevision: number;
  readonly updatedAt: number;
}

type ConflictAction = 'keep' | 'server';

interface Draft {
  readonly title: string;
  readonly description: string;
  readonly lifeAreaId: string;
  readonly kind: GoalKind;
  readonly unit: string;
  readonly startValueText: string;
  readonly targetValueText: string;
  readonly source: GoalSource;
  readonly habitId: string;
  readonly habitMetric: GoalHabitMetric;
  /** Métrica da fonte `finance` (2.7 da fase 5); só vale com `source = finance`. */
  readonly financeMetric: GoalFinanceMetric;
  /** Contas ligadas à fonte `finance`, na ordem em que foram escolhidas. */
  readonly financeAccountIds: readonly string[];
  /** Projeto da fonte `project` (2.8 da fase 6); vazio nas outras fontes. */
  readonly projectId: string;
  readonly startDay: string;
  readonly dueDay: string;
  /** Nota ligada (`page_id`), vazia quando não há vínculo (I5). */
  readonly pageId: string;
}

interface DraftErrors {
  title?: string;
  startValue?: string;
  targetValue?: string;
  source?: string;
  habit?: string;
  metric?: string;
  financeAccounts?: string;
  project?: string;
  startDay?: string;
  dueDay?: string;
}

function draftOf(goal: Goal | null, today: string): Draft {
  if (goal === null) {
    return {
      title: '',
      description: '',
      lifeAreaId: '',
      kind: 'numeric',
      unit: '',
      startValueText: '',
      targetValueText: '',
      source: 'manual',
      habitId: '',
      habitMetric: 'sum',
      financeMetric: 'balance',
      financeAccountIds: [],
      projectId: '',
      startDay: today,
      dueDay: '',
      pageId: '',
    };
  }
  /*
   * Meta financeira guarda o alvo em reais, e o campo digita reais com vírgula pelo mesmo
   * `parseBrl` de Finanças (2.1 da fase 5): o texto de volta sai do `formatBrlInput`, para a
   * edição não trocar o número.
   */
  const finance = goal.source === 'finance';
  const project = goal.source === 'project';
  return {
    title: goal.title,
    description: goal.description ?? '',
    lifeAreaId: goal.lifeAreaId ?? '',
    kind: goal.kind,
    unit: finance ? FINANCE_UNIT : project ? 'tarefas' : (goal.unit ?? ''),
    startValueText: goal.startValue === null ? '' : String(goal.startValue),
    targetValueText:
      goal.targetValue === null
        ? ''
        : finance
          ? formatBrlInput(Math.round(goal.targetValue * 100))
          : String(goal.targetValue),
    source: goal.source,
    habitId: goal.habitId ?? '',
    habitMetric: goal.habitMetric ?? 'sum',
    financeMetric: goal.financeMetric ?? 'balance',
    financeAccountIds: [...goal.financeAccountIds],
    projectId: goal.projectId ?? '',
    startDay: goal.startDay,
    dueDay: goal.dueDay ?? '',
    pageId: goal.pageId ?? '',
  };
}

/** Mesmas contas, em qualquer ordem: o vínculo da meta não depende da ordem da escolha. */
function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id) => right.includes(id));
}

/** Diálogo controlado: quem abre decide o que fazer com a meta salva. */
export function GoalForm({ open, goal, onOpenChange, onSaved }: GoalFormProps) {
  const t = useT();
  const [snapshot, setSnapshot] = useState<Goal | null>(goal);
  const [version, setVersion] = useState(0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="lg"
        className="max-sm:mt-auto max-sm:max-w-none max-sm:rounded-b-none max-lg:[&_button]:min-h-11"
      >
        <GoalFormBody
          key={`${goal === null ? 'nova' : goal.id}:${version}`}
          goal={snapshot}
          onOpenChange={onOpenChange}
          onSaved={onSaved}
          onReloaded={(fresh) => {
            setSnapshot(fresh);
            setVersion((current) => current + 1);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

interface GoalFormBodyProps {
  readonly goal: Goal | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved: ((goal: Goal) => void) | undefined;
  readonly onReloaded: (goal: Goal) => void;
}

function GoalFormBody({ goal, onOpenChange, onSaved, onReloaded }: GoalFormBodyProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreateGoal();
  const update = useUpdateGoal();
  const areas = useLifeAreas();
  const habits = useHabits(true);
  const accounts = useGoalFinanceAccounts(true);
  const cupolas = useCupolas();
  const timeZone = useUserTimeZone();

  const projectQueries = useQueries({
    queries: (cupolas.data?.items ?? []).map((cupola) => ({
      queryKey: projectsKeys.list({ cupolaId: cupola.id }),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        getProjectList({ cupolaId: cupola.id }, signal),
    })),
  });
  const projectItems = useMemo(() => {
    const byId = new Map<string, { readonly id: string; readonly name: string }>();
    for (const query of projectQueries) {
      for (const project of query.data?.items ?? []) {
        byId.set(project.id, { id: project.id, name: project.name });
      }
    }
    return [...byId.values()].sort((left, right) => left.name.localeCompare(right.name, 'pt-BR'));
  }, [projectQueries]);

  const baseId = useId();
  const [draft, setDraft] = useState<Draft>(() => draftOf(goal, todayDay(timeZone)));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [conflictBusy, setConflictBusy] = useState<ConflictAction | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickedTitle, setPickedTitle] = useState<string | null>(null);
  const [accountSearch, setAccountSearch] = useState('');

  // O título da nota ligada: a pessoa precisa saber o que está ligado (I5).
  const page = usePage(draft.pageId);
  const pageTitle = pickedTitle ?? page.data?.title ?? null;

  const busy = submitting || conflictBusy !== null;
  const habitItems = habits.data?.items ?? [];
  const areaItems = areas.data?.items ?? [];
  const numeric = draft.kind === 'numeric';
  const habitSource = draft.source === 'habit';
  const financeSource = draft.source === 'finance';
  const projectSource = draft.source === 'project';

  /*
   * Contas da meta financeira (2.7 da fase 5): só entram as abertas e que não são cartão. A
   * conta arquivada ou apagada que já estava ligada continua visível (e marcada) para a edição
   * não desfazer o vínculo em silêncio — o detalhe mostra o aviso e o caminho para Contas.
   */
  const accountItems = accounts.data?.items ?? [];
  const accountIds = new Set(accountItems.map((account) => account.id));
  const accountChoices = accountItems.filter(
    (account) => account.archivedAt === null && account.kind !== 'credit_card',
  );
  const search = accountSearch.trim().toLocaleLowerCase('pt-BR');
  const visibleAccounts =
    search.length === 0
      ? accountChoices
      : accountChoices.filter((account) =>
          account.name.toLocaleLowerCase('pt-BR').includes(search),
        );
  const archivedLinks = accountItems.filter(
    (account) => account.archivedAt !== null && draft.financeAccountIds.includes(account.id),
  );
  const removedLinks = draft.financeAccountIds.filter((id) => !accountIds.has(id));

  const selectedAccounts = new Set(draft.financeAccountIds);

  /*
   * O hábito de uma meta antiga pode ter sido removido: ele continua escolhível para a
   * edição não trocar a fonte sem querer; o detalhe oferece "converter para manual".
   */
  const habitMissing =
    draft.habitId.length > 0 && !habitItems.some((habit) => habit.id === draft.habitId);
  const habitChoices = habitItems.filter((habit) => habit.id !== draft.habitId);

  const projectMissing = projectSource && goal?.projectRemoved === true;
  const projectChoices = projectMissing
    ? projectItems.filter((project) => project.id !== draft.projectId)
    : projectItems;

  const patch = (next: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const toggleAccount = (accountId: string, checked: boolean) => {
    patch({
      financeAccountIds: checked
        ? [...draft.financeAccountIds, accountId]
        : draft.financeAccountIds.filter((id) => id !== accountId),
    });
  };

  /** Reais digitados num campo de meta comum (`600`) viram o texto de moeda (`600,00`). */
  const toMoneyText = (text: string): string => {
    const value = parseGoalNumber(text);
    return value === null ? '' : formatBrlInput(Math.round(value * 100));
  };

  /** Caminho de volta ao trocar para uma fonte que não é de finanças (`10.000,00` → `10000`). */
  const toNumberText = (text: string): string => {
    const cents = parseBrl(text);
    return cents === null ? '' : String(cents / 100);
  };

  /**
   * Troca de fonte com o alvo convertido junto: entrar em finanças fixa `numeric` e "R$",
   * sair devolve o número simples que as outras fontes leem. A conversão evita obrigar a
   * pessoa a redigitar o valor só por causa da fonte.
   */
  const changeSource = (source: GoalSource) => {
    setErrors({});
    if (source === 'finance') {
      patch({
        source,
        kind: 'numeric',
        unit: FINANCE_UNIT,
        startValueText: '0',
        targetValueText: toMoneyText(draft.targetValueText),
      });
      return;
    }
    if (source === 'project') {
      patch({
        source,
        kind: 'numeric',
        unit: 'tarefas',
        startValueText: '0',
        targetValueText: financeSource
          ? toNumberText(draft.targetValueText)
          : draft.targetValueText,
      });
      return;
    }
    patch({
      source,
      targetValueText: financeSource ? toNumberText(draft.targetValueText) : draft.targetValueText,
    });
  };

  /*
   * Valor alvo: em reais, lido pelo `parseBrl` único de Finanças (2.1 e 2.7 da fase 5). A meta
   * guarda reais; o texto digitado é convertido para centavos e de volta, sem `parseFloat`.
   * O valor inicial da meta financeira é zero (o progresso vem das contas); numa edição, o
   * que estiver gravado é preservado para a tela não reescrever dado que ela não mostra.
   */
  const targetCents = financeSource ? parseBrl(draft.targetValueText) : null;
  const startValue = financeSource
    ? goal !== null && goal.source === 'finance'
      ? (goal.startValue ?? 0)
      : 0
    : parseGoalNumber(draft.startValueText);
  const targetValue = financeSource
    ? targetCents === null
      ? null
      : targetCents / 100
    : parseGoalNumber(draft.targetValueText);
  const reduction =
    numeric && startValue !== null && targetValue !== null && targetValue < startValue;

  const validate = (): DraftErrors => {
    const found: DraftErrors = {};
    if (draft.title.trim().length === 0) {
      found.title = t('goals.goals.form.titleRequired');
    }
    if (!isGoalDay(draft.startDay)) {
      found.startDay = t('goals.goals.form.startDayRequired');
    }
    if (numeric) {
      // A meta financeira não pede valor inicial: o progresso vem das contas (2.7).
      if (!financeSource) {
        if (draft.startValueText.trim().length === 0) {
          found.startValue = t('goals.goals.form.startValueRequired');
        } else if (startValue === null) {
          found.startValue = t('goals.goals.form.valueInvalid');
        }
      }
      if (draft.targetValueText.trim().length === 0) {
        found.targetValue = t('goals.goals.form.targetValueRequired');
      } else if (targetValue === null) {
        found.targetValue = financeSource
          ? t('goals.goals.finance.targetInvalid')
          : t('goals.goals.form.valueInvalid');
      } else if (startValue !== null && targetValue === startValue) {
        found.targetValue = t('goals.goals.form.sameValue');
      }
    }
    if (habitSource) {
      if (!numeric) found.source = t('goals.goals.form.sourceHabitNumericOnly');
      if (draft.habitId.length === 0) found.habit = t('goals.goals.form.habitRequired');
    }
    if (financeSource) {
      if (!numeric) found.source = t('goals.goals.finance.numericOnly');
      if (draft.financeAccountIds.length === 0) {
        found.financeAccounts = t('goals.goals.finance.accountsRequired');
      } else if (draft.financeAccountIds.length > GOAL_FINANCE_ACCOUNTS_MAX) {
        found.financeAccounts = t('goals.goals.finance.accountsLimit', {
          max: GOAL_FINANCE_ACCOUNTS_MAX,
        });
      }
    }
    if (projectSource) {
      if (!numeric) found.source = t('metasAjustes.projectRequired');
      if (draft.projectId.length === 0) found.project = t('metasAjustes.projectRequired');
    }
    if (draft.dueDay.length > 0) {
      if (!isGoalDay(draft.dueDay)) {
        found.dueDay = t('goals.goals.form.dueInvalid');
      } else if (isGoalDay(draft.startDay) && draft.dueDay < draft.startDay) {
        found.dueDay = t('goals.goals.form.dueBeforeStart');
      }
    }
    return found;
  };

  const hasErrors = (found: DraftErrors): boolean => Object.keys(found).length > 0;

  const buildInput = (): GoalCreateInput | null => {
    if (numeric && (startValue === null || targetValue === null)) return null;
    /*
     * Meta cujo hábito foi removido guarda o `habitId` antigo: reenviá-lo faria o serviço
     * conferir um hábito excluído (4.3). Ao editar nesse estado, o vínculo fica como está —
     * a conversão para manual é a ação explícita do detalhe.
     */
    const keepRemovedHabit = goal !== null && habitSource && habitMissing;
    /*
     * Conta apagada não pode ser reenviada (o serviço responde 404 em 6.2). Quando a seleção
     * não mudou, o campo fica de fora e o servidor preserva o vínculo — é o que mantém o
     * aviso de "conta removida" visível. Mudou a seleção, vão só as contas que ainda existem.
     */
    const keepFinanceLinks =
      goal !== null &&
      financeSource &&
      goal.source === 'finance' &&
      sameIds(draft.financeAccountIds, goal.financeAccountIds);
    const keepProject =
      goal !== null &&
      projectSource &&
      goal.source === 'project' &&
      draft.projectId === goal.projectId;
    const financeAccountIds = financeSource
      ? draft.financeAccountIds.filter((id) => accountIds.has(id))
      : null;
    return {
      title: draft.title.trim(),
      description: draft.description.trim().length === 0 ? null : draft.description.trim(),
      lifeAreaId: draft.lifeAreaId.length === 0 ? null : draft.lifeAreaId,
      kind: draft.kind,
      unit: numeric
        ? financeSource
          ? FINANCE_UNIT
          : projectSource
            ? 'tarefas'
            : draft.unit.trim().length === 0
              ? null
              : draft.unit.trim()
        : null,
      startValue: numeric ? startValue : null,
      targetValue: numeric ? targetValue : null,
      source: draft.source,
      ...(keepProject ? {} : { projectId: projectSource ? draft.projectId : null }),
      ...(keepRemovedHabit
        ? {}
        : {
            habitId: habitSource ? draft.habitId : null,
            habitMetric: habitSource ? draft.habitMetric : null,
          }),
      financeMetric: financeSource ? draft.financeMetric : null,
      ...(keepFinanceLinks ? {} : { financeAccountIds }),
      startDay: draft.startDay,
      dueDay: draft.dueDay.length === 0 ? null : draft.dueDay,
      pageId: draft.pageId.length === 0 ? null : draft.pageId,
    };
  };

  const persist = async (revisionOverride?: number): Promise<void> => {
    if (busy) return;
    const found = validate();
    setErrors(found);
    if (hasErrors(found)) return;
    const input = buildInput();
    if (input === null) return;

    setSubmitting(true);
    try {
      if (goal === null) {
        const saved = await create.mutateAsync(input);
        setConflict(null);
        toast({ tone: 'success', title: t('goals.goals.form.created') });
        onSaved?.(saved);
        onOpenChange(false);
        return;
      }
      const patchInput: GoalUpdateInput = {
        baseRevision: revisionOverride ?? goal.revision,
        ...input,
      };
      const saved = await update.mutateAsync({ id: goal.id, input: patchInput });
      setConflict(null);
      toast({ tone: 'success', title: t('goals.goals.form.saved') });
      onSaved?.(saved);
      onOpenChange(false);
    } catch (error) {
      if (isGoalConflict(error)) {
        setConflict({ currentRevision: error.currentRevision, updatedAt: error.updatedAt });
      } else {
        notifyError(error, t('goals.goals.form.saveFailed'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    void persist();
  };

  const keepMine = () => {
    if (conflict === null) return;
    setConflictBusy('keep');
    void persist(conflict.currentRevision).finally(() => {
      setConflictBusy(null);
    });
  };

  const useServer = () => {
    if (goal === null) return;
    setConflictBusy('server');
    void getGoal(goal.id)
      .then((fresh) => {
        setPickedTitle(null);
        onReloaded(fresh);
      })
      .catch((error: unknown) => {
        notifyError(error, t('goals.goals.form.saveFailed'));
      })
      .finally(() => {
        setConflictBusy(null);
      });
  };

  const choosePage = (page_: NoteTarget) => {
    setPickedTitle(page_.title);
    patch({ pageId: page_.id });
    setPickerOpen(false);
  };

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>
          {goal === null ? t('goals.goals.form.createTitle') : t('goals.goals.form.editTitle')}
        </DialogTitle>
        <DialogDescription>{t('goals.goals.form.dialogDescription')}</DialogDescription>
      </DialogHeader>

      {conflict === null ? null : (
        <section
          role="alert"
          aria-label={t('goals.goals.form.conflictTitle')}
          className="grid gap-3 rounded-lg border border-warning-mid bg-warning-soft p-3 text-warning-ink sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 hidden size-5 shrink-0 sm:block" />
          <div className="grid min-w-0 gap-2">
            <div className="grid gap-0.5">
              <p className="text-md font-semibold">{t('goals.goals.form.conflictTitle')}</p>
              <p className="text-sm text-ink-2">
                {t('goals.goals.form.conflictDescription', {
                  time: formatDateTime(conflict.updatedAt),
                })}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={keepMine}
                loading={conflictBusy === 'keep'}
                disabled={busy && conflictBusy !== 'keep'}
              >
                {t('goals.goals.form.keepMine')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={useServer}
                loading={conflictBusy === 'server'}
                disabled={busy && conflictBusy !== 'server'}
              >
                {t('goals.goals.form.useServer')}
              </Button>
            </div>
          </div>
        </section>
      )}

      <div className="grid max-h-[66vh] gap-4 overflow-y-auto pr-1">
        <Field label={t('goals.goals.form.title')} error={errors.title} required>
          <Input
            autoFocus
            value={draft.title}
            maxLength={LIMITS.goalTitle}
            dir="auto"
            placeholder={t('goals.goals.form.titlePlaceholder')}
            disabled={busy}
            onChange={(event) => {
              patch({ title: event.target.value });
            }}
          />
        </Field>

        <Field
          label={t('goals.goals.form.description')}
          hint={t('goals.goals.form.descriptionHint', { max: LIMITS.goalDescription })}
        >
          <Textarea
            value={draft.description}
            maxLength={LIMITS.goalDescription}
            rows={3}
            dir="auto"
            placeholder={t('goals.goals.form.descriptionPlaceholder')}
            disabled={busy}
            onChange={(event) => {
              patch({ description: event.target.value });
            }}
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('goals.goals.form.area')}>
            <Select
              value={draft.lifeAreaId}
              disabled={busy || areas.isPending}
              onChange={(event) => {
                patch({ lifeAreaId: event.target.value });
              }}
            >
              <option value="">{t('goals.goals.form.areaNone')}</option>
              {areaItems.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </Select>
          </Field>

          <fieldset className="grid min-w-0 gap-1.5">
            <legend className="mb-1 text-md font-medium text-ink">
              {t('goals.goals.form.kind')}
            </legend>
            <RadioGroup
              orientation="vertical"
              value={draft.kind}
              disabled={busy || financeSource || projectSource}
              onValueChange={(value) => {
                if (value === 'numeric' || value === 'boolean' || value === 'milestones') {
                  patch({ kind: value });
                }
              }}
            >
              {KINDS.map((kind) => {
                const id = `${baseId}-tipo-${kind}`;
                return (
                  <div key={kind} className="flex items-center gap-2">
                    <RadioGroupItem id={id} value={kind} />
                    <Label htmlFor={id} className="font-normal">
                      {goalKindText(kind, t)}
                    </Label>
                  </div>
                );
              })}
            </RadioGroup>
            <p className="text-sm text-ink-3">
              {financeSource ? t('goals.goals.finance.kindFixed') : t('goals.goals.form.kindHint')}
            </p>
          </fieldset>
        </div>

        {numeric ? (
          financeSource ? (
            <div className="grid gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('goals.goals.form.unit')}>
                  <Input value={FINANCE_UNIT} readOnly />
                </Field>
                <Field
                  label={t('goals.goals.finance.targetValue')}
                  help={t('goals.goals.finance.targetHint')}
                  error={errors.targetValue}
                  required
                >
                  <Input
                    inputMode="decimal"
                    value={draft.targetValueText}
                    placeholder={t('goals.goals.finance.targetPlaceholder')}
                    disabled={busy}
                    onChange={(event) => {
                      patch({ targetValueText: event.target.value });
                    }}
                  />
                </Field>
              </div>
              <p className="text-sm text-ink-3">{t('goals.goals.finance.startHint')}</p>
            </div>
          ) : (
            <div className="grid gap-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={t('goals.goals.form.unit')} hint={t('goals.goals.form.optional')}>
                  {projectSource ? (
                    <Input value={t('metasAjustes.unitTasks')} readOnly disabled />
                  ) : (
                    <Input
                      value={draft.unit}
                      maxLength={LIMITS.unit}
                      dir="auto"
                      placeholder={t('goals.goals.form.unitPlaceholder')}
                      disabled={busy}
                      onChange={(event) => {
                        patch({ unit: event.target.value });
                      }}
                    />
                  )}
                </Field>
                <Field label={t('goals.goals.form.startValue')} error={errors.startValue} required>
                  <Input
                    inputMode="decimal"
                    value={draft.startValueText}
                    placeholder={t('goals.goals.form.startValuePlaceholder')}
                    disabled={busy}
                    onChange={(event) => {
                      patch({ startValueText: event.target.value });
                    }}
                  />
                </Field>
                <Field
                  label={t('goals.goals.form.targetValue')}
                  error={errors.targetValue}
                  required
                >
                  <Input
                    inputMode="decimal"
                    value={draft.targetValueText}
                    placeholder={t('goals.goals.form.targetValuePlaceholder')}
                    disabled={busy}
                    onChange={(event) => {
                      patch({ targetValueText: event.target.value });
                    }}
                  />
                </Field>
              </div>
              <p className="text-sm text-ink-3">
                {reduction ? t('goals.goals.form.reduction') : t('goals.goals.form.targetHint')}
              </p>
            </div>
          )
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={t('goals.goals.form.source')}
            help={
              financeSource ? t('goals.goals.finance.sourceHint') : t('goals.goals.form.sourceHint')
            }
            error={errors.source}
          >
            <Select
              value={draft.source}
              disabled={busy}
              onChange={(event) => {
                const value = event.target.value;
                if (
                  value === 'manual' ||
                  value === 'habit' ||
                  value === 'finance' ||
                  value === 'project'
                ) {
                  changeSource(value);
                }
              }}
            >
              <option value="manual">{t('goals.goals.source.manual')}</option>
              <option value="habit">{t('goals.goals.source.habit')}</option>
              <option value="finance">{goalSourceText('finance', t)}</option>
              <option value="project">{goalSourceText('project', t)}</option>
            </Select>
          </Field>

          {projectSource ? (
            <Field label={t('metasAjustes.project')} error={errors.project} required>
              <Select
                value={draft.projectId}
                disabled={busy}
                onChange={(event) => {
                  patch({ projectId: event.target.value });
                }}
              >
                <option value="">{t('metasAjustes.projectPlaceholder')}</option>
                {projectMissing ? (
                  <option value={draft.projectId}>{t('metasProjeto.removed')}</option>
                ) : null}
                {projectChoices.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}

          {habitSource && numeric ? (
            <Field label={t('goals.goals.form.metric')} error={errors.metric}>
              <Select
                value={draft.habitMetric}
                disabled={busy}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === 'sum' || value === 'days') patch({ habitMetric: value });
                }}
              >
                <option value="sum">{goalMetricText('sum', t)}</option>
                <option value="days">{goalMetricText('days', t)}</option>
              </Select>
            </Field>
          ) : null}

          {financeSource && numeric ? (
            <Field
              label={t('goals.goals.finance.metricLabel')}
              help={t('goals.goals.finance.metricHint')}
            >
              <Select
                value={draft.financeMetric}
                disabled={busy}
                onChange={(event) => {
                  const value = event.target.value;
                  if (GOAL_FINANCE_METRICS.some((metric) => metric === value)) {
                    patch({ financeMetric: value as GoalFinanceMetric });
                  }
                }}
              >
                {GOAL_FINANCE_METRICS.map((metric) => (
                  <option key={metric} value={metric}>
                    {goalFinanceMetricText(metric, t)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>

        {habitSource && numeric ? (
          <Field
            label={t('goals.goals.form.habit')}
            help={t('goals.goals.form.habitHint')}
            error={errors.habit}
          >
            <Select
              value={draft.habitId}
              disabled={busy || habits.isPending}
              onChange={(event) => {
                patch({ habitId: event.target.value });
              }}
            >
              <option value="">{t('goals.goals.form.habitPlaceholder')}</option>
              {habitMissing ? (
                <option value={draft.habitId}>{t('goals.goals.form.habitMissing')}</option>
              ) : null}
              {habitChoices.map((habit) => (
                <option key={habit.id} value={habit.id}>
                  {habit.title}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        {financeSource && numeric ? (
          <fieldset className="grid min-w-0 gap-2 rounded-lg border border-line bg-surface-2 p-3">
            <legend className="px-1 text-md font-medium text-ink">
              {t('goals.goals.finance.accounts')}
            </legend>
            <p className="text-sm text-ink-3">{t('goals.goals.finance.accountsHint')}</p>
            {accounts.isPending ? (
              <p role="status" className="text-sm text-ink-3">
                {t('goals.goals.finance.accountsLoading')}
              </p>
            ) : accounts.isError ? (
              <p role="alert" className="text-sm font-medium text-danger-ink">
                {t('goals.goals.finance.accountsFailed')}
              </p>
            ) : accountChoices.length === 0 &&
              archivedLinks.length === 0 &&
              removedLinks.length === 0 ? (
              <div className="grid gap-2">
                <p className="text-sm text-ink-3">{t('goals.goals.finance.accountsEmpty')}</p>
                <div>
                  <Button asChild size="sm" variant="secondary" className="max-sm:min-h-11">
                    <Link to="/financas/contas">{t('goals.goals.finance.openAccounts')}</Link>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid min-w-0 gap-2">
                {accountChoices.length === 0 ? null : (
                  <>
                    <Input
                      type="search"
                      aria-label={t('goals.goals.finance.accountsSearch')}
                      placeholder={t('goals.goals.finance.accountsSearch')}
                      value={accountSearch}
                      disabled={busy}
                      onChange={(event) => {
                        setAccountSearch(event.target.value);
                      }}
                    />
                    {visibleAccounts.length === 0 ? (
                      <p className="text-sm text-ink-3">
                        {t('goals.goals.finance.accountsNoMatch')}
                      </p>
                    ) : (
                      <ul className="grid min-w-0 gap-0.5">
                        {visibleAccounts.map((account) => {
                          const id = `${baseId}-conta-${account.id}`;
                          return (
                            <li key={account.id} className="flex min-w-0 items-center gap-2">
                              <Checkbox
                                id={id}
                                checked={selectedAccounts.has(account.id)}
                                disabled={busy}
                                onCheckedChange={(state) => {
                                  toggleAccount(account.id, state === true);
                                }}
                              />
                              <Label
                                htmlFor={id}
                                className="flex min-h-11 min-w-0 flex-1 items-center gap-2 font-normal"
                              >
                                <bdi className="min-w-0 truncate">{account.name}</bdi>
                                <span className="text-xs text-ink-3">
                                  {accountKindLabel(account.kind, t)}
                                </span>
                              </Label>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </>
                )}
                {archivedLinks.length === 0 && removedLinks.length === 0 ? null : (
                  <ul className="grid min-w-0 gap-0.5">
                    {archivedLinks.map((account) => {
                      const id = `${baseId}-conta-arquivada-${account.id}`;
                      return (
                        <li key={account.id} className="flex min-w-0 items-center gap-2">
                          <Checkbox id={id} checked disabled />
                          <Label
                            htmlFor={id}
                            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 font-normal text-ink-3"
                          >
                            <bdi className="min-w-0 truncate">{account.name}</bdi>
                            <span className="text-xs">
                              {t('goals.goals.finance.accountArchived')}
                            </span>
                          </Label>
                        </li>
                      );
                    })}
                    {removedLinks.map((accountId, index) => {
                      const id = `${baseId}-conta-removida-${String(index)}`;
                      return (
                        <li key={accountId} className="flex min-w-0 items-center gap-2">
                          <Checkbox id={id} checked disabled />
                          <Label
                            htmlFor={id}
                            className="flex min-h-11 min-w-0 flex-1 items-center font-normal text-ink-3"
                          >
                            {t('goals.goals.finance.accountRemoved')}
                          </Label>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
            {errors.financeAccounts ? (
              <p role="alert" className="text-sm font-medium text-danger-ink">
                {errors.financeAccounts}
              </p>
            ) : null}
          </fieldset>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('goals.goals.form.startDay')} error={errors.startDay} required>
            <Input
              type="date"
              value={draft.startDay}
              disabled={busy}
              onChange={(event) => {
                patch({ startDay: event.target.value });
              }}
            />
          </Field>
          <Field
            label={t('goals.goals.form.dueDay')}
            hint={t('goals.goals.form.optional')}
            help={t('goals.goals.form.dueHint')}
            error={errors.dueDay}
          >
            <Input
              type="date"
              value={draft.dueDay}
              min={draft.startDay}
              disabled={busy}
              onChange={(event) => {
                patch({ dueDay: event.target.value });
              }}
            />
          </Field>
        </div>

        <div className="grid gap-2 rounded-lg border border-line bg-surface-2 p-3">
          <p className="text-md font-medium text-ink">{t('goals.goals.form.note')}</p>
          {draft.pageId.length === 0 ? (
            <p className="text-sm text-ink-3">{t('goals.goals.form.noteHint')}</p>
          ) : (
            <p className="min-w-0 text-sm text-ink-2">
              <bdi>{pageTitle ?? t('goals.goals.form.noteLinked')}</bdi>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setPickerOpen(true);
              }}
            >
              {draft.pageId.length === 0
                ? t('goals.goals.form.notePick')
                : t('goals.goals.form.noteChange')}
            </Button>
            {draft.pageId.length === 0 ? null : (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setPickedTitle(null);
                  patch({ pageId: '' });
                }}
              >
                {t('goals.goals.form.noteRemove')}
              </Button>
            )}
          </div>
        </div>
      </div>

      <DialogFooter>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={submitting} disabled={busy}>
          {t('common.save')}
        </Button>
      </DialogFooter>

      {pickerOpen ? <NotePickerDialog onOpenChange={setPickerOpen} onSelect={choosePage} /> : null}
    </form>
  );
}
