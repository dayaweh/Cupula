import type { NoteTemplateSummary, PageSummary } from '@cupula/contracts';
import { formatRelativeDate, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  Skeleton,
  useToast,
} from '@cupula/ui';
import {
  ArrowRight,
  Clock,
  FileText,
  Inbox,
  LayoutTemplate,
  NotebookPen,
  Plus,
  Star,
  Trash2,
  Waypoints,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useCreatePage,
  useFavoritePages,
  useInboxPages,
  useNoteTemplates,
  usePageChildren,
  useRecentPages,
} from '../../api/notes-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { CaptureBox } from './capture-box.tsx';
import { NotesShell } from './notes-shell.tsx';

/*
 * Tela inicial de Anotações (contrato da fase 1, seções 2.16, 7.1 e 7.3).
 *
 * Captura rápida no topo, Caixa de Entrada, Favoritos, Recentes, atalhos para modelos e,
 * na casca, a árvore. Cada lista tem seu carregando, seu vazio curto e sua falha com "tentar
 * de novo"; a área inteira vazia vira um convite grande, nunca uma lista muda.
 */

function PageRow({ page, showDate }: { page: PageSummary; showDate?: boolean }) {
  const t = useT();
  const title = page.title.trim() || t('notes.tree.untitled');
  const when = page.contentUpdatedAt ?? page.updatedAt;

  return (
    <Link
      to={`/anotacoes/${page.id}`}
      className="flex min-h-row items-center gap-3 rounded-md px-1 py-2 text-ink no-underline transition-[background-color] duration-(--dur-1) ease-soft hover:bg-surface-2"
    >
      <span
        aria-hidden="true"
        className="grid size-7 shrink-0 place-items-center rounded-[9px] bg-area-soft text-sm text-area-deep"
      >
        {page.icon ? <span>{page.icon}</span> : <FileText className="size-4" />}
      </span>
      <span className="min-w-0 flex-1 truncate text-md">{title}</span>
      {page.isFavorite ? (
        <Star aria-hidden="true" className="size-3.5 shrink-0 fill-area-mid text-area-deep" />
      ) : null}
      {page.hasChildren ? (
        <Badge tone="neutral" size="sm">
          {t('notes.home.childCount', { count: page.childCount })}
        </Badge>
      ) : null}
      {showDate ? (
        <time
          dateTime={new Date(when).toISOString()}
          className="shrink-0 text-xs text-ink-3 tabular-nums"
        >
          {t('notes.home.edited', { when: formatRelativeDate(when) })}
        </time>
      ) : null}
    </Link>
  );
}

function LoadingLines() {
  const t = useT();
  return (
    <div role="status" aria-label={t('common.loading')} className="grid gap-3 py-1">
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-4 w-3/5" />
    </div>
  );
}

function InlineError({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <div role="alert" className="grid justify-items-start gap-2 py-1 text-sm text-ink-2">
      <p>{t('errors.loadTitle')}</p>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </div>
  );
}

interface PageListSectionProps {
  readonly title: string;
  readonly icon: ReactNode;
  readonly pages: readonly PageSummary[];
  readonly emptyTitle: string;
  readonly emptyDescription: string;
  readonly loading: boolean;
  readonly error: unknown;
  readonly onRetry: () => void;
  readonly showDate?: boolean;
}

/** Cartão de uma lista curta de páginas, com os três estados da seção 7.3. */
function PageListSection({
  title,
  icon,
  pages,
  emptyTitle,
  emptyDescription,
  loading,
  error,
  onRetry,
  showDate = false,
}: PageListSectionProps) {
  return (
    <Card padding="lg" role="region" aria-label={title} aria-busy={loading || undefined}>
      <CardHeader>
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep [&_svg]:size-4">
          {icon}
        </span>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      {loading ? (
        <LoadingLines />
      ) : error ? (
        <InlineError onRetry={onRetry} />
      ) : pages.length === 0 ? (
        <EmptyState
          size="sm"
          illustration={null}
          title={emptyTitle}
          description={emptyDescription}
        />
      ) : (
        <ul className="divide-y divide-line">
          {pages.map((page) => (
            <li key={page.id}>
              <PageRow page={page} {...(showDate ? { showDate: true } : {})} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

interface TemplatesSectionProps {
  readonly templates: readonly NoteTemplateSummary[];
  readonly loading: boolean;
  readonly error: unknown;
  readonly busy: boolean;
  readonly onRetry: () => void;
  readonly onUse: (template: NoteTemplateSummary) => void;
}

/** Atalhos para os modelos: um clique cria a nota já com o documento do modelo. */
function TemplatesSection({
  templates,
  loading,
  error,
  busy,
  onRetry,
  onUse,
}: TemplatesSectionProps) {
  const t = useT();
  return (
    <Card padding="lg" role="region" aria-label={t('notes.sections.templates')}>
      <CardHeader>
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep [&_svg]:size-4">
          <LayoutTemplate aria-hidden="true" />
        </span>
        <CardTitle>{t('notes.sections.templates')}</CardTitle>
      </CardHeader>
      <CardDescription>{t('notes.home.templatesDescription')}</CardDescription>
      {loading ? (
        <LoadingLines />
      ) : error ? (
        <InlineError onRetry={onRetry} />
      ) : templates.length === 0 ? (
        <EmptyState
          size="sm"
          illustration={null}
          title={t('notes.home.templatesEmptyTitle')}
          description={t('notes.home.templatesEmptyDescription')}
        />
      ) : (
        <ul className="mt-4 flex flex-wrap gap-2">
          {templates.map((template) => (
            <li key={template.ref}>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  onUse(template);
                }}
                iconStart={
                  template.icon ? (
                    <span aria-hidden="true">{template.icon}</span>
                  ) : (
                    <FileText aria-hidden="true" />
                  )
                }
              >
                {template.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4">
        <Button
          asChild
          variant="ghost"
          size="sm"
          iconEnd={<ArrowRight aria-hidden="true" />}
          className="px-0 text-action-ink hover:bg-transparent"
        >
          <Link to="/anotacoes/modelos">{t('notes.home.templatesAll')}</Link>
        </Button>
      </div>
    </Card>
  );
}

/** Visão geral da área: captura, Caixa de Entrada, Favoritos, Recentes e modelos. */
export function NotesHomePage() {
  const t = useT();
  useDocumentTitle(t('nav.areas.notes'));
  const navigate = useNavigate();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreatePage();

  const roots = usePageChildren(null);
  const inbox = useInboxPages();
  const favorites = useFavoritePages();
  const recent = useRecentPages();
  const templates = useNoteTemplates();

  const treePages = (roots.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (page) => page.inboxedAt === null,
  );
  const inboxPages = inbox.data?.pages.flatMap((page) => page.items) ?? [];
  const favoritePages = favorites.data?.pages.flatMap((page) => page.items) ?? [];
  const recentPages = recent.data?.items ?? [];

  const openPage = (page: PageSummary) => {
    void navigate(`/anotacoes/${page.id}`);
  };

  const createNote = () => {
    create.mutate(
      {},
      {
        onSuccess: openPage,
        onError: (error) => {
          notifyError(error, t('notes.home.createFailed'));
        },
      },
    );
  };

  const useTemplate = (template: NoteTemplateSummary) => {
    create.mutate(
      { title: template.name, templateRef: template.ref },
      {
        onSuccess: (page) => {
          toast({ title: t('notes.home.templateCreated') });
          openPage(page);
        },
        onError: (error) => {
          notifyError(error, t('notes.home.templateFailed'));
        },
      },
    );
  };

  const nothingYet =
    roots.isSuccess &&
    inbox.isSuccess &&
    favorites.isSuccess &&
    recent.isSuccess &&
    treePages.length === 0 &&
    inboxPages.length === 0 &&
    favoritePages.length === 0 &&
    recentPages.length === 0;

  const templatesCard = (
    <TemplatesSection
      templates={templates.data?.items ?? []}
      loading={templates.isPending}
      error={templates.error}
      busy={create.isPending}
      onRetry={() => {
        void templates.refetch();
      }}
      onUse={useTemplate}
    />
  );

  return (
    <NotesShell>
      <div className="grid gap-6">
        <PageHeader
          title={t('nav.areas.notes')}
          description={t('areas.notes.description')}
          icon={<NotebookPen aria-hidden="true" />}
          actions={
            <Button
              onClick={createNote}
              loading={create.isPending}
              iconStart={<Plus aria-hidden="true" />}
            >
              {t('notes.home.create')}
            </Button>
          }
        />

        <CaptureBox />

        {roots.isPending ? (
          <LoadingRows label={t('notes.home.loading')} rows={4} />
        ) : roots.isError ? (
          <LoadError
            title={t('notes.home.errorTitle')}
            error={roots.error}
            onRetry={() => {
              void roots.refetch();
            }}
          />
        ) : nothingYet ? (
          <div className="grid gap-8">
            <EmptyState
              size="lg"
              title={t('notes.home.emptyTitle')}
              description={t('notes.home.emptyDescription')}
              action={
                <Button
                  onClick={createNote}
                  loading={create.isPending}
                  iconStart={<Plus aria-hidden="true" />}
                >
                  {t('notes.home.create')}
                </Button>
              }
            />
            {/* Mesmo sem páginas, os modelos são um bom começo: ficam à mão. */}
            <div className="mx-auto w-full max-w-2xl">{templatesCard}</div>
          </div>
        ) : (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] xl:items-start">
            <div className="grid min-w-0 gap-5">
              <PageListSection
                title={t('notes.sections.inbox')}
                icon={<Inbox aria-hidden="true" />}
                pages={inboxPages}
                emptyTitle={t('notes.home.inboxEmptyTitle')}
                emptyDescription={t('notes.home.inboxEmptyDescription')}
                loading={inbox.isPending}
                error={inbox.error}
                onRetry={() => {
                  void inbox.refetch();
                }}
              />
              <PageListSection
                title={t('notes.sections.recent')}
                icon={<Clock aria-hidden="true" />}
                pages={recentPages}
                emptyTitle={t('notes.home.recentEmptyTitle')}
                emptyDescription={t('notes.home.recentEmptyDescription')}
                loading={recent.isPending}
                error={recent.error}
                showDate
                onRetry={() => {
                  void recent.refetch();
                }}
              />
            </div>
            <div className="grid min-w-0 gap-5">
              <PageListSection
                title={t('notes.sections.favorites')}
                icon={<Star aria-hidden="true" />}
                pages={favoritePages}
                emptyTitle={t('notes.home.favoritesEmptyTitle')}
                emptyDescription={t('notes.home.favoritesEmptyDescription')}
                loading={favorites.isPending}
                error={favorites.error}
                onRetry={() => {
                  void favorites.refetch();
                }}
              />
              {templatesCard}
            </div>
          </div>
        )}
      </div>
    </NotesShell>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Telas de /anotacoes que pertencem a E3 e E4
 * ---------------------------------------------------------------------------------------------- */

export type NotesSection = 'trash' | 'templates' | 'graph';

const PENDING_SECTIONS = {
  trash: {
    label: 'notes.nav.trash',
    description: 'notes.pending.trashDescription',
    icon: Trash2,
  },
  templates: {
    label: 'notes.nav.templates',
    description: 'notes.pending.templatesDescription',
    icon: LayoutTemplate,
  },
  graph: {
    label: 'notes.nav.graph',
    description: 'notes.pending.graphDescription',
    icon: Waypoints,
  },
} as const satisfies Record<
  NotesSection,
  { readonly label: MessageKey; readonly description: MessageKey; readonly icon: LucideIcon }
>;

/** Lugar de uma tela secundária que E4 substitui (lixeira, modelos e grafo). */
export function NotesSectionPlaceholderPage({ section }: { section: NotesSection }) {
  const t = useT();
  const copy = PENDING_SECTIONS[section];
  useDocumentTitle(t(copy.label));
  const Icon = copy.icon;

  return (
    <NotesShell>
      <div className="grid gap-6">
        <PageHeader
          title={t(copy.label)}
          description={t(copy.description)}
          icon={<Icon aria-hidden="true" />}
        />
        <EmptyState
          size="lg"
          title={t('notes.pending.section')}
          description={t(copy.description)}
          action={
            <Button asChild variant="secondary">
              <Link to="/anotacoes">{t('notes.pending.back')}</Link>
            </Button>
          }
        />
      </div>
    </NotesShell>
  );
}

/** Placeholder da nota aberta; E3 troca pela tela com o editor. */
export function NotesOpenPagePlaceholder() {
  const t = useT();
  useDocumentTitle(t('notes.pending.openTitle'));

  return (
    <NotesShell>
      <div className="grid gap-6">
        <PageHeader
          title={t('notes.pending.openTitle')}
          description={t('notes.pending.openDescription')}
          icon={<FileText aria-hidden="true" />}
        />
        <EmptyState
          size="lg"
          title={t('notes.pending.openEmptyTitle')}
          description={t('notes.pending.openEmptyDescription')}
          action={
            <Button asChild variant="secondary">
              <Link to="/anotacoes">{t('notes.pending.back')}</Link>
            </Button>
          }
        />
      </div>
    </NotesShell>
  );
}
