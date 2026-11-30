import { editorDocSchema } from '@cupula/contracts';
import type {
  EditorBlock,
  EditorDoc,
  PersonMentionResolved,
  PersonMentionTarget,
} from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import type { JSONContent } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorProps } from '@tiptap/pm/view';
import { EditorContent, useEditor } from '@tiptap/react';
import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import './editor.css';
import { BlockHandle } from './block-handle.tsx';
import { EditorToolbar } from './editor-toolbar.tsx';
import { createNoteExtensions, createNoteSchema, isDocSupportedBySchema } from './extensions.ts';
import { useBlobUrlCache } from './media/blob-cache.ts';
import {
  checkUploadLimits,
  countAttachmentBlocks,
  insertAttachmentBlocks,
  uploadFailureMessage,
  uploadNoteFile,
} from './media/upload.ts';
import type { AttachmentInsertion, UploadFailure } from './media/upload.ts';
import type { PdfPreviewRenderer } from './nodes/file-block.ts';
import type { NoteFileResolver } from './nodes/file-info.ts';
import { readStringAttribute } from './nodes/attributes.ts';
import { createNoteNodeLiveOptions } from './nodes/live-options.ts';
import type {
  NoteDatabaseApi,
  NoteDreamMentionTargetSearch,
  NoteLinkTargetSearch,
  NoteMentionTargetSearch,
} from './nodes/live-options.ts';
import { filesFromTransfer } from './paste.ts';
import { PersonMentionMenu, detectPersonMentionTrigger } from './person-mention-menu.tsx';
import type { PersonMentionTrigger } from './person-mention-menu.tsx';
import { SlashMenu, detectSlashTrigger } from './slash-menu.tsx';
import type { SlashTrigger } from './slash-menu.tsx';
import { WikilinkMenu, detectWikilinkTrigger } from './wikilink-menu.tsx';
import type { WikilinkTrigger } from './wikilink-menu.tsx';

export const KEYBOARD_HEIGHT_DELTA = 80;

export function keyboardOpened(previousHeight: number, nextHeight: number): boolean {
  return nextHeight < previousHeight - KEYBOARD_HEIGHT_DELTA;
}

export interface NoteEditorInsertRequest {
  readonly id: number;
  readonly blocks: readonly EditorBlock[];
}

export interface NoteEditorProps {
  readonly doc: EditorDoc;
  readonly revision: number;
  readonly onSave: (doc: EditorDoc) => void;
  readonly onUpload: (files: readonly File[]) => void;
  readonly readOnly?: boolean | undefined;
  readonly labelledBy?: string | undefined;
  readonly describedBy?: string | undefined;
  readonly insertRequest?: NoteEditorInsertRequest | undefined;
  readonly onCreateFromWikilink?: ((title: string) => void) | undefined;
  readonly onOpenPage?: ((pageId: string) => void) | undefined;
  readonly resolveFile?: NoteFileResolver | undefined;
  readonly renderPdfPreview?: PdfPreviewRenderer | undefined;
  readonly searchLinkTargets?: NoteLinkTargetSearch | undefined;
  readonly searchMentionTargets?: NoteMentionTargetSearch | undefined;
  readonly searchDreamMentionTargets?: NoteDreamMentionTargetSearch | undefined;
  readonly resolveMention?: ((personId: string) => PersonMentionResolved | null) | undefined;
  readonly onOpenPerson?: ((personId: string) => void) | undefined;
  readonly onCreatePerson?:
    ((name: string, onCreated: (person: PersonMentionTarget) => void) => void) | undefined;
  readonly databaseApi?: NoteDatabaseApi | undefined;
  readonly onPickImage?: (() => void) | undefined;
  readonly onPickFile?: (() => void) | undefined;
  readonly onError?: ((error: Error) => void) | undefined;
}

function surfaceAttributes(
  labelledBy: string | undefined,
  describedBy: string | undefined,
): Record<string, string> {
  const attributes: Record<string, string> = {
    class: 'note-editor__surface',
    role: 'textbox',
    'aria-multiline': 'true',
  };

  if (labelledBy !== undefined && labelledBy.length > 0) {
    attributes['aria-labelledby'] = labelledBy;
  }

  if (describedBy !== undefined && describedBy.length > 0) {
    attributes['aria-describedby'] = describedBy;
  }

  return attributes;
}

type FilesHandler = (files: readonly File[], pos: number) => void;

function attachmentMetadataSignature(
  doc: ProseMirrorNode,
  resolveFile: NoteFileResolver | undefined,
): string {
  const parts: string[] = [];

  doc.descendants((node) => {
    if (node.type.name !== 'imageBlock' && node.type.name !== 'fileBlock') return true;
    const fileId = readStringAttribute(node.attrs, 'fileId') ?? '';
    const info = fileId.length > 0 ? (resolveFile?.(fileId) ?? null) : null;
    parts.push(
      info === null ? `${fileId}:` : `${fileId}:${info.name}|${info.mime}|${String(info.size)}`,
    );
    return false;
  });

  return parts.join(';');
}

interface EditorSurfaceOptions {
  readonly labelledBy: string | undefined;
  readonly describedBy: string | undefined;
  readonly onFiles: FilesHandler | undefined;
}

function createEditorProps(options: EditorSurfaceOptions): EditorProps {
  const props: EditorProps = {
    attributes: surfaceAttributes(options.labelledBy, options.describedBy),
  };
  const { onFiles } = options;
  if (onFiles === undefined) return props;

  props.handlePaste = (view, event) => {
    const files = filesFromTransfer(event.clipboardData);
    if (files.length === 0) return false;
    event.preventDefault();
    onFiles(files, view.state.selection.from);
    return true;
  };

  props.handleDrop = (view, event, _slice, moved) => {
    if (moved) return false;
    const files = filesFromTransfer(event.dataTransfer);
    if (files.length === 0) return false;
    event.preventDefault();
    const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
    onFiles(files, coords === null ? view.state.selection.from : coords.pos);
    return true;
  };

  return props;
}

function NoteEditorLoadError(props: { readonly description: string; readonly readOnly: boolean }) {
  const translate = useT();

  return (
    <div className="note-editor" data-read-only={props.readOnly} data-load-error="true">
      <div className="note-editor__load-error" role="alert">
        <p className="note-editor__load-error-title">{translate('editor.loadError.title')}</p>
        <p className="note-editor__load-error-description">{props.description}</p>
      </div>
    </div>
  );
}

interface NoteEditorBoundaryProps {
  readonly fallback: ReactNode;
  readonly onError: ((error: Error) => void) | undefined;
  readonly children: ReactNode;
}

interface NoteEditorBoundaryState {
  readonly failed: boolean;
}

class NoteEditorBoundary extends Component<NoteEditorBoundaryProps, NoteEditorBoundaryState> {
  override state: NoteEditorBoundaryState = { failed: false };

  static getDerivedStateFromError(): NoteEditorBoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: Error): void {
    console.error('[cupula/editor] falha ao criar o editor; gravação bloqueada.', error);
    this.props.onError?.(error);
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function NoteEditor(props: NoteEditorProps) {
  const translate = useT();

  return (
    <NoteEditorBoundary
      onError={props.onError}
      fallback={
        <NoteEditorLoadError
          readOnly={props.readOnly ?? false}
          description={translate('editor.loadError.description')}
        />
      }
    >
      <NoteEditorSurface {...props} />
    </NoteEditorBoundary>
  );
}

function NoteEditorSurface(props: NoteEditorProps) {
  const {
    doc,
    revision,
    onSave,
    onUpload,
    readOnly = false,
    labelledBy,
    describedBy,
    insertRequest,
    onCreateFromWikilink,
    onOpenPage,
    resolveFile,
    renderPdfPreview,
    searchLinkTargets,
    searchMentionTargets,
    searchDreamMentionTargets,
    resolveMention,
    onOpenPerson,
    onCreatePerson,
    databaseApi,
    onPickImage,
    onPickFile,
    onError,
  } = props;

  const translate = useT();
  const [loadError, setLoadError] = useState<Error | null>(null);
  const saveBlocked = useRef(false);
  const alive = useRef(true);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const reportLoadError = useCallback((error: unknown) => {
    saveBlocked.current = true;
    const normalized = error instanceof Error ? error : new Error(String(error));
    console.error('[cupula/editor] falha ao carregar a nota; gravação bloqueada.', normalized);
    onErrorRef.current?.(normalized);
    queueMicrotask(() => {
      if (!alive.current) return;
      setLoadError(normalized);
    });
  }, []);

  const blobCache = useBlobUrlCache();
  const [liveOptions] = useState(() =>
    createNoteNodeLiveOptions({
      onCreateFromWikilink,
      onOpenPage,
      resolveFile,
      renderPdfPreview,
      blobCache,
      searchLinkTargets,
      searchMentionTargets,
      resolveMention,
      onOpenPerson,
      databaseApi,
    }),
  );
  const extensions = useMemo(
    () =>
      createNoteExtensions({
        liveOptions,
        blobCache,
      }),
    [liveOptions, blobCache],
  );
  const schema = useMemo(() => createNoteSchema(), []);
  const supported = isDocSupportedBySchema(doc, schema);

  const editor = useEditor({
    extensions,
    content: null,
    editable: !readOnly,
    injectCSS: false,
    editorProps: createEditorProps({ labelledBy, describedBy, onFiles: undefined }),
    onUpdate: ({ editor: current }) => {
      if (saveBlocked.current) return;

      const parsed = editorDocSchema.safeParse(current.getJSON());

      if (!parsed.success) {
        console.warn(
          '[cupula/editor] documento fora do contrato; salvamento descartado.',
          parsed.error.issues,
        );
        return;
      }

      onSave(parsed.data);
    },
  });

  const appliedRevision = useRef<number | null>(null);
  const appliedInsert = useRef<number | null>(null);
  const appliedFileSignature = useRef<string | null>(null);
  const dismissedSlash = useRef<{ readonly from: number; readonly to: number } | null>(null);
  const dismissedWikilink = useRef<{ readonly from: number; readonly to: number } | null>(null);
  const dismissedMention = useRef<{ readonly from: number; readonly to: number } | null>(null);
  const appliedMentionResolver = useRef(resolveMention);
  const [slash, setSlash] = useState<SlashTrigger | null>(null);
  const [wikilink, setWikilink] = useState<WikilinkTrigger | null>(null);
  const [mention, setMention] = useState<PersonMentionTrigger | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadInFlight = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    liveOptions.update({
      onCreateFromWikilink,
      onOpenPage,
      resolveFile,
      renderPdfPreview,
      blobCache,
      searchLinkTargets,
      searchMentionTargets,
      resolveMention,
      onOpenPerson,
      databaseApi,
    });
  }, [
    blobCache,
    liveOptions,
    onCreateFromWikilink,
    onOpenPage,
    renderPdfPreview,
    resolveFile,
    searchLinkTargets,
    searchMentionTargets,
    resolveMention,
    onOpenPerson,
    databaseApi,
  ]);

  useEffect(() => {
    if (readOnly) return;
    const viewport = window.visualViewport ?? null;
    if (viewport === null) return;

    let previousHeight = viewport.height;
    let frame: number | null = null;

    const onResize = (): void => {
      const height = viewport.height;
      if (keyboardOpened(previousHeight, height)) {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          frame = null;
          editor.commands.scrollIntoView();
        });
      }
      previousHeight = height;
    };

    viewport.addEventListener('resize', onResize);
    return () => {
      viewport.removeEventListener('resize', onResize);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [editor, readOnly]);

  useEffect(() => {
    if (!supported) {
      if (!saveBlocked.current) {
        reportLoadError(new Error(translate('editor.loadError.unsupported')));
      }
      return;
    }
    if (appliedRevision.current === revision) return;
    appliedRevision.current = revision;

    try {
      editor.commands.setContent(editor.schema.nodeFromJSON(doc), { emitUpdate: false });
    } catch (error) {
      reportLoadError(error);
      return;
    }

    saveBlocked.current = false;
    queueMicrotask(() => {
      if (!alive.current) return;
      setLoadError(null);
    });
  }, [doc, editor, reportLoadError, revision, supported, translate]);

  useEffect(() => {
    if (readOnly || insertRequest === undefined) return;
    if (appliedInsert.current === insertRequest.id) return;
    appliedInsert.current = insertRequest.id;
    const content = insertRequest.blocks.map((block) => block as unknown as JSONContent);
    editor
      .chain()
      .command(({ tr }) => {
        closeHistory(tr);
        return true;
      })
      .focus('end')
      .insertContent(content)
      .run();
  }, [editor, insertRequest, readOnly]);

  useEffect(() => {
    if (!supported) return;

    const signature = attachmentMetadataSignature(editor.state.doc, resolveFile);
    if (appliedFileSignature.current !== null && appliedFileSignature.current !== signature) {
      liveOptions.notify();
    }
    appliedFileSignature.current = signature;
  }, [doc, editor, liveOptions, resolveFile, revision, supported]);

  useEffect(() => {
    if (readOnly || !supported) return;

    type AnyTrigger = { readonly from: number; readonly to: number; readonly query: string };
    type DismissedRef = { current: { from: number; to: number } | null };

    function apply<T extends AnyTrigger>(
      next: T | null,
      dismissed: DismissedRef,
      set: (value: T | null | ((current: T | null) => T | null)) => void,
    ): void {
      if (next === null) {
        dismissed.current = null;
        set(null);
      } else if (
        dismissed.current !== null &&
        dismissed.current.from === next.from &&
        next.to >= dismissed.current.to
      ) {
        set(null);
      } else {
        dismissed.current = null;
        set((current) =>
          current !== null &&
          current.from === next.from &&
          current.to === next.to &&
          current.query === next.query
            ? current
            : next,
        );
      }
    }

    const sync = (): void => {
      const slashNext = detectSlashTrigger(editor);
      const wikilinkNext = searchLinkTargets === undefined ? null : detectWikilinkTrigger(editor);
      const mentionNext =
        searchMentionTargets === undefined && searchDreamMentionTargets === undefined
          ? null
          : detectPersonMentionTrigger(editor);

      let winner: 'slash' | 'wikilink' | 'mention' | null = null;
      let winnerFrom = -1;
      if (slashNext !== null) {
        winner = 'slash';
        winnerFrom = slashNext.from;
      }
      if (wikilinkNext !== null && wikilinkNext.from >= winnerFrom) {
        winner = 'wikilink';
        winnerFrom = wikilinkNext.from;
      }
      if (mentionNext !== null && mentionNext.from >= winnerFrom) {
        winner = 'mention';
        winnerFrom = mentionNext.from;
      }

      apply(slashNext !== null && winner === 'slash' ? slashNext : null, dismissedSlash, setSlash);
      apply(
        wikilinkNext !== null && winner === 'wikilink' ? wikilinkNext : null,
        dismissedWikilink,
        setWikilink,
      );
      apply(
        mentionNext !== null && winner === 'mention' ? mentionNext : null,
        dismissedMention,
        setMention,
      );
    };

    editor.on('update', sync);
    editor.on('selectionUpdate', sync);

    return () => {
      editor.off('update', sync);
      editor.off('selectionUpdate', sync);
    };
  }, [
    editor,
    readOnly,
    searchLinkTargets,
    searchMentionTargets,
    searchDreamMentionTargets,
    supported,
  ]);

  const dismissSlash = useCallback(() => {
    setSlash((current) => {
      if (current !== null) {
        dismissedSlash.current = { from: current.from, to: current.to };
      }
      return null;
    });
  }, []);

  const dismissWikilink = useCallback(() => {
    setWikilink((current) => {
      if (current !== null) {
        dismissedWikilink.current = { from: current.from, to: current.to };
      }
      return null;
    });
  }, []);

  const dismissMention = useCallback(() => {
    setMention((current) => {
      if (current !== null) {
        dismissedMention.current = { from: current.from, to: current.to };
      }
      return null;
    });
  }, []);

  useEffect(() => {
    if (appliedMentionResolver.current === resolveMention) return;
    appliedMentionResolver.current = resolveMention;
    liveOptions.notify();
  }, [liveOptions, resolveMention]);

  const handleAttachmentFiles = useCallback(
    async (files: readonly File[], pos: number | null): Promise<void> => {
      if (readOnly || files.length === 0) return;

      const existing = countAttachmentBlocks(editor.state.doc) + uploadInFlight.current;
      const { accepted, rejected } = checkUploadLimits(files, existing);

      const failures: string[] = rejected.map((failure: UploadFailure) =>
        uploadFailureMessage(failure, translate),
      );

      if (accepted.length === 0) {
        setUploadStatus(failures.join(' '));
        return;
      }

      onUpload(accepted);
      uploadInFlight.current += accepted.length;
      setUploading(true);
      setUploadStatus(translate('editor.upload.uploading', { count: accepted.length }));

      const insertions: AttachmentInsertion[] = [];

      for (const file of accepted) {
        try {
          const result = await uploadNoteFile(file);
          if (result.ok) {
            insertions.push({
              fileId: result.file.id,
              mime: result.file.mime,
              name: result.file.originalName,
            });
          } else {
            failures.push(uploadFailureMessage(result.failure, translate));
          }
        } catch {
          failures.push(
            uploadFailureMessage(
              { fileName: file.name, reason: 'failed', maxBytes: null, maxAttachments: null },
              translate,
            ),
          );
        } finally {
          uploadInFlight.current = Math.max(0, uploadInFlight.current - 1);
        }
      }

      if (insertions.length > 0) {
        let inserted = false;
        try {
          inserted = insertAttachmentBlocks(editor, insertions, pos);
        } catch {
          inserted = false;
        }
        if (!inserted) failures.push(translate('editor.upload.errorInsert'));
      }

      if (!alive.current) return;
      setUploading(false);
      setUploadStatus(
        failures.length > 0
          ? failures.join(' ')
          : translate('editor.upload.done', { count: insertions.length }),
      );
    },
    [editor, onUpload, readOnly, translate],
  );

  const onClipboardFiles = useCallback<FilesHandler>(
    (files, pos) => {
      void handleAttachmentFiles(files, pos);
    },
    [handleAttachmentFiles],
  );

  useEffect(() => {
    editor.setOptions({
      editorProps: createEditorProps({
        labelledBy,
        describedBy,
        onFiles: readOnly ? undefined : onClipboardFiles,
      }),
    });
  }, [describedBy, editor, labelledBy, onClipboardFiles, readOnly]);

  const pickFiles = useCallback(
    (kind: 'image' | 'file') => {
      if (kind === 'image' && onPickImage !== undefined) {
        onPickImage();
        return;
      }
      if (kind === 'file' && onPickFile !== undefined) {
        onPickFile();
        return;
      }

      if (typeof document === 'undefined') return;

      const input = document.createElement('input');
      input.type = 'file';
      input.accept = kind === 'image' ? 'image/*' : '*/*';
      input.multiple = true;
      input.hidden = true;
      input.addEventListener(
        'change',
        () => {
          const files = input.files === null ? [] : Array.from(input.files);
          input.remove();
          if (files.length > 0) void handleAttachmentFiles(files, editor.state.selection.from);
        },
        { once: true },
      );
      document.body.append(input);
      input.click();
    },
    [editor, handleAttachmentFiles, onPickFile, onPickImage],
  );

  if (!supported || loadError !== null) {
    return (
      <NoteEditorLoadError
        readOnly={readOnly}
        description={
          supported
            ? translate('editor.loadError.description')
            : translate('editor.loadError.unsupported')
        }
      />
    );
  }

  return (
    <div
      className="note-editor"
      data-read-only={readOnly}
      data-revision={revision}
      aria-busy={uploading}
    >
      {readOnly ? null : <EditorToolbar editor={editor} />}
      <EditorContent editor={editor} />
      <p className="note-editor__sr-only" role="log" aria-live="polite" aria-atomic="true">
        {uploadStatus ?? ''}
      </p>
      {readOnly ? null : <BlockHandle editor={editor} />}
      {readOnly || slash === null ? null : (
        <SlashMenu
          editor={editor}
          trigger={slash}
          onDismiss={dismissSlash}
          onPickImage={() => {
            pickFiles('image');
          }}
          onPickFile={() => {
            pickFiles('file');
          }}
        />
      )}
      {readOnly || wikilink === null || searchLinkTargets === undefined ? null : (
        <WikilinkMenu
          editor={editor}
          trigger={wikilink}
          searchLinkTargets={searchLinkTargets}
          onDismiss={dismissWikilink}
        />
      )}
      {readOnly ||
      mention === null ||
      (searchMentionTargets === undefined && searchDreamMentionTargets === undefined) ? null : (
        <PersonMentionMenu
          editor={editor}
          trigger={mention}
          {...(searchMentionTargets === undefined ? {} : { searchMentionTargets })}
          {...(searchDreamMentionTargets === undefined ? {} : { searchDreamMentionTargets })}
          onDismiss={dismissMention}
          {...(onCreatePerson === undefined ? {} : { onCreatePerson })}
        />
      )}
    </div>
  );
}
