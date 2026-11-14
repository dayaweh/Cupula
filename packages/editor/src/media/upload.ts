import { fileMetaSchema, MAX_FILE_BYTES, NOTE_LIMITS } from '@cupula/contracts';
import type { FileMeta } from '@cupula/contracts';
import { formatBytes, t } from '@cupula/i18n';
import type { Translate } from '@cupula/i18n';
import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode, Schema } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';

import { isRasterImageMime } from '../nodes/file-info.ts';

/**
 * Upload de anexos colados ou arrastados (contrato da fase 1, seções 2.10, 6.3, 6.4, 9.4/D4 e
 * resposta 5 do dono na seção 11).
 *
 * O formato é o da fase 0, sem invenção: `POST /api/v1/files` com multipart no campo `file` e
 * resposta `fileMetaSchema` (ver `apps/server/src/routes/files.ts`). O servidor continua sendo
 * a barreira real — tipo por magic bytes, 40 megapixels de imagem e 50 MiB por arquivo; aqui os
 * mesmos 50 MiB e o teto de 200 anexos por nota são conferidos antes, para a pessoa receber uma
 * mensagem clara em vez de um `413` depois de esperar o envio.
 */

/** Rota real do upload (mesma origem). */
export const NOTE_FILES_ENDPOINT = '/api/v1/files';

/** Cabeçalho que o servidor exige em toda alteração (defesa contra CSRF, fase 0). */
export const NOTE_REQUEST_HEADER = 'X-Cupula-Request';

/** Teto de anexos por nota (seção 6.4). O servidor valida de novo pelo serviço de arquivos. */
export const MAX_NOTE_ATTACHMENTS = 200;

/** Teto por arquivo, o mesmo da fase 0 (50 MiB). */
export const MAX_ATTACHMENT_BYTES = MAX_FILE_BYTES;

/** Por que um arquivo não foi enviado. */
export type UploadFailureReason = 'tooLarge' | 'tooMany' | 'failed' | 'invalidResponse';

/** Falha de um arquivo específico, já separada do sucesso dos outros. */
export interface UploadFailure {
  readonly fileName: string;
  readonly reason: UploadFailureReason;
  /** Preenchido em `tooLarge`; `null` nos demais. */
  readonly maxBytes: number | null;
  /** Preenchido em `tooMany`; `null` nos demais. */
  readonly maxAttachments: number | null;
}

/** Resultado do envio de um arquivo. */
export type UploadFileResult =
  | { readonly ok: true; readonly file: FileMeta }
  | { readonly ok: false; readonly failure: UploadFailure };

/** O que sobrou de um lote depois da conferência de limites. */
export interface UploadLimitResult {
  readonly accepted: readonly File[];
  readonly rejected: readonly UploadFailure[];
}

export interface UploadLimitOptions {
  readonly maxBytes?: number | undefined;
  readonly maxAttachments?: number | undefined;
}

export interface NoteUploadOptions {
  readonly signal?: AbortSignal | undefined;
  /** Injeção para teste; em produção é o `fetch` do navegador. */
  readonly fetch?: typeof fetch | undefined;
}

/** Mensagem de uma falha, no idioma corrente (i18n, seção 7 do contrato). */
export function uploadFailureMessage(failure: UploadFailure, translate: Translate = t): string {
  switch (failure.reason) {
    case 'tooLarge':
      return translate('editor.upload.errorTooLarge', {
        name: failure.fileName,
        size: formatBytes(failure.maxBytes ?? MAX_ATTACHMENT_BYTES),
      });
    case 'tooMany':
      return translate('editor.upload.errorTooMany', {
        max: failure.maxAttachments ?? MAX_NOTE_ATTACHMENTS,
      });
    case 'failed':
    case 'invalidResponse':
      return translate('editor.upload.errorFailed', { name: failure.fileName });
  }
}

function failureOf(
  fileName: string,
  reason: UploadFailureReason,
  options: { maxBytes?: number; maxAttachments?: number } = {},
): UploadFailure {
  return {
    fileName,
    reason,
    maxBytes: options.maxBytes ?? null,
    maxAttachments: options.maxAttachments ?? null,
  };
}

/**
 * Confere os limites no cliente, antes de qualquer envio: 50 MiB por arquivo e 200 anexos por
 * nota (contando os que já estão na nota e os que já aceitamos nesta chamada). Os recusados saem
 * com o motivo, para a mensagem citar o arquivo e o limite.
 */
export function checkUploadLimits(
  files: readonly File[],
  existingAttachments: number,
  options: UploadLimitOptions = {},
): UploadLimitResult {
  const maxBytes = options.maxBytes ?? MAX_ATTACHMENT_BYTES;
  const maxAttachments = options.maxAttachments ?? MAX_NOTE_ATTACHMENTS;
  const existing = Number.isFinite(existingAttachments)
    ? Math.max(0, Math.trunc(existingAttachments))
    : 0;

  const accepted: File[] = [];
  const rejected: UploadFailure[] = [];

  for (const file of files) {
    if (file.size > maxBytes) {
      rejected.push(failureOf(file.name, 'tooLarge', { maxBytes }));
      continue;
    }
    if (existing + accepted.length >= maxAttachments) {
      rejected.push(failureOf(file.name, 'tooMany', { maxAttachments }));
      continue;
    }
    accepted.push(file);
  }

  return { accepted, rejected };
}

/** Quantos anexos visualmente presentes a nota já tem (`imageBlock` + `fileBlock`). */
export function countAttachmentBlocks(doc: ProseMirrorNode): number {
  let count = 0;
  doc.descendants((node) => {
    if (node.type.name === 'imageBlock' || node.type.name === 'fileBlock') count += 1;
    return true;
  });
  return count;
}

/** Anexo que já subiu e vai virar bloco. */
export interface AttachmentInsertion {
  readonly fileId: string;
  readonly mime: string;
  readonly name: string;
}

/**
 * JSON do bloco para um anexo: imagem raster vira `imageBlock`; PDF, SVG e o resto viram
 * `fileBlock` (seções 2.10 e 6.3). O `blockId` é preenchido pelo `UniqueID` na transação.
 *
 * A decisão usa o MIME devolvido pelo servidor — que veio dos magic bytes, não do cliente. Um
 * arquivo que se declarava imagem e é HTML vira `fileBlock`; se o servidor disser raster, aí sim
 * vira `<img>` (e o `imageBlock` ainda recusa SVG).
 */
export function attachmentBlockJson(insertion: AttachmentInsertion): JSONContent {
  if (isRasterImageMime(insertion.mime)) {
    const alt = insertion.name.slice(0, NOTE_LIMITS.alt);
    return { type: 'imageBlock', attrs: { fileId: insertion.fileId, alt } };
  }
  return { type: 'fileBlock', attrs: { fileId: insertion.fileId } };
}

/** Parágrafo de reserva depois do último bloco, para o cursor ter onde ficar. */
function appendTrailingParagraph(tr: Transaction, end: number, schema: Schema): void {
  const paragraph = schema.nodes['paragraph'];
  if (paragraph === undefined) return;
  if (end < tr.doc.content.size) return;

  const $end = tr.doc.resolve(end);
  const nodeAfter = $end.nodeAfter;
  if (nodeAfter !== null && nodeAfter.isTextblock) return;
  tr.insert(tr.doc.content.size, paragraph.create());
}

function nodesSize(nodes: readonly ProseMirrorNode[]): number {
  return nodes.reduce((total, node) => total + node.nodeSize, 0);
}

/**
 * Insere os blocos de anexo no ponto pedido (posição da colagem ou do arrasto). O ponto é
 * ajustado para uma fronteira de bloco: no meio de um parágrafo com texto, o anexo entra logo
 * depois dele; num parágrafo vazio, ele ocupa o lugar do parágrafo, para a nota não abrir com
 * uma linha em branco. Devolve `false` quando nada foi inserido — quem chama avisa a pessoa em
 * vez de deixar bloco quebrado.
 */
export function insertAttachmentBlocks(
  editor: Editor,
  insertions: readonly AttachmentInsertion[],
  pos: number | null,
): boolean {
  if (insertions.length === 0) return false;

  const { state, view } = editor;
  const { doc, schema } = state;

  let nodes: ProseMirrorNode[];
  try {
    nodes = insertions.map((insertion) => schema.nodeFromJSON(attachmentBlockJson(insertion)));
  } catch {
    return false;
  }

  const tr = state.tr;

  try {
    const requested = pos === null ? state.selection.from : pos;
    const at = Math.min(Math.max(requested, 0), doc.content.size);
    const $at = doc.resolve(at);
    let end: number;

    if ($at.parent.inlineContent && $at.depth > 0) {
      if ($at.parent.content.size === 0) {
        const before = $at.before($at.depth);
        const after = $at.after($at.depth);
        tr.replaceWith(before, after, nodes);
        end = before + nodesSize(nodes);
      } else {
        const after = $at.after($at.depth);
        tr.insert(after, nodes);
        end = after + nodesSize(nodes);
      }
    } else {
      tr.insert(at, nodes);
      end = at + nodesSize(nodes);
    }

    appendTrailingParagraph(tr, end, schema);
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(end, tr.doc.content.size))));
    tr.scrollIntoView();
    view.dispatch(tr);
    return true;
  } catch {
    return false;
  }
}

/** Corpo da resposta como dado não confiável; JSON inválido vira `undefined`. */
async function readJson(response: Response): Promise<unknown> {
  try {
    const data: unknown = await response.json();
    return data;
  } catch {
    return undefined;
  }
}

/**
 * Sobe um arquivo por `POST /api/v1/files`. Nunca lança por falha de rede ou resposta ruim:
 * devolve `{ ok: false }` com o motivo, e quem chama decide a mensagem. `AbortError` é
 * propagado para o cancelamento funcionar (o editor não aborta nesta fase).
 */
export async function uploadNoteFile(
  file: File,
  options: NoteUploadOptions = {},
): Promise<UploadFileResult> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return {
      ok: false,
      failure: failureOf(file.name, 'tooLarge', { maxBytes: MAX_ATTACHMENT_BYTES }),
    };
  }

  const form = new FormData();
  form.append('file', file, file.name);

  const doFetch = options.fetch ?? globalThis.fetch;
  const init: RequestInit = {
    method: 'POST',
    body: form,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json', [NOTE_REQUEST_HEADER]: '1' },
  };
  if (options.signal !== undefined) init.signal = options.signal;

  let response: Response;
  try {
    response = await doFetch(NOTE_FILES_ENDPOINT, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    return { ok: false, failure: failureOf(file.name, 'failed') };
  }

  if (!response.ok) {
    return { ok: false, failure: failureOf(file.name, 'failed') };
  }

  const parsed = fileMetaSchema.safeParse(await readJson(response));
  if (!parsed.success) {
    return { ok: false, failure: failureOf(file.name, 'invalidResponse') };
  }

  return { ok: true, file: parsed.data };
}
