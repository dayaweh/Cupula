import type { DreamBoard, DreamBoardDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
  Select,
} from '@cupula/ui';
import {
  Download,
  Frame,
  ImagePlus,
  MoreVertical,
  Palette,
  Plane,
  Plus,
  Redo2,
  Type,
  Undo2,
} from 'lucide-react';

export type DreamBoardView = 'livre' | 'mosaico';

export interface BoardHeaderProps {
  readonly board: DreamBoardDetail;
  readonly boards: readonly DreamBoard[];
  readonly view: DreamBoardView;
  readonly onViewChange: (view: DreamBoardView) => void;
  readonly onSelectBoard: (id: string) => void;
  readonly onNewDream: () => void;
  readonly onAddText: () => void;
  readonly onAddImage: () => void;
  readonly onImportTravel: () => void;
  readonly onBackground: () => void;
  readonly onRename: () => void;
  readonly onSetMain: () => void;
  readonly onDelete: () => void;
  readonly onExport?: (() => void) | undefined;
  readonly onUndo?: (() => void) | undefined;
  readonly onRedo?: (() => void) | undefined;
  readonly canUndo?: boolean | undefined;
  readonly canRedo?: boolean | undefined;
}

export function BoardHeader({
  board,
  boards,
  view,
  onViewChange,
  onSelectBoard,
  onNewDream,
  onAddText,
  onAddImage,
  onImportTravel,
  onBackground,
  onRename,
  onSetMain,
  onDelete,
  onExport,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
}: BoardHeaderProps) {
  const t = useT();
  const canEdit = board.myRole === null || board.myRole === 'owner' || board.myRole === 'editor';
  const canOwn = board.myRole === null || board.myRole === 'owner';

  return (
    <div className="grid grid-cols-1 gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="min-w-0 truncate font-display text-xl leading-snug font-medium text-ink">
            <bdi>{board.name}</bdi>
          </h1>
          {board.isMain ? (
            <span className="rounded-sm bg-area-soft px-1.5 py-0.5 text-xs font-semibold text-area-deep">
              {t('dreams.board.mainBadge')}
            </span>
          ) : null}
        </div>

        <Select
          aria-label={t('dreams.board.selectBoard')}
          value={board.id}
          className="max-w-56"
          onChange={(event) => {
            onSelectBoard(event.target.value);
          }}
        >
          {boards.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </Select>

        <div
          role="group"
          aria-label={t('dreams.board.viewLabel')}
          className="flex items-center gap-1 rounded-md border border-line bg-surface-2 p-0.5"
        >
          <Button
            size="sm"
            variant={view === 'livre' ? 'secondary' : 'ghost'}
            className="max-sm:min-h-11"
            aria-pressed={view === 'livre'}
            iconStart={<Frame aria-hidden="true" />}
            onClick={() => {
              onViewChange('livre');
            }}
          >
            {t('dreams.board.viewFree')}
          </Button>
          <Button
            size="sm"
            variant={view === 'mosaico' ? 'secondary' : 'ghost'}
            className="max-sm:min-h-11"
            aria-pressed={view === 'mosaico'}
            onClick={() => {
              onViewChange('mosaico');
            }}
          >
            {t('dreams.board.viewMosaic')}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <Button
            size="sm"
            className="max-sm:min-h-11"
            iconStart={<Plus aria-hidden="true" />}
            disabled={!canEdit}
            onClick={onNewDream}
          >
            {t('dreams.board.newDream')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="max-sm:min-h-11"
            iconStart={<Palette aria-hidden="true" />}
            disabled={!canEdit}
            onClick={onBackground}
          >
            {t('dreams.board.background')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="max-sm:min-h-11"
            iconStart={<Download aria-hidden="true" />}
            disabled={onExport === undefined}
            title={onExport === undefined ? t('dreams.board.unavailable') : undefined}
            onClick={onExport}
          >
            {t('dreams.board.exportPng')}
          </Button>
          {view === 'livre' ? (
            <>
              <Button
                size="sm"
                variant="ghost"
                iconStart={<Undo2 aria-hidden="true" />}
                disabled={onUndo === undefined || !canUndo}
                title={onUndo === undefined ? t('dreams.board.unavailable') : undefined}
                onClick={onUndo}
              >
                {t('dreams.board.undo')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                iconStart={<Redo2 aria-hidden="true" />}
                disabled={onRedo === undefined || !canRedo}
                title={onRedo === undefined ? t('dreams.board.unavailable') : undefined}
                onClick={onRedo}
              >
                {t('dreams.board.redo')}
              </Button>
            </>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton label={t('dreams.board.menu')} size="sm" variant="secondary">
                <MoreVertical aria-hidden="true" />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={!canEdit} onSelect={onRename}>
                {t('dreams.board.rename')}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={board.isMain || !canOwn} onSelect={onSetMain}>
                {t('dreams.board.setMain')}
              </DropdownMenuItem>
              <DropdownMenuItem tone="danger" disabled={!canOwn} onSelect={onDelete}>
                {t('dreams.board.delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
        <Button
          size="sm"
          variant="ghost"
          className="max-sm:min-h-11"
          iconStart={<Type aria-hidden="true" />}
          disabled={!canEdit}
          onClick={onAddText}
        >
          {t('dreams.board.addText')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="max-sm:min-h-11"
          iconStart={<ImagePlus aria-hidden="true" />}
          disabled={!canEdit}
          onClick={onAddImage}
        >
          {t('dreams.board.addImage')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="max-sm:min-h-11"
          iconStart={<Plane aria-hidden="true" />}
          disabled={!canEdit}
          onClick={onImportTravel}
        >
          {t('dreams.board.importTravel')}
        </Button>

        <p className="text-sm text-ink-3 sm:ml-auto" aria-live="polite">
          {t('dreams.board.itemCount', { count: board.counts.items })}
          {' · '}
          {t('dreams.board.dreamCount', { count: board.counts.dreams })}
        </p>

        <Button
          size="sm"
          variant="ghost"
          className="max-sm:min-h-11"
          onClick={() => {
            onViewChange(view === 'livre' ? 'mosaico' : 'livre');
          }}
        >
          {view === 'livre' ? t('dreams.board.seeMosaic') : t('dreams.board.seeFree')}
        </Button>
      </div>
    </div>
  );
}
