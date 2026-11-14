import { EDITOR_MARKS, EDITOR_NODES, docToPlainText, editorDocSchema } from '@cupula/contracts';
import type { EditorBlock, EditorDoc } from '@cupula/contracts';
import { Node } from '@tiptap/pm/model';
import { describe, expect, it } from 'vitest';

import { BLOCK_ID_NODE_TYPES, EDITOR_PENDING_NODES, createNoteSchema } from './extensions.ts';
import { isDocSupportedBySchema } from './extensions.ts';

/*
 * Mapa entre o vocabulário fechado do contrato (`EDITOR_NODES`/`EDITOR_MARKS`, seção 6.1) e as
 * extensões do TipTap (seções 2.2, 9.4/D1 e 9.4/D2).
 *
 * A regra é um-para-um: todo nó do contrato tem extensão, toda extensão tem nó no contrato.
 * `EDITOR_PENDING_NODES` ficou vazio quando D2 entregou os blocos próprios; este teste exige que
 * continue vazio e que cada nó serialize e reparseie para o mesmo JSON.
 */

const schema = createNoteSchema();
const pending = new Set<string>(EDITOR_PENDING_NODES);
const blockIdTypes = new Set<string>(BLOCK_ID_NODE_TYPES);

/** UUID fixo e válido para o exemplo (o teste não depende de aleatoriedade). */
function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function paragraph(text: string, block: number): EditorBlock {
  return {
    type: 'paragraph',
    attrs: { blockId: blockId(block) },
    content: [{ type: 'text', text }],
  };
}

/**
 * Documento que cobre todo o vocabulário do contrato. Também é o teste de atributos: se a
 * extensão carregar atributo fora do contrato (por exemplo `align` em célula ou `target` em
 * link), `editorDocSchema` recusa.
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
        { type: 'text', text: 'destaque', marks: [{ type: 'highlight' }] },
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
        { type: 'listItem', content: [paragraph('primeiro item', 5)] },
        { type: 'listItem', content: [paragraph('segundo item', 6)] },
      ],
    },
    {
      type: 'orderedList',
      attrs: { blockId: blockId(7), start: 3 },
      content: [{ type: 'listItem', content: [paragraph('item numerado', 8)] }],
    },
    {
      type: 'taskList',
      attrs: { blockId: blockId(9) },
      content: [
        { type: 'taskItem', attrs: { checked: true }, content: [paragraph('tarefa feita', 10)] },
        { type: 'taskItem', attrs: { checked: false }, content: [paragraph('tarefa aberta', 11)] },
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
      type: 'callout',
      attrs: { blockId: blockId(16), tone: 'warning', emoji: '⚠️' },
      content: [paragraph('aviso', 17)],
    },
    {
      type: 'details',
      attrs: { blockId: blockId(18), open: true },
      content: [
        { type: 'detailsSummary', content: [{ type: 'text', text: 'Resumo do bloco' }] },
        { type: 'detailsContent', content: [paragraph('conteúdo recolhível', 19)] },
      ],
    },
    {
      type: 'columns',
      attrs: { blockId: blockId(20) },
      content: [
        { type: 'column', attrs: { width: 6 }, content: [paragraph('esquerda', 21)] },
        { type: 'column', attrs: { width: 6 }, content: [paragraph('direita', 22)] },
      ],
    },
    {
      type: 'table',
      attrs: { blockId: blockId(23) },
      content: [
        {
          type: 'tableRow',
          content: [
            {
              type: 'tableHeader',
              attrs: { colspan: 1, rowspan: 1, colwidth: null },
              content: [paragraph('coluna', 24)],
            },
            {
              type: 'tableCell',
              attrs: { colspan: 1, rowspan: 1, colwidth: null },
              content: [paragraph('célula', 25)],
            },
          ],
        },
      ],
    },
    {
      type: 'imageBlock',
      attrs: {
        blockId: blockId(26),
        fileId: blockId(27),
        alt: 'Gráfico de vendas',
        caption: 'Vendas do mês',
        width: 50,
        height: 40,
      },
    },
    {
      type: 'fileBlock',
      attrs: { blockId: blockId(28), fileId: blockId(29), caption: 'Contrato assinado' },
    },
    {
      type: 'databaseBlock',
      attrs: {
        blockId: blockId(30),
        view: 'board',
        title: 'Tarefas',
        groupField: 'status',
        sortField: 'due',
        sortDir: 'asc',
      },
    },
    {
      type: 'paragraph',
      attrs: { blockId: blockId(31) },
      content: [
        { type: 'text', text: 'Veja ' },
        {
          type: 'wikilink',
          attrs: { target: 'Projeto X', pageId: blockId(32) },
        },
        { type: 'text', text: ' e ' },
        { type: 'wikilink', attrs: { target: 'Nota futura', pageId: null } },
      ],
    },
  ],
};

describe('mapa entre o contrato e as extensões do TipTap (D1/D2)', () => {
  it('todo nó do contrato tem extensão, e toda extensão tem nó no contrato', () => {
    const expected = EDITOR_NODES.filter((name) => !pending.has(name)).sort();
    const actual = Object.keys(schema.nodes).sort();

    expect(actual).toEqual([...expected]);
  });

  it('EDITOR_PENDING_NODES está vazio: nenhum nó do contrato ficou para depois', () => {
    expect([...EDITOR_PENDING_NODES]).toEqual([]);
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
    for (const name of BLOCK_ID_NODE_TYPES) {
      const nodeType = schema.nodes[name];
      expect(nodeType, name).toBeDefined();
      expect(Object.keys(nodeType?.spec.attrs ?? {}), name).toContain('blockId');
    }

    const withoutBlockId = EDITOR_NODES.filter((name) => !blockIdTypes.has(name));

    for (const name of withoutBlockId) {
      expect(Object.keys(schema.nodes[name]?.spec.attrs ?? {}), name).not.toContain('blockId');
    }
  });

  it('o documento de vocabulário sobrevive ao schema e passa no contrato', () => {
    expect(editorDocSchema.safeParse(VOCABULARY_DOC).success).toBe(true);

    const parsed = Node.fromJSON(schema, VOCABULARY_DOC);
    const roundTrip: unknown = parsed.toJSON();
    const validated = editorDocSchema.safeParse(roundTrip);

    expect(validated.success, JSON.stringify(validated.error?.issues)).toBe(true);
    expect(roundTrip).toEqual(VOCABULARY_DOC);
    expect(docToPlainText(VOCABULARY_DOC)).toContain('link');

    if (validated.success) {
      expect(docToPlainText(validated.data)).toBe(docToPlainText(VOCABULARY_DOC));
    }
  });

  it('cada nó próprio de D2 serializa e reparseia para o mesmo JSON', () => {
    const nodes: readonly EditorBlock[] = [
      {
        type: 'callout',
        attrs: { blockId: blockId(40), tone: 'success', emoji: null },
        content: [paragraph('tudo certo', 41)],
      },
      {
        type: 'details',
        attrs: { blockId: blockId(42), open: false },
        content: [
          { type: 'detailsSummary', content: [{ type: 'text', text: 'Resumo' }] },
          { type: 'detailsContent', content: [paragraph('corpo', 43)] },
        ],
      },
      {
        type: 'columns',
        attrs: { blockId: blockId(44) },
        content: [
          { type: 'column', attrs: { width: 4 }, content: [paragraph('a', 45)] },
          { type: 'column', attrs: { width: 8 }, content: [paragraph('b', 46)] },
        ],
      },
      {
        type: 'imageBlock',
        attrs: { blockId: blockId(47), fileId: blockId(48), alt: 'Foto', width: 100, height: 60 },
      },
      {
        type: 'fileBlock',
        attrs: { blockId: blockId(49), fileId: blockId(50), caption: 'Relatório' },
      },
      {
        type: 'databaseBlock',
        attrs: {
          blockId: blockId(51),
          view: 'table',
          groupField: null,
          sortField: null,
          sortDir: 'desc',
        },
      },
      {
        type: 'paragraph',
        attrs: { blockId: blockId(52) },
        content: [{ type: 'wikilink', attrs: { target: 'Projeto X', pageId: blockId(53) } }],
      },
    ];

    for (const node of nodes) {
      const document: EditorDoc = { type: 'doc', attrs: { version: 1 }, content: [node] };
      const parsed = Node.fromJSON(schema, document);

      expect(parsed.toJSON(), node.type).toEqual(document);
      expect(editorDocSchema.safeParse(parsed.toJSON()).success, node.type).toBe(true);
    }
  });

  it('documento com nó fora do vocabulário é reconhecido como não suportado', () => {
    const withUnknown: unknown = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'script',
          attrs: { blockId: blockId(60) },
        },
      ],
    };

    expect(isDocSupportedBySchema(VOCABULARY_DOC, schema)).toBe(true);
    expect(isDocSupportedBySchema(withUnknown, schema)).toBe(false);
  });
});
