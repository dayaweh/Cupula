import {
  pageDetailSchema,
  pageSummarySchema,
  type CursorQuery,
  type EditorDoc,
  type NoteDbFieldReplaceInput,
  type NoteDbRowInput,
  type NoteDbRowUpdateInput,
  type NoteTemplateInput,
  type NoteTemplateUpdateInput,
  type PageContentInput,
  type PageCreateInput,
  type PageDetail,
  type PageGraphQuery,
  type PageMoveInput,
  type PageUpdateInput,
  type PageVersionRestoreInput,
} from '@cupula/contracts';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useCallback } from 'react';
import * as api from './notes.ts';

/**
 * Hooks de Anotações (contrato da fase 1, seção 9.5/E1).
 *
 * Cada lista e cada recurso tem chave própria, e cada mutação invalida só o que mudou:
 * - a árvore é por pai (`['pages', 'children', parentId]`) e não por "todas as páginas";
 * - conteúdo (`['page-content', id]`) é separado dos metadados (`['page', id]`), porque o
 *   autosave troca um sem tocar no outro;
 * - versões, backlinks e banco de dados do bloco têm chaves próprias;
 * - listas curtas de página inteira (lixeira, favoritos, Caixa de Entrada) não se misturam com
 *   a árvore, que é paginada por pai.
 */

/** Tamanho de página das listas por cursor; o servidor aceita até 100. */
export const NOTES_PAGE_SIZE = 50;
/** "Recentes" é uma lista curta e não pagina (seção 5.1). */
export const RECENT_NOTES_LIMIT = 20;

export const notesKeys = {
  /**
   * Prefixo compartilhado das notas (fase 6, 5.8). O D1 deixou `['notes']` reservado para a
   * invalidação de quem edita a nota; a pista D7 o usa junto com `['projects']` e `['agenda']`.
   */
  all: ['notes'] as const,
  children: (parentId: string | null) => ['pages', 'children', parentId] as const,
  favorites: ['pages', 'favorites'] as const,
  recent: (limit: number) => ['pages', 'recent', limit] as const,
  inbox: ['pages', 'inbox'] as const,
  trash: ['pages', 'trash'] as const,
  linkTargets: (q: string, cupolaId: string | null = null) =>
    ['pages', 'link-targets', cupolaId, q] as const,
  /** Prefixo de todos os autocompletes de `[[ ]]`. */
  linkTargetsAll: ['pages', 'link-targets'] as const,
  page: (id: string) => ['page', id] as const,
  pageContent: (id: string) => ['page-content', id] as const,
  versions: (pageId: string) => ['page-versions', pageId] as const,
  version: (pageId: string, versionId: string) => ['page-versions', pageId, versionId] as const,
  /** Prefixo de todos os backlinks: uma gravação pode resolver referências em outra página. */
  backlinksAll: ['page-backlinks'] as const,
  backlinks: (pageId: string) => ['page-backlinks', pageId] as const,
  graph: (query: PageGraphQuery) =>
    ['page-graph', query.pageId ?? null, query.tagId ?? null, query.depth] as const,
  /** Prefixo do grafo inteiro. */
  graphAll: ['page-graph'] as const,
  templates: ['note-templates'] as const,
  template: (ref: string) => ['note-templates', ref] as const,
  db: (pageId: string, blockId: string) => ['note-db', pageId, blockId] as const,
  /** Prefixo do banco de dados inteiro de uma página (todos os blocos). */
  dbAll: (pageId: string) => ['note-db', pageId] as const,
  dbFields: (pageId: string, blockId: string) => ['note-db', pageId, blockId, 'fields'] as const,
  dbRows: (pageId: string, blockId: string) => ['note-db', pageId, blockId, 'rows'] as const,
  search: ['search'] as const,
} as const;

/** Documento e revisão, o que o editor precisa para abrir e salvar uma nota. */
export interface PageContentState {
  readonly doc: EditorDoc;
  readonly revision: number;
  readonly contentUpdatedAt: number | null;
}

const FIRST_PAGE: string | undefined = undefined;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

/**
 * Escrever numa nota mexe no projeto que a usa e no feed de agenda (5.8). As chaves de
 * `projects`/`agenda` vão como prefixo literal para não criar ciclo de import: `projects-hooks`
 * já importa este módulo.
 */
function noteWriteKeys(): QueryKey[] {
  return [notesKeys.all, ['projects'], ['agenda']];
}

function cursorQuery(cursor: string | undefined): CursorQuery {
  return cursor === undefined ? { limit: NOTES_PAGE_SIZE } : { limit: NOTES_PAGE_SIZE, cursor };
}

function childrenQuery(parentId: string | null, cursor: string | undefined) {
  return {
    limit: NOTES_PAGE_SIZE,
    ...(parentId === null ? {} : { parentId }),
    ...(cursor === undefined ? {} : { cursor }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Pai atual de uma página, para invalidar as duas árvores de um mover ou de uma lixeira.
 * Prefere o detalhe em cache e, quando ele não foi aberto, procura a página nas listas de
 * filhas já carregadas (a árvore é a tela que dispara essas mutações).
 */
function cachedParentOf(client: QueryClient, id: string): string | null {
  const page = pageSummarySchema.safeParse(client.getQueryData(notesKeys.page(id)));
  if (page.success) return page.data.parentId;

  for (const query of client.getQueryCache().findAll({ queryKey: ['pages', 'children'] })) {
    const data = query.state.data;
    if (!isRecord(data) || !Array.isArray(data['pages'])) continue;
    for (const list of data['pages']) {
      if (!isRecord(list) || !Array.isArray(list['items'])) continue;
      for (const item of list['items']) {
        if (!isRecord(item) || item['id'] !== id) continue;
        const parentId = item['parentId'];
        if (parentId === null || typeof parentId === 'string') return parentId;
      }
    }
  }
  return null;
}

/** Converte uma página lida em documento + revisão, para o cache de conteúdo. */
export function contentStateOf(page: PageDetail): PageContentState {
  return {
    doc: page.doc,
    revision: page.revision,
    contentUpdatedAt: page.contentUpdatedAt,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Consultas
 * ---------------------------------------------------------------------------------------------- */

/** Filhas de uma página (ou raízes, com `null`), paginadas por cursor. */
export function usePageChildren(parentId: string | null) {
  return useInfiniteQuery({
    queryKey: notesKeys.children(parentId),
    queryFn: ({ pageParam, signal }) => api.listPages(childrenQuery(parentId, pageParam), signal),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useFavoritePages() {
  return useInfiniteQuery({
    queryKey: notesKeys.favorites,
    queryFn: ({ pageParam, signal }) => api.listFavoritePages(cursorQuery(pageParam), signal),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** Capturas ainda não organizadas (seção 2.16). */
export function useInboxPages() {
  return useInfiniteQuery({
    queryKey: notesKeys.inbox,
    queryFn: ({ pageParam, signal }) => api.listInboxPages(cursorQuery(pageParam), signal),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** Lixeira: só páginas com `deletedAt` preenchido (seção 5.1). */
export function useTrashPages() {
  return useInfiniteQuery({
    queryKey: notesKeys.trash,
    queryFn: ({ pageParam, signal }) => api.listTrashPages(cursorQuery(pageParam), signal),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** Recentes por `contentUpdatedAt`; lista curta, sem cursor. */
export function useRecentPages(limit: number = RECENT_NOTES_LIMIT) {
  return useQuery({
    queryKey: notesKeys.recent(limit),
    queryFn: ({ signal }) => api.listRecentPages(limit, signal),
  });
}

export function usePage(id: string) {
  return useQuery({
    queryKey: notesKeys.page(id),
    queryFn: ({ signal }) => api.getPage(id, signal),
    enabled: id.length > 0,
  });
}

/**
 * Documento e revisão para o editor. Usa a mesma requisição de `usePage` (`GET /pages/:id`):
 * quando a página já está no cache, `ensureQueryData` reaproveita; senão busca uma vez e guarda
 * nas duas chaves. Assim o cabeçalho e o editor não fazem dois GET da mesma nota.
 */
export function usePageContent(id: string) {
  const client = useQueryClient();
  return useQuery({
    queryKey: notesKeys.pageContent(id),
    queryFn: async (): Promise<PageContentState> => {
      const page = await client.query({
        queryKey: notesKeys.page(id),
        queryFn: ({ signal }) => api.getPage(id, signal),
        staleTime: 'static',
      });
      return contentStateOf(page);
    },
    enabled: id.length > 0,
  });
}

export function usePageVersions(pageId: string) {
  return useInfiniteQuery({
    queryKey: notesKeys.versions(pageId),
    queryFn: ({ pageParam, signal }) =>
      api.listPageVersions(pageId, cursorQuery(pageParam), signal),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: pageId.length > 0,
  });
}

/** Detalhe de uma versão; `versionId` nulo desliga a consulta (painel fechado). */
export function usePageVersion(pageId: string, versionId: string | null) {
  return useQuery({
    queryKey: notesKeys.version(pageId, versionId ?? ''),
    queryFn: ({ signal }) => api.getPageVersion(pageId, versionId ?? '', signal),
    enabled: pageId.length > 0 && versionId !== null,
  });
}

export function usePageBacklinks(pageId: string) {
  return useInfiniteQuery({
    queryKey: notesKeys.backlinks(pageId),
    queryFn: ({ pageParam, signal }) =>
      api.listPageBacklinks(pageId, cursorQuery(pageParam), signal),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: pageId.length > 0,
  });
}

export function usePageGraph(query: PageGraphQuery) {
  return useQuery({
    queryKey: notesKeys.graph(query),
    queryFn: ({ signal }) => api.getPageGraph(query, signal),
  });
}

/** Autocomplete do `[[ ]]`; só consulta com termo não vazio (seção 5.1). */
export function useLinkTargets(term: string, cupolaId: string | null = null) {
  const q = term.trim();
  return useQuery({
    queryKey: notesKeys.linkTargets(q, cupolaId),
    queryFn: ({ signal }) => api.listLinkTargets(q, signal, cupolaId),
    enabled: q.length > 0,
    placeholderData: keepPreviousData,
  });
}

export function useNoteTemplates() {
  return useQuery({
    queryKey: notesKeys.templates,
    queryFn: ({ signal }) => api.listNoteTemplates(signal),
  });
}

export function useNoteTemplate(ref: string) {
  return useQuery({
    queryKey: notesKeys.template(ref),
    queryFn: ({ signal }) => api.getNoteTemplate(ref, signal),
    enabled: ref.length > 0,
  });
}

export function useNoteDbFields(pageId: string, blockId: string) {
  return useQuery({
    queryKey: notesKeys.dbFields(pageId, blockId),
    queryFn: ({ signal }) => api.listNoteDbFields(pageId, blockId, signal),
    enabled: pageId.length > 0 && blockId.length > 0,
  });
}

export function useNoteDbRows(pageId: string, blockId: string) {
  return useInfiniteQuery({
    queryKey: notesKeys.dbRows(pageId, blockId),
    queryFn: ({ pageParam, signal }) =>
      api.listNoteDbRows(pageId, blockId, cursorQuery(pageParam), signal),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: pageId.length > 0 && blockId.length > 0,
  });
}

/* ------------------------------------------------------------------------------------------------
 * Mutações
 * ---------------------------------------------------------------------------------------------- */

export function useCreatePage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: PageCreateInput) => api.createPage(input),
    onSuccess: (page, input) => {
      client.setQueryData(notesKeys.page(page.id), page);
      client.setQueryData(notesKeys.pageContent(page.id), contentStateOf(page));

      const keys: QueryKey[] = [
        notesKeys.recent(RECENT_NOTES_LIMIT),
        notesKeys.linkTargetsAll,
        notesKeys.graphAll,
        notesKeys.backlinksAll,
        notesKeys.search,
      ];
      if (input.inbox === true) {
        keys.push(notesKeys.inbox);
      } else {
        keys.push(notesKeys.children(input.parentId ?? null));
      }
      if (page.parentId !== null) {
        // O resumo do pai carrega `childCount` e `hasChildren`.
        keys.push(notesKeys.page(page.parentId));
      }
      return invalidate(client, keys);
    },
  });
}

export interface UpdatePageVariables {
  readonly id: string;
  readonly input: PageUpdateInput;
}

/**
 * Metadados: título, ícone, capa, favorito e fixado. Título muda a árvore, as listas curtas,
 * os nós do grafo, o autocomplete e a busca; o resto muda bem menos, mas a lista de chaves é
 * pequena e só toca o que existe em cache.
 */
export function useUpdatePage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdatePageVariables) => api.updatePage(id, input),
    onSuccess: (page) => {
      const cached = pageDetailSchema.safeParse(client.getQueryData(notesKeys.page(page.id)));
      if (cached.success) {
        client.setQueryData(notesKeys.page(page.id), { ...cached.data, ...page });
      }
      return invalidate(client, [
        ...noteWriteKeys(),
        notesKeys.children(page.parentId),
        notesKeys.favorites,
        notesKeys.recent(RECENT_NOTES_LIMIT),
        notesKeys.inbox,
        notesKeys.graphAll,
        notesKeys.linkTargetsAll,
        notesKeys.backlinksAll,
        notesKeys.search,
      ]);
    },
  });
}

export interface MovePageVariables {
  readonly id: string;
  readonly input: PageMoveInput;
}

/** Move entre irmãos e entre pais: as duas árvores antigas e novas são refeitas. */
export function useMovePage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: MovePageVariables) => api.movePage(id, input),
    onSuccess: (page, variables) => {
      const previousParent = cachedParentOf(client, variables.id);

      const cached = pageDetailSchema.safeParse(client.getQueryData(notesKeys.page(variables.id)));
      if (cached.success) {
        client.setQueryData(notesKeys.page(variables.id), { ...cached.data, ...page });
      }

      return invalidate(client, [
        notesKeys.children(previousParent),
        notesKeys.children(page.parentId),
        notesKeys.inbox,
        notesKeys.recent(RECENT_NOTES_LIMIT),
        notesKeys.favorites,
      ]);
    },
  });
}

export interface SavePageContentVariables {
  readonly pageId: string;
  readonly input: PageContentInput;
}

/**
 * Autosave com revisão otimista (seções 2.7 e 7.4).
 *
 * Sucesso atualiza a revisão e o documento nos dois caches sem refazer GET, e invalida só o
 * que a gravação mudou: versões (quando uma nasceu), grafo, backlinks (uma referência nova
 * pode aparecer em outra página), recentes e busca.
 *
 * `409` **não** mexe em cache nem descarta o texto local: o erro chega como
 * `PageContentConflictError` com `currentRevision`, e a barra de conflito decide com a pessoa.
 */
export function useSavePageContent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ pageId, input }: SavePageContentVariables) => api.savePageContent(pageId, input),
    onSuccess: (result, variables) => {
      const state: PageContentState = {
        doc: variables.input.doc,
        revision: result.revision,
        contentUpdatedAt: result.updatedAt,
      };
      client.setQueryData(notesKeys.pageContent(variables.pageId), state);

      const cached = pageDetailSchema.safeParse(
        client.getQueryData(notesKeys.page(variables.pageId)),
      );
      if (cached.success) {
        client.setQueryData(notesKeys.page(variables.pageId), {
          ...cached.data,
          doc: variables.input.doc,
          revision: result.revision,
          contentUpdatedAt: result.updatedAt,
        });
      }

      const keys: QueryKey[] = [
        ...noteWriteKeys(),
        notesKeys.recent(RECENT_NOTES_LIMIT),
        notesKeys.graphAll,
        notesKeys.backlinksAll,
        notesKeys.search,
      ];
      if (result.versionId !== null) keys.push(notesKeys.versions(variables.pageId));
      return invalidate(client, keys);
    },
  });
}

export function useCreatePageVersion() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ pageId, label }: { pageId: string; label?: string }) =>
      api.createPageVersion(pageId, label === undefined ? {} : { label }),
    onSuccess: (_version, variables) => invalidate(client, [notesKeys.versions(variables.pageId)]),
  });
}

/**
 * Retrato de fim de sessão (seção 2.6, REV-1-09). Chamado depois do flush ao sair da nota,
 * ao esconder a aba por tempo e ao fechar. Devolve a versão criada, ou `null` quando o
 * documento não mudou; nesse caso nada é invalidado. É best-effort: falhar aqui não bloqueia
 * a navegação nem perde o texto (que já foi salvo pelo flush).
 */
export function useSessionEndSnapshot(pageId: string): () => Promise<void> {
  const client = useQueryClient();
  return useCallback(async () => {
    const result = await api.createSessionEndVersion(pageId);
    if (result.version !== null) {
      await client.invalidateQueries({ queryKey: notesKeys.versions(pageId) });
    }
  }, [client, pageId]);
}

export interface RestorePageVersionVariables {
  readonly pageId: string;
  readonly versionId: string;
  readonly input: PageVersionRestoreInput;
}

/** Restaurar grava uma `pre_restore` antes: a lista de versões muda junto com a página. */
export function useRestorePageVersion() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ pageId, versionId, input }: RestorePageVersionVariables) =>
      api.restorePageVersion(pageId, versionId, input),
    onSuccess: (page, variables) => {
      client.setQueryData(notesKeys.page(variables.pageId), page);
      client.setQueryData(notesKeys.pageContent(variables.pageId), contentStateOf(page));
      return invalidate(client, [
        ...noteWriteKeys(),
        notesKeys.versions(variables.pageId),
        notesKeys.children(page.parentId),
        notesKeys.recent(RECENT_NOTES_LIMIT),
        notesKeys.backlinksAll,
        notesKeys.graphAll,
        notesKeys.search,
      ]);
    },
  });
}

export function useTrashPage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.trashPage(id),
    onSuccess: (_result, id) => {
      const parentId = cachedParentOf(client, id);
      client.removeQueries({ queryKey: notesKeys.page(id), exact: true });
      client.removeQueries({ queryKey: notesKeys.pageContent(id), exact: true });

      return invalidate(client, [
        ...noteWriteKeys(),
        notesKeys.trash,
        notesKeys.children(parentId),
        notesKeys.favorites,
        notesKeys.inbox,
        notesKeys.recent(RECENT_NOTES_LIMIT),
        notesKeys.backlinks(id),
        notesKeys.graphAll,
        notesKeys.linkTargetsAll,
        notesKeys.search,
      ]);
    },
  });
}

export function useRestorePage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.restorePage(id),
    onSuccess: (page) => {
      client.setQueryData(notesKeys.page(page.id), page);
      client.setQueryData(notesKeys.pageContent(page.id), contentStateOf(page));
      return invalidate(client, [
        ...noteWriteKeys(),
        notesKeys.trash,
        notesKeys.children(page.parentId),
        notesKeys.recent(RECENT_NOTES_LIMIT),
        notesKeys.favorites,
        notesKeys.inbox,
        notesKeys.backlinks(page.id),
        notesKeys.graphAll,
        notesKeys.linkTargetsAll,
        notesKeys.search,
      ]);
    },
  });
}

export function usePurgePage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.purgePage(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: notesKeys.page(id) });
      client.removeQueries({ queryKey: notesKeys.pageContent(id) });
      client.removeQueries({ queryKey: notesKeys.versions(id) });
      client.removeQueries({ queryKey: notesKeys.backlinks(id) });
      client.removeQueries({ queryKey: notesKeys.dbAll(id) });
      return invalidate(client, [
        ...noteWriteKeys(),
        notesKeys.trash,
        notesKeys.graphAll,
        notesKeys.linkTargetsAll,
        notesKeys.search,
      ]);
    },
  });
}

export function useEmptyTrash() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.emptyTrash(),
    onSuccess: () =>
      invalidate(client, [
        notesKeys.trash,
        notesKeys.graphAll,
        notesKeys.linkTargetsAll,
        notesKeys.search,
      ]),
  });
}

/* ---------- Modelos ---------- */

export function useCreateNoteTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: NoteTemplateInput) => api.createNoteTemplate(input),
    onSuccess: () => invalidate(client, [notesKeys.templates]),
  });
}

export interface UpdateNoteTemplateVariables {
  readonly ref: string;
  readonly input: NoteTemplateUpdateInput;
}

export function useUpdateNoteTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ ref, input }: UpdateNoteTemplateVariables) => api.updateNoteTemplate(ref, input),
    onSuccess: () => invalidate(client, [notesKeys.templates]),
  });
}

export function useDeleteNoteTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ref: string) => api.deleteNoteTemplate(ref),
    onSuccess: () => invalidate(client, [notesKeys.templates]),
  });
}

/* ---------- Banco de dados do bloco ---------- */

/** Trocar a definição de campos pode invalidar linhas (valor fora dos campos). */
export function useReplaceNoteDbFields(pageId: string, blockId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: NoteDbFieldReplaceInput) => api.replaceNoteDbFields(pageId, blockId, input),
    onSuccess: () =>
      invalidate(client, [notesKeys.dbFields(pageId, blockId), notesKeys.dbRows(pageId, blockId)]),
  });
}

export function useCreateNoteDbRow(pageId: string, blockId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: NoteDbRowInput) => api.createNoteDbRow(pageId, blockId, input),
    onSuccess: () => invalidate(client, [notesKeys.dbRows(pageId, blockId)]),
  });
}

export interface UpdateNoteDbRowVariables {
  readonly rowId: string;
  readonly input: NoteDbRowUpdateInput;
}

export function useUpdateNoteDbRow(pageId: string, blockId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ rowId, input }: UpdateNoteDbRowVariables) =>
      api.updateNoteDbRow(pageId, blockId, rowId, input),
    onSuccess: () => invalidate(client, [notesKeys.dbRows(pageId, blockId)]),
  });
}

export function useDeleteNoteDbRow(pageId: string, blockId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (rowId: string) => api.deleteNoteDbRow(pageId, blockId, rowId),
    onSuccess: () => invalidate(client, [notesKeys.dbRows(pageId, blockId)]),
  });
}

/* ---------- Anexos ---------- */

/**
 * Sobe um anexo já vinculado à nota. O arquivo em si não está em nenhuma chave de cache; o
 * documento que o referencia é que é salvo depois, pelo autosave.
 */
export function useUploadPageAttachment(pageId: string) {
  return useMutation({
    mutationFn: (file: File) => api.uploadPageAttachment(pageId, file),
  });
}
