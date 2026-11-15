import type { EventScope } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Label,
  RadioGroup,
  RadioGroupItem,
} from '@cupula/ui';
import { useId, useState } from 'react';

/**
 * Escopo de uma escrita em série (contrato da fase 2, seções 2.10, 7.2, 7.6 e 9.4/D4).
 *
 * Aparece quando o diálogo de evento salva ou apaga uma ocorrência que pertence a uma
 * série. As três respostas são as do contrato: `this` (exceção da ocorrência),
 * `following` (divide a série) e `all` (a série inteira). O padrão é "só este": é o
 * menor estrago e o que o arrasto já assume (decisão 8 do dono).
 *
 * O componente não chama API: devolve o escopo escolhido por `onConfirm`.
 */

export interface ScopeDialogProps {
  readonly open: boolean;
  readonly intent: 'edit' | 'delete';
  /** Ocorrência em foco, já formatada ("terça-feira, 18 de novembro, 10:00"). */
  readonly occurrenceLabel: string;
  readonly busy?: boolean | undefined;
  readonly onConfirm: (scope: EventScope) => void;
  readonly onOpenChange: (open: boolean) => void;
}

export function ScopeDialog({
  open,
  intent,
  occurrenceLabel,
  busy = false,
  onConfirm,
  onOpenChange,
}: ScopeDialogProps) {
  const t = useT();
  const baseId = useId();
  const [scope, setScope] = useState<EventScope>('this');

  const changeOpen = (next: boolean) => {
    if (!next) setScope('this');
    onOpenChange(next);
  };

  const options: readonly {
    readonly value: EventScope;
    readonly label: string;
    readonly hint: string;
  }[] = [
    {
      value: 'this',
      label: t('calendar.scope.this'),
      hint: t('calendar.scope.thisHint', { date: occurrenceLabel }),
    },
    {
      value: 'following',
      label: t('calendar.scope.following'),
      hint: t('calendar.scope.followingHint', { date: occurrenceLabel }),
    },
    {
      value: 'all',
      label: t('calendar.scope.all'),
      hint: t('calendar.scope.allHint'),
    },
  ];

  return (
    <AlertDialog open={open} onOpenChange={changeOpen}>
      <AlertDialogContent className="max-lg:[&_button]:min-h-12">
        <AlertDialogTitle>
          {intent === 'delete' ? t('calendar.scope.deleteTitle') : t('calendar.scope.editTitle')}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {intent === 'delete'
            ? t('calendar.scope.deleteDescription')
            : t('calendar.scope.editDescription')}
        </AlertDialogDescription>

        <RadioGroup
          aria-label={t('calendar.scope.label')}
          value={scope}
          disabled={busy}
          className="mt-1 gap-3"
          onValueChange={(next) => {
            if (next === 'this' || next === 'following' || next === 'all') setScope(next);
          }}
        >
          {options.map((option) => {
            const id = `${baseId}-${option.value}`;
            return (
              <div key={option.value} className="flex items-start gap-3">
                <RadioGroupItem id={id} value={option.value} className="mt-0.5" />
                <div className="grid gap-0.5">
                  <Label htmlFor={id} className="font-medium text-ink">
                    {option.label}
                  </Label>
                  <p className="text-sm text-ink-3">{option.hint}</p>
                </div>
              </div>
            );
          })}
        </RadioGroup>

        <p className="text-sm text-ink-3">{t('calendar.scope.undoHint')}</p>

        <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <AlertDialogCancel asChild>
            <Button variant="secondary" disabled={busy}>
              {t('common.cancel')}
            </Button>
          </AlertDialogCancel>
          <AlertDialogAction asChild>
            <Button
              variant={intent === 'delete' ? 'danger' : 'primary'}
              loading={busy}
              disabled={busy}
              onClick={() => {
                onConfirm(scope);
              }}
            >
              {intent === 'delete'
                ? t('calendar.scope.deleteConfirm')
                : t('calendar.scope.editConfirm')}
            </Button>
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
