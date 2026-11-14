import { editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import { EditorContent, useEditor } from '@tiptap/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import './editor.css';
import { BlockHandle } from './block-handle.tsx';
import { createNoteExtensions, createNoteSchema, isDocSupportedBySchema } from './extensions.ts';
import type { PdfPreviewRenderer } from './nodes/file-block.ts';
import type { NoteFileResolver } from './nodes/file-info.ts';
import { SlashMenu, detectSlashTrigger } from './slash-menu.tsx';
import type { SlashTrigger } from './slash-menu.tsx';

/**
 * Editor de uma nota (contrato da fase 1, seções 2.1, 7.4, 7.5 e 9.4/IP2).
 *
 * - `doc` é a fonte da verdade vinda do servidor e `revision` diz de qual revisão ela é: o
 *   conteúdo só é reaplicado quando a revisão muda, para não atropelar quem está digitando
 *   (conflito entre abas é resolvido na tela, seção 7.4).
 * - Toda saída passa por `editorDocSchema`; documento fora do contrato não é entregue a
 *   `onSave` (melhor perder um evento do que gravar lixo no servidor).
 * - `injectCSS: false` sempre: a folha base vive em `editor.css` (CSP `style-src 'self'`, 6.5).
 * - Acessibilidade mínima da 7.5: `role="textbox"` (o próprio TipTap já põe), `aria-multiline`
 *   e `aria-labelledby` apontando para o título da nota, que quem renderiza é a tela.
 */

export interface NoteEditorProps {
  /** Documento validado pelo contrato; é a última versão conhecida do servidor. */
  readonly doc: EditorDoc;
  /** Revisão de `page_contents` a que `doc` corresponde (seção 2.7). */
  readonly revision: number;
  /** Chamado a cada edição com um documento que passou em `editorDocSchema`. */
  readonly onSave: (doc: EditorDoc) => void;
  /**
   * Upload de arquivo colado ou arrastado (seção 2.10). Faz parte da assinatura de IP2; o
   * caminho de colagem e arrasto entra em D4, que consome este prop.
   */
  readonly onUpload: (files: readonly File[]) => void;
  /** Nota na lixeira, versão antiga ou prévia: monta sem permitir edição. */
  readonly readOnly?: boolean | undefined;
  /** `id` do `h1` com o título da nota, para o `aria-labelledby` da 7.5. */
  readonly labelledBy?: string | undefined;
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
   * um `input type=file` e entrega os arquivos a `onUpload`; quem insere o bloco é o upload (D4).
   */
  readonly onPickImage?: (() => void) | undefined;
}

/** Atributos do elemento editável (o `.ProseMirror`). */
function surfaceAttributes(labelledBy: string | undefined): Record<string, string> {
  const attributes: Record<string, string> = {
    class: 'note-editor__surface',
    role: 'textbox',
    'aria-multiline': 'true',
  };

  if (labelledBy !== undefined && labelledBy.length > 0) {
    attributes['aria-labelledby'] = labelledBy;
  }

  return attributes;
}

export function NoteEditor(props: NoteEditorProps) {
  const {
    doc,
    revision,
    onSave,
    onUpload,
    readOnly = false,
    labelledBy,
    onCreateFromWikilink,
    onOpenPage,
    resolveFile,
    renderPdfPreview,
    onPickImage,
  } = props;

  const extensions = useMemo(
    () =>
      createNoteExtensions({
        onCreateFromWikilink,
        onOpenPage,
        resolveFile,
        renderPdfPreview,
      }),
    [onCreateFromWikilink, onOpenPage, resolveFile, renderPdfPreview],
  );
  const schema = useMemo(() => createNoteSchema(), []);
  const supported = isDocSupportedBySchema(doc, schema);

  const editor = useEditor({
    extensions,
    // O conteúdo real entra no efeito abaixo, já pelo schema do próprio editor.
    content: null,
    editable: !readOnly,
    injectCSS: false,
    editorProps: { attributes: surfaceAttributes(labelledBy) },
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

  // Comando "Imagem" do menu `/`: o bloco só é válido com `fileId` (seção 6.1), então o caminho é
  // escolher o arquivo e deixar o upload (D4) inserir o bloco com o id real.
  const pickImage = useCallback(() => {
    if (onPickImage !== undefined) {
      onPickImage();
      return;
    }

    if (typeof document === 'undefined') return;

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.hidden = true;
    input.addEventListener(
      'change',
      () => {
        const files = input.files === null ? [] : Array.from(input.files);
        input.remove();
        if (files.length > 0) onUpload(files);
      },
      { once: true },
    );
    document.body.append(input);
    input.click();
  }, [onPickImage, onUpload]);

  useEffect(() => {
    editor.setOptions({ editorProps: { attributes: surfaceAttributes(labelledBy) } });
  }, [editor, labelledBy]);

  if (!supported) {
    // O TipTap descarta nó desconhecido em silêncio; salvar depois disso apagaria conteúdo.
    // Todos os nós do contrato de D2 já têm extensão: cair aqui significa documento fora do
    // vocabulário fechado (ou de uma fase futura), e falhar é melhor do que perder conteúdo.
    throw new Error(
      'O documento tem blocos que o editor desta fase não conhece. Atualize a nota ou o app.',
    );
  }

  return (
    <div className="note-editor" data-read-only={readOnly} data-revision={revision}>
      <EditorContent editor={editor} />
      {readOnly ? null : <BlockHandle editor={editor} />}
      {readOnly || slash === null ? null : (
        <SlashMenu
          editor={editor}
          trigger={slash}
          onDismiss={dismissSlash}
          onPickImage={pickImage}
        />
      )}
    </div>
  );
}
