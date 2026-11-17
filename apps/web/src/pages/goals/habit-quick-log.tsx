import type { HabitTodayItem } from '@cupula/contracts';
import { formatNumber } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Checkbox, IconButton, Progress, cn, useToast } from '@cupula/ui';
import { Minus, Plus, Sprout } from 'lucide-react';
import { useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useClearHabitLog, useIncrementHabitLog, useSetHabitLog } from '../../api/habits-hooks.ts';

/*
 * Registro rápido de hábito (contrato da fase 4, seções 2.3, 7.3 e 7.4; I2).
 *
 * Um toque registra: o botão grande tem o incremento ("+250 ml"), o botão − é discreto e o
 * hábito de caixa usa a caixa de marcar. O `increment` **soma no servidor**, nunca lê-e-grava
 * no cliente (2.3) — dois toques em duas abas somam os dois. A tela aplica o valor antes da
 * resposta e o hook devolve o retrato anterior se a API falhar (otimista com reversão).
 *
 * Depois de cada registro, um aviso com "Desfazer" fica 5 s na tela; desfazer é a escrita
 * inversa (incremento negativo, ou zerar o dia), então o servidor continua sendo a verdade.
 *
 * O mesmo componente serve a aba Hoje, a Início e o detalhe do hábito: ele recebe o item de
 * `GET /habits/today`, que já traz valor, meta, cumprido e a semana (5.1).
 */

/** Valor do dia como texto: "1,5/3 L"; sem meta, só o valor ("0"). */
export function habitValueText(item: HabitTodayItem): string {
  const value = formatNumber(item.value, { maximumFractionDigits: 3 });
  if (item.target === null) return value;
  const target = formatNumber(item.target, { maximumFractionDigits: 3 });
  return item.unit === null ? `${value}/${target}` : `${value}/${target} ${item.unit}`;
}

/** Incremento do toque; sem `step` gravado, a meta é o passo (padrão da 3.1). */
export function habitStepOf(item: HabitTodayItem): number {
  if (item.step !== null && item.step > 0) return item.step;
  if (item.target !== null && item.target > 0) return item.target;
  return 1;
}

export interface HabitQuickLogProps {
  readonly item: HabitTodayItem;
  /** Abre o detalhe do hábito; sem ele, o título é só texto. */
  readonly onOpen?: (() => void) | undefined;
  /** `inline` na Início (linha única); `card` na aba Hoje e no detalhe. */
  readonly variant?: 'card' | 'inline' | undefined;
}

export function HabitQuickLog({ item, onOpen, variant = 'card' }: HabitQuickLogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const increment = useIncrementHabitLog();
  const clear = useClearHabitLog();
  const set = useSetHabitLog();
  const [announcement, setAnnouncement] = useState('');

  const busy = increment.isPending || clear.isPending || set.isPending;
  const step = habitStepOf(item);
  const stepText =
    item.unit === null
      ? formatNumber(step, { maximumFractionDigits: 3 })
      : `${formatNumber(step, { maximumFractionDigits: 3 })} ${item.unit}`;
  const value = habitValueText(item);

  const failed = (error: unknown) => {
    notifyError(error, t('goals.habits.quick.failed'));
  };

  /** Aviso de 5 s com a ação inversa: o servidor desfaz, não só a tela. */
  const undoToast = (title: string, undo: () => void) => {
    toast({
      tone: 'success',
      title,
      duration: 5_000,
      action: {
        label: t('goals.habits.quick.undo'),
        altText: t('goals.habits.quick.undoAlt', { title: item.title }),
        onClick: undo,
      },
    });
  };

  const move = (delta: number) => {
    increment.mutate(
      { habitId: item.habitId, day: item.day, delta },
      {
        onSuccess: () => {
          const message =
            delta > 0
              ? t('goals.habits.quick.logged', { title: item.title })
              : t('goals.habits.quick.reduced', { title: item.title });
          setAnnouncement(message);
          undoToast(message, () => {
            increment.mutate(
              { habitId: item.habitId, day: item.day, delta: -delta },
              { onError: failed },
            );
          });
        },
        onError: failed,
      },
    );
  };

  const toggleCheck = (checked: boolean) => {
    if (checked) {
      set.mutate(
        { habitId: item.habitId, day: item.day, value: 1 },
        {
          onSuccess: () => {
            const message = t('goals.habits.quick.checkDone', { title: item.title });
            setAnnouncement(message);
            undoToast(message, () => {
              clear.mutate(
                { habitId: item.habitId, day: item.day },
                {
                  onError: failed,
                  onSuccess: () => {
                    setAnnouncement(t('goals.habits.quick.checkUndone', { title: item.title }));
                  },
                },
              );
            });
          },
          onError: failed,
        },
      );
      return;
    }
    clear.mutate(
      { habitId: item.habitId, day: item.day },
      {
        onSuccess: () => {
          const message = t('goals.habits.quick.checkUndone', { title: item.title });
          setAnnouncement(message);
          undoToast(message, () => {
            set.mutate({ habitId: item.habitId, day: item.day, value: 1 }, { onError: failed });
          });
        },
        onError: failed,
      },
    );
  };

  const title =
    onOpen === undefined ? (
      <span className="min-w-0 font-medium break-words text-ink">
        <bdi>{item.title}</bdi>
      </span>
    ) : (
      <button
        type="button"
        onClick={onOpen}
        className="min-w-0 rounded-sm text-left font-medium break-words text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      >
        <bdi>{item.title}</bdi>
      </button>
    );

  return (
    <div
      data-habit={item.habitId}
      data-done={item.done ? 'true' : undefined}
      className={cn(
        'grid min-w-0 gap-2',
        variant === 'card' && 'rounded-lg border border-line bg-surface px-3 py-2.5',
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="grid size-6 shrink-0 place-items-center text-ink-3" aria-hidden="true">
          {item.icon === null ? <Sprout className="size-4" /> : <bdi>{item.icon}</bdi>}
        </span>
        {title}
        {item.done ? (
          <Badge tone="success" size="sm">
            {t('goals.habits.quick.doneBadge')}
          </Badge>
        ) : null}
        {item.kind === 'quantity' ? (
          <span className="shrink-0 text-sm text-ink-2 tabular-nums">
            <bdi>{value}</bdi>
          </span>
        ) : null}
      </div>

      {item.kind === 'check' ? (
        <label className="flex min-h-11 items-center gap-2 text-md text-ink">
          <Checkbox
            checked={item.done}
            disabled={busy}
            aria-label={t('goals.habits.quick.checkLabel', { title: item.title })}
            onCheckedChange={(next) => {
              toggleCheck(next === true);
            }}
          />
          {t('goals.habits.quick.checkField')}
        </label>
      ) : (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button
            className="min-h-11 min-w-11 px-4 tabular-nums"
            disabled={busy}
            iconStart={<Plus aria-hidden="true" />}
            aria-label={t('goals.habits.quick.incrementLabel', {
              title: item.title,
              amount: stepText,
            })}
            onClick={() => {
              move(step);
            }}
          >
            +{stepText}
          </Button>
          <IconButton
            label={t('goals.habits.quick.decrementLabel', {
              title: item.title,
              amount: stepText,
            })}
            className="max-sm:min-h-11 max-sm:min-w-11"
            disabled={busy || item.value <= 0}
            onClick={() => {
              move(-step);
            }}
          >
            <Minus aria-hidden="true" />
          </IconButton>
          {item.target === null ? null : (
            <div className="min-w-0 flex-1">
              <Progress
                value={Math.min(item.value, item.target)}
                max={item.target}
                size="sm"
                label={t('goals.habits.quick.progressLabel', {
                  title: item.title,
                  value,
                })}
              />
            </div>
          )}
        </div>
      )}

      {item.frequency === 'weekly' ? (
        <div className="grid gap-1">
          <p className="text-sm text-ink-3 tabular-nums">
            {t('goals.habits.quick.week', {
              done: item.week.done,
              target: item.week.target,
            })}
          </p>
          <Progress
            value={Math.min(item.week.done, item.week.target)}
            max={item.week.target}
            size="sm"
            tone="area"
            label={t('goals.habits.quick.weekLabel', {
              title: item.title,
              done: item.week.done,
              target: item.week.target,
            })}
          />
        </div>
      ) : null}

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
