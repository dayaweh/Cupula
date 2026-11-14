import { EDITOR_MARKS, EDITOR_NODES, docToPlainText, editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import { Node } from '@tiptap/pm/model';
import { describe, expect, it } from 'vitest';

import { BLOCK_ID_NODE_TYPES, EDITOR_PENDING_NODES, createNoteSchema } from './extensions.ts';
import { isDocSupportedBySchema } from './extensions.ts';

/*
 * Mapa entre o vocabulário fechado do contrato (`EDITOR_NODES`/`EDITOR_MARKS`, seção 6.1) e as
 * extensões do TipTap (seção 2.2 e 9.4/D1).
 *
 * A regra é um-para-um: todo nó do contrato tem extensão, toda extensão tem nó no contrato. Os
 * nós de D2 (callout, toggle, colunas, imagem, arquivo, banco de dados e wikilink) ficam
 * declarados em `EDITOR_PENDING_NODES` e são contados como pendentes — quando a extensão
 * entrar, a lista tem de encolher na mesma tarefa, senão este teste falha.
 */

const schema = createNoteSchema();
const pending = new Set<string>(EDITOR_PENDING_NODES);
const blockIdTypes = new Set<string>(BLOCK_ID_NODE_TYPES);

/** UUID fixo e válido para o exemplo (o teste não depende de aleatoriedade). */
function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function paragraph(text: string, block: number): EditorDoc['content'][number] {
  return {
    type: 'paragraph',
    attrs: { blockId: blockId(block) },
    content: [{ type: 'text', text }],
  };
}

/**
 * Documento que cobre todo o vocabulário de D1: cada nó e cada marca que já têm extensão.
 * Também é o teste de atributos: se a extensão carregar atributo fora do contrato (por
 * exemplo `align` em célula ou `target` em link), `editorDocSchema` recusa.
 */
const VOCABULARY_DOC: EditorDoc = {
  type: 'doc',
  attrs: { version: 1 },
  content: [
    {
      type: 'heading',
      attrs: { blockId: blockId(1), level: 1 },
      content: [{ type: 'text', text: 'Título da seção' }],
    },
    {
      type: 'paragraph',
      attrs: { blockId: blockId(2) },
      content: [
        { type: 'text', text: 'Texto ' },
        {
          type: 'text',
          text: 'com marcas',
          marks: [{ type: 'bold' }, { type: 'italic' }, { type: 'strike' }, { type: 'underline' }],
        },
        { type: 'text', text: ' e ' },
        {
          type: 'text',
          text: 'destaque',
          marks: [{ type: 'highlight' }],
        },
        { type: 'text', text: ' e ' },
        { type: 'text', text: 'código', marks: [{ type: 'code' }] },
      ],
    },
    {
      type: 'paragraph',
      attrs: { blockId: blockId(3) },
      content: [
        {
          type: 'text',
          text: 'link',
          marks: [{ type: 'link', attrs: { href: 'https://example.test/nota', title: 'Exemplo' } }],
        },
        { type: 'hardBreak' },
        { type: 'text', text: 'segunda linha' },
      ],
    },
    {
      type: 'bulletList',
      attrs: { blockId: blockId(4) },
      content: [
        {
          type: 'listItem',
          content: [paragraph('primeiro item', 5)],
        },
        {
          type: 'listItem',
          content: [paragraph('segundo item', 6)],
        },
      ],
    },
    {
      type: 'orderedList',
      attrs: { blockId: blockId(7), start: 3 },
      content: [
        {
          type: 'listItem',
          content: [paragraph('item numerado', 8)],
        },
      ],
    },
    {
      type: 'taskList',
      attrs: { blockId: blockId(9) },
      content: [
        {
          type: 'taskItem',
          attrs: { checked: true },
          content: [paragraph('tarefa feita', 10)],
        },
        {
          type: 'taskItem',
          attrs: { checked: false },
          content: [paragraph('tarefa aberta', 11)],
        },
      ],
    },
    {
      type: 'blockquote',
      attrs: { blockId: blockId(12) },
      content: [paragraph('citação', 13)],
    },
    {
      type: 'codeBlock',
      attrs: { blockId: blockId(14), language: 'ts' },
      content: [{ type: 'text', text: 'const x = 1;' }],
    },
    { type: 'horizontalRule', attrs: { blockId: blockId(15) } },
    {
      type: 'table',
      attrs: { blockId: blockId(16) },
      content: [
        {
          type: 'tableRow',
          content: [
            {
              type: 'tableHeader',
              attrs: { colspan: 1, rowspan: 1, colwidth: null },
              content: [paragraph('coluna', 17)],
            },
            {
              type: 'tableCell',
              attrs: { colspan: 1, rowspan: 1, colwidth: null },
              content: [paragraph('célula', 18)],
            },
          ],
        },
      ],
    },
  ],
};

describe('mapa entre o contrato e as extensões do TipTap (D1)', () => {
  it('todo nó do contrato tem extensão, e toda extensão tem nó no contrato', () => {
    const expected = EDITOR_NODES.filter((name) => !pending.has(name)).sort();
    const actual = Object.keys(schema.nodes).sort();

    expect(actual).toEqual([...expected]);
  });

  it('nó declarado como pendente de D2 ainda não existe no schema', () => {
    for (const name of EDITOR_PENDING_NODES) {
      expect(schema.nodes[name], `${name} já tem extensão: tire de EDITOR_PENDING_NODES`).toBe(
        undefined,
      );
    }
  });

  it('as marcas do schema são exatamente EDITOR_MARKS', () => {
    expect(Object.keys(schema.marks).sort()).toEqual([...EDITOR_MARKS].sort());
  });

  it('EDITOR_PENDING_NODES é subconjunto de EDITOR_NODES, sem repetição', () => {
    expect(new Set(EDITOR_PENDING_NODES).size).toBe(EDITOR_PENDING_NODES.length);
    for (const name of EDITOR_PENDING_NODES) {
      expect(EDITOR_NODES).toContain(name);
    }
  });

  it('os nós de bloco carregam blockId e os nós de conteúdo não', () => {
    const blockIdInSchema = BLOCK_ID_NODE_TYPES.filter((name) => !pending.has(name));

    for (const name of blockIdInSchema) {
      const nodeType = schema.nodes[name];
      expect(nodeType, name).toBeDefined();
      expect(Object.keys(nodeType?.spec.attrs ?? {}), name).toContain('blockId');
    }

    const withoutBlockId = EDITOR_NODES.filter((name) => !pending.has(name)).filter(
      (name) => !blockIdTypes.has(name),
    );

    for (const name of withoutBlockId) {
      expect(Object.keys(schema.nodes[name]?.spec.attrs ?? {}), name).not.toContain('blockId');
    }
  });

  it('o documento do vocabulário de D1 sobrevive ao schema e passa no contrato', () => {
    expect(editorDocSchema.safeParse(VOCABULARY_DOC).success).toBe(true);

    const parsed = Node.fromJSON(schema, VOCABULARY_DOC);
    const roundTrip: unknown = parsed.toJSON();
    const validated = editorDocSchema.safeParse(roundTrip);

    expect(validated.success, JSON.stringify(validated.error?.issues)).toBe(true);
    expect(docToPlainText(VOCABULARY_DOC)).toContain('link');

    if (validated.success) {
      expect(docToPlainText(validated.data)).toBe(docToPlainText(VOCABULARY_DOC));
    }
  });

  it('documento com nó de D2 é reconhecido como não suportado (não some em silêncio)', () => {
    const withCallout: EditorDoc = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'callout',
          attrs: { blockId: blockId(20), tone: 'info' },
          content: [paragraph('aviso', 21)],
        },
      ],
    };

    expect(isDocSupportedBySchema(VOCABULARY_DOC, schema)).toBe(true);
    expect(isDocSupportedBySchema(withCallout, schema)).toBe(false);
  });
});
