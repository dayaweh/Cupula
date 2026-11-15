import type { PageSummary } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  IconButton,
  Input,
  Skeleton,
  cn,
  useToast,
} from '@cupula/ui';
import {
  ChevronDown,
  ChevronRight,
  FileText,
  FolderInput,
  MoreHorizontal,
  Pencil,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import {
  createContext,
  useContext,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link, useNavigate } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useCreatePage,
  useLinkTargets,
  useMovePage,
  usePageChildren,
  useTrashPage,
  useUpdatePage,
} from '../../api/notes-hooks.ts';
import { pinnedFirst } from './pin-order.ts';
import { flushPendingSave } from './use-note-autosave.ts';

/*
 * Árvore de páginas (contrato da fase 1, seções 2.4, 7.2 e 7.5).
 *
 * A hierarquia é a pasta: cada página com filhas se comporta como pasta, e as filhas só
 * são buscadas quando a pessoa expande o nó (`usePageChildren` por pai). Arrastar move,
 * mas nunca é o único caminho: o menu do nó e a tecla F2/Delete fazem o mesmo pelo teclado,
 * e "Mover para…" abre um diálogo com busca para quem não usa mouse.
 *
 * O estado de expansão, foco e renomeação vive aqui e desce por contexto; cada nível é um
 * componente próprio para poder chamar o hook daquele pai.
 */

/** Uma linha de página, do jeito que a árvore precisa dela. */
type TreePage = PageSummary;

/**
 * `position` para "soltar na raiz" no fim. A árvore só carrega a primeira página de raízes
 * (`NOTES_PAGE_SIZE`), então `pages.length` não é o total; o servidor faz o clamp ao fim
 * real (`positionSchema` aceita até 100 000).
 */
const ROOT_END_POSITION = 100_000;

interface TreeController {
  readonly expanded: ReadonlySet<string>;
  readonly focusedId: string | null;
  readonly firstRootId: string | null;
  readonly rootCount: number;
  readonly renamingId: string | null;
  readonly renameDraft: string;
  readonly draggingId: string | null;
  readonly dropTargetId: string | null;
  readonly onNavigate: (() => void) | undefined;
  toggle(page: TreePage): void;
  focusRow(id: string): void;
  setRenameDraft(value: string): void;
  startRename(page: TreePage): void;
  cancelRename(): void;
  submitRename(page: TreePage): void;
  askTrash(page: TreePage): void;
  askMove(page: TreePage): void;
  createChild(page: TreePage): void;
  open(id: string): void;
  dragStart(page: TreePage): void;
  dragEnd(): void;
  dragOver(page: TreePage): void;
  dragLeave(page: TreePage): void;
  dropOn(target: TreePage): void;
  dropOnRoot(): void;
  retry(): void;
}

const TreeContext = createContext<TreeController | null>(null);

function useTree(): TreeController {
  const context = useContext(TreeContext);
  if (!context) throw new Error('A árvore de páginas precisa do seu contexto.');
  return context;
}

/** Título exibido; vazio vira "Sem título", como no contrato. */
function usePageTitle(): (page: TreePage) => string {
  const t = useT();
  return (page) => page.title.trim() || t('notes.tree.untitled');
}

/** Todas as linhas focáveis da árvore, na ordem em que aparecem na tela. */
function treeRowsOf(row: HTMLElement): HTMLElement[] {
  const tree = row.closest('[role="tree"]');
  if (!tree) return [];
  return [...tree.querySelectorAll<HTMLElement>('[role="treeitem"]')].filter(
    (item) => !item.hasAttribute('data-tree-command'),
  );
}

/** Move o foco para uma linha e lembra qual é a tabulável dali em diante. */
function focusRowElement(element: HTMLElement | undefined): void {
  if (!element) return;
  element.focus();
}

function levelOf(element: HTMLElement): number {
  const level = Number(element.getAttribute('aria-level'));
  return Number.isFinite(level) ? level : 1;
}

export interface PageTreeProps {
  /** Chamado ao abrir uma página ou trocar de tela (a gaveta do celular se fecha). */
  onNavigate?: (() => void) | undefined;
}

/** Árvore de páginas: expandir, abrir, renomear, mover e mandar para a lixeira. */
export function PageTree({ onNavigate }: PageTreeProps) {
  const t = useT();
  const titleOf = usePageTitle();
  const navigate = useNavigate();
  const { toast } = useToast();
  const notifyError = useErrorToast();

  const roots = usePageChildren(null);
  const create = useCreatePage();
  const update = useUpdatePage();
  const move = useMovePage();
  const trash = useTrashPage();

  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  /**
   * A página que está sendo arrastada, não só o id. A filha não mora na lista de raízes, e o
   * `dropOn` antigo procurava o id só em `pages`: arrastar uma subpágina não achava a origem.
   */
  const draggingPage = useRef<TreePage | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [trashTarget, setTrashTarget] = useState<TreePage | null>(null);
  const [moveTarget, setMoveTarget] = useState<TreePage | null>(null);
  const [moveTerm, setMoveTerm] = useState('');
  const [rootDropActive, setRootDropActive] = useState(false);

  const pages = pinnedFirst(
    (roots.data?.pages.flatMap((page) => page.items) ?? []).filter(
      (page) => page.inboxedAt === null,
    ),
  );
  const firstRootId = pages[0]?.id ?? null;

  const createPage = (parentId: string | null) => {
    create.mutate(parentId === null ? {} : { parentId }, {
      onSuccess: (page) => {
        if (parentId !== null) {
          setExpanded((current) => new Set(current).add(parentId));
        }
        toast({ tone: 'success', title: t('notes.tree.created') });
        onNavigate?.();
        void navigate(`/anotacoes/${page.id}`);
      },
      onError: (error) => {
        notifyError(error, t('notes.tree.createFailed'));
      },
    });
  };

  const moveTo = (page: TreePage, parentId: string | null, position: number) => {
    move.mutate(
      { id: page.id, input: { parentId, position } },
      {
        onSuccess: () => {
          if (parentId !== null) {
            setExpanded((current) => new Set(current).add(parentId));
          }
          setMoveTarget(null);
          setMoveTerm('');
          toast({ title: t('notes.move.done') });
        },
        onError: (error) => {
          notifyError(error, t('notes.move.failed'));
        },
      },
    );
  };

  const controller: TreeController = {
    expanded,
    focusedId,
    firstRootId,
    rootCount: pages.length,
    renamingId,
    renameDraft,
    draggingId,
    dropTargetId,
    onNavigate,
    toggle: (page) => {
      setExpanded((current) => {
        const next = new Set(current);
        if (next.has(page.id)) next.delete(page.id);
        else next.add(page.id);
        return next;
      });
    },
    focusRow: (id) => {
      setFocusedId(id);
    },
    setRenameDraft,
    startRename: (page) => {
      setRenamingId(page.id);
      setRenameDraft(page.title);
      setFocusedId(page.id);
    },
    cancelRename: () => {
      setRenamingId(null);
      setRenameDraft('');
    },
    submitRename: (page) => {
      const title = renameDraft.trim().slice(0, 300);
      if (title === page.title) {
        setRenamingId(null);
        setRenameDraft('');
        return;
      }
      update.mutate(
        { id: page.id, input: { title } },
        {
          onSuccess: () => {
            setRenamingId(null);
            setRenameDraft('');
            toast({ title: t('notes.rename.done') });
          },
          onError: (error) => {
            notifyError(error, t('notes.rename.failed'));
          },
        },
      );
    },
    askTrash: (page) => {
      setTrashTarget(page);
    },
    askMove: (page) => {
      setMoveTerm('');
      setMoveTarget(page);
    },
    createChild: (page) => {
      createPage(page.id);
    },
    open: (id) => {
      onNavigate?.();
      void navigate(`/anotacoes/${id}`);
    },
    dragStart: (page) => {
      draggingPage.current = page;
      setDraggingId(page.id);
      setDropTargetId(null);
    },
    dragEnd: () => {
      draggingPage.current = null;
      setDraggingId(null);
      setDropTargetId(null);
      setRootDropActive(false);
    },
    dragOver: (page) => {
      if (draggingId === null || draggingId === page.id) return;
      setDropTargetId(page.id);
    },
    dragLeave: (page) => {
      setDropTargetId((current) => (current === page.id ? null : current));
    },
    dropOn: (target) => {
      const source = draggingId;
      const page = draggingPage.current;
      draggingPage.current = null;
      setDraggingId(null);
      setDropTargetId(null);
      if (source === null || source === target.id || page === null) return;
      moveTo(page, target.id, target.childCount);
    },
    dropOnRoot: () => {
      const source = draggingId;
      const page = draggingPage.current;
      draggingPage.current = null;
      setDraggingId(null);
      setDropTargetId(null);
      setRootDropActive(false);
      if (source === null || page === null) return;
      moveTo(page, null, ROOT_END_POSITION);
    },
    retry: () => {
      void roots.refetch();
    },
  };

  const confirmTrash = () => {
    const page = trashTarget;
    if (!page) return;
    void (async () => {
      // Se a nota alvo é a que está aberta, a última digitação pode estar no debounce.
      // O DELETE chegaria antes do PATCH e o texto se perderia; salva antes.
      const saved = await flushPendingSave(page.id);
      if (!saved) {
        toast({ tone: 'danger', title: t('notes.trash.saveBeforeFailed') });
        return;
      }
      trash.mutate(page.id, {
        onSuccess: () => {
          if (focusedId === page.id) setFocusedId(null);
          setTrashTarget(null);
          toast({ title: t('notes.trash.done') });
        },
        onError: (error) => {
          notifyError(error, t('notes.trash.failed'));
        },
      });
    })();
  };

  const targets = useLinkTargets(moveTerm);
  const results = (targets.data?.items ?? []).filter((item) => item.id !== moveTarget?.id);

  return (
    <TreeContext.Provider value={controller}>
      <div className="grid min-h-0 gap-1">
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="text-2xs font-semibold tracking-wide text-ink-3 uppercase">
            {t('notes.sections.tree')}
          </h2>
          <IconButton
            label={t('notes.tree.create')}
            size="sm"
            className="size-6 text-ink-3"
            onClick={() => {
              createPage(null);
            }}
          >
            <Plus aria-hidden="true" />
          </IconButton>
        </div>

        {roots.isPending ? (
          <div role="status" aria-label={t('notes.tree.loading')} className="grid gap-2 px-1 py-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : roots.isError ? (
          <div role="alert" className="grid gap-2 px-1 py-2 text-sm text-ink-2">
            <p>{t('notes.tree.error')}</p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                controller.retry();
              }}
            >
              {t('common.retry')}
            </Button>
          </div>
        ) : pages.length === 0 ? (
          <EmptyState
            size="sm"
            illustration={null}
            title={t('notes.tree.emptyTitle')}
            description={t('notes.tree.emptyDescription')}
            action={
              <Button
                variant="secondary"
                size="sm"
                iconStart={<Plus aria-hidden="true" />}
                onClick={() => {
                  createPage(null);
                }}
              >
                {t('notes.tree.create')}
              </Button>
            }
          />
        ) : (
          <>
            <ul role="tree" aria-label={t('notes.tree.label')} className="grid gap-0.5">
              {pages.map((page) => (
                <TreeItem key={page.id} page={page} level={1} />
              ))}
              {roots.hasNextPage ? (
                <LoadMoreRow
                  level={1}
                  label={t('notes.tree.loadMore')}
                  busy={roots.isFetchingNextPage}
                  onLoad={() => {
                    void roots.fetchNextPage();
                  }}
                />
              ) : null}
            </ul>
            <div
              aria-hidden={draggingId === null}
              onDragOver={(event) => {
                if (draggingId === null) return;
                event.preventDefault();
                setRootDropActive(true);
              }}
              onDragLeave={() => {
                setRootDropActive(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                controller.dropOnRoot();
              }}
              className={cn(
                'mt-1 rounded-md border border-dashed border-line-strong px-2 py-1.5 text-center text-xs text-ink-3',
                draggingId === null && 'hidden',
                rootDropActive && 'border-action bg-action-soft text-action-ink',
              )}
            >
              {t('notes.tree.rootDrop')}
            </div>
          </>
        )}
      </div>

      <AlertDialog
        open={trashTarget !== null}
        onOpenChange={(open) => {
          if (!open) setTrashTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>
            <bdi>
              {t('notes.trash.title', {
                title: trashTarget ? titleOf(trashTarget) : '',
              })}
            </bdi>
          </AlertDialogTitle>
          <AlertDialogDescription>{t('notes.trash.description')}</AlertDialogDescription>
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant="danger" loading={trash.isPending} onClick={confirmTrash}>
                {t('notes.trash.confirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={moveTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setMoveTarget(null);
            setMoveTerm('');
          }
        }}
      >
        <DialogContent closeLabel={t('common.close')}>
          <DialogHeader>
            <DialogTitle>
              <bdi>
                {t('notes.move.title', {
                  title: moveTarget ? titleOf(moveTarget) : '',
                })}
              </bdi>
            </DialogTitle>
            <DialogDescription>{t('notes.move.description')}</DialogDescription>
          </DialogHeader>

          <Field label={t('notes.move.search')}>
            <Input
              autoFocus
              value={moveTerm}
              placeholder={t('notes.move.placeholder')}
              onChange={(event) => {
                setMoveTerm(event.target.value);
              }}
            />
          </Field>

          <div className="grid max-h-64 gap-1 overflow-y-auto">
            <button
              type="button"
              disabled={moveTarget === null || move.isPending}
              onClick={() => {
                if (moveTarget) moveTo(moveTarget, null, ROOT_END_POSITION);
              }}
              className="flex min-h-9 items-center gap-2.5 rounded-md px-2.5 text-left text-md text-ink hover:bg-surface-3 disabled:opacity-50"
            >
              <FolderInput aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
              <span className="min-w-0 flex-1 truncate">{t('notes.move.root')}</span>
            </button>

            {results.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={move.isPending}
                onClick={() => {
                  if (moveTarget) moveTo(moveTarget, item.id, 0);
                }}
                className="flex min-h-9 items-center gap-2.5 rounded-md px-2.5 text-left text-md text-ink hover:bg-surface-3 disabled:opacity-50"
              >
                {item.icon ? (
                  <span aria-hidden="true" className="w-4 shrink-0 text-center text-sm">
                    <bdi>{item.icon}</bdi>
                  </span>
                ) : (
                  <FileText aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                )}
                <bdi className="min-w-0 flex-1 truncate">
                  {item.title.trim() || t('notes.tree.untitled')}
                </bdi>
              </button>
            ))}

            {moveTerm.trim().length > 0 && targets.isSuccess && results.length === 0 ? (
              <p className="px-2.5 py-2 text-sm text-ink-3">{t('notes.move.empty')}</p>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => {
                setMoveTarget(null);
                setMoveTerm('');
              }}
            >
              {t('common.cancel')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TreeContext.Provider>
  );
}

interface TreeItemProps {
  readonly page: TreePage;
  readonly level: number;
}

/** Uma página da árvore, com as filhas carregadas só quando expandida. */
function TreeItem({ page, level }: TreeItemProps) {
  const t = useT();
  const titleOf = usePageTitle();
  const tree = useTree();
  const rowRef = useRef<HTMLLIElement>(null);
  const title = titleOf(page);
  const expanded = tree.expanded.has(page.id);
  const renaming = tree.renamingId === page.id;
  const canExpand = page.hasChildren || expanded;
  const dropping = tree.dropTargetId === page.id;
  const dragging = tree.draggingId === page.id;
  const tabbable =
    tree.focusedId === page.id ||
    (tree.focusedId === null && level === 1 && page.id === tree.firstRootId);

  const onKeyDown = (event: KeyboardEvent<HTMLLIElement>) => {
    // Só quando a própria linha está focada: o link e o menu têm o teclado deles.
    if (event.target !== event.currentTarget) return;
    const rows = treeRowsOf(event.currentTarget);
    const index = rows.indexOf(event.currentTarget);
    if (index === -1) return;

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        focusRowElement(rows[index + 1]);
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        focusRowElement(rows[index - 1]);
        break;
      }
      case 'Home': {
        event.preventDefault();
        focusRowElement(rows[0]);
        break;
      }
      case 'End': {
        event.preventDefault();
        focusRowElement(rows[rows.length - 1]);
        break;
      }
      case 'ArrowRight': {
        if (!canExpand) return;
        event.preventDefault();
        if (!expanded) {
          tree.toggle(page);
        } else {
          const next = rows[index + 1];
          if (next !== undefined && levelOf(next) === level + 1) focusRowElement(next);
        }
        break;
      }
      case 'ArrowLeft': {
        event.preventDefault();
        if (expanded) {
          tree.toggle(page);
        } else {
          const parent = rows
            .slice(0, index)
            .reverse()
            .find((row) => levelOf(row) === level - 1);
          focusRowElement(parent);
        }
        break;
      }
      case 'Enter': {
        event.preventDefault();
        tree.open(page.id);
        break;
      }
      case 'F2': {
        event.preventDefault();
        tree.startRename(page);
        break;
      }
      case 'Delete': {
        event.preventDefault();
        tree.askTrash(page);
        break;
      }
      // Shift+F10 (e a tecla Menu) abrem o mesmo destino do menu: o caminho de teclado
      // para "Mover para…" sem depender de arrastar.
      case 'F10':
      case 'ContextMenu': {
        if (event.key === 'F10' && !event.shiftKey) return;
        event.preventDefault();
        tree.askMove(page);
        break;
      }
      default:
        return;
    }
    event.stopPropagation();
  };

  const onDragStart = (event: DragEvent<HTMLLIElement>) => {
    // A filha fica dentro do `li` da mãe, e o `dragstart` sobe a árvore. Sem as duas
    // proteções, o `onDragStart` da mãe rodava depois e trocava `draggingId` por ela
    // (QA-1-02): o alvo é o `treeitem` mais próximo, não o ancestral que também escuta.
    const source =
      event.target instanceof Element
        ? event.target.closest('[role="treeitem"]')
        : event.currentTarget;
    if (source !== event.currentTarget) return;
    event.stopPropagation();
    event.dataTransfer.setData('text/plain', page.id);
    event.dataTransfer.effectAllowed = 'move';
    tree.dragStart(page);
  };

  return (
    <li
      ref={rowRef}
      role="treeitem"
      aria-level={level}
      aria-expanded={canExpand ? expanded : undefined}
      aria-label={title}
      tabIndex={tabbable ? 0 : -1}
      data-page-id={page.id}
      onKeyDown={onKeyDown}
      onFocus={() => {
        tree.focusRow(page.id);
      }}
      draggable
      onDragStart={onDragStart}
      onDragEnd={() => {
        tree.dragEnd();
      }}
      onDragOver={(event) => {
        if (tree.draggingId === null || tree.draggingId === page.id) return;
        // Sem isto, soltar numa filha também acionaria o nó pai (a filha fica dentro dele).
        event.preventDefault();
        event.stopPropagation();
        tree.dragOver(page);
      }}
      onDragLeave={() => {
        tree.dragLeave(page);
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        tree.dropOn(page);
      }}
      className={cn(
        'rounded-md border border-transparent',
        'focus-visible:border-line-strong focus-visible:bg-surface',
        dragging && 'opacity-50',
        dropping && 'border-action bg-action-soft',
      )}
    >
      <div className="flex min-h-8 items-center gap-0.5 pr-0.5 pl-0.5">
        {canExpand ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={
              expanded ? t('notes.tree.collapse', { title }) : t('notes.tree.expand', { title })
            }
            onClick={() => {
              tree.toggle(page);
              rowRef.current?.focus();
            }}
            className="grid size-6 shrink-0 place-items-center rounded-sm text-ink-3 hover:bg-surface-3 hover:text-ink"
          >
            {expanded ? (
              <ChevronDown aria-hidden="true" className="size-4" />
            ) : (
              <ChevronRight aria-hidden="true" className="size-4" />
            )}
          </button>
        ) : (
          <span aria-hidden="true" className="size-6 shrink-0" />
        )}

        {renaming ? (
          <Input
            autoFocus
            size="sm"
            dir="auto"
            value={tree.renameDraft}
            aria-label={t('notes.rename.label')}
            className="h-7 min-w-0 flex-1"
            onChange={(event) => {
              tree.setRenameDraft(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                tree.submitRename(page);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                tree.cancelRename();
                rowRef.current?.focus();
              }
            }}
          />
        ) : (
          <Link
            to={`/anotacoes/${page.id}`}
            onClick={() => {
              tree.onNavigate?.();
            }}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-sm px-1 py-1 text-md text-ink-2 hover:text-ink"
          >
            {page.icon ? (
              <span aria-hidden="true" className="w-5 shrink-0 text-center text-sm">
                <bdi>{page.icon}</bdi>
              </span>
            ) : (
              <FileText aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
            )}
            <bdi className="min-w-0 flex-1 truncate">{title}</bdi>
            {page.isFavorite ? (
              <Star aria-hidden="true" className="size-3.5 shrink-0 fill-area-mid text-area-deep" />
            ) : null}
          </Link>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              label={t('notes.tree.menu', { title })}
              size="sm"
              className="size-6 text-ink-3"
            >
              <MoreHorizontal aria-hidden="true" />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" size="sm">
            <DropdownMenuItem
              className="max-lg:min-h-12"
              onSelect={() => {
                tree.createChild(page);
              }}
            >
              <Plus aria-hidden="true" />
              {t('notes.tree.newChild')}
            </DropdownMenuItem>
            <DropdownMenuItem
              className="max-lg:min-h-12"
              onSelect={() => {
                tree.startRename(page);
              }}
            >
              <Pencil aria-hidden="true" />
              {t('notes.tree.rename')}
            </DropdownMenuItem>
            <DropdownMenuItem
              className="max-lg:min-h-12"
              onSelect={() => {
                tree.askMove(page);
              }}
            >
              <FolderInput aria-hidden="true" />
              {t('notes.tree.move')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              tone="danger"
              className="max-lg:min-h-12"
              onSelect={() => {
                tree.askTrash(page);
              }}
            >
              <Trash2 aria-hidden="true" />
              {t('notes.tree.trash')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {expanded ? (
        <ul role="group" className="ml-3 grid gap-0.5 border-l border-line pl-1.5">
          <TreeChildren page={page} level={level + 1} />
        </ul>
      ) : null}
    </li>
  );
}

interface TreeChildrenProps {
  readonly page: TreePage;
  readonly level: number;
}

/** Filhas de uma página expandida; cada nível tem sua própria consulta. */
function TreeChildren({ page, level }: TreeChildrenProps) {
  const t = useT();
  const tree = useTree();
  const children = usePageChildren(page.id);
  const pages = pinnedFirst(
    (children.data?.pages.flatMap((item) => item.items) ?? []).filter(
      (item) => item.inboxedAt === null,
    ),
  );

  if (children.isPending) {
    return (
      <CommandRow level={level} label={t('notes.tree.loading')}>
        <Skeleton className="h-4 w-3/4" />
      </CommandRow>
    );
  }

  if (children.isError) {
    return (
      <CommandRow level={level} label={t('notes.tree.error')}>
        <span className="min-w-0 flex-1 truncate text-sm text-ink-2">{t('notes.tree.error')}</span>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2"
          onClick={() => {
            void children.refetch();
          }}
        >
          {t('common.retry')}
        </Button>
      </CommandRow>
    );
  }

  if (pages.length === 0) {
    return (
      <CommandRow level={level} label={t('notes.tree.newChild')}>
        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            tree.createChild(page);
          }}
          className="flex min-h-7 w-full items-center gap-1.5 rounded-sm px-1.5 text-left text-sm text-ink-3 hover:bg-surface-3 hover:text-ink"
        >
          <Plus aria-hidden="true" className="size-3.5" />
          {t('notes.tree.newChild')}
        </button>
      </CommandRow>
    );
  }

  return (
    <>
      {pages.map((child) => (
        <TreeItem key={child.id} page={child} level={level} />
      ))}
      {children.hasNextPage ? (
        <LoadMoreRow
          level={level}
          label={t('notes.tree.loadMore')}
          busy={children.isFetchingNextPage}
          onLoad={() => {
            void children.fetchNextPage();
          }}
        />
      ) : null}
    </>
  );
}

interface CommandRowProps {
  readonly level: number;
  readonly label: string;
  readonly children: ReactNode;
}

/** Linha não navegável dentro da árvore (carregando, erro, convite a criar). */
function CommandRow({ level, label, children }: CommandRowProps) {
  return (
    <li
      role="treeitem"
      data-tree-command=""
      aria-level={level}
      aria-label={label}
      tabIndex={-1}
      className="flex min-h-7 items-center gap-1.5 rounded-sm px-1.5"
    >
      {children}
    </li>
  );
}

interface LoadMoreRowProps {
  readonly level: number;
  readonly label: string;
  readonly busy: boolean;
  readonly onLoad: () => void;
}

function LoadMoreRow({ level, label, busy, onLoad }: LoadMoreRowProps) {
  return (
    <CommandRow level={level} label={label}>
      <Button variant="ghost" size="sm" className="h-7 px-2" loading={busy} onClick={onLoad}>
        {label}
      </Button>
    </CommandRow>
  );
}
