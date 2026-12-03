import type { DreamBoard, DreamBoardDetail, DreamGeometry } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Textarea,
  useToast,
} from '@cupula/ui';
import { Plus, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import {
  useAddDreamBoardItem,
  useCreateDreamBoard,
  useDeleteDreamBoard,
  useDreamBoard,
  useDreamBoards,
  useSetDreamBoardMain,
  useUpdateDreamBoard,
} from '../../api/dream-board-hooks.ts';
import { useVisitDreams } from '../../api/dream-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { BackgroundDialog, BoardBackground } from './background-dialog.tsx';
import { BoardMosaic } from './board-mosaic.tsx';
import { BoardHeader, type DreamBoardView } from './board-header.tsx';
import { CanvasLazy } from './canvas/canvas-lazy.tsx';
import { useCanvasController } from './canvas/canvas-controller.ts';
import { canEditRole, readOnlyMode, useCoarsePointer } from './canvas/canvas-mode.ts';
import { dreamFileSrc } from './dream-format.tsx';
import { DreamForm, NEW_DREAM_SHORTCUT, useNewDreamShortcut } from './dream-form.tsx';
import { undoLatestActivity } from './dream-undo.ts';
import { DreamsNav } from './dreams-nav.tsx';
import { ImagePicker } from './image-picker.tsx';
import { TravelImportDialog } from './travel-import-dialog.tsx';

function useNarrowViewport(): boolean {
  const [narrow, setNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia('(max-width: 768px)');
    const onChange = () => {
      setNarrow(query.matches);
    };
    query.addEventListener('change', onChange);
    return () => {
      query.removeEventListener('change', onChange);
    };
  }, []);
  return narrow;
}

function NewBoardDialog({
  open,
  onOpenChange,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const cupolas = useCupolas();
  const create = useCreateDreamBoard();
  const notifyError = useErrorToast();
  const [name, setName] = useState('');
  const [cupolaId, setCupolaId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const trimmed = name.trim();
    if (trimmed === '') {
      setError(t('dreams.boards.createEmptyName'));
      return;
    }
    create.mutate(
      {
        name: trimmed,
        background: 'paper',
        ...(cupolaId === '' ? {} : { cupolaId }),
      },
      {
        onSuccess: () => {
          setName('');
          setCupolaId('');
          setError(null);
          onOpenChange(false);
        },
        onError: (cause) => {
          notifyError(cause, t('dreams.boards.createFailed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('dreams.boards.createTitle')}</DialogTitle>
          <DialogDescription>{t('dreams.boards.createDescription')}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label={t('dreams.boards.createName')} error={error ?? undefined}>
            <Input
              value={name}
              placeholder={t('dreams.boards.createNamePlaceholder')}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <Field label={t('dreams.boards.createCupola')}>
            <Select
              value={cupolaId}
              onChange={(event) => {
                setCupolaId(event.target.value);
              }}
            >
              <option value="">{t('dreams.form.personal')}</option>
              {(cupolas.data?.items ?? [])
                .filter((cupola) => !cupola.isPersonal)
                .map((cupola) => (
                  <option key={cupola.id} value={cupola.id}>
                    {cupola.name}
                  </option>
                ))}
            </Select>
          </Field>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={create.isPending}>
              {t('dreams.boards.createSave')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function BoardTile({
  board,
  cupolaName,
}: {
  readonly board: DreamBoard;
  readonly cupolaName: string | null;
}) {
  const t = useT();
  const src = dreamFileSrc(board.backgroundImage?.thumbFileId ?? null);
  return (
    <Card role="article" padding="none" className="flex h-full flex-col">
      {src === undefined ? (
        <span
          aria-hidden="true"
          className="block h-24 bg-area-soft"
          data-background={board.background}
        />
      ) : (
        <span className="block h-24 overflow-hidden bg-surface-3">
          <img src={src} alt="" className="size-full object-cover" />
        </span>
      )}
      <div className="grid min-w-0 grid-cols-1 gap-1.5 p-card">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <h2 className="min-w-0 font-display text-lg leading-snug font-medium [overflow-wrap:anywhere] text-ink">
            <Link
              to={`/sonhos/quadros/${board.id}`}
              aria-label={t('dreams.boards.open', { name: board.name })}
              className="underline-offset-4 hover:underline"
            >
              <bdi>{board.name}</bdi>
            </Link>
          </h2>
          {board.isMain ? (
            <span className="shrink-0 rounded-sm bg-area-soft px-1.5 py-0.5 text-xs font-semibold text-area-deep">
              {t('dreams.boards.main')}
            </span>
          ) : null}
        </div>
        {cupolaName === null ? null : (
          <p className="text-sm text-ink-3">
            <bdi>{cupolaName}</bdi>
          </p>
        )}
        <p className="text-sm text-ink-2">
          {t('dreams.boards.dreamCount', { count: board.counts.dreams })}
          {' · '}
          {t('dreams.boards.itemCount', { count: board.counts.items })}
        </p>
      </div>
    </Card>
  );
}

export function DreamBoardsPage() {
  const t = useT();
  useDocumentTitle(t('dreams.boards.title'));
  const boards = useDreamBoards();
  const cupolas = useCupolas();
  const [createOpen, setCreateOpen] = useState(false);
  const [dreamOpen, setDreamOpen] = useState(false);
  const items = boards.data?.items ?? [];

  useNewDreamShortcut(() => {
    setDreamOpen(true);
  }, !dreamOpen && !createOpen);

  return (
    <div data-area="dreams" className="grid gap-5">
      <PageHeader
        title={t('dreams.boards.title')}
        description={t('dreams.boards.description')}
        icon={<Sparkles aria-hidden="true" />}
        actions={
          <>
            <Button
              className="max-sm:min-h-11"
              aria-keyshortcuts={NEW_DREAM_SHORTCUT}
              variant="secondary"
              iconStart={<Plus aria-hidden="true" />}
              onClick={() => {
                setDreamOpen(true);
              }}
            >
              {t('dreams.library.newDream')}
            </Button>
            <Button
              className="max-sm:min-h-11"
              iconStart={<Plus aria-hidden="true" />}
              onClick={() => {
                setCreateOpen(true);
              }}
            >
              {t('dreams.boards.newBoard')}
            </Button>
          </>
        }
      />

      <DreamsNav active="boards" />

      <div role="region" aria-label={t('dreams.boards.title')} className="grid gap-4">
        {boards.isPending ? (
          <LoadingRows label={t('dreams.boards.loading')} rows={3} />
        ) : boards.isError ? (
          <LoadError
            title={t('dreams.boards.errorTitle')}
            error={boards.error}
            onRetry={() => {
              void boards.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title={t('dreams.boards.emptyTitle')}
            description={t('dreams.boards.emptyDescription')}
            size="sm"
            action={
              <Button
                iconStart={<Plus aria-hidden="true" />}
                onClick={() => {
                  setCreateOpen(true);
                }}
              >
                {t('dreams.boards.newBoard')}
              </Button>
            }
          />
        ) : (
          <>
            <p className="text-sm text-ink-3" aria-live="polite">
              {t('dreams.boards.count', { count: items.length })}
            </p>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((board) => (
                <li key={board.id} className="min-w-0">
                  <BoardTile
                    board={board}
                    cupolaName={
                      (cupolas.data?.items ?? []).find((cupola) => cupola.id === board.cupolaId)
                        ?.name ?? null
                    }
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <NewBoardDialog open={createOpen} onOpenChange={setCreateOpen} />
      <DreamForm open={dreamOpen} onOpenChange={setDreamOpen} />
    </div>
  );
}

function RenameBoardDialog({
  board,
  onOpenChange,
}: {
  readonly board: DreamBoardDetail;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const update = useUpdateDreamBoard();
  const notifyError = useErrorToast();
  const [name, setName] = useState(board.name);
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const trimmed = name.trim();
    if (trimmed === '') {
      setError(t('dreams.boards.createEmptyName'));
      return;
    }
    update.mutate(
      { id: board.id, input: { baseRevision: board.revision, name: trimmed } },
      {
        onSuccess: () => {
          onOpenChange(false);
        },
        onError: (cause) => {
          notifyError(cause, t('dreams.board.renameFailed'));
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('dreams.board.renameTitle')}</DialogTitle>
          <DialogDescription>{t('dreams.board.renameDescription')}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label={t('dreams.board.nameLabel')} error={error ?? undefined}>
            <Input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={update.isPending}>
              {t('dreams.board.renameSave')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function centerPoint(geometry: DreamGeometry): { x: number; y: number } {
  return { x: geometry.x, y: geometry.y };
}

function AddTextDialog({
  boardId,
  at,
  onOpenChange,
}: {
  readonly boardId: string;
  readonly at?: DreamGeometry | undefined;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const add = useAddDreamBoardItem();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const [text, setText] = useState('');
  const [textStyle, setTextStyle] = useState<'title' | 'phrase'>('phrase');
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const trimmed = text.trim();
    if (trimmed === '') {
      setError(t('dreams.board.textEmpty'));
      return;
    }
    add.mutate(
      {
        id: boardId,
        input: {
          kind: 'text',
          text: trimmed,
          textStyle,
          ...(at === undefined ? {} : { geometry: at }),
        },
      },
      {
        onSuccess: () => {
          onOpenChange(false);
          toast({ tone: 'success', title: t('dreams.board.textAdded') });
        },
        onError: (cause) => {
          notifyError(cause, t('dreams.board.textFailed'));
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('dreams.board.textTitle')}</DialogTitle>
          <DialogDescription>{t('dreams.board.textDescription')}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label={t('dreams.board.textLabel')} error={error ?? undefined}>
            <Textarea
              value={text}
              rows={3}
              placeholder={t('dreams.board.textPlaceholder')}
              onChange={(event) => {
                setText(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <Field label={t('dreams.board.textStyle')}>
            <Select
              value={textStyle}
              onChange={(event) => {
                setTextStyle(event.target.value === 'title' ? 'title' : 'phrase');
              }}
            >
              <option value="title">{t('dreams.board.textStyleTitle')}</option>
              <option value="phrase">{t('dreams.board.textStylePhrase')}</option>
            </Select>
          </Field>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={add.isPending}>
              {t('dreams.board.textSave')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DreamBoardPage() {
  const t = useT();
  const { boardId = '' } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const board = useDreamBoard(boardId);
  const boards = useDreamBoards();
  const visit = useVisitDreams();
  const remove = useDeleteDreamBoard();
  const setMain = useSetDreamBoardMain();
  const addItem = useAddDreamBoardItem();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const narrow = useNarrowViewport();
  const [formOpen, setFormOpen] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  const [imageOpen, setImageOpen] = useState(false);
  const [travelOpen, setTravelOpen] = useState(false);
  const [backgroundOpen, setBackgroundOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const coarsePointer = useCoarsePointer();
  const readOnly = readOnlyMode({
    narrow,
    coarsePointer,
    canEdit: canEditRole(board.data?.myRole ?? null),
  });
  const canvas = useCanvasController(board.data ?? null, readOnly);

  useNewDreamShortcut(
    () => {
      setFormOpen(true);
    },
    !formOpen && !textOpen && !imageOpen && !travelOpen && !renameOpen && !deleteOpen,
  );

  const visitDreams = visit.mutate;
  useEffect(() => {
    if (boardId === '') return;
    visitDreams();
  }, [boardId, visitDreams]);

  useDocumentTitle(board.data?.name ?? t('dreams.boards.title'));

  const requested = params.get('visao');
  const view: DreamBoardView =
    requested === 'livre' || requested === 'mosaico' ? requested : narrow ? 'mosaico' : 'livre';

  const changeView = (next: DreamBoardView) => {
    setParams(
      (current) => {
        const copy = new URLSearchParams(current);
        copy.set('visao', next);
        return copy;
      },
      { replace: true },
    );
  };

  if (board.isPending) {
    return (
      <div data-area="dreams" className="grid gap-4">
        <LoadingRows label={t('dreams.board.loading')} rows={4} />
      </div>
    );
  }

  if (board.isError) {
    return (
      <div data-area="dreams" className="grid gap-4">
        <LoadError
          title={t('dreams.board.errorTitle')}
          error={board.error}
          onRetry={() => {
            void board.refetch();
          }}
        />
        <p>
          <Link to="/sonhos/quadros">{t('dreams.board.backToBoards')}</Link>
        </p>
      </div>
    );
  }

  const data = board.data;

  const confirmDelete = () => {
    remove.mutate(data.id, {
      onSuccess: (result) => {
        setDeleteOpen(false);
        void navigate('/sonhos/quadros');
        const promoted =
          result.mainBoardId === null
            ? null
            : ((boards.data?.items ?? []).find((item) => item.id === result.mainBoardId) ?? null);
        toast({
          tone: 'neutral',
          title: t('dreams.board.deleted'),
          description:
            promoted === null
              ? data.name
              : t('dreams.board.deletePromoted', { name: promoted.name }),
          action: {
            label: t('dreams.board.undo'),
            altText: t('dreams.board.undoAlt', { name: data.name }),
            onClick: () => {
              void (async () => {
                try {
                  const restored = await undoLatestActivity(['dream_board_delete'], data.id);
                  if (!restored) {
                    toast({ tone: 'danger', title: t('dreams.board.undoFailed') });
                    return;
                  }
                  toast({ tone: 'success', title: t('dreams.board.undone') });
                } catch (error) {
                  notifyError(error, t('dreams.board.undoFailed'));
                }
              })();
            },
          },
        });
      },
      onError: (error) => {
        notifyError(error, t('dreams.board.deleteFailed'));
      },
    });
  };

  return (
    <div data-area="dreams" className="grid grid-cols-1 gap-4">
      <BoardHeader
        board={data}
        boards={boards.data?.items ?? []}
        view={view}
        onViewChange={changeView}
        onSelectBoard={(id) => {
          void navigate(
            `/sonhos/quadros/${id}${params.toString() === '' ? '' : `?${params.toString()}`}`,
          );
        }}
        onNewDream={() => {
          setFormOpen(true);
        }}
        onAddText={() => {
          setTextOpen(true);
        }}
        onAddImage={() => {
          setImageOpen(true);
        }}
        onImportTravel={() => {
          setTravelOpen(true);
        }}
        onBackground={() => {
          setBackgroundOpen(true);
        }}
        onRename={() => {
          setRenameOpen(true);
        }}
        onSetMain={() => {
          setMain.mutate(data.id, {
            onSuccess: () => {
              toast({ tone: 'success', title: t('dreams.board.setMainDone') });
            },
            onError: (error) => {
              notifyError(error, t('dreams.board.setMainFailed'));
            },
          });
        }}
        onDelete={() => {
          setDeleteOpen(true);
        }}
        onExport={() => {
          changeView('livre');
          setExportOpen(true);
        }}
        onUndo={() => {
          canvas.undo();
        }}
        onRedo={() => {
          canvas.redo();
        }}
        canUndo={!readOnly && canvas.canUndo}
        canRedo={!readOnly && canvas.canRedo}
      />

      <BoardBackground board={data}>
        {data.counts.items === 0 ? (
          <EmptyState
            title={t('dreams.board.emptyTitle')}
            description={t('dreams.board.emptyDescription')}
            size="sm"
            action={
              <Button
                iconStart={<Plus aria-hidden="true" />}
                onClick={() => {
                  setFormOpen(true);
                }}
              >
                {t('dreams.board.createFirstDream')}
              </Button>
            }
          />
        ) : view === 'livre' ? (
          <CanvasLazy
            board={data}
            controller={canvas}
            onShowMosaic={() => {
              changeView('mosaico');
            }}
            exportOpen={exportOpen}
            onExportOpenChange={setExportOpen}
          />
        ) : (
          <BoardMosaic board={data} />
        )}
      </BoardBackground>

      <BackgroundDialog open={backgroundOpen} onOpenChange={setBackgroundOpen} board={data} />

      <DreamForm
        open={formOpen}
        onOpenChange={setFormOpen}
        boardId={data.id}
        at={centerPoint(canvas.nextGeometry({ width: 240, height: 180 }))}
      />
      {textOpen ? (
        <AddTextDialog
          boardId={data.id}
          at={canvas.nextGeometry({ width: 240, height: 180 })}
          onOpenChange={(open) => {
            if (!open) setTextOpen(false);
          }}
        />
      ) : null}
      <ImagePicker
        open={imageOpen}
        onOpenChange={setImageOpen}
        scope={data.cupolaId}
        onPicked={(pair) => {
          addItem.mutate(
            {
              id: data.id,
              input: {
                kind: 'image',
                upload: {
                  fileId: pair.fileId,
                  thumbFileId: pair.thumbFileId,
                  source: pair.source,
                  ...(pair.credit === null ? {} : { credit: pair.credit }),
                },
                geometry: canvas.nextGeometry({ width: 240, height: 180 }),
              },
            },
            {
              onSuccess: () => {
                toast({ tone: 'success', title: t('dreamImage.board.added') });
              },
              onError: (error) => {
                notifyError(error, t('dreamImage.board.addFailed'));
              },
            },
          );
        }}
      />
      <TravelImportDialog open={travelOpen} onOpenChange={setTravelOpen} boardId={data.id} />
      {renameOpen ? (
        <RenameBoardDialog
          board={data}
          onOpenChange={(open) => {
            if (!open) setRenameOpen(false);
          }}
        />
      ) : null}

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogTitle>{t('dreams.board.deleteTitle', { name: data.name })}</AlertDialogTitle>
          <AlertDialogDescription>{t('dreams.board.deleteDescription')}</AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
              {t('dreams.board.deleteConfirm')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
