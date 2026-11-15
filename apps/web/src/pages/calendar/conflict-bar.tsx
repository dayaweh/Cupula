import { formatDateTime } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button } from '@cupula/ui';
import { TriangleAlert } from 'lucide-react';

/**
 * Barra do conflito de revisão do evento (contrato da fase 2, seções 2.8, 7.2 e 7.5).
 *
 * Aparece quando o `PATCH` do evento responde `409`: outra aba salvou primeiro. Aqui
 * existem só duas saídas — "manter a minha" (reenvia com a revisão nova) e "usar a do
 * servidor" —, sem a terceira opção da fase 1, porque o evento não tem versão manual a
 * guardar (2.8). Nada é descartado sem a escolha explícita.
 *
 * A barra fica dentro do diálogo de evento (7.5): nunca vira `ErrorState`.
 */

export type ConflictAction = 'keep' | 'server';

export interface ConflictBarProps {
  /** Revisão que está no servidor agora (`details.currentRevision` do `409`). */
  readonly currentRevision: number;
  /** Instante da última gravação que venceu a corrida. */
  readonly updatedAt: number;
  readonly busy: ConflictAction | null;
  readonly onKeepMine: () => void;
  readonly onUseServer: () => void;
}

export function ConflictBar({
  currentRevision,
  updatedAt,
  busy,
  onKeepMine,
  onUseServer,
}: ConflictBarProps) {
  const t = useT();
  const disabled = busy !== null;

  return (
    <section
      role="alert"
      aria-label={t('calendar.conflict.title')}
      data-current-revision={currentRevision}
      className="grid gap-3 rounded-lg border border-warning-mid bg-warning-soft p-3 text-warning-ink max-lg:[&_button]:min-h-12 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start"
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 hidden size-5 shrink-0 sm:block" />
      <div className="grid min-w-0 gap-2">
        <div className="grid gap-0.5">
          <p className="text-md font-semibold">{t('calendar.conflict.title')}</p>
          <p className="text-sm text-ink-2">
            {t('calendar.conflict.description', { time: formatDateTime(updatedAt) })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={onKeepMine}
            loading={busy === 'keep'}
            disabled={disabled && busy !== 'keep'}
          >
            {t('calendar.conflict.keepMine')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={onUseServer}
            loading={busy === 'server'}
            disabled={disabled && busy !== 'server'}
          >
            {t('calendar.conflict.useServer')}
          </Button>
        </div>
      </div>
    </section>
  );
}
