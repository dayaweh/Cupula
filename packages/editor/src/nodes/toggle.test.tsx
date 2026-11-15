import { editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import { fireEvent, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';

import { createNoteExtensions } from '../extensions.ts';

/*
 * Bloco `details` (o "toggle", D2): `open` persistido no documento, botão com `aria-expanded` e
 * rótulo em pt-BR, resumo em texto real e JSON estável (seções 6.1 e 7.5).
 */

const editors: Editor[] = [];

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function detailsDoc(open: boolean): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'details',
        attrs: { blockId: blockId(1), open },
        content: [
          { type: 'detailsSummary', content: [{ type: 'text', text: 'Segredo' }] },
          {
            type: 'detailsContent',
            content: [
              {
                type: 'paragraph',
                attrs: { blockId: blockId(2) },
                content: [{ type: 'text', text: 'Conteúdo interno' }],
              },
            ],
          },
        ],
      },
      { type: 'paragraph', attrs: { blockId: blockId(3) } },
    ],
  };
}

function mount(content: EditorDoc): Editor {
  const element = document.createElement('div');
  document.body.append(element);

  const editor = new Editor({
    element,
    extensions: createNoteExtensions(),
    content: null,
    injectCSS: false,
  });
  editors.push(editor);
  editor.commands.setContent(editor.schema.nodeFromJSON(content), { emitUpdate: false });

  return editor;
}

/** Parágrafo comum, com texto e `blockId` do contrato. */
function paragraph(index: number, text: string): EditorDoc['content'][number] {
  return {
    type: 'paragraph',
    attrs: { blockId: blockId(index) },
    content: [{ type: 'text', text }],
  };
}

/** Toggle fechado com resumo e um parágrafo escondido. */
function toggle(index: number): EditorDoc['content'][number] {
  return {
    type: 'details',
    attrs: { blockId: blockId(index), open: false },
    content: [
      { type: 'detailsSummary', content: [{ type: 'text', text: 'Resumo do toggle' }] },
      {
        type: 'detailsContent',
        content: [paragraph(index + 1, 'Conteúdo escondido que seria perdido.')],
      },
    ],
  };
}

/** Tabela 1x2 no formato do contrato, com um toggle logo depois. */
function tableBlock(index: number): EditorDoc['content'][number] {
  return {
    type: 'table',
    attrs: { blockId: blockId(index) },
    content: [
      {
        type: 'tableRow',
        content: [
          {
            type: 'tableHeader',
            attrs: { colspan: 1, rowspan: 1, colwidth: null },
            content: [paragraph(index + 1, 'coluna')],
          },
          {
            type: 'tableCell',
            attrs: { colspan: 1, rowspan: 1, colwidth: null },
            content: [paragraph(index + 2, 'valor')],
          },
        ],
      },
    ],
  };
}

/** Documento salvo com o Toggle depois de outro bloco (QA-1-01). */
function docWithToggleAfter(block: EditorDoc['content'][number]): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [block, toggle(30), paragraph(33, 'Fim da nota.')],
  };
}

/** Carrega o documento como o `NoteEditor` faz: editor vazio e depois `setContent`. */
function load(doc: EditorDoc): Editor {
  return mount(doc);
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

describe('details/toggle (D2)', () => {
  it('mostra o resumo e um botão rotulado quando recolhido', () => {
    mount(detailsDoc(false));

    expect(screen.getByText('Segredo')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Bloco recolhível' })).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Expandir bloco' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('quando aberto, anuncia recolher e reflete o estado', () => {
    mount(detailsDoc(true));

    const button = screen.getByRole('button', { name: 'Recolher bloco' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Conteúdo interno')).toBeInTheDocument();
  });

  it('o clique grava `open` no documento', () => {
    const editor = mount(detailsDoc(false));

    fireEvent.click(screen.getByRole('button', { name: 'Expandir bloco' }));

    const json = editor.getJSON();
    const [first] = json.content;
    expect(first?.type).toBe('details');
    expect(first?.attrs).toEqual({ blockId: blockId(1), open: true });
    expect(editorDocSchema.safeParse(json).success).toBe(true);
    expect(screen.getByRole('button', { name: 'Recolher bloco' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('serializa e reparseia para o mesmo JSON', () => {
    const document = detailsDoc(true);
    const editor = mount(document);

    expect(editor.getJSON()).toEqual(document);
  });
});

describe('details/toggle ao carregar um documento salvo (QA-1-01)', () => {
  const variations: ReadonlyArray<readonly [string, EditorDoc['content'][number]]> = [
    [
      'título',
      {
        type: 'heading',
        attrs: { blockId: blockId(10), level: 1 },
        content: [{ type: 'text', text: 'Título do documento' }],
      },
    ],
    ['tabela', tableBlock(11)],
    [
      'citação',
      {
        type: 'blockquote',
        attrs: { blockId: blockId(14) },
        content: [paragraph(15, 'Trecho citado.')],
      },
    ],
    [
      'callout',
      {
        type: 'callout',
        attrs: { blockId: blockId(16), tone: 'info', emoji: null },
        content: [paragraph(17, 'Aviso do callout.')],
      },
    ],
  ];

  for (const [label, block] of variations) {
    it(`abre com o Toggle depois de ${label}`, () => {
      const document = docWithToggleAfter(block);

      const editor = load(document);

      expect(() => editor.getJSON()).not.toThrow();
      // Igualdade total já prova que o Toggle e o texto escondido continuam no documento (nada
      // foi apagado nem ganhou `blockId` novo ao carregar).
      expect(editor.getJSON()).toEqual(document);
    });
  }

  it('abre com o Toggle dentro de um callout', () => {
    const document: EditorDoc = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        paragraph(40, 'Antes do callout.'),
        {
          type: 'callout',
          attrs: { blockId: blockId(41), tone: 'warning', emoji: null },
          content: [toggle(42)],
        },
        // O `trailingNode` do StarterKit garante um parágrafo no fim; a nota salva também tem.
        paragraph(45, 'Depois do callout.'),
      ],
    };

    const editor = load(document);

    expect(editor.getJSON()).toEqual(document);
    expect(screen.getByText('Conteúdo escondido que seria perdido.')).toBeInTheDocument();
  });

  it('mantém o `blockId` do Toggle quando o estado aberto muda', () => {
    const document = docWithToggleAfter(paragraph(50, 'Parágrafo antes.'));
    const editor = load(document);

    fireEvent.click(screen.getByRole('button', { name: 'Expandir bloco' }));

    const [first, second] = editor.getJSON().content;
    expect(first?.type).toBe('paragraph');
    expect(second?.type).toBe('details');
    expect(second?.attrs).toMatchObject({ blockId: blockId(30), open: true });
    expect(editorDocSchema.safeParse(editor.getJSON()).success).toBe(true);
  });
});
