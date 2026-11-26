import type { Dream } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '@cupula/ui';
import { MoreVertical } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { DeleteDreamDialog } from './delete-dialog.tsx';
import { CopyDreamDialog, PutOnBoardDialog } from './dream-detail.tsx';
import { LinkDialog } from './link-dialog.tsx';
import { RealizeDreamDialog } from './realize-dialog.tsx';
import { TransformDialog } from './transform-dialog.tsx';

export interface DreamCardMenuProps {
  readonly dream: Dream;
  readonly label: string;
  readonly onEdit?: (() => void) | undefined;
  readonly onMove?: (() => void) | undefined;
  readonly onRemoveFromBoard?: (() => void) | undefined;
}

type OpenDialog = 'transform' | 'link' | 'put' | 'copy' | 'realize' | 'delete' | null;

export function DreamCardMenu({
  dream,
  label,
  onEdit,
  onMove,
  onRemoveFromBoard,
}: DreamCardMenuProps) {
  const t = useT();
  const [dialog, setDialog] = useState<OpenDialog>(null);

  const close = (open: boolean) => {
    if (!open) setDialog(null);
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton label={label} size="sm" variant="ghost">
            <MoreVertical aria-hidden="true" />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link to={`/sonhos/sonho/${dream.id}`}>{t('dreams.library.open')}</Link>
          </DropdownMenuItem>
          {onEdit === undefined ? null : (
            <DropdownMenuItem onSelect={onEdit}>{t('dreams.library.edit')}</DropdownMenuItem>
          )}
          <DropdownMenuItem
            onSelect={() => {
              setDialog('transform');
            }}
          >
            {t('dreams.detail.transform')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              setDialog('link');
            }}
          >
            {t('dreams.detail.link')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              setDialog('put');
            }}
          >
            {t('dreams.library.putOnBoard')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              setDialog('copy');
            }}
          >
            {t('dreams.detail.copyTo')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              setDialog('realize');
            }}
          >
            {t('dreams.detail.realize')}
          </DropdownMenuItem>
          {onMove === undefined ? null : (
            <DropdownMenuItem onSelect={onMove}>{t('dreamImage.mosaic.moveTo')}</DropdownMenuItem>
          )}
          {onRemoveFromBoard === undefined ? null : (
            <DropdownMenuItem onSelect={onRemoveFromBoard}>
              {t('dreamImage.mosaic.removeFromBoard')}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            tone="danger"
            onSelect={() => {
              setDialog('delete');
            }}
          >
            {t('dreams.library.remove')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <TransformDialog open={dialog === 'transform'} dreamId={dream.id} onOpenChange={close} />
      <LinkDialog open={dialog === 'link'} dreamId={dream.id} onOpenChange={close} />
      <PutOnBoardDialog open={dialog === 'put'} dreams={[dream]} onOpenChange={close} />
      <CopyDreamDialog open={dialog === 'copy'} dream={dream} onOpenChange={close} />
      <RealizeDreamDialog open={dialog === 'realize'} dream={dream} onOpenChange={close} />
      <DeleteDreamDialog open={dialog === 'delete'} dream={dream} onOpenChange={close} />
    </>
  );
}
