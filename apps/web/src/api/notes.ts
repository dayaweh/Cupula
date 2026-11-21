import {
  errorEnvelopeSchema,
  fileMetaSchema,
  noteDbFieldListSchema,
  noteDbRowListSchema,
  noteDbRowSchema,
  noteTemplateDetailSchema,
  noteTemplateListSchema,
  noteTemplateSummarySchema,
  okSchema,
  pageContentConflictDetailsSchema,
  pageContentResultSchema,
  pageDetailSchema,
  pageGraphSchema,
  pageLinkListSchema,
  pageLinkTargetListSchema,
  pageListSchema,
  pagePurgeResultSchema,
  pageSummarySchema,
  pageTrashResultSchema,
  pageVersionDetailSchema,
  pageVersionListSchema,
  pageVersionRestoreResultSchema,
  pageVersionSessionEndResultSchema,
  pageVersionSummarySchema,
  personMentionListSchema,
  type CursorQuery,
  type FileMeta,
  type NoteDbFieldList,
  type NoteDbFieldReplaceInput,
  type NoteDbRow,
  type NoteDbRowInput,
  type NoteDbRowList,
  type NoteDbRowUpdateInput,
  type NoteTemplateDetail,
  type NoteTemplateInput,
  type NoteTemplateList,
  type NoteTemplateSummary,
  type NoteTemplateUpdateInput,
  type PageContentInput,
  type PageContentResult,
  type PageCreateInput,
  type PageDetail,
  type PageGraph,
  type PageGraphQuery,
  type PageLinkList,
  type PageLinkTargetList,
  type PageList,
  type PageListQuery,
  type PageMoveInput,
  type PagePurgeResult,
  type PageSummary,
  type PageTrashResult,
  type PageUpdateInput,
  type PageVersionDetail,
  type PageVersionList,
  type PageVersionRestoreInput,
  type PageVersionRestoreResult,
  type PageVersionSessionEndResult,
  type PageVersionSummary,
  type PageVersionCreateInput,
  type PersonMentionList,
} from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { ApiError, API_PREFIX, REQUEST_HEADER, apiRequest, isApiError } from './client.ts';

const encode = encodeURIComponent;

export interface PageContentConflictOptions {
  readonly pageId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

export class PageContentConflictError extends Error {
  readonly pageId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  override readonly cause: ApiError;

  constructor(options: PageContentConflictOptions) {
    super(t('editor.save.conflict'), { cause: options.cause });
    this.name = 'PageContentConflictError';
    this.pageId = options.pageId;
    this.currentRevision = options.currentRevision;
    this.updatedAt = options.updatedAt;
    this.cause = options.cause;
  }
}

export function isPageContentConflict(error: unknown): error is PageContentConflictError {
  return error instanceof PageContentConflictError;
}

export const listPages = (query: PageListQuery, signal?: AbortSignal): Promise<PageList> =>
  apiRequest({
    path: '/pages',
    query: { parentId: query.parentId, cursor: query.cursor, limit: query.limit },
    schema: pageListSchema,
    ...(signal ? { signal } : {}),
  });

export const listFavoritePages = (query: CursorQuery, signal?: AbortSignal): Promise<PageList> =>
  apiRequest({
    path: '/pages/favorites',
    query: { cursor: query.cursor, limit: query.limit },
    schema: pageListSchema,
    ...(signal ? { signal } : {}),
  });

export const listRecentPages = (limit: number, signal?: AbortSignal): Promise<PageList> =>
  apiRequest({
    path: '/pages/recent',
    query: { limit },
    schema: pageListSchema,
    ...(signal ? { signal } : {}),
  });

export const listInboxPages = (query: CursorQuery, signal?: AbortSignal): Promise<PageList> =>
  apiRequest({
    path: '/pages/inbox',
    query: { cursor: query.cursor, limit: query.limit },
    schema: pageListSchema,
    ...(signal ? { signal } : {}),
  });

export const listTrashPages = (query: CursorQuery, signal?: AbortSignal): Promise<PageList> =>
  apiRequest({
    path: '/pages/trash',
    query: { cursor: query.cursor, limit: query.limit },
    schema: pageListSchema,
    ...(signal ? { signal } : {}),
  });

export const getPageGraph = (query: PageGraphQuery, signal?: AbortSignal): Promise<PageGraph> =>
  apiRequest({
    path: '/pages/graph',
    query: { pageId: query.pageId, tagId: query.tagId, depth: query.depth },
    schema: pageGraphSchema,
    ...(signal ? { signal } : {}),
  });

export const listLinkTargets = (
  q: string,
  signal?: AbortSignal,
  cupolaId?: string | null,
): Promise<PageLinkTargetList> =>
  apiRequest({
    path: '/pages/link-targets',
    query: { q, ...(cupolaId === null || cupolaId === undefined ? {} : { cupolaId }) },
    schema: pageLinkTargetListSchema,
    ...(signal ? { signal } : {}),
  });

export const createPage = (input: PageCreateInput): Promise<PageDetail> =>
  apiRequest({ method: 'POST', path: '/pages', body: input, schema: pageDetailSchema });

export const getPage = (id: string, signal?: AbortSignal): Promise<PageDetail> =>
  apiRequest({
    path: `/pages/${encode(id)}`,
    schema: pageDetailSchema,
    ...(signal ? { signal } : {}),
  });

export const updatePage = (id: string, input: PageUpdateInput): Promise<PageSummary> =>
  apiRequest({
    method: 'PATCH',
    path: `/pages/${encode(id)}`,
    body: input,
    schema: pageSummarySchema,
  });

export const movePage = (id: string, input: PageMoveInput): Promise<PageSummary> =>
  apiRequest({
    method: 'PUT',
    path: `/pages/${encode(id)}/move`,
    body: input,
    schema: pageSummarySchema,
  });

export async function savePageContent(
  id: string,
  input: PageContentInput,
): Promise<PageContentResult> {
  try {
    return await apiRequest({
      method: 'PATCH',
      path: `/pages/${encode(id)}/content`,
      body: input,
      schema: pageContentResultSchema,
    });
  } catch (error) {
    if (!isApiError(error) || error.status !== 409) throw error;

    const details = pageContentConflictDetailsSchema.safeParse(error.details);
    if (details.success) {
      throw new PageContentConflictError({
        pageId: id,
        currentRevision: details.data.currentRevision,
        updatedAt: details.data.updatedAt,
        cause: error,
      });
    }

    let page: PageDetail;
    try {
      page = await getPage(id);
    } catch {
      throw error;
    }
    throw new PageContentConflictError({
      pageId: id,
      currentRevision: page.revision,
      updatedAt: page.contentUpdatedAt ?? page.updatedAt,
      cause: error,
    });
  }
}

export const trashPage = (id: string): Promise<PageTrashResult> =>
  apiRequest({ method: 'DELETE', path: `/pages/${encode(id)}`, schema: pageTrashResultSchema });

export const restorePage = (id: string): Promise<PageDetail> =>
  apiRequest({
    method: 'POST',
    path: `/pages/${encode(id)}/restore`,
    schema: pageDetailSchema,
  });

export const purgePage = (id: string): Promise<PagePurgeResult> =>
  apiRequest({
    method: 'DELETE',
    path: `/pages/${encode(id)}/purge`,
    schema: pagePurgeResultSchema,
  });

export const emptyTrash = (): Promise<PagePurgeResult> =>
  apiRequest({ method: 'DELETE', path: '/pages/trash', schema: pagePurgeResultSchema });

export const listPageVersions = (
  pageId: string,
  query: CursorQuery,
  signal?: AbortSignal,
): Promise<PageVersionList> =>
  apiRequest({
    path: `/pages/${encode(pageId)}/versions`,
    query: { cursor: query.cursor, limit: query.limit },
    schema: pageVersionListSchema,
    ...(signal ? { signal } : {}),
  });

export const createPageVersion = (
  pageId: string,
  input: PageVersionCreateInput,
): Promise<PageVersionSummary> =>
  apiRequest({
    method: 'POST',
    path: `/pages/${encode(pageId)}/versions`,
    body: input,
    schema: pageVersionSummarySchema,
  });

export const getPageVersion = (
  pageId: string,
  versionId: string,
  signal?: AbortSignal,
): Promise<PageVersionDetail> =>
  apiRequest({
    path: `/pages/${encode(pageId)}/versions/${encode(versionId)}`,
    schema: pageVersionDetailSchema,
    ...(signal ? { signal } : {}),
  });

export type { PageVersionRestoreResult };

export const restorePageVersion = (
  pageId: string,
  versionId: string,
  input: PageVersionRestoreInput,
): Promise<PageVersionRestoreResult> =>
  apiRequest({
    method: 'POST',
    path: `/pages/${encode(pageId)}/versions/${encode(versionId)}/restore`,
    body: input,
    schema: pageVersionRestoreResultSchema,
  });

export const createSessionEndVersion = (pageId: string): Promise<PageVersionSessionEndResult> =>
  apiRequest({
    method: 'POST',
    path: `/pages/${encode(pageId)}/versions/session-end`,
    schema: pageVersionSessionEndResultSchema,
  });

export const getPageMentions = (pageId: string, signal?: AbortSignal): Promise<PersonMentionList> =>
  apiRequest({
    path: `/pages/${encode(pageId)}/mentions`,
    schema: personMentionListSchema,
    ...(signal ? { signal } : {}),
  });

export const listPageBacklinks = (
  pageId: string,
  query: CursorQuery,
  signal?: AbortSignal,
): Promise<PageLinkList> =>
  apiRequest({
    path: `/pages/${encode(pageId)}/backlinks`,
    query: { cursor: query.cursor, limit: query.limit },
    schema: pageLinkListSchema,
    ...(signal ? { signal } : {}),
  });

function databasePath(pageId: string, blockId: string): string {
  return `/pages/${encode(pageId)}/databases/${encode(blockId)}`;
}

export const listNoteDbFields = (
  pageId: string,
  blockId: string,
  signal?: AbortSignal,
): Promise<NoteDbFieldList> =>
  apiRequest({
    path: `${databasePath(pageId, blockId)}/fields`,
    schema: noteDbFieldListSchema,
    ...(signal ? { signal } : {}),
  });

export const replaceNoteDbFields = (
  pageId: string,
  blockId: string,
  input: NoteDbFieldReplaceInput,
): Promise<NoteDbFieldList> =>
  apiRequest({
    method: 'PUT',
    path: `${databasePath(pageId, blockId)}/fields`,
    body: input,
    schema: noteDbFieldListSchema,
  });

export const listNoteDbRows = (
  pageId: string,
  blockId: string,
  query: CursorQuery,
  signal?: AbortSignal,
): Promise<NoteDbRowList> =>
  apiRequest({
    path: `${databasePath(pageId, blockId)}/rows`,
    query: { cursor: query.cursor, limit: query.limit },
    schema: noteDbRowListSchema,
    ...(signal ? { signal } : {}),
  });

export const createNoteDbRow = (
  pageId: string,
  blockId: string,
  input: NoteDbRowInput,
): Promise<NoteDbRow> =>
  apiRequest({
    method: 'POST',
    path: `${databasePath(pageId, blockId)}/rows`,
    body: input,
    schema: noteDbRowSchema,
  });

export const updateNoteDbRow = (
  pageId: string,
  blockId: string,
  rowId: string,
  input: NoteDbRowUpdateInput,
): Promise<NoteDbRow> =>
  apiRequest({
    method: 'PATCH',
    path: `${databasePath(pageId, blockId)}/rows/${encode(rowId)}`,
    body: input,
    schema: noteDbRowSchema,
  });

export const deleteNoteDbRow = (
  pageId: string,
  blockId: string,
  rowId: string,
): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `${databasePath(pageId, blockId)}/rows/${encode(rowId)}`,
    schema: okSchema,
  });

export const listNoteTemplates = (signal?: AbortSignal): Promise<NoteTemplateList> =>
  apiRequest({
    path: '/templates',
    schema: noteTemplateListSchema,
    ...(signal ? { signal } : {}),
  });

export const getNoteTemplate = (ref: string, signal?: AbortSignal): Promise<NoteTemplateDetail> =>
  apiRequest({
    path: `/templates/${encode(ref)}`,
    schema: noteTemplateDetailSchema,
    ...(signal ? { signal } : {}),
  });

export const createNoteTemplate = (input: NoteTemplateInput): Promise<NoteTemplateSummary> =>
  apiRequest({
    method: 'POST',
    path: '/templates',
    body: input,
    schema: noteTemplateSummarySchema,
  });

export const updateNoteTemplate = (
  ref: string,
  input: NoteTemplateUpdateInput,
): Promise<NoteTemplateSummary> =>
  apiRequest({
    method: 'PATCH',
    path: `/templates/${encode(ref)}`,
    body: input,
    schema: noteTemplateSummarySchema,
  });

export const deleteNoteTemplate = (ref: string): Promise<{ ok: true }> =>
  apiRequest({ method: 'DELETE', path: `/templates/${encode(ref)}`, schema: okSchema });

export interface UploadAttachmentOptions {
  readonly signal?: AbortSignal | undefined;
}

export async function uploadPageAttachment(
  pageId: string,
  file: File,
  options: UploadAttachmentOptions = {},
): Promise<FileMeta> {
  const form = new FormData();
  form.append('file', file, file.name);
  form.append('pageId', pageId);

  const response = await rawRequest('/files', {
    method: 'POST',
    body: form,
    headers: { Accept: 'application/json', [REQUEST_HEADER]: '1' },
    ...(options.signal ? { signal: options.signal } : {}),
  });

  const parsed = fileMetaSchema.safeParse(await readJson(response));
  if (!parsed.success) {
    throw new ApiError({
      code: 'invalid_response',
      message: t('errors.invalidResponse'),
      status: response.status,
    });
  }
  return parsed.data;
}

export interface PageMarkdownExport {
  readonly fileName: string;
  readonly markdown: string;
}

export async function exportPageMarkdown(
  id: string,
  signal?: AbortSignal,
): Promise<PageMarkdownExport> {
  const response = await rawRequest(`/pages/${encode(id)}/export.md`, {
    headers: { Accept: 'text/markdown' },
    ...(signal ? { signal } : {}),
  });

  const contentType = response.headers.get('Content-Type') ?? '';
  if (!contentType.toLowerCase().startsWith('text/markdown')) {
    throw new ApiError({
      code: 'invalid_response',
      message: t('errors.invalidResponse'),
      status: response.status,
    });
  }

  return {
    fileName: fileNameFromDisposition(response.headers.get('Content-Disposition')) ?? `${id}.md`,
    markdown: await response.text(),
  };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

async function responseError(response: Response): Promise<ApiError> {
  const parsed = errorEnvelopeSchema.safeParse(await readJson(response));
  if (!parsed.success) {
    return new ApiError({
      code: 'invalid_response',
      message: t('errors.invalidResponse'),
      status: response.status,
    });
  }
  return new ApiError({
    code: parsed.data.error.code,
    message: parsed.data.error.message,
    status: response.status,
  });
}

async function rawRequest(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      ...init,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError({ code: 'network_error', message: t('errors.network'), status: 0 });
  }
  if (!response.ok) throw await responseError(response);
  return response;
}

/** `filename*=UTF-8''...` tem prioridade sobre `filename="..."` (RFC 5987). */
function fileNameFromDisposition(header: string | null): string | null {
  if (header === null) return null;
  const extended = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (extended !== undefined) {
    try {
      return decodeURIComponent(extended).trim();
    } catch {
      return null;
    }
  }
  const plain = /filename="([^"]+)"/i.exec(header)?.[1];
  return plain?.trim() ?? null;
}
