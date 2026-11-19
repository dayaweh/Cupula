import {
  PAGE_ATTACHED_LIMIT,
  fileMetaSchema,
  pageAttachedSchema,
  type CupolaRole,
  type EditorBlock,
  type EditorDoc,
  type EditorInlineNode,
  type PageAttached,
  type PageAttachedProject,
  type PageDetail,
} from '@cupula/contracts';
import { NoteEditor, SaveStatus, fileContentUrl, type NoteFileInfo } from '@cupula/editor';
import type { NoteDatabaseApi } from '@cupula/editor';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ScreenLayer,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from '@cupula/ui';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronRight,
  Download,
  FileText,
  ListChecks,
  MoreHorizontal,
  Pin,
  PinOff,
  Smile,
  Star,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  Component,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useCreateTaskFromChecklist } from '../../api/agenda-hooks.ts';
import { apiRequest, isApiError } from '../../api/client.ts';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useCreatePage,
  useCreateNoteTemplate,
  usePage,
  useTrashPage,
  useUpdatePage,
} from '../../api/notes-hooks.ts';
import {
  createNoteDbRow,
  deleteNoteDbRow,
  exportPageMarkdown,
  listLinkTargets,
  listNoteDbFields,
  listNoteDbRows,
  listTrashPages,
  replaceNoteDbFields,
  updateNoteDbRow,
  uploadPageAttachment,
} from '../../api/notes.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { AttachedGroup, AttachedLists } from './attached-panel.tsx';
import { BacklinksPanel } from './backlinks-panel.tsx';
import { ConflictBar } from './conflict-bar.tsx';
import { CoverPicker } from './cover-picker.tsx';
import { NotesShell } from './notes-shell.tsx';
import { ReminderPicker } from './reminder-picker.tsx';
import { TagPicker } from './tag-picker.tsx';
import { useNoteAutosave, registerPendingSaveFlush } from './use-note-autosave.ts';
import { VersionPanel } from './version-panel.tsx';

/** Tamanho máximo de cada página de linhas do banco de dados (teto de `GET .../rows`). */
const NOTE_DB_ROWS_PAGE_SIZE = 100;

/*
 * Nota aberta (contrato da fase 1, seções 7.1 a 7.6 e 9.5/E3).
 *
 * A página vem de `GET /pages/:id` (metadados + documento + revisão + trilha). O editor é
 * controlado pelo autosave: cada edição válida passa por `onDocChange`, que espera 800 ms e
 * grava com revisão otimista. `409` vira a barra de três saídas; erro de rede vira o estado
 * "não consegui salvar" com o texto intacto. A lixeira abre somente para leitura.
 */

/** Tempo que o bloco do lembrete fica realçado ao abrir `/anotacoes/<id>#b-<blockId>`. */
export const REMINDER_HIGHLIGHT_MS = 2_400;

/** Painéis da nota: no desktop são abas; no celular, folhas de tela cheia (7.7). */
type MobilePanel = 'versions' | 'backlinks' | 'attached';

const PANEL_TITLE_KEY = {
  versions: 'notes.versions.title',
  backlinks: 'notes.backlinks.title',
  attached: 'notes.attached.title',
} as const satisfies Record<MobilePanel, MessageKey>;

/** Rótulo do papel na cúpula, na nota de projeto (7.5). */
const CUPOLA_ROLE_KEY = {
  owner: 'projetos.nota.roles.owner',
  editor: 'projetos.nota.roles.editor',
  viewer: 'projetos.nota.roles.viewer',
} as const satisfies Record<CupolaRole, MessageKey>;

/** Localiza o bloco pelo `blockId` (UniqueID usa `data-blockid`; o banco repete em `-id`). */
function findReminderBlock(blockId: string): HTMLElement | null {
  for (const candidate of document.querySelectorAll<HTMLElement>(
    '[data-blockid], [data-block-id]',
  )) {
    if (
      candidate.getAttribute('data-blockid') === blockId ||
      candidate.getAttribute('data-block-id') === blockId
    ) {
      return candidate;
    }
  }
  return null;
}

/** Retângulo do realce, em coordenadas de viewport (o realce é `fixed`). */
interface ReminderHighlight {
  readonly blockId: string;
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

function sameHighlight(current: ReminderHighlight | null, next: ReminderHighlight): boolean {
  return (
    current !== null &&
    current.blockId === next.blockId &&
    current.top === next.top &&
    current.left === next.left &&
    current.width === next.width &&
    current.height === next.height
  );
}

interface EditorBoundaryProps {
  readonly children: ReactNode;
  /** Recebe o erro fatal do editor; a nota congela o autosave e mostra o estado de erro. */
  readonly onError: (error: unknown) => void;
  readonly fallback: ReactNode;
}

interface EditorBoundaryState {
  readonly failed: boolean;
}

/**
 * Rede de proteção do editor (QA-1-01). O `NoteEditor` já avisa a falha de carga por
 * `onError`; este limite cobre o que escapar dele (erro de renderização do próprio editor).
 * A nota mostra o estado de erro e o detalhe técnico fica no console, nunca na tela.
 */
class EditorBoundary extends Component<EditorBoundaryProps, EditorBoundaryState> {
  override state: EditorBoundaryState = { failed: false };

  static getDerivedStateFromError(): EditorBoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: Error): void {
    // Detalhe técnico só aqui: a tela mostra a mensagem para a pessoa (QA-1-13).
    console.error('[cupula/web] falha ao montar o editor da nota:', error);
    this.props.onError(error);
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const PAGE_ICONS = [
  '📝',
  '💡',
  '📚',
  '✅',
  '🌟',
  '🏡',
  '❤️',
  '🎯',
  '📌',
  '🌱',
  '☕',
  '🎵',
  '🧭',
  '🗂️',
  '🔖',
  '🧠',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `fileId`s de imagem e arquivo referenciados pelo documento. */
function collectFileIds(doc: EditorDoc): string[] {
  const ids = new Set<string>();
  const visit = (node: unknown): void => {
    if (!isRecord(node)) return;
    const attrs = node['attrs'];
    if (isRecord(attrs) && typeof attrs['fileId'] === 'string') ids.add(attrs['fileId']);
    const content = node['content'];
    if (Array.isArray(content)) {
      for (const child of content) visit(child);
    }
  };
  visit(doc);
  return [...ids].slice(0, 200);
}

/** Metadados dos anexos do documento, para os cartões de arquivo do editor. */
function useResolvedFiles(doc: EditorDoc): Record<string, NoteFileInfo> {
  const ids = useMemo(() => collectFileIds(doc), [doc]);
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['file-meta', id] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiRequest({
          path: `/files/${encodeURIComponent(id)}/meta`,
          schema: fileMetaSchema,
          signal,
        }),
      staleTime: 5 * 60_000,
    })),
  });

  const files: Record<string, NoteFileInfo> = {};
  ids.forEach((id, index) => {
    const data = results[index]?.data;
    if (data !== undefined) {
      files[id] = { name: data.originalName, mime: data.mime, size: data.size };
    }
  });
  return files;
}

/* ------------------------------------------------------------------------------------------------
 * Itens desta nota (fase 2, 2.13 e 9.5/E5)
 *
 * A nota mostra o que está preso a ela por `page_id` — tarefas, eventos e lembretes — em uma
 * rota só (`GET /pages/:id/attached`, teto de 50 de cada) e oferece "virar tarefa" para os
 * itens de checklist do documento. O item continua na nota: a tarefa nasce com o texto
 * copiado e o `page_id` preenchido (`POST /tasks/from-checklist`, 4.4).
 *
 * O `blockId` do item é o do primeiro bloco dentro dele (o parágrafo que carrega o texto);
 * quando o documento vier sem ele, vale o `blockId` da lista. O serviço confere que o bloco
 * existe no documento salvo, então a lista só oferece itens que já foram gravados.
 * ---------------------------------------------------------------------------------------------- */

/** Um item de checklist do documento, com o bloco que o ancora. */
export interface ChecklistItem {
  readonly blockId: string;
  readonly text: string;
}

/** Texto visível de nós inline (`texto`, quebra de linha e wiki-link). */
function inlineText(nodes: readonly EditorInlineNode[] | undefined): string {
  if (nodes === undefined) return '';
  return nodes
    .map((node) => {
      if (node.type === 'text') return node.text;
      if (node.type === 'wikilink') return node.attrs.target;
      return ' ';
    })
    .join('');
}

/** Texto de um bloco: o parágrafo é o caso comum; listas e células somam os filhos. */
function blockText(block: EditorBlock): string {
  switch (block.type) {
    case 'paragraph':
    case 'heading':
    case 'detailsSummary':
      return inlineText(block.content);
    case 'taskItem':
    case 'listItem':
    case 'blockquote':
    case 'callout':
    case 'detailsContent':
    case 'column':
      return block.content.map(blockText).join(' ');
    case 'bulletList':
    case 'orderedList':
      return block.content.map(blockText).join(' ');
    case 'details':
      return block.content.map(blockText).join(' ');
    case 'columns':
      return block.content.map(blockText).join(' ');
    case 'table':
      return block.content.map(blockText).join(' ');
    case 'tableRow':
      return block.content.map(blockText).join(' ');
    case 'tableCell':
    case 'tableHeader':
      return block.content.map(blockText).join(' ');
    default:
      return '';
  }
}

/** Primeiro `blockId` dentro do bloco (o parágrafo do item vem antes de tudo). */
function firstBlockId(block: EditorBlock): string | null {
  if ('attrs' in block) {
    const attrs: unknown = block.attrs;
    if (isRecord(attrs) && typeof attrs['blockId'] === 'string') return attrs['blockId'];
  }
  for (const child of blockChildren(block)) {
    const found = firstBlockId(child);
    if (found !== null) return found;
  }
  return null;
}

/** Filhos blocados de um nó, para a busca de checklists aninhados. */
function blockChildren(block: EditorBlock): readonly EditorBlock[] {
  switch (block.type) {
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
    case 'listItem':
    case 'taskItem':
    case 'blockquote':
    case 'callout':
    case 'detailsContent':
    case 'column':
      return block.content;
    case 'details':
      return block.content;
    case 'columns':
      return block.content;
    case 'table':
      return block.content;
    case 'tableRow':
    case 'tableCell':
    case 'tableHeader':
      return block.content;
    default:
      return [];
  }
}

/** Itens de checklist do documento, na ordem em que aparecem (teto do painel). */
export function collectChecklistItems(doc: EditorDoc): ChecklistItem[] {
  const items: ChecklistItem[] = [];

  const visit = (block: EditorBlock): void => {
    if (block.type === 'taskList') {
      for (const item of block.content) {
        const text = blockText(item).replace(/\s+/gu, ' ').trim();
        if (text.length === 0) continue;
        const blockId = firstBlockId(item) ?? block.attrs.blockId;
        items.push({ blockId, text });
      }
      return;
    }
    for (const child of blockChildren(block)) visit(child);
  };

  for (const block of doc.content) visit(block);
  return items.slice(0, PAGE_ATTACHED_LIMIT);
}

/** `['page-attached', pageId]`: o painel da nota e a invalidação depois de criar a tarefa. */
function attachedKey(pageId: string) {
  return ['page-attached', pageId] as const;
}

function useAttachedItems(pageId: string, enabled = true) {
  return useQuery({
    queryKey: attachedKey(pageId),
    enabled,
    queryFn: ({ signal }): Promise<PageAttached> =>
      apiRequest({
        path: `/pages/${encodeURIComponent(pageId)}/attached`,
        schema: pageAttachedSchema,
        signal,
      }),
  });
}

/**
 * Painel "Itens desta nota": o que está preso à nota e os itens de checklist que podem
 * virar tarefa. Fica na aba própria no desktop e na folha cheia no celular (7.7).
 */
function AttachedPanel({
  page,
  doc,
  canWrite,
}: {
  page: PageDetail;
  doc: EditorDoc;
  canWrite: boolean;
}) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const client = useQueryClient();
  const attached = useAttachedItems(page.id);
  const createTask = useCreateTaskFromChecklist();
  const checklist = useMemo(() => collectChecklistItems(doc), [doc]);
  const [converted, setConverted] = useState<readonly string[]>([]);

  const turnIntoTask = (item: ChecklistItem) => {
    createTask.mutate(
      { pageId: page.id, blockId: item.blockId, text: item.text },
      {
        onSuccess: () => {
          setConverted((current) => [...current, `${item.blockId}:${item.text}`]);
          toast({ tone: 'success', title: t('notes.attached.created') });
          void client.invalidateQueries({ queryKey: attachedKey(page.id) });
        },
        onError: (error) => {
          notifyError(error, t('notes.attached.createFailed'));
        },
      },
    );
  };

  const linked: PageAttached = attached.data ?? {
    tasks: [],
    events: [],
    reminders: [],
    habits: [],
    goals: [],
    financeAccounts: [],
    financeTransactions: [],
    financeRecurrences: [],
    project: null,
  };
  const attachedCount =
    linked.tasks.length +
    linked.events.length +
    linked.reminders.length +
    linked.habits.length +
    linked.goals.length +
    linked.financeAccounts.length +
    linked.financeTransactions.length +
    linked.financeRecurrences.length;
  const empty = attached.isSuccess && attachedCount === 0 && checklist.length === 0;
  /** Tarefas já presas à nota: o item com o mesmo texto não oferece "virar tarefa" de novo. */
  const taskTitles = new Set(linked.tasks.map((task) => task.title.trim()));

  return (
    <section aria-label={t('notes.attached.title')} className="grid gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-medium text-ink">{t('notes.attached.title')}</h2>
        {attached.isSuccess ? (
          <span className="text-sm text-ink-3">
            {t('notes.attached.attachedCount', { count: attachedCount })}
          </span>
        ) : null}
      </div>

      {attached.isPending ? (
        <LoadingRows label={t('notes.attached.loading')} rows={2} />
      ) : attached.isError ? (
        <LoadError
          size="sm"
          title={t('notes.attached.errorTitle')}
          error={attached.error}
          onRetry={() => {
            void attached.refetch();
          }}
        />
      ) : empty ? (
        <EmptyState
          size="sm"
          title={t('notes.attached.emptyTitle')}
          description={t('notes.attached.emptyDescription')}
        />
      ) : null}

      <AttachedLists attached={linked} />

      <AttachedGroup title={t('notes.attached.checklist')}>
        {checklist.length === 0 ? (
          <p className="text-sm text-ink-3">{t('notes.attached.checklistEmpty')}</p>
        ) : (
          <ul className="grid gap-1.5">
            {checklist.map((item) => {
              const key = `${item.blockId}:${item.text}`;
              const already = converted.includes(key) || taskTitles.has(item.text);
              return (
                <li
                  key={key}
                  className="flex min-w-0 flex-wrap items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-2"
                >
                  <ListChecks aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate text-md text-ink">{item.text}</span>
                  {already ? (
                    <Badge tone="success" size="sm">
                      {t('notes.attached.alreadyTask')}
                    </Badge>
                  ) : canWrite ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="max-lg:min-h-11"
                      loading={createTask.isPending}
                      aria-label={t('notes.attached.toTaskLabel', { text: item.text })}
                      onClick={() => {
                        turnIntoTask(item);
                      }}
                    >
                      {t('notes.attached.toTask')}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </AttachedGroup>
    </section>
  );
}

/** Título visível, com o `h1` só para leitores de tela (o `aria-labelledby` do editor). */
function PageTitle({
  page,
  titleId,
  readOnly = false,
}: {
  page: PageDetail;
  titleId: string;
  readOnly?: boolean | undefined;
}) {
  const t = useT();
  const notifyError = useErrorToast();
  const update = useUpdatePage();
  const [title, setTitle] = useState(page.title);

  useDocumentTitle(title.trim() || t('notes.tree.untitled'));

  const commit = () => {
    if (readOnly) return;
    const next = title.trim();
    if (next === page.title) return;
    update.mutate(
      { id: page.id, input: { title: next } },
      {
        onError: (error) => {
          notifyError(error, t('notes.page.titleFailed'));
        },
      },
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setTitle(page.title);
      event.currentTarget.blur();
    }
  };

  return (
    <>
      <h1 id={titleId} className="sr-only">
        <bdi>{title.trim() || t('notes.tree.untitled')}</bdi>
      </h1>
      <input
        value={title}
        dir="auto"
        aria-label={t('notes.page.titleLabel')}
        placeholder={t('notes.tree.untitled')}
        maxLength={300}
        readOnly={readOnly}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={onKeyDown}
        className="w-full min-w-0 rounded-sm border-0 bg-transparent p-0 font-display text-3xl font-normal tracking-snug text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-focus max-lg:min-h-12 sm:text-4xl"
      />
    </>
  );
}

function IconPicker({ page }: { page: PageDetail }) {
  const t = useT();
  const notifyError = useErrorToast();
  const update = useUpdatePage();
  const [open, setOpen] = useState(false);

  const choose = (icon: string | null) => {
    update.mutate(
      { id: page.id, input: { icon } },
      {
        onSuccess: () => {
          setOpen(false);
        },
        onError: (error) => {
          notifyError(error, t('notes.page.metaFailed'));
        },
      },
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <IconButton
          label={t('notes.page.iconLabel')}
          size="lg"
          className="size-12 rounded-lg border border-line bg-surface text-2xl"
        >
          {page.icon ? <bdi>{page.icon}</bdi> : <Smile aria-hidden="true" />}
        </IconButton>
      </PopoverTrigger>
      <PopoverContent
        size="md"
        align="start"
        className="max-w-[calc(100vw-1.5rem)] max-lg:[&_button]:min-h-12 max-lg:[&_button]:min-w-12"
      >
        <div className="grid gap-2">
          <div className="grid grid-cols-4 gap-1 sm:grid-cols-8">
            {PAGE_ICONS.map((icon) => (
              <button
                key={icon}
                type="button"
                aria-label={t('notes.page.iconUse', { icon })}
                onClick={() => {
                  choose(icon);
                }}
                className="grid size-8 place-items-center rounded-sm text-lg hover:bg-surface-3"
              >
                {icon}
              </button>
            ))}
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              choose(null);
            }}
          >
            {t('notes.page.iconNone')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Breadcrumbs({ page }: { page: PageDetail }) {
  const t = useT();
  return (
    <nav
      aria-label={t('notes.page.breadcrumb')}
      className="flex min-w-0 flex-wrap items-center gap-1 text-sm text-ink-3 max-lg:[&_a]:inline-flex max-lg:[&_a]:min-h-12 max-lg:[&_a]:items-center"
    >
      <Link to="/anotacoes" className="rounded-sm hover:text-ink">
        {t('notes.page.back')}
      </Link>
      {page.ancestors.map((ancestor) => (
        <span key={ancestor.id} className="flex min-w-0 items-center gap-1">
          <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
          <Link
            to={`/anotacoes/${ancestor.id}`}
            className="max-w-40 truncate rounded-sm hover:text-ink"
          >
            {ancestor.icon ? <bdi>{ancestor.icon}</bdi> : null}{' '}
            <bdi>{ancestor.title.trim() || t('notes.tree.untitled')}</bdi>
          </Link>
        </span>
      ))}
      <span className="flex min-w-0 items-center gap-1">
        <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
        <span aria-current="page" className="max-w-52 truncate text-ink-2">
          <bdi>{page.title.trim() || t('notes.tree.untitled')}</bdi>
        </span>
      </span>
    </nav>
  );
}

function TrashBanner() {
  const t = useT();
  return (
    <div
      role="status"
      className="grid gap-0.5 rounded-lg border border-warning-mid bg-warning-soft p-3 text-sm text-ink-2"
    >
      <p className="font-semibold text-warning-ink">{t('notes.page.trashedTitle')}</p>
      <p>{t('notes.page.trashedDescription')}</p>
    </div>
  );
}

/**
 * Selo da nota de projeto (fase 6, 7.5): identifica a cúpula, o papel de quem lê e o atalho
 * para o projeto. O aviso lembra que a nota acompanha o projeto — desvincular não apaga o
 * conteúdo, só devolve a página ao dono dos dados (2.2).
 */
function CupolaNoteBanner({
  page,
  project,
  readOnly,
}: {
  page: PageDetail;
  project: PageAttachedProject | null;
  readOnly: boolean;
}) {
  const t = useT();
  const role = page.myRole;
  if (role === null) return null;

  return (
    <section
      aria-label={t('projetos.nota.label')}
      className="grid gap-2 rounded-lg border border-line bg-surface-2 p-3 text-sm text-ink-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="area" size="sm">
          {project
            ? t('projetos.nota.badge', { name: project.name })
            : t('projetos.nota.badgeNoProject')}
        </Badge>
        <Badge tone="neutral" size="sm">
          {t('projetos.nota.role', { role: t(CUPOLA_ROLE_KEY[role]) })}
        </Badge>
      </div>
      {project ? (
        <p>
          <Link
            to={`/projetos/${project.id}`}
            className="inline-flex min-h-9 items-center rounded-sm font-medium text-ink underline-offset-2 hover:underline"
          >
            {t('projetos.nota.openProject')}
          </Link>
        </p>
      ) : null}
      <p>{t('projetos.nota.followsProject')}</p>
      {readOnly ? (
        <p className="text-ink-3">{t('projetos.nota.viewerHint')}</p>
      ) : (
        <p className="text-ink-3">{t('projetos.nota.flat')}</p>
      )}
    </section>
  );
}

/** A nota em si: cabeçalho editável, autosave, conflito e editor. */
function NotePage({ page }: { page: PageDetail }) {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const update = useUpdatePage();
  const create = useCreatePage();
  const createTemplate = useCreateNoteTemplate();
  const trash = useTrashPage();
  const [trashOpen, setTrashOpen] = useState(false);
  /**
   * Nota de cúpula (fase 6, 4.5 e 7.5): o papel vem no detalhe. `viewer` lê; `editor` e
   * `owner` escrevem; só o `owner` manda para a lixeira. Página pessoal (`cupolaId` nulo)
   * continua exatamente como na fase 1.
   */
  const cupolaNote = page.cupolaId !== null;
  const canWrite = page.myRole === 'owner' || page.myRole === 'editor';
  const isOwner = page.myRole === 'owner';
  const readOnly = cupolaNote && !canWrite;
  const autosave = useNoteAutosave({
    pageId: page.id,
    doc: page.doc,
    revision: page.revision,
    readOnly,
  });
  const files = useResolvedFiles(autosave.doc);
  /**
   * O projeto ligado vem do painel de itens (`GET /pages/:id/attached`, 4.5): é o que dá nome
   * ao selo e o destino do atalho. A consulta é a mesma do painel, então não há leitura extra.
   */
  const attached = useAttachedItems(page.id, cupolaNote);
  const project = attached.data?.project ?? null;
  const flushBeforeDatabase = autosave.flushForRestore;
  /**
   * Campos e linhas do bloco "Banco de dados" (contrato 2.3/5.3). As funções são ligadas à
   * página aqui; o editor só conhece `blockId`.
   *
   * O serviço exige que o `blockId` exista no documento **já salvo** da página (4.5): um bloco
   * recém-inserido ainda não chegou ao servidor quando o node view pede as linhas. Por isso toda
   * chamada adianta o autosave primeiro (`flushForRestore`); sem edição pendente ele responde na
   * hora, sem PATCH extra.
   */
  const databaseApi = useMemo<NoteDatabaseApi>(() => {
    const ensureSaved = async (): Promise<void> => {
      const revision = await flushBeforeDatabase();
      if (revision === null) throw new Error('A nota não foi salva antes do banco de dados.');
    };

    return {
      listFields: async (blockId) => {
        await ensureSaved();
        return listNoteDbFields(page.id, blockId);
      },
      saveFields: async (blockId, input) => {
        await ensureSaved();
        return replaceNoteDbFields(page.id, blockId, input);
      },
      listRows: async (blockId, cursor) => {
        await ensureSaved();
        return listNoteDbRows(page.id, blockId, {
          limit: NOTE_DB_ROWS_PAGE_SIZE,
          ...(cursor === undefined ? {} : { cursor }),
        });
      },
      createRow: async (blockId, input) => {
        await ensureSaved();
        return createNoteDbRow(page.id, blockId, input);
      },
      updateRow: async (blockId, rowId, input) => {
        await ensureSaved();
        return updateNoteDbRow(page.id, blockId, rowId, input);
      },
      deleteRow: async (blockId, rowId) => {
        await ensureSaved();
        return deleteNoteDbRow(page.id, blockId, rowId);
      },
      // O campo `file` do banco usa o mesmo upload dos anexos da nota, com `pageId` (QA-1-15).
      uploadFile: (file) => uploadPageAttachment(page.id, file),
    };
  }, [flushBeforeDatabase, page.id]);
  const [reminderHighlight, setReminderHighlight] = useState<ReminderHighlight | null>(null);
  /** Revisão em que o editor falhou; se o servidor trouxer outra, a nota tenta abrir de novo. */
  const [editorFailedRevision, setEditorFailedRevision] = useState<number | null>(null);
  const editorFailed = editorFailedRevision === autosave.revision;
  const freezeAutosave = autosave.freeze;
  const flushBeforeTrash = autosave.flushBeforeTrash;
  // A árvore (na casca) pode mandar esta nota para a lixeira; o DELETE espera este flush.
  useEffect(() => registerPendingSaveFlush(page.id, flushBeforeTrash), [page.id, flushBeforeTrash]);

  const onEditorError = useCallback(() => {
    // Nada de PATCH depois disso: o debounce pendente é descartado e o flush de saída não grava.
    freezeAutosave();
    setEditorFailedRevision(autosave.revision);
  }, [autosave.revision, freezeAutosave]);

  // Lembrete de bloco (REV-1-08): `/anotacoes/<id>#b-<blockId>` rola e realça o bloco.
  useEffect(() => {
    const match = /^#b-(.+)$/.exec(location.hash);
    if (!match) return;
    let blockId = match[1] ?? '';
    try {
      blockId = decodeURIComponent(blockId);
    } catch {
      return;
    }
    if (blockId === '') return;

    let cancelled = false;
    let scrolled = false;
    let ticker: number | null = null;
    let timer: number | null = null;

    const measure = (): boolean => {
      if (cancelled) return false;
      const target = findReminderBlock(blockId);
      if (target === null) return false;

      if (!scrolled) {
        scrolled = true;
        const reduced =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (typeof target.scrollIntoView === 'function') {
          try {
            target.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
          } catch {
            // jsdom/navegador antigo pode não implementar `scrollIntoView`; o realce vale.
          }
        }
      }

      const rect = target.getBoundingClientRect();
      const next: ReminderHighlight = {
        blockId,
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      };
      // Realce em elemento próprio (fora do ProseMirror): não mexe no DOM do editor.
      setReminderHighlight((current) => (sameHighlight(current, next) ? current : next));
      return true;
    };

    measure();
    ticker = window.setInterval(() => {
      measure();
    }, 100);
    timer = window.setTimeout(() => {
      timer = null;
      if (ticker !== null) {
        window.clearInterval(ticker);
        ticker = null;
      }
      setReminderHighlight(null);
    }, REMINDER_HIGHLIGHT_MS);

    return () => {
      cancelled = true;
      if (ticker !== null) window.clearInterval(ticker);
      if (timer !== null) window.clearTimeout(timer);
      setReminderHighlight(null);
    };
  }, [location.hash, page.id]);
  const titleId = useId();
  const statusId = useId();
  const [mobilePanel, setMobilePanel] = useState<MobilePanel | null>(null);
  const versionsButton = useRef<HTMLButtonElement>(null);
  const backlinksButton = useRef<HTMLButtonElement>(null);
  const attachedButton = useRef<HTMLButtonElement>(null);
  const lastPanel = useRef<MobilePanel>('versions');
  const panelWasOpen = useRef(false);

  // Fecha a folha de versões/backlinks/itens e devolve o foco ao botão que a abriu.
  useEffect(() => {
    if (mobilePanel !== null) {
      lastPanel.current = mobilePanel;
      panelWasOpen.current = true;
      return;
    }
    if (!panelWasOpen.current) return;
    panelWasOpen.current = false;
    const buttons = {
      versions: versionsButton,
      backlinks: backlinksButton,
      attached: attachedButton,
    } as const;
    buttons[lastPanel.current].current?.focus();
  }, [mobilePanel]);

  const resolveFile = useCallback(
    (fileId: string): NoteFileInfo | null => {
      return files[fileId] ?? null;
    },
    [files],
  );

  // Autocomplete do `[[ ]]`: a função é estável e o editor a lê na hora da digitação.
  // Na nota de cúpula, o `cupolaId` limita as sugestões à mesma cúpula (4.5).
  const searchLinkTargets = useCallback(
    async (term: string, signal?: AbortSignal) => {
      const result = await listLinkTargets(term, signal, page.cupolaId);
      return result.items;
    },
    [page.cupolaId],
  );

  const toggleMetadata = (input: { isFavorite?: boolean; isPinned?: boolean }) => {
    update.mutate(
      { id: page.id, input },
      {
        onError: (error) => {
          notifyError(error, t('notes.page.metaFailed'));
        },
      },
    );
  };

  const resolveConflict = (action: Promise<boolean>, success: string) => {
    void action.then((ok) => {
      if (ok) toast({ tone: 'success', title: success });
      else toast({ tone: 'danger', title: t('notes.conflict.failed') });
    });
  };

  /**
   * Dono da cúpula manda a nota para a lixeira (2.2): o autosave vai primeiro, porque o
   * `DELETE` fecha a página; depois o projeto continua, mostrando "nota na lixeira".
   */
  const confirmTrash = () => {
    void (async () => {
      const flushed = await autosave.flushBeforeTrash();
      if (!flushed) {
        toast({ tone: 'danger', title: t('notes.conflict.failed') });
        return;
      }
      trash.mutate(page.id, {
        onSuccess: () => {
          setTrashOpen(false);
          toast({ tone: 'success', title: t('projetos.nota.trashDone') });
          void navigate(project === null ? '/anotacoes' : `/projetos/${project.id}`);
        },
        onError: (error) => {
          notifyError(error, t('projetos.nota.trashFailed'));
        },
      });
    })();
  };

  const saveAsTemplate = () => {
    const name = page.title.trim() || t('notes.tree.untitled');
    createTemplate.mutate(
      {
        name,
        description: t('notes.templates.fromNoteDescription', { title: name }),
        ...(page.icon !== null ? { icon: page.icon } : {}),
        doc: autosave.doc,
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('notes.templates.savedFromNote') });
        },
        onError: (error) => {
          notifyError(error, t('notes.templates.saveAsTemplateFailed'));
        },
      },
    );
  };

  /**
   * “Exportar em Markdown” (QA-1-11): usa a rota que já existe (`GET /pages/:id/export.md`) e
   * entrega o arquivo pelo mesmo caminho de download do navegador, sem montar URL na mão.
   */
  const exportMarkdown = () => {
    void (async () => {
      try {
        const exported = await exportPageMarkdown(page.id);
        const url = URL.createObjectURL(
          new Blob([exported.markdown], { type: 'text/markdown;charset=utf-8' }),
        );
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = exported.fileName;
        anchor.rel = 'noopener';
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => {
          URL.revokeObjectURL(url);
        }, 0);
        toast({ tone: 'success', title: t('notes.page.exportDone') });
      } catch (error) {
        notifyError(error, t('notes.page.exportFailed'));
      }
    })();
  };

  return (
    <NotesShell showTree={!cupolaNote}>
      <article className="grid min-w-0 gap-5">
        <Breadcrumbs page={page} />

        {cupolaNote ? <CupolaNoteBanner page={page} project={project} readOnly={readOnly} /> : null}

        {page.coverFileId ? (
          <div className="overflow-hidden rounded-xl border border-line bg-surface-2">
            <img
              src={fileContentUrl(page.coverFileId)}
              alt={t('notes.cover.previewAlt')}
              loading="lazy"
              decoding="async"
              className="h-44 w-full object-cover sm:h-56"
            />
          </div>
        ) : page.coverColor ? (
          <div
            role="img"
            aria-label={t('notes.cover.previewAlt')}
            className="h-24 rounded-xl border border-line"
            style={{ backgroundColor: page.coverColor }}
          />
        ) : null}

        <header className="grid gap-3 max-lg:[&_button]:min-h-12 max-lg:[&_button]:min-w-12">
          <div className="flex items-start gap-3">
            {readOnly ? (
              <span
                aria-hidden="true"
                className="grid size-12 shrink-0 place-items-center rounded-lg border border-line bg-surface text-2xl"
              >
                {page.icon ? <bdi>{page.icon}</bdi> : <FileText className="size-5 text-ink-3" />}
              </span>
            ) : (
              <IconPicker page={page} />
            )}
            <div className="grid min-w-0 flex-1 gap-2">
              <PageTitle key={page.title} page={page} titleId={titleId} readOnly={readOnly} />
              <div className="flex flex-wrap items-center gap-1.5">
                {cupolaNote ? null : (
                  <>
                    <IconButton
                      label={
                        page.isFavorite ? t('notes.page.unfavorite') : t('notes.page.favorite')
                      }
                      aria-pressed={page.isFavorite}
                      size="sm"
                      disabled={update.isPending}
                      onClick={() => {
                        toggleMetadata({ isFavorite: !page.isFavorite });
                      }}
                    >
                      <Star
                        aria-hidden="true"
                        className={page.isFavorite ? 'fill-area-mid text-area-deep' : undefined}
                      />
                    </IconButton>
                    <IconButton
                      label={page.isPinned ? t('notes.page.unpin') : t('notes.page.pin')}
                      aria-pressed={page.isPinned}
                      size="sm"
                      disabled={update.isPending}
                      onClick={() => {
                        toggleMetadata({ isPinned: !page.isPinned });
                      }}
                    >
                      {page.isPinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
                    </IconButton>
                  </>
                )}
                {readOnly ? null : <CoverPicker page={page} />}
                {readOnly ? null : <TagPicker pageId={page.id} />}
                <ReminderPicker pageId={page.id} pageTitle={page.title} doc={autosave.doc} />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <IconButton label={t('notes.page.menu')} size="sm">
                      <MoreHorizontal aria-hidden="true" />
                    </IconButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" size="sm">
                    <DropdownMenuItem className="max-lg:min-h-12" onSelect={exportMarkdown}>
                      <Download aria-hidden="true" />
                      {t('notes.page.exportMarkdown')}
                    </DropdownMenuItem>
                    {readOnly ? null : (
                      <DropdownMenuItem
                        className="max-lg:min-h-12"
                        onSelect={() => {
                          saveAsTemplate();
                        }}
                      >
                        {t('notes.page.saveAsTemplate')}
                      </DropdownMenuItem>
                    )}
                    {cupolaNote && isOwner ? (
                      <DropdownMenuItem
                        className="max-lg:min-h-12"
                        onSelect={() => {
                          setTrashOpen(true);
                        }}
                      >
                        <Trash2 aria-hidden="true" />
                        {t('projetos.nota.trash')}
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </div>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2 max-lg:[&_button]:min-h-12">
          {readOnly ? null : autosave.conflict ? (
            // A barra de conflito já anuncia o 409; um segundo aria-live com o mesmo teor duplicaria.
            <p id={statusId} className="sr-only">
              {t('editor.save.conflict')}
            </p>
          ) : (
            <SaveStatus
              id={statusId}
              state={autosave.state}
              onRetry={() => {
                autosave.retry();
              }}
            />
          )}
        </div>

        {autosave.conflict ? (
          <ConflictBar
            currentRevision={autosave.conflict.currentRevision}
            updatedAt={autosave.conflict.updatedAt}
            busy={autosave.conflictBusy}
            onKeepMine={() => {
              resolveConflict(autosave.keepMine(), t('editor.save.saved'));
            }}
            onUseServer={() => {
              resolveConflict(autosave.useServer(), t('notes.conflict.serverDone'));
            }}
            onSaveCopy={() => {
              resolveConflict(autosave.saveConflictCopy(), t('notes.conflict.copyDone'));
            }}
          />
        ) : null}

        <div className="relative mx-auto w-full max-w-[68ch] min-w-0">
          {editorFailed ? (
            <ErrorState
              size="md"
              title={t('notes.page.editorErrorTitle')}
              description={t('notes.page.editorErrorDescription')}
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setMobilePanel('versions');
                  }}
                >
                  {t('notes.page.editorErrorOpenVersions')}
                </Button>
              }
            />
          ) : (
            <EditorBoundary key={autosave.revision} onError={onEditorError} fallback={null}>
              <NoteEditor
                doc={autosave.doc}
                revision={autosave.revision}
                readOnly={readOnly}
                labelledBy={titleId}
                describedBy={readOnly ? undefined : statusId}
                onError={onEditorError}
                onSave={(nextDoc) => {
                  autosave.onDocChange(nextDoc);
                }}
                onUpload={() => undefined}
                resolveFile={resolveFile}
                searchLinkTargets={searchLinkTargets}
                databaseApi={databaseApi}
                onOpenPage={(pageId) => {
                  void navigate(`/anotacoes/${pageId}`);
                }}
                onCreateFromWikilink={
                  cupolaNote
                    ? undefined
                    : (title) => {
                        create.mutate(
                          { title },
                          {
                            onSuccess: (created) => {
                              void navigate(`/anotacoes/${created.id}`);
                            },
                            onError: (error) => {
                              notifyError(error, t('notes.page.metaFailed'));
                            },
                          },
                        );
                      }
                }
              />
            </EditorBoundary>
          )}
          {reminderHighlight
            ? createPortal(
                <div
                  aria-hidden="true"
                  data-reminder-highlight="true"
                  data-reminder-block={reminderHighlight.blockId}
                  className="pointer-events-none fixed z-10 rounded-sm bg-area-soft opacity-50 ring-2 ring-area-mid motion-safe:transition-opacity motion-safe:duration-(--dur-2)"
                  style={{
                    top: reminderHighlight.top,
                    left: reminderHighlight.left,
                    width: reminderHighlight.width,
                    height: reminderHighlight.height,
                  }}
                />,
                document.body,
              )
            : null}
        </div>

        <section aria-label={t('notes.panels.label')} className="flex flex-wrap gap-2 lg:hidden">
          <Button
            ref={versionsButton}
            variant="secondary"
            size="sm"
            className="max-lg:min-h-12"
            onClick={() => {
              setMobilePanel('versions');
            }}
          >
            {t('notes.panels.versionsTab')}
          </Button>
          <Button
            ref={backlinksButton}
            variant="secondary"
            size="sm"
            className="max-lg:min-h-12"
            onClick={() => {
              setMobilePanel('backlinks');
            }}
          >
            {t('notes.panels.backlinksTab')}
          </Button>
          <Button
            ref={attachedButton}
            variant="secondary"
            size="sm"
            className="max-lg:min-h-12"
            onClick={() => {
              setMobilePanel('attached');
            }}
          >
            {t('notes.attached.tab')}
          </Button>
        </section>

        <section
          aria-label={t('notes.panels.label')}
          className="mx-auto hidden w-full max-w-[68ch] min-w-0 lg:block"
        >
          <Tabs defaultValue="versions">
            <TabsList aria-label={t('notes.panels.label')}>
              <TabsTrigger value="versions">{t('notes.panels.versionsTab')}</TabsTrigger>
              <TabsTrigger value="backlinks">{t('notes.panels.backlinksTab')}</TabsTrigger>
              <TabsTrigger value="attached">{t('notes.attached.tab')}</TabsTrigger>
            </TabsList>
            <TabsContent value="versions">
              <VersionPanel
                pageId={page.id}
                readOnly={readOnly}
                onBeforeRestore={() => autosave.flushForRestore()}
                onRestored={(restored) => {
                  autosave.adoptRestored(restored);
                }}
              />
            </TabsContent>
            <TabsContent value="backlinks">
              <BacklinksPanel pageId={page.id} pageTitle={page.title} />
            </TabsContent>
            <TabsContent value="attached">
              <AttachedPanel page={page} doc={autosave.doc} canWrite={canWrite || !cupolaNote} />
            </TabsContent>
          </Tabs>
        </section>

        <ScreenLayer
          open={mobilePanel !== null}
          title={mobilePanel === null ? '' : t(PANEL_TITLE_KEY[mobilePanel])}
        >
          <div className="flex min-h-dvh flex-col gap-4 bg-paper p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-medium text-ink">
                {mobilePanel === null ? '' : t(PANEL_TITLE_KEY[mobilePanel])}
              </h2>
              <IconButton
                label={t('common.close')}
                size="lg"
                onClick={() => {
                  setMobilePanel(null);
                }}
              >
                <X aria-hidden="true" />
              </IconButton>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {mobilePanel === 'versions' ? (
                <VersionPanel
                  pageId={page.id}
                  readOnly={readOnly}
                  onBeforeRestore={() => autosave.flushForRestore()}
                  onRestored={(restored) => {
                    autosave.adoptRestored(restored);
                  }}
                />
              ) : mobilePanel === 'backlinks' ? (
                <BacklinksPanel pageId={page.id} pageTitle={page.title} />
              ) : mobilePanel === 'attached' ? (
                <AttachedPanel page={page} doc={autosave.doc} canWrite={canWrite || !cupolaNote} />
              ) : null}
            </div>
          </div>
        </ScreenLayer>

        <AlertDialog open={trashOpen} onOpenChange={setTrashOpen}>
          <AlertDialogContent className="max-lg:[&_button]:min-h-12">
            <AlertDialogTitle>{t('projetos.nota.trashTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('projetos.nota.trashDescription', {
                title: page.title || t('notes.tree.untitled'),
              })}
            </AlertDialogDescription>
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <AlertDialogCancel asChild>
                <Button variant="secondary">{t('common.cancel')}</Button>
              </AlertDialogCancel>
              <AlertDialogAction asChild>
                <Button loading={trash.isPending} onClick={confirmTrash}>
                  {t('projetos.nota.trashConfirm')}
                </Button>
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </article>
    </NotesShell>
  );
}

/**
 * Nota na lixeira: caminho suportado da leitura (REV-1-12). O detalhe responde `404`, então a
 * lista da lixeira identifica a página e a tela mostra só metadados e o aviso, sem editor.
 * `NotePage` não tem mais ramos de "nota na lixeira": eles eram inalcançáveis.
 */
function TrashedLookupPage({ pageId }: { pageId: string }) {
  const t = useT();
  const trash = useQuery({
    queryKey: ['page-trash-lookup', pageId] as const,
    queryFn: ({ signal }) => listTrashPages({ limit: 100 }, signal),
  });

  if (trash.isPending) {
    return (
      <NotesShell>
        <LoadingRows label={t('notes.page.trashedLoading')} rows={3} />
      </NotesShell>
    );
  }

  if (trash.isError) {
    return (
      <NotesShell>
        <LoadError
          title={t('notes.page.errorTitle')}
          error={trash.error}
          onRetry={() => {
            void trash.refetch();
          }}
        />
      </NotesShell>
    );
  }

  const page = trash.data.items.find((item) => item.id === pageId);
  if (!page) {
    return (
      <NotesShell>
        <ErrorState
          size="lg"
          title={t('notes.page.notFoundTitle')}
          description={t('notes.page.notFoundDescription')}
          action={
            <Button asChild variant="secondary">
              <Link to="/anotacoes">{t('notes.page.back')}</Link>
            </Button>
          }
        />
      </NotesShell>
    );
  }

  return (
    <NotesShell>
      <div className="grid gap-6">
        <nav aria-label={t('notes.page.breadcrumb')} className="text-sm text-ink-3">
          <Link to="/anotacoes" className="rounded-sm hover:text-ink">
            {t('notes.page.back')}
          </Link>
        </nav>
        <header className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="grid size-12 shrink-0 place-items-center rounded-lg border border-line bg-surface text-2xl"
          >
            {page.icon ? <bdi>{page.icon}</bdi> : <FileText className="size-5 text-ink-3" />}
          </span>
          <div className="grid min-w-0 gap-1">
            <h1 className="font-display text-3xl font-normal tracking-snug text-balance text-ink sm:text-4xl">
              <bdi>{page.title.trim() || t('notes.tree.untitled')}</bdi>
            </h1>
            <p className="max-w-[60ch] text-base text-pretty text-ink-2">
              {t('notes.page.trashedDescription')}
            </p>
          </div>
        </header>
        <TrashBanner />
        <Card padding="lg">
          <p className="flex items-start gap-2 text-sm text-ink-2">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning-ink" />
            {t('notes.page.trashedBody')}
          </p>
        </Card>
      </div>
    </NotesShell>
  );
}

function PageRoute({ pageId }: { pageId: string }) {
  const t = useT();
  const page = usePage(pageId);

  if (page.isPending) {
    return (
      <NotesShell>
        <LoadingRows label={t('notes.page.loading')} rows={6} />
      </NotesShell>
    );
  }

  if (page.isError) {
    if (isApiError(page.error) && page.error.status === 404) {
      return <TrashedLookupPage pageId={pageId} />;
    }
    return (
      <NotesShell>
        <LoadError
          title={t('notes.page.errorTitle')}
          error={page.error}
          onRetry={() => {
            void page.refetch();
          }}
        />
      </NotesShell>
    );
  }

  return <NotePage key={page.data.id} page={page.data} />;
}

/** Rota `/anotacoes/:pageId`: a nota aberta. */
export function NotesPageView() {
  const { pageId } = useParams<{ pageId: string }>();
  const t = useT();

  if (!pageId) {
    return (
      <NotesShell>
        <ErrorState
          title={t('notes.page.notFoundTitle')}
          description={t('notes.page.notFoundDescription')}
          action={
            <Button asChild variant="secondary">
              <Link to="/anotacoes">{t('notes.page.back')}</Link>
            </Button>
          }
        />
      </NotesShell>
    );
  }

  return <PageRoute pageId={pageId} />;
}
