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

export type NoteLinkTargetSearch = (
  term: string,
  signal?: AbortSignal,
) => Promise<readonly PageLinkTarget[]>;

export type NoteMentionTargetSearch = (
  term: string,
  signal?: AbortSignal,
) => Promise<readonly PersonMentionTarget[]>;

export interface NoteDreamMentionTarget {
  readonly id: string;
  readonly title: string;
  readonly thumbFileId: string | null;
}

export type NoteDreamMentionTargetSearch = (
  term: string,
  signal?: AbortSignal,
) => Promise<readonly NoteDreamMentionTarget[]>;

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
  readonly uploadFile?: ((file: File) => Promise<FileMeta>) | undefined;
}

export interface NoteNodeLiveValues {
  readonly resolveFile?: NoteFileResolver | undefined;
  readonly renderPdfPreview?: PdfPreviewRenderer | undefined;
  readonly blobCache?: BlobUrlCache | undefined;
  readonly loadBlob?: ((fileId: string) => Promise<Blob>) | undefined;
  readonly searchLinkTargets?: NoteLinkTargetSearch | undefined;
  readonly searchMentionTargets?: NoteMentionTargetSearch | undefined;
  readonly searchDreamMentionTargets?: NoteDreamMentionTargetSearch | undefined;
  readonly resolveMention?: ((personId: string) => PersonMentionResolved | null) | undefined;
  readonly onOpenPerson?: ((personId: string) => void) | undefined;
  readonly onCreateFromWikilink?: ((title: string) => void) | undefined;
  readonly onOpenPage?: ((pageId: string) => void) | undefined;
  readonly databaseApi?: NoteDatabaseApi | undefined;
}

export interface NoteNodeLiveOptions {
  values(): NoteNodeLiveValues;
  update(patch: NoteNodeLiveValues): void;
  subscribe(listener: () => void): () => void;
  notify(): void;
}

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
