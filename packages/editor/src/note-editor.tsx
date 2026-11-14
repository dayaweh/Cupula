import { editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import type { EditorProps } from '@tiptap/pm/view';
import { EditorContent, useEditor } from '@tiptap/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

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
import { filesFromTransfer } from './paste.ts';
import { SlashMenu, detectSlashTrigger } from './slash-menu.tsx';
import type { SlashTrigger } from './slash-menu.tsx';

/**
 * Editor de uma nota (contrato da fase 1, seções 2.1, 7.4, 7.5, 7.6, 9.4/D4 e 9.4/IP2).
 *
 * - `doc` é a fonte da verdade vinda do servidor e `revision` diz de qual revisão ela é: o
 *   conteúdo só é reaplicado quando a revisão muda, para não atropelar quem está digitando
 *   (conflito entre abas é resolvido na tela, seção 7.4).
 * - Toda saída passa por `editorDocSchema`; documento fora do contrato não é entregue a
 *   `onSave` (melhor perder um evento do que gravar lixo no servidor).
 * - HTML colado passa por `NotePaste` (DOMPurify + `transformPastedHTML`) antes do parser;
 *   imagem de HTML colado é descartada, e arquivo do clipboard ou arrastado sobe por
 *   `media/upload.ts` (seções 2.10, 6.2 e 6.3).
 * - `injectCSS: false` sempre: a folha base vive em `editor.css` (CSP `style-src 'self'`, 6.5).
 * - Acessibilidade da 7.5: `role="textbox"` (o próprio TipTap já põe), `aria-multiline`,
 *   `aria-labelledby` apontando para o título da nota, `aria-describedby` opcional para o estado
 *   de salvamento, barra de formatação com `role="toolbar"` e link por `Mod+K`.
 * - Imagens usam o cache LRU de `blob:` (seção 2.10) criado aqui e revogado no desmonte.
 */

/** Diferença de altura do `visualViewport` que conta como teclado virtual aberto. */
export const KEYBOARD_HEIGHT_DELTA = 80;

/** O `visualViewport` encolheu o bastante para ser o teclado virtual? (seção 7.6) */
export function keyboardOpened(previousHeight: number, nextHeight: number): boolean {
  return nextHeight < previousHeight - KEYBOARD_HEIGHT_DELTA;
}

export interface NoteEditorProps {
  /** Documento validado pelo contrato; é a última versão conhecida do servidor. */
  readonly doc: EditorDoc;
  /** Revisão de `page_contents` a que `doc` corresponde (seção 2.7). */
  readonly revision: number;
  /** Chamado a cada edição com um documento que passou em `editorDocSchema`. */
  readonly onSave: (doc: EditorDoc) => void;
  /**
   * Aviso de upload (seção 2.10): recebe os arquivos aceitos pelos limites do cliente antes de
   * subirem. Quem insere os blocos é o próprio editor, com o `fileId` que o servidor devolveu.
   */
  readonly onUpload: (files: readonly File[]) => void;
  /** Nota na lixeira, versão antiga ou prévia: monta sem permitir edição. */
  readonly readOnly?: boolean | undefined;
  /** `id` do `h1` com o título da nota, para o `aria-labelledby` da 7.5. */
  readonly labelledBy?: string | undefined;
  /**
   * `id` do elemento com o estado de salvamento (`SaveStatus`), para o `aria-describedby` da
   * 7.5. Sem ele, o editor não descreve nada além do título.
   */
  readonly describedBy?: string | undefined;
  /** Cria a nota do `wikilink` sem `pageId` na hora (resposta 4 do dono). */
  readonly onCreateFromWikilink?: ((title: string) => void) | undefined;
  /** Abre a nota de um `wikilink` com `pageId` sem recarregar a página. */
  readonly onOpenPage?: ((pageId: string) => void) | undefined;
  /** Metadados de anexo por `fileId`, para os blocos de imagem e arquivo. */
  readonly resolveFile?: NoteFileResolver | undefined;
  /** Prévia de PDF (spike P1); sem ela, o cartão é o padrão. */
  readonly renderPdfPreview?: PdfPreviewRenderer | undefined;
  /**
   * Abre o seletor de arquivo do comando "Imagem" do menu `/` (seção 7.6). Sem ele, o editor cria
   * um `input type=file` e entrega os arquivos ao mesmo caminho de upload do colar/arrastar.
   */
  readonly onPickImage?: (() => void) | undefined;
  /**
   * Abre o seletor amplo do comando "Arquivo" (PDF, texto e o resto). Sem ele, o editor cria o
   * `input` com accept amplo; a câmera aparece pelo comando "Imagem".
   */
  readonly onPickFile?: (() => void) | undefined;
}

/** Atributos do elemento editável (o `.ProseMirror`). */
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

/** Recebe os arquivos do clipboard/arrasto com a posição onde o bloco deve entrar. */
type FilesHandler = (files: readonly File[], pos: number) => void;

interface EditorSurfaceOptions {
  readonly labelledBy: string | undefined;
  readonly describedBy: string | undefined;
  /** `undefined` desliga colar/arrastar (nota somente leitura). */
  readonly onFiles: FilesHandler | undefined;
}

/**
 * Props do ProseMirror. `handlePaste` só assume o evento quando há arquivo no clipboard; colagem
 * de texto e HTML segue o caminho normal (com `transformPastedHTML` da extensão `NotePaste`).
 * `handleDrop` ignora arrasto interno de bloco (`moved`), que é do `DragHandle`.
 */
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

export function NoteEditor(props: NoteEditorProps) {
  const {
    doc,
    revision,
    onSave,
    onUpload,
    readOnly = false,
    labelledBy,
    describedBy,
    onCreateFromWikilink,
    onOpenPage,
    resolveFile,
    renderPdfPreview,
    onPickImage,
    onPickFile,
  } = props;

  const translate = useT();
  // Cache LRU de `blob:` dos anexos (seção 2.10): um por editor, revogado no desmonte.
  const blobCache = useBlobUrlCache();
  const extensions = useMemo(
    () =>
      createNoteExtensions({
        onCreateFromWikilink,
        onOpenPage,
        resolveFile,
        renderPdfPreview,
        blobCache,
      }),
    [onCreateFromWikilink, onOpenPage, resolveFile, renderPdfPreview, blobCache],
  );
  const schema = useMemo(() => createNoteSchema(), []);
  const supported = isDocSupportedBySchema(doc, schema);

  const editor = useEditor({
    extensions,
    // O conteúdo real entra no efeito abaixo, já pelo schema do próprio editor.
    content: null,
    editable: !readOnly,
    injectCSS: false,
    editorProps: createEditorProps({ labelledBy, describedBy, onFiles: undefined }),
    onUpdate: ({ editor: current }) => {
      const parsed = editorDocSchema.safeParse(current.getJSON());

      if (!parsed.success) {
        // Não entrega à tela um documento que o servidor recusaria (seção 6.1).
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
  const dismissedSlash = useRef<{ readonly from: number; readonly to: number } | null>(null);
  const [slash, setSlash] = useState<SlashTrigger | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  /** Evita mexer no estado do React depois do desmonte (envio pode terminar depois). */
  const alive = useRef(true);
  /** Arquivos aceitos que ainda não viraram bloco, contados no teto de 200 (seção 6.4). */
  const uploadInFlight = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Teclado virtual (7.6): quando o `visualViewport` encolhe, o cursor pode ficar atrás do
  // teclado. Rola a seleção para a vista uma vez por resize, sem roubar o foco de quem digita.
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
    if (!supported) return;
    if (appliedRevision.current === revision) return;
    appliedRevision.current = revision;
    editor.commands.setContent(editor.schema.nodeFromJSON(doc), { emitUpdate: false });
  }, [doc, editor, revision, supported]);

  // Menu `/` (seção 9.4/D3): observa digitação e movimento do cursor; o foco nunca sai daqui.
  useEffect(() => {
    if (readOnly || !supported) return;

    const sync = (): void => {
      const next = detectSlashTrigger(editor);

      if (next === null) {
        dismissedSlash.current = null;
        setSlash(null);
        return;
      }

      const dismissed = dismissedSlash.current;
      if (dismissed !== null && dismissed.from === next.from && next.to >= dismissed.to) {
        setSlash(null);
        return;
      }

      dismissedSlash.current = null;
      setSlash((current) =>
        current !== null &&
        current.from === next.from &&
        current.to === next.to &&
        current.query === next.query
          ? current
          : next,
      );
    };

    editor.on('update', sync);
    editor.on('selectionUpdate', sync);

    return () => {
      editor.off('update', sync);
      editor.off('selectionUpdate', sync);
    };
  }, [editor, readOnly, supported]);

  const dismissSlash = useCallback(() => {
    setSlash((current) => {
      if (current !== null) {
        dismissedSlash.current = { from: current.from, to: current.to };
      }
      return null;
    });
  }, []);

  /**
   * Caminho único de anexo: confere os limites do cliente, avisa a tela (`onUpload`), sobe cada
   * arquivo por `POST /files` e insere `imageBlock`/`fileBlock` no ponto pedido. Falha de um
   * arquivo não impede os outros e nunca deixa bloco sem `fileId` — o bloco só nasce com o id que
   * o servidor devolveu (seções 2.10 e 6.1).
   */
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
          // Rede caiu no meio, resposta ilegível ou aborto: a mensagem é a mesma e o texto da
          // nota não é tocado.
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
          // Editor desmontado no meio do envio: nada foi inserido.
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

  // Mantém os atributos acessíveis e o caminho de colar/arrastar em sincronia com as props.
  useEffect(() => {
    editor.setOptions({
      editorProps: createEditorProps({
        labelledBy,
        describedBy,
        onFiles: readOnly ? undefined : onClipboardFiles,
      }),
    });
  }, [describedBy, editor, labelledBy, onClipboardFiles, readOnly]);

  // Comando "Imagem"/"Arquivo" do menu `/`: o bloco só é válido com `fileId` (seção 6.1), então o
  // caminho é escolher o arquivo e deixar o upload inserir o bloco com o id real. No celular o
  // `accept` de imagem abre câmera/galeria; o de arquivo é amplo (PDF, texto, o resto).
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

  if (!supported) {
    // O TipTap descarta nó desconhecido em silêncio; salvar depois disso apagaria conteúdo.
    // Todos os nós do contrato de D2 já têm extensão: cair aqui significa documento fora do
    // vocabulário fechado (ou de uma fase futura), e falhar é melhor do que perder conteúdo.
    throw new Error(
      'O documento tem blocos que o editor desta fase não conhece. Atualize a nota ou o app.',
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
      {/* Estado do envio de anexos: só leitor de tela vê, o resultado visível é o bloco. */}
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
    </div>
  );
}
