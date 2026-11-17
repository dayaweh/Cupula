import {
  LIMITS,
  type LifeArea,
  type LifeWheelSaveInput,
  type LifeWheelScore,
  type LifeWheelScoreInput,
} from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Card,
  Field,
  IconButton,
  Slider,
  Textarea,
  useToast,
} from '@cupula/ui';
import { Eraser, Save, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useSaveLifeWheel } from '../../api/life-wheel-hooks.ts';
import { monthLabel } from './life-wheel-months.ts';

/*
 * Avaliação da Roda da Vida do mês (contrato da fase 4, 2.7, 4.4 e 7.1).
 *
 * Uma linha por área da vida, na ordem delas: nota inteira de 0 a 10 no controle de
 * teclado e uma nota de texto opcional. O `PUT` substitui o mês inteiro, então a tela
 * guarda o rascunho e envia tudo de uma vez; o desfazer devolve o retrato anterior do mês.
 *
 * A avaliação inteira também pode ser apagada: "Limpar avaliação do mês" manda a lista
 * vazia que o contrato aceita (4.4), com confirmação e desfazer pelo aviso (REV-4-11).
 *
 * Área apagada não recebe avaliação nova (2.7): as notas que já estavam no mês continuam
 * no histórico do radar, mas ficam fora do envio — o serviço recusa área apagada.
 */

interface DraftRow {
  readonly score: number;
  readonly rated: boolean;
  readonly note: string;
}

type Draft = Readonly<Record<string, DraftRow>>;

interface Baseline {
  readonly draft: Draft;
  readonly input: LifeWheelSaveInput;
}

function initialDraft(areas: readonly LifeArea[], scores: readonly LifeWheelScore[]): Draft {
  const saved = new Map(scores.map((score) => [score.lifeAreaId, score]));
  const draft: Record<string, DraftRow> = {};
  for (const area of areas) {
    const score = saved.get(area.id);
    draft[area.id] =
      score === undefined
        ? { score: 0, rated: false, note: '' }
        : { score: score.score, rated: true, note: score.note ?? '' };
  }
  return draft;
}

/** Só as áreas avaliadas entram no `PUT`: área sem nota fica fora do mês (4.4). */
function inputOf(areas: readonly LifeArea[], draft: Draft): LifeWheelSaveInput {
  const scores: LifeWheelScoreInput[] = [];
  for (const area of areas) {
    const row = draft[area.id];
    if (row?.rated !== true) continue;
    const note = row.note.trim();
    scores.push({
      lifeAreaId: area.id,
      score: row.score,
      ...(note.length > 0 ? { note } : {}),
    });
  }
  return { scores };
}

export interface LifeWheelEvaluationProps {
  /** Mês avaliado, `AAAA-MM`. */
  month: string;
  /** Áreas vivas, já na ordem do usuário. */
  areas: readonly LifeArea[];
  /** Notas salvas do mês (podem incluir áreas apagadas, que ficam só no histórico). */
  scores: readonly LifeWheelScore[];
}

export function LifeWheelEvaluation({ month, areas, scores }: LifeWheelEvaluationProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const save = useSaveLifeWheel();
  const headingId = useId();
  const [baseline, setBaseline] = useState<Baseline>(() => {
    const initial = initialDraft(areas, scores);
    return { draft: initial, input: inputOf(areas, initial) };
  });
  const [draft, setDraft] = useState<Draft>(() => baseline.draft);
  const [clearing, setClearing] = useState(false);

  const label = monthLabel(month, t);
  const activeIds = new Set(areas.map((area) => area.id));
  const historical = scores.filter((score) => !activeIds.has(score.lifeAreaId));
  const input = inputOf(areas, draft);
  // Só há o que apagar quando o mês tem avaliação gravada (inclusive de área apagada).
  const hasSaved = scores.length > 0;

  const patch = (areaId: string, change: Partial<DraftRow>) => {
    setDraft((current) => {
      const row = current[areaId] ?? { score: 0, rated: false, note: '' };
      return { ...current, [areaId]: { ...row, ...change } };
    });
  };

  const undo = (snapshot: Baseline) => {
    save.mutate(
      { month, input: snapshot.input },
      {
        onSuccess: () => {
          setDraft(snapshot.draft);
          setBaseline(snapshot);
          toast({ tone: 'success', title: t('goals.wheel.evaluation.undone') });
        },
        onError: (error) => {
          notifyError(error, t('goals.wheel.evaluation.undoFailed'));
        },
      },
    );
  };

  const submit = () => {
    const snapshot = baseline;
    save.mutate(
      { month, input },
      {
        onSuccess: () => {
          setBaseline({ draft, input });
          toast({
            tone: 'success',
            title: t('goals.wheel.evaluation.saved'),
            description: label,
            duration: 5000,
            action: {
              label: t('goals.wheel.evaluation.undo'),
              altText: t('goals.wheel.evaluation.undoAlt', { month: label }),
              onClick: () => {
                undo(snapshot);
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('goals.wheel.evaluation.saveFailed'));
        },
      },
    );
  };

  /** Limpar o mês: lista vazia no `PUT`, com o retrato anterior no desfazer (REV-4-11). */
  const clearMonth = () => {
    const snapshot = baseline;
    save.mutate(
      { month, input: { scores: [] } },
      {
        onSuccess: () => {
          const empty = initialDraft(areas, []);
          setDraft(empty);
          setBaseline({ draft: empty, input: inputOf(areas, empty) });
          setClearing(false);
          toast({
            tone: 'neutral',
            title: t('goals.wheel.evaluation.cleared'),
            description: label,
            duration: 5000,
            action: {
              label: t('goals.wheel.evaluation.undo'),
              altText: t('goals.wheel.evaluation.undoAlt', { month: label }),
              onClick: () => {
                undo(snapshot);
              },
            },
          });
        },
        onError: (error) => {
          setClearing(false);
          notifyError(error, t('goals.wheel.evaluation.clearFailed'));
        },
      },
    );
  };

  return (
    <Card
      role="region"
      aria-labelledby={headingId}
      className="grid min-w-0 content-start gap-4"
      data-area="goals"
    >
      <div className="grid min-w-0 gap-1.5">
        <h2 id={headingId} className="font-display text-xl font-medium text-ink">
          {t('goals.wheel.evaluation.title')}
        </h2>
        <p className="max-w-[65ch] text-sm text-pretty text-ink-2">
          {t('goals.wheel.evaluation.description')}
        </p>
        <p className="text-sm text-ink-3">{t('goals.wheel.evaluation.hint')}</p>
      </div>

      {historical.length === 0 ? null : (
        <p className="rounded-md border border-dashed border-line-strong px-3 py-2 text-sm text-ink-3">
          {t('goals.wheel.evaluation.deletedHistory', { count: historical.length })}
        </p>
      )}

      <form
        className="grid min-w-0 gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <ul className="grid min-w-0 gap-3">
          {areas.map((area) => {
            const row = draft[area.id] ?? { score: 0, rated: false, note: '' };
            return (
              <li key={area.id}>
                <Card variant="inset" className="grid min-w-0 gap-3">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <h3 className="min-w-0 text-md font-medium text-ink">
                      <bdi>{area.name}</bdi>
                    </h3>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="text-sm text-ink-2 tabular-nums">
                        {row.rated
                          ? t('goals.wheel.evaluation.scoreValue', { value: row.score })
                          : t('goals.wheel.evaluation.noScore')}
                      </span>
                      {row.rated ? (
                        <IconButton
                          size="sm"
                          variant="ghost"
                          label={t('goals.wheel.evaluation.clearOf', { area: area.name })}
                          onClick={() => {
                            patch(area.id, { score: 0, rated: false });
                          }}
                        >
                          <X aria-hidden="true" />
                        </IconButton>
                      ) : null}
                    </div>
                  </div>

                  <Slider
                    min={0}
                    max={10}
                    step={1}
                    value={[row.score]}
                    thumbLabels={[t('goals.wheel.evaluation.scoreOf', { area: area.name })]}
                    onValueChange={(values) => {
                      const next = values[0] ?? row.score;
                      patch(area.id, { score: next, rated: true });
                    }}
                    className="max-w-md"
                  />

                  <Field
                    label={t('goals.wheel.evaluation.noteOf', { area: area.name })}
                    hint={t('common.optional')}
                    gap="sm"
                  >
                    <Textarea
                      rows={2}
                      maxLength={LIMITS.note}
                      placeholder={t('goals.wheel.evaluation.notePlaceholder')}
                      value={row.note}
                      onChange={(event) => {
                        patch(area.id, { note: event.target.value });
                      }}
                    />
                  </Field>
                </Card>
              </li>
            );
          })}
        </ul>

        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Button
            type="submit"
            loading={save.isPending}
            disabled={input.scores.length === 0}
            iconStart={<Save aria-hidden="true" />}
          >
            {t('goals.wheel.evaluation.save')}
          </Button>
          {hasSaved ? (
            <Button
              type="button"
              variant="ghost"
              className="text-danger-ink max-sm:min-h-11"
              iconStart={<Eraser aria-hidden="true" />}
              disabled={save.isPending}
              onClick={() => {
                setClearing(true);
              }}
            >
              {t('goals.wheel.evaluation.clearMonth')}
            </Button>
          ) : null}
          {input.scores.length === 0 ? (
            <p className="text-sm text-ink-3">{t('goals.wheel.evaluation.nothingRated')}</p>
          ) : null}
        </div>
      </form>

      <AlertDialog open={clearing} onOpenChange={setClearing}>
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>
            {t('goals.wheel.evaluation.clearMonthTitle', { month: label })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('goals.wheel.evaluation.clearMonthDescription')}
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant="danger" loading={save.isPending} onClick={clearMonth}>
                {t('goals.wheel.evaluation.clearMonthConfirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
