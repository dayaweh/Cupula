import type { FinanceEditScope } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
} from '@cupula/ui';

/**
 * Escopo de edição ou exclusão de parcela (contrato da fase 5, seção 2.4).
 *
 * Uma compra parcelada são linhas independentes com o mesmo `installmentGroupId`. Editar ou
 * apagar pergunta **só esta** ou **esta e as próximas**, e o servidor aplica o escopo com
 * desfazer do grupo (I8). O diálogo é o mesmo nos dois caminhos para o vocabulário não mudar.
 */

export interface TransactionScopeDialogProps {
  readonly open: boolean;
  /** O que vai acontecer, para o texto não ser genérico. */
  readonly description: string;
  readonly onOpenChange: (open: boolean) => void;
  readonly onChoose: (scope: FinanceEditScope) => void;
}

export function TransactionScopeDialog({
  open,
  description,
  onOpenChange,
  onChoose,
}: TransactionScopeDialogProps) {
  const t = useT();

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-lg:[&_button]:min-h-12">
        <AlertDialogTitle>{t('finance.transactions.scope.title')}</AlertDialogTitle>
        <AlertDialogDescription>
          <bdi>{description}</bdi>
        </AlertDialogDescription>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <AlertDialogAction asChild>
            <Button
              onClick={() => {
                onChoose('one');
              }}
            >
              {t('finance.transactions.scope.one')}
            </Button>
          </AlertDialogAction>
          <AlertDialogAction asChild>
            <Button
              variant="secondary"
              onClick={() => {
                onChoose('following');
              }}
            >
              {t('finance.transactions.scope.following')}
            </Button>
          </AlertDialogAction>
        </div>
        <div className="flex justify-end">
          <AlertDialogCancel asChild>
            <Button variant="ghost" size="sm">
              {t('common.cancel')}
            </Button>
          </AlertDialogCancel>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
