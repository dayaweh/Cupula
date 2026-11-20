import {
  errorEnvelopeSchema,
  financeDeleteResultSchema,
  financeImportBatchSchema,
  financeImportPreviewSchema,
  type FinanceCsvMapping,
  type FinanceImportBatch,
  type FinanceImportCommitInput,
  type FinanceImportFormat,
  type FinanceImportPreview,
} from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { API_PREFIX, REQUEST_HEADER, ApiError } from './client.ts';

export interface FinanceImportPreviewRequest {
  readonly accountId: string;
  readonly format: FinanceImportFormat;
  readonly file: File;
  readonly mapping?: FinanceCsvMapping | undefined;
}

interface FinanceRequestOptions<T> {
  readonly method: 'POST' | 'DELETE';
  readonly path: string;
  readonly body?: unknown;
  readonly form?: FormData;
  readonly schema: {
    safeParse: (data: unknown) => { success: true; data: T } | { success: false };
  };
  readonly signal?: AbortSignal | undefined;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

async function toApiError(response: Response): Promise<ApiError> {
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
    details: parsed.data.error.details,
  });
}

async function financeRequest<T>(options: FinanceRequestOptions<T>): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', [REQUEST_HEADER]: '1' };
  const init: RequestInit = {
    method: options.method,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
    ...(options.signal ? { signal: options.signal } : {}),
  };
  if (options.form !== undefined) {
    init.body = options.form;
  } else if (options.method !== 'DELETE') {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body ?? {});
  }

  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${options.path}`, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError({ code: 'network_error', message: t('errors.network'), status: 0 });
  }

  if (!response.ok) throw await toApiError(response);

  const parsed = options.schema.safeParse(await readJson(response));
  if (!parsed.success) {
    throw new ApiError({
      code: 'invalid_response',
      message: t('errors.invalidResponse'),
      status: response.status,
    });
  }
  return parsed.data;
}

export const previewFinanceImport = (
  input: FinanceImportPreviewRequest,
  signal?: AbortSignal,
): Promise<FinanceImportPreview> => {
  const form = new FormData();
  form.set('accountId', input.accountId);
  form.set('format', input.format);
  if (input.mapping !== undefined) form.set('mapping', JSON.stringify(input.mapping));
  form.set('file', input.file);
  return financeRequest({
    method: 'POST',
    path: '/finance/imports/preview',
    form,
    schema: financeImportPreviewSchema,
    signal,
  });
};

export const commitFinanceImport = (input: FinanceImportCommitInput): Promise<FinanceImportBatch> =>
  financeRequest({
    method: 'POST',
    path: '/finance/imports/commit',
    body: input,
    schema: financeImportBatchSchema,
  });

export const undoFinanceImport = (id: string): Promise<{ ok: true }> =>
  financeRequest({
    method: 'DELETE',
    path: `/finance/imports/${encodeURIComponent(id)}`,
    schema: financeDeleteResultSchema,
  });
