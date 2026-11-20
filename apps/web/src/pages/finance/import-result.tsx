import type { FinanceImportBatch } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Card } from '@cupula/ui';
import { CheckCircle2, RotateCcw, Undo2 } from 'lucide-react';
import { Link } from 'react-router';

export interface ImportResultProps {
  batch: FinanceImportBatch;
  undone: boolean;
  undoing: boolean;
  onUndo: () => void;
  onAgain: () => void;
}

export function transactionsHref(accountId: string): string {
  const params = new URLSearchParams({ accountId });
  return `/financas/lancamentos?${params.toString()}`;
}

export function ImportResult({ batch, undone, undoing, onUndo, onAgain }: ImportResultProps) {
  const t = useT();

  return (
    <section aria-labelledby="import-result-title" className="grid min-w-0 gap-4">
      <Card variant="surface" padding="lg">
        <div className="grid gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-success-ink" />
            <div className="grid gap-1">
              <h2
                id="import-result-title"
                tabIndex={-1}
                className="font-display text-xl font-medium text-ink"
              >
                {undone ? t('finance.import.result.undoneTitle') : t('finance.import.result.title')}
              </h2>
              <p role="status" className="text-md text-pretty text-ink-2">
                {undone
                  ? t('finance.import.result.undone')
                  : t('finance.import.result.summary', {
                      count: batch.importedCount,
                      file: batch.fileName,
                    })}
              </p>
              {undone || batch.duplicateCount === 0 ? null : (
                <p className="text-sm text-ink-3">
                  {t('finance.import.result.duplicates', { count: batch.duplicateCount })}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="secondary">
              <Link to={transactionsHref(batch.accountId)}>
                {t('finance.import.result.viewTransactions')}
              </Link>
            </Button>
            {undone ? (
              <Button iconStart={<RotateCcw aria-hidden="true" />} onClick={onAgain}>
                {t('finance.import.result.again')}
              </Button>
            ) : (
              <Button
                variant="ghost"
                iconStart={<Undo2 aria-hidden="true" />}
                loading={undoing}
                disabled={undoing}
                onClick={onUndo}
              >
                {undoing ? t('finance.import.result.undoing') : t('finance.import.result.undo')}
              </Button>
            )}
          </div>
        </div>
      </Card>
    </section>
  );
}
