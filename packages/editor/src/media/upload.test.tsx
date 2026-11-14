import { editorDocSchema } from '@cupula/contracts';
import type { EditorDoc, FileMeta } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import '@testing-library/jest-dom/vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createEmptyNoteDoc, createNoteExtensions } from '../extensions.ts';
import { NoteEditor } from '../note-editor.tsx';
import {
  MAX_NOTE_ATTACHMENTS,
  attachmentBlockJson,
  checkUploadLimits,
  countAttachmentBlocks,
  insertAttachmentBlocks,
  uploadFailureMessage,
  uploadNoteFile,
} from './upload.ts';

/*
 * Anexos no editor (contrato da fase 1, seções 2.10, 6.4, 9.4/D4 e resposta 5 do dono):
 * limites de 50 MiB e 200 anexos antes do envio, upload pela rota real `POST /api/v1/files`,
 * estado de envio em `aria-live` e inserção de `imageBlock`/`fileBlock`, com erro que não
 * deixa bloco quebrado.
 */

const FIXED_ID = '00000000-0000-4000-8000-000000000042';
const editors: Editor[] = [];

const FILE_META: FileMeta = {
  id: FIXED_ID,
  mime: 'image/png',
  size: 12,
  sha256: 'a'.repeat(64),
  originalName: 'foto.png',
  safeName: 'foto.png',
  disposition: 'inline',
  width: 640,
  height: 480,
  createdAt: 0,
  updatedAt: 0,
};

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

beforeEach(() => {
  Range.prototype.getClientRects = emptyRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
  Element.prototype.getClientRects = emptyRectList;
  Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
});

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

/** Arquivo com tamanho controlado sem alocar 50 MiB de memória no teste. */
function fileWithSize(name: string, size: number, mime = 'image/png'): File {
  const file = new File(['x'], name, { type: mime });
  Object.defineProperty(file, 'size', { value: size, configurable: true });
  return file;
}

function mountEditor(doc: EditorDoc): Editor {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: createNoteExtensions(),
    content: null,
    injectCSS: false,
  });
  editors.push(editor);
  editor.commands.setContent(editor.schema.nodeFromJSON(doc), { emitUpdate: false });
  return editor;
}

type DocBlock = EditorDoc['content'][number];

function paragraph(blockId: string, text: string): DocBlock {
  return {
    type: 'paragraph',
    attrs: { blockId },
    content: [{ type: 'text', text }],
  };
}

function docWithParagraphs(): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      paragraph('00000000-0000-4000-8000-000000000001', 'primeiro'),
      paragraph('00000000-0000-4000-8000-000000000002', 'segundo'),
    ],
  };
}

describe('limites antes do envio (seção 6.4)', () => {
  it('recusa arquivo acima de 50 MiB com mensagem clara', () => {
    const grande = fileWithSize('grande.bin', 50 * 1024 * 1024 + 1);
    const { accepted, rejected } = checkUploadLimits([grande], 0);

    expect(accepted).toEqual([]);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBe('tooLarge');
    expect(
      uploadFailureMessage(
        rejected[0] ?? {
          fileName: 'x',
          reason: 'failed',
          maxBytes: null,
          maxAttachments: null,
        },
      ),
    ).toContain('50 MB');
  });

  it('aceita arquivo de exatamente 50 MiB', () => {
    const limite = fileWithSize('limite.bin', 50 * 1024 * 1024);
    const { accepted, rejected } = checkUploadLimits([limite], 0);

    expect(accepted).toHaveLength(1);
    expect(rejected).toEqual([]);
  });

  it('recusa o 201º anexo e mantém os 200 primeiros', () => {
    const arquivos = [
      fileWithSize('a.png', 10),
      fileWithSize('b.png', 10),
      fileWithSize('c.png', 10),
    ];
    const { accepted, rejected } = checkUploadLimits(arquivos, MAX_NOTE_ATTACHMENTS - 1);

    expect(accepted.map((file) => file.name)).toEqual(['a.png']);
    expect(rejected.map((failure) => failure.reason)).toEqual(['tooMany', 'tooMany']);
    expect(
      uploadFailureMessage(
        rejected[0] ?? {
          fileName: 'x',
          reason: 'failed',
          maxBytes: null,
          maxAttachments: null,
        },
      ),
    ).toContain('200 anexos');
  });

  it('conta imageBlock e fileBlock do documento', () => {
    const doc: EditorDoc = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'imageBlock',
          attrs: { blockId: '00000000-0000-4000-8000-000000000010', fileId: FIXED_ID },
        },
        {
          type: 'fileBlock',
          attrs: { blockId: '00000000-0000-4000-8000-000000000011', fileId: FIXED_ID },
        },
        { type: 'paragraph', attrs: { blockId: '00000000-0000-4000-8000-000000000012' } },
      ],
    };
    const editor = mountEditor(doc);

    expect(countAttachmentBlocks(editor.state.doc)).toBe(2);
  });
});

describe('upload na rota real', () => {
  it('envia multipart no campo "file" com o cabeçalho da casa e valida a resposta', async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const fetchImpl = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push({ url, init });
      return Promise.resolve(
        new Response(JSON.stringify(FILE_META), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    };

    const file = new File(['foto'], 'foto.png', { type: 'image/png' });
    const result = await uploadNoteFile(file, { fetch: fetchImpl });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.file.id).toBe(FIXED_ID);

    const first = calls[0];
    expect(first?.url).toBe('/api/v1/files');
    expect(first?.init?.method).toBe('POST');
    expect(first?.init?.credentials).toBe('same-origin');
    expect(new Headers(first?.init?.headers).get('X-Cupula-Request')).toBe('1');

    const body = first?.init?.body;
    expect(body).toBeInstanceOf(FormData);
    if (body instanceof FormData) {
      const sent = body.get('file');
      expect(sent).toBeInstanceOf(File);
      if (sent instanceof File) expect(sent.name).toBe('foto.png');
    }
  });

  it('devolve falha (sem lançar) quando o servidor recusa', async () => {
    const fetchImpl = (): Promise<Response> =>
      Promise.resolve(
        new Response(JSON.stringify({ error: { code: 'payload_too_large' } }), { status: 413 }),
      );

    const result = await uploadNoteFile(new File(['x'], 'grande.bin'), { fetch: fetchImpl });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.failure.reason).toBe('failed');
      expect(uploadFailureMessage(result.failure)).toBe(
        'Não consegui enviar "grande.bin". Tente de novo.',
      );
    }
  });

  it('devolve falha quando a resposta não é o metadado do contrato', async () => {
    const fetchImpl = (): Promise<Response> =>
      Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 201 }));

    const result = await uploadNoteFile(new File(['x'], 'x.png'), { fetch: fetchImpl });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.failure.reason).toBe('invalidResponse');
  });

  it('devolve falha quando a rede cai', async () => {
    const fetchImpl = (): Promise<Response> => Promise.reject(new Error('offline'));

    const result = await uploadNoteFile(new File(['x'], 'x.png'), { fetch: fetchImpl });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.failure.reason).toBe('failed');
  });
});

describe('blocos de anexo', () => {
  it('imagem raster vira imageBlock; PDF, SVG e o resto viram fileBlock', () => {
    expect(
      attachmentBlockJson({ fileId: FIXED_ID, mime: 'image/png', name: 'foto.png' }).type,
    ).toBe('imageBlock');
    expect(
      attachmentBlockJson({ fileId: FIXED_ID, mime: 'application/pdf', name: 'a.pdf' }).type,
    ).toBe('fileBlock');
    expect(
      attachmentBlockJson({ fileId: FIXED_ID, mime: 'image/svg+xml', name: 'a.svg' }).type,
    ).toBe('fileBlock');
    expect(attachmentBlockJson({ fileId: FIXED_ID, mime: 'text/html', name: 'a.html' }).type).toBe(
      'fileBlock',
    );
  });

  it('insere depois do bloco do cursor, no ponto certo', () => {
    const editor = mountEditor(docWithParagraphs());
    editor.commands.setTextSelection(2);

    const inserted = insertAttachmentBlocks(
      editor,
      [{ fileId: FIXED_ID, mime: 'image/png', name: 'foto.png' }],
      editor.state.selection.from,
    );

    expect(inserted).toBe(true);
    const json = editor.getJSON();
    expect(json.content.map((node) => node.type)).toEqual(['paragraph', 'imageBlock', 'paragraph']);
    expect(editorDocSchema.safeParse(json).success).toBe(true);
  });

  it('substitui parágrafo vazio e deixa um parágrafo para o cursor', () => {
    const editor = mountEditor(createEmptyNoteDoc());

    const inserted = insertAttachmentBlocks(
      editor,
      [{ fileId: FIXED_ID, mime: 'application/pdf', name: 'contrato.pdf' }],
      editor.state.selection.from,
    );

    expect(inserted).toBe(true);
    const json = editor.getJSON();
    expect(json.content.map((node) => node.type)).toEqual(['fileBlock', 'paragraph']);
    expect(editorDocSchema.safeParse(json).success).toBe(true);
  });
});

describe('NoteEditor: colar arquivo (D4)', () => {
  function pasteFiles(surface: HTMLElement, files: readonly File[]): boolean {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files,
        items: [],
        types: [],
        getData: () => '',
      },
    });
    surface.dispatchEvent(event);
    return event.defaultPrevented;
  }

  function renderEditor(onUpload: (files: readonly File[]) => void) {
    const onSave = vi.fn<(doc: EditorDoc) => void>();
    const resolveFile = (fileId: string) =>
      fileId === FIXED_ID ? { name: 'foto.png', mime: 'image/png', size: FILE_META.size } : null;

    const view = render(
      <NoteEditor
        doc={createEmptyNoteDoc()}
        revision={1}
        onSave={onSave}
        onUpload={onUpload}
        labelledBy="titulo-da-nota"
        resolveFile={resolveFile}
      />,
    );

    return { onSave, ...view };
  }

  it('sobe, anuncia o envio em aria-live e insere imageBlock', async () => {
    const file = new File(['foto'], 'foto.png', { type: 'image/png' });
    let resolveUpload: (response: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => {
      resolveUpload = resolve;
    });
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      () => pending,
    );
    vi.stubGlobal('fetch', fetchMock);

    const onUpload = vi.fn<(files: readonly File[]) => void>();
    const { onSave } = renderEditor(onUpload);

    const surface = screen.getByRole('textbox');
    act(() => {
      expect(pasteFiles(surface, [file])).toBe(true);
    });

    expect(onUpload).toHaveBeenCalledTimes(1);
    expect(onUpload.mock.calls[0]?.[0]).toEqual([file]);
    expect(screen.getByRole('log')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('log')).toHaveTextContent('Enviando 1 arquivo');

    act(() => {
      resolveUpload(
        new Response(JSON.stringify(FILE_META), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });

    await waitFor(() => {
      expect(document.querySelector('figure.note-image img')).not.toBeNull();
    });

    const image = document.querySelector('figure.note-image img');
    expect(image?.getAttribute('src')).toBe(`/api/v1/files/${FIXED_ID}`);
    expect(screen.getByRole('log')).toHaveTextContent('1 arquivo anexado');

    const saved = onSave.mock.calls.at(-1)?.[0];
    expect(saved).toBeDefined();
    if (saved !== undefined) {
      expect(JSON.stringify(saved)).toContain('"type":"imageBlock"');
      expect(editorDocSchema.safeParse(saved).success).toBe(true);
    }
  });

  it('erro de upload mostra mensagem via i18n e não deixa bloco quebrado', async () => {
    const file = new File(['x'], 'quebrado.png', { type: 'image/png' });
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      () => Promise.resolve(new Response('falhou', { status: 500 })),
    );
    vi.stubGlobal('fetch', fetchMock);

    const onUpload = vi.fn<(files: readonly File[]) => void>();
    const { onSave } = renderEditor(onUpload);

    act(() => {
      pasteFiles(screen.getByRole('textbox'), [file]);
    });

    await waitFor(() => {
      expect(screen.getByRole('log')).toHaveTextContent(
        'Não consegui enviar "quebrado.png". Tente de novo.',
      );
    });

    expect(document.querySelectorAll('figure.note-image, .note-file-block')).toHaveLength(0);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('recusa acima de 50 MiB antes de chamar o servidor', () => {
    const grande = fileWithSize('grande.png', 50 * 1024 * 1024 + 1);
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      () => Promise.resolve(new Response('{}', { status: 201 })),
    );
    vi.stubGlobal('fetch', fetchMock);

    const onUpload = vi.fn<(files: readonly File[]) => void>();
    renderEditor(onUpload);

    act(() => {
      pasteFiles(screen.getByRole('textbox'), [grande]);
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(onUpload).not.toHaveBeenCalled();
    expect(screen.getByRole('log')).toHaveTextContent('passa de 50 MB');
    expect(document.querySelectorAll('figure.note-image, .note-file-block')).toHaveLength(0);
  });
});
