import { editorDocSchema } from '@cupula/contracts';
import type { EditorDoc, PersonMentionResolved, PersonMentionTarget } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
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
   * Busca de páginas do autocomplete do `[[ ]]` (`GET /pages/link-targets`). Sem ela o vínculo
   * ainda nasce ao digitar `[[título]]`, mas a lista de sugestões não abre.
   */
  readonly searchLinkTargets?: NoteLinkTargetSearch | undefined;
  /**
   * Busca de pessoas para o autocomplete do `@` (`GET /people/mention-targets`). Sem ela o
   * gatilho da menção não aparece (nota de cúpula não oferece pessoa).
   */
  readonly searchMentionTargets?: NoteMentionTargetSearch | undefined;
  /** Resolve o id da menção para nome, foto e estado (`GET /pages/:id/mentions`). */
  readonly resolveMention?: ((personId: string) => PersonMentionResolved | null) | undefined;
  /** Abre a pessoa do chip sem recarregar a tela. */
  readonly onOpenPerson?: ((personId: string) => void) | undefined;
  /** Convite "Criar pessoa" do menu da menção; recebe o nome digitado e avisa ao criar. */
  readonly onCreatePerson?:
    ((name: string, onCreated: (person: PersonMentionTarget) => void) => void) | undefined;
  /**
   * Campos e linhas do bloco "Banco de dados" (seções 2.3, 4.5 e 5.3). A tela liga as funções à
   * página; sem elas o bloco mostra só a configuração de visão guardada no documento.
   */
  readonly databaseApi?: NoteDatabaseApi | undefined;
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
  /**
   * Falha ao criar ou carregar o editor (QA-1-01). Recebe o erro uma vez; a partir daí o editor
   * mostra o estado de erro no lugar do documento e **nunca** chama `onSave` — gravar um
   * documento vazio por cima do conteúdo salvo é justamente a perda de dado que não pode haver.
   * A tela usa a prop para exibir o próprio aviso ou oferecer "tentar de novo".
   */
  readonly onError?: ((error: Error) => void) | undefined;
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

/**
 * Impressão digital dos metadados dos anexos que o documento usa. O editor só repinta os
 * blocos de imagem/arquivo quando ela muda — digitar não repinta (e não recarrega a prévia do
 * PDF, nem perde o cursor). O documento pode ter até 200 anexos (seção 6.4).
 */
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

/**
 * Estado visível de falha de carregamento (QA-1-01).
 *
 * Fica no lugar do documento enquanto o editor não consegue abrir o conteúdo salvo. Sem barra,
 * sem superfície editável e sem menu: nada do que a pessoa digitar aqui poderia ser salvo sem
 * gravar por cima da nota.
 */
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

/**
 * Rede de segurança da criação do editor (QA-1-01): se uma extensão ou o próprio `useEditor`
 * lançar durante o render, o erro vira estado de erro da nota em vez de derrubar a tela
 * inteira — e a tela recebe o erro por `onError`, sem nenhum `onSave` no caminho.
 *
 * Não leva `key` por revisão de propósito: trocar a `key` remontaria o editor a cada salvamento
 * (o autosave sobe a revisão) e a pessoa perderia o cursor. A tela que quiser tentar de novo
 * remonta o `NoteEditor` (é o que a tela da nota faz ao sair do estado de erro).
 */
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
    onCreateFromWikilink,
    onOpenPage,
    resolveFile,
    renderPdfPreview,
    searchLinkTargets,
    searchMentionTargets,
    resolveMention,
    onOpenPerson,
    onCreatePerson,
    databaseApi,
    onPickImage,
    onPickFile,
    onError,
  } = props;

  const translate = useT();
  /**
   * Documento que não carregou (QA-1-01). Enquanto `loadError` existe, o editor não é montado e
   * `onSave` fica bloqueado: gravar um documento vazio por cima da nota salva é perda de dado.
   */
  const [loadError, setLoadError] = useState<Error | null>(null);
  /** Trava de gravação; um `ref` porque o `onUpdate` do TipTap lê o valor fora do render. */
  const saveBlocked = useRef(false);
  /** Evita mexer no estado do React depois do desmonte (envio/carga podem terminar depois). */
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
    // Fora do corpo do efeito: o estado de erro aparece no próximo microtask, e o lint do React
    // não acusa `setState` síncrono em efeito (render em cascata).
    queueMicrotask(() => {
      if (!alive.current) return;
      setLoadError(normalized);
    });
  }, []);

  // Cache LRU de `blob:` dos anexos (seção 2.10): um por editor, revogado no desmonte.
  const blobCache = useBlobUrlCache();
  /**
   * Identidade estável das opções dos node views. O `useEditor` só chama `setOptions` e as
   * extensões nascem uma vez; sem este suporte, os blocos ficariam com o `resolveFile` do
   * primeiro render para sempre (o bug dos anexos sem metadados).
   */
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
    // O conteúdo real entra no efeito abaixo, já pelo schema do próprio editor.
    content: null,
    editable: !readOnly,
    injectCSS: false,
    editorProps: createEditorProps({ labelledBy, describedBy, onFiles: undefined }),
    onUpdate: ({ editor: current }) => {
      // Carga que falhou nunca vira gravação (QA-1-01): sem esta trava, o primeiro evento
      // depois do erro mandaria o documento vazio do editor para o autosave.
      if (saveBlocked.current) return;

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
  /** Arquivos aceitos que ainda não viraram bloco, contados no teto de 200 (seção 6.4). */
  const uploadInFlight = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Opções dos node views continuam atuais sem recriar o editor (metadados de anexo que chegam
  // depois, callbacks novos da tela, busca do `[[ ]]`).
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

  // Carga do documento salvo. Qualquer falha (schema, extensão, o `appendTransaction` do
  // Toggle que derrubava a nota antes do QA-1-01) vira estado de erro visível e bloqueia a
  // gravação; jamais segue com o documento vazio do editor.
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

    // Carga boa: a nota volta a poder ser salva (outra revisão pode ter falhado antes). O aviso
    // de erro some no próximo microtask, fora do corpo do efeito.
    saveBlocked.current = false;
    queueMicrotask(() => {
      if (!alive.current) return;
      setLoadError(null);
    });
  }, [doc, editor, reportLoadError, revision, supported, translate]);

  // Repinta imagem/arquivo somente quando o metadado dos anexos do documento muda. Digitar não
  // muda a impressão digital, então a prévia do PDF não recarrega e o cursor fica onde está.
  // Fica depois do `setContent` para a primeira leitura já ser do documento aberto.
  useEffect(() => {
    if (!supported) return;

    const signature = attachmentMetadataSignature(editor.state.doc, resolveFile);
    if (appliedFileSignature.current !== null && appliedFileSignature.current !== signature) {
      liveOptions.notify();
    }
    appliedFileSignature.current = signature;
  }, [doc, editor, liveOptions, resolveFile, revision, supported]);

  // Menu `/` (seção 9.4/D3), autocomplete do `[[ ]]` (seção 2.5) e menção `@` (seção 2.7):
  // observam digitação e movimento do cursor; o foco nunca sai do editor. Quando mais de um
  // gatilho aparece no mesmo bloco, vence o mais recente (o outro menu não pode agir sobre uma
  // faixa que já mudou).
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
        searchMentionTargets === undefined ? null : detectPersonMentionTrigger(editor);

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
  }, [editor, readOnly, searchLinkTargets, searchMentionTargets, supported]);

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

  // Documento fora do vocabulário fechado ou carga que falhou: o TipTap descartaria nós
  // desconhecidos em silêncio e o primeiro salvamento apagaria conteúdo. O estado de erro fica
  // no lugar do documento e a tela recebe o motivo por `onError` (QA-1-01).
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
      {readOnly || wikilink === null || searchLinkTargets === undefined ? null : (
        <WikilinkMenu
          editor={editor}
          trigger={wikilink}
          searchLinkTargets={searchLinkTargets}
          onDismiss={dismissWikilink}
        />
      )}
      {readOnly || mention === null || searchMentionTargets === undefined ? null : (
        <PersonMentionMenu
          editor={editor}
          trigger={mention}
          searchMentionTargets={searchMentionTargets}
          onDismiss={dismissMention}
          {...(onCreatePerson === undefined ? {} : { onCreatePerson })}
        />
      )}
    </div>
  );
}
