import { useT } from '@cupula/i18n/react';
import { IconButton } from '@cupula/ui';
import { ArrowDownToLine, ArrowUpToLine, ExternalLink, Trash2 } from 'lucide-react';
import { DreamCardMenu } from '../dream-card-menu.tsx';
import { useCanvasCardScope } from './canvas-scope.tsx';

export interface CanvasToolbarProps {
  readonly hasDream: boolean;
  readonly position: { readonly x: number; readonly y: number };
  readonly onBringForward: () => void;
  readonly onSendBack: () => void;
  readonly onDelete: () => void;
  readonly onOpen: () => void;
}

export function CanvasToolbar({
  hasDream,
  position,
  onBringForward,
  onSendBack,
  onDelete,
  onOpen,
}: CanvasToolbarProps) {
  const t = useT();
  const scope = useCanvasCardScope();
  const dream = scope?.selectedDream ?? null;
  return (
    <div
      role="toolbar"
      aria-label={t('dreamCanvas.toolbarLabel')}
      className="absolute z-10 flex items-center gap-0.5 rounded-md border border-line bg-surface p-0.5 shadow-2 motion-reduce:transition-none"
      style={{ left: `${String(position.x)}px`, top: `${String(position.y)}px` }}
    >
      <IconButton
        label={t('dreamCanvas.bringForward')}
        size="sm"
        variant="ghost"
        onClick={onBringForward}
      >
        <ArrowUpToLine aria-hidden="true" />
      </IconButton>
      <IconButton label={t('dreamCanvas.sendBack')} size="sm" variant="ghost" onClick={onSendBack}>
        <ArrowDownToLine aria-hidden="true" />
      </IconButton>
      <IconButton label={t('dreamCanvas.deleteItem')} size="sm" variant="ghost" onClick={onDelete}>
        <Trash2 aria-hidden="true" />
      </IconButton>
      {hasDream ? (
        <IconButton label={t('dreamCanvas.openItem')} size="sm" variant="ghost" onClick={onOpen}>
          <ExternalLink aria-hidden="true" />
        </IconButton>
      ) : null}
      {dream === null ? null : (
        <DreamCardMenu dream={dream} label={t('dreams.library.actions', { title: dream.title })} />
      )}
    </div>
  );
}
