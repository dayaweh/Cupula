import type { PageLinkTarget, PersonMentionResolved, PersonMentionTarget } from '@cupula/contracts';
import type {
  FileMeta,
  NoteDbFieldList,
  NoteDbFieldReplaceInput,
  NoteDbRow,
  NoteDbRowInput,
  NoteDbRowList,
  NoteDbRowUpdateInput,
} from '@cupula/contracts';

import type { BlobUrlCache } from '../media/blob-cache.ts';
import type { PdfPreviewRenderer } from './file-block.ts';
import type { NoteFileResolver } from './file-info.ts';

/**
 * Opções "vivas" dos blocos que dependem de dados de fora do documento (contrato da fase 1,
 * seções 2.10 e 2.5).
 *
 * O `useEditor` do TipTap só aplica `setOptions` (não recria as extensões) e o node view nasce
 * uma vez por bloco. Se ele guardasse a função recebida na criação, o bloco continuaria com o
 * `resolveFile` do primeiro render — metadados que chegam depois (React Query de
 * `GET /files/:id/meta`) nunca apareceriam. Por isso as extensões recebem este objeto de
 * identidade estável: os node views leem `values()` a cada pintura e assinam `subscribe` para
 * repintar quando a tela avisar que os metadados mudaram (`notify`).
 */

/** Busca de páginas para o autocomplete do `[[ ]]` (contrato, seção 5.1). */
export type NoteLinkTargetSearch = (
  term: string,
  signal?: AbortSignal,
) => Promise<readonly PageLinkTarget[]>;

export type NoteMentionTargetSearch = (
  term: string,
  signal?: AbortSignal,
) => Promise<readonly PersonMentionTarget[]>;

/**
 * Campos e linhas do bloco "Banco de dados" (contrato da fase 1, seções 2.3, 4.5 e 5.3).
 *
 * A tela injeta as funções já ligadas à página; o pacote do editor nunca importa a API do app,
 * o domínio ou o servidor. O `blockId` é sempre o do nó, então a mesma API serve a todos os
 * blocos da nota.
 */
export interface NoteDatabaseApi {
  readonly listFields: (blockId: string) => Promise<NoteDbFieldList>;
  readonly saveFields: (
    blockId: string,
    input: NoteDbFieldReplaceInput,
  ) => Promise<NoteDbFieldList>;
  readonly listRows: (blockId: string, cursor?: string) => Promise<NoteDbRowList>;
  readonly createRow: (blockId: string, input: NoteDbRowInput) => Promise<NoteDbRow>;
  readonly updateRow: (
    blockId: string,
    rowId: string,
    input: NoteDbRowUpdateInput,
  ) => Promise<NoteDbRow>;
  readonly deleteRow: (blockId: string, rowId: string) => Promise<unknown>;
  /**
   * Sobe um arquivo pelo mesmo caminho dos anexos da nota (`POST /files` com `pageId`) e devolve
   * os metadados. O campo do tipo `file` usa isto para deixar de depender de colar um id
   * (QA-1-15). Sem esta função, o bloco mostra o id em texto (modelos e leitura).
   */
  readonly uploadFile?: ((file: File) => Promise<FileMeta>) | undefined;
}

/** Valores que podem mudar sem recriar o editor. */
export interface NoteNodeLiveValues {
  readonly resolveFile?: NoteFileResolver | undefined;
  readonly renderPdfPreview?: PdfPreviewRenderer | undefined;
  readonly blobCache?: BlobUrlCache | undefined;
  readonly loadBlob?: ((fileId: string) => Promise<Blob>) | undefined;
  readonly searchLinkTargets?: NoteLinkTargetSearch | undefined;
  readonly searchMentionTargets?: NoteMentionTargetSearch | undefined;
  readonly resolveMention?: ((personId: string) => PersonMentionResolved | null) | undefined;
  readonly onOpenPerson?: ((personId: string) => void) | undefined;
  readonly onCreateFromWikilink?: ((title: string) => void) | undefined;
  readonly onOpenPage?: ((pageId: string) => void) | undefined;
  readonly databaseApi?: NoteDatabaseApi | undefined;
}

/** Suporte estável e observável às opções dos node views. */
export interface NoteNodeLiveOptions {
  /** Valores atuais; os node views chamam isto na hora de pintar, nunca guardam o resultado. */
  values(): NoteNodeLiveValues;
  /** Troca os valores sem avisar ninguém (o próximo `notify` repinta). */
  update(patch: NoteNodeLiveValues): void;
  /** Assina repinturas; devolve a função de cancelamento. */
  subscribe(listener: () => void): () => void;
  /** Repinta todos os blocos assinantes com o documento atual deles. */
  notify(): void;
}

/** Cria o suporte estável a partir das opções iniciais (normalmente as do primeiro render). */
export function createNoteNodeLiveOptions(initial: NoteNodeLiveValues = {}): NoteNodeLiveOptions {
  let current: NoteNodeLiveValues = initial;
  const listeners = new Set<() => void>();

  return {
    values: () => current,
    update: (patch) => {
      current = { ...current, ...patch };
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify: () => {
      for (const listener of listeners) listener();
    },
  };
}
