import { useT } from '@cupula/i18n/react';
import { Button, ErrorState, Skeleton, cn } from '@cupula/ui';
import { describeError } from '../api/feedback.ts';

export interface LoadErrorProps {
  title: string;
  error: unknown;
  onRetry: () => void;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/** Estado de erro de uma busca de dados, sempre com "tentar de novo". */
export function LoadError({ title, error, onRetry, size = 'md', className }: LoadErrorProps) {
  const t = useT();
  return (
    <ErrorState
      size={size}
      className={className}
      title={title}
      description={`${describeError(error, t)} ${t('errors.loadDescription')}`}
      action={
        <Button variant="secondary" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      }
    />
  );
}

export interface LoadingRowsProps {
  /** Anunciado a leitores de tela enquanto carrega. */
  label: string;
  rows?: number;
  className?: string;
}

const WIDTHS = ['w-2/3', 'w-1/2', 'w-3/5', 'w-2/5'] as const;

/** Esqueleto de uma lista: linhas de larguras variadas, com o anúncio de carregamento. */
export function LoadingRows({ label, rows = 3, className }: LoadingRowsProps) {
  return (
    <div role="status" aria-label={label} className={cn('grid gap-4 py-2', className)}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-3">
          <Skeleton shape="circle" className="size-5" />
          <Skeleton className={cn('h-4', WIDTHS[index % WIDTHS.length])} />
        </div>
      ))}
    </div>
  );
}
