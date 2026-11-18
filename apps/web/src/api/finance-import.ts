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

/**
 * Importação de extrato (contrato da fase 5, seções 2.9, 4.5, 5 e 6.3).
 *
 * A prévia é **multipart**: vai o arquivo, a conta, o formato e, só no CSV, o mapeamento de
 * colunas. O arquivo nunca é lido no cliente — o servidor devolve as linhas já interpretadas,
 * com duplicados e categoria sugerida —, e o `commit` manda só as linhas escolhidas, com o
 * `previewToken` opaco da prévia. Desfazer apaga o lote inteiro.
 *
 * Estas três chamadas não usam `apiRequest` porque ele sempre serializa JSON e não tem
 * `FormData`; o tratamento de erro é o mesmo: envelope do servidor, `ApiError` e resposta
 * validada pelo schema de saída.
 */

/**
 * Requisição da prévia: o arquivo é o do `<input type="file">`, e o mapeamento é o que a tela
 * detectou ou a pessoa escolheu (2.9).
 */
export interface FinanceImportPreviewRequest {
  readonly accountId: string;
  readonly format: FinanceImportFormat;
  readonly file: File;
  readonly mapping?: FinanceCsvMapping | undefined;
}

interface FinanceRequestOptions<T> {
  readonly method: 'POST' | 'DELETE';
  readonly path: string;
  /** Corpo JSON (commit e desfazer); ausente na prévia. */
  readonly body?: unknown;
  /** Corpo multipart (prévia); ausente no commit. */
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

/** Chamada da importação com a mesma validação de resposta dos outros clientes. */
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
    // `FormData` define o `boundary`; um `Content-Type` manual quebraria o envio.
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

/** `POST /finance/imports/preview`: conta, formato, arquivo e mapeamento opcional (2.9). */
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

/** `POST /finance/imports/commit`: grava as linhas escolhidas numa transação (2.9). */
export const commitFinanceImport = (input: FinanceImportCommitInput): Promise<FinanceImportBatch> =>
  financeRequest({
    method: 'POST',
    path: '/finance/imports/commit',
    body: input,
    schema: financeImportBatchSchema,
  });

/** `DELETE /finance/imports/:id`: apaga o lote inteiro (2.9). */
export const undoFinanceImport = (id: string): Promise<{ ok: true }> =>
  financeRequest({
    method: 'DELETE',
    path: `/finance/imports/${encodeURIComponent(id)}`,
    schema: financeDeleteResultSchema,
  });
