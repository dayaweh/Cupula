import { formatDateTime } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button } from '@cupula/ui';
import { TriangleAlert } from 'lucide-react';

/**
 * Barra de resolução do conflito de revisão (contrato da fase 1, seções 2.7 e 7.4).
 *
 * Aparece quando `PATCH /pages/:id/content` responde `409`: o texto da pessoa continua no
 * editor até ela escolher uma das três saídas. A barra não descarta nada sozinha — é a escolha
 * explícita que decide o que fica no servidor.
 */

/** Qual das três saídas está em andamento (desabilita as outras). */
export type ConflictAction = 'keep' | 'server' | 'copy';

export interface ConflictBarProps {
  /** Revisão que está no servidor agora (`details.currentRevision` do `409`). */
  readonly currentRevision: number;
  /** Instante da última gravação de conteúdo no servidor. */
  readonly updatedAt: number;
  readonly busy: ConflictAction | null;
  readonly onKeepMine: () => void;
  readonly onUseServer: () => void;
  readonly onSaveCopy: () => void;
}

export function ConflictBar({
  currentRevision,
  updatedAt,
  busy,
  onKeepMine,
  onUseServer,
  onSaveCopy,
}: ConflictBarProps) {
  const t = useT();
  const disabled = busy !== null;

  return (
    <section
      role="alert"
      aria-label={t('notes.conflict.title')}
      data-current-revision={currentRevision}
      className="sticky top-[calc(var(--header-height)+0.75rem)] z-10 grid gap-3 rounded-lg border border-warning-mid bg-warning-soft p-3 text-warning-ink shadow-card max-lg:[&_button]:min-h-12 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start"
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 hidden size-5 shrink-0 sm:block" />
      <div className="grid min-w-0 gap-2">
        <div className="grid gap-0.5">
          <p className="text-md font-semibold">{t('notes.conflict.title')}</p>
          <p className="text-sm text-ink-2">
            {t('notes.conflict.description', { time: formatDateTime(updatedAt) })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={onKeepMine}
            loading={busy === 'keep'}
            disabled={disabled && busy !== 'keep'}
          >
            {t('notes.conflict.keepMine')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={onUseServer}
            loading={busy === 'server'}
            disabled={disabled && busy !== 'server'}
          >
            {t('notes.conflict.useServer')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={onSaveCopy}
            loading={busy === 'copy'}
            disabled={disabled && busy !== 'copy'}
          >
            {t('notes.conflict.saveCopy')}
          </Button>
        </div>
      </div>
    </section>
  );
}
