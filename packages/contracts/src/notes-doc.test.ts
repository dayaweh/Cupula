import { describe, expect, it } from 'vitest';
import {
  docToMarkdown,
  docToPlainText,
  EDITOR_MARKS,
  EDITOR_NODES,
  NOTE_LIMITS,
  editorDocSchema,
  safeHref,
} from './notes-doc.ts';
import type {
  BlockIdAttrs,
  BulletListNode,
  CalloutNode,
  CodeBlockNode,
  ColumnNode,
  ColumnsNode,
  DatabaseBlockNode,
  DetailsContentNode,
  DetailsNode,
  DetailsSummaryNode,
  DreamMentionNode,
  EditorBlock,
  EditorCodeLanguage,
  EditorDoc,
  EditorInlineNode,
  EditorMark,
  FileBlockNode,
  HardBreakNode,
  HeadingNode,
  HorizontalRuleNode,
  ImageBlockNode,
  LinkMark,
  ListItemNode,
  OrderedListNode,
  ParagraphNode,
  PersonMentionNode,
  TableCellNode,
  TableHeaderNode,
  TableNode,
  TableRowNode,
  TaskItemNode,
  TaskListNode,
  TextNode,
  WikilinkNode,
} from './notes-doc.ts';

let blockCounter = 0;

function uid(): string {
  blockCounter += 1;
  const tail = (0x5a1b2c000000 + blockCounter).toString(16).padStart(12, '0');
  return `01938f3e-7b2a-7c41-9d3e-${tail}`;
}

function blockAttrs(): BlockIdAttrs {
  return { blockId: uid() };
}

function text(value: string, marks?: readonly EditorMark[]): TextNode {
  return marks === undefined ? { type: 'text', text: value } : { type: 'text', text: value, marks };
}

function hardBreak(): HardBreakNode {
  return { type: 'hardBreak' };
}

function wikilink(target: string, pageId?: string): WikilinkNode {
  return {
    type: 'wikilink',
    attrs: pageId === undefined ? { target } : { target, pageId },
  };
}

function personMention(personId: string, name: string): PersonMentionNode {
  return { type: 'personMention', attrs: { personId, name } };
}

function dreamMention(dreamId: string, title: string): DreamMentionNode {
  return { type: 'dreamMention', attrs: { dreamId, title } };
}

function paragraph(content: readonly EditorInlineNode[] = []): ParagraphNode {
  return content.length === 0
    ? { type: 'paragraph', attrs: blockAttrs() }
    : { type: 'paragraph', attrs: blockAttrs(), content };
}

function heading(level: 1 | 2 | 3, content: readonly EditorInlineNode[]): HeadingNode {
  return { type: 'heading', attrs: { ...blockAttrs(), level }, content };
}

function listItem(content: readonly EditorBlock[]): ListItemNode {
  return { type: 'listItem', content };
}

function bulletList(items: readonly ListItemNode[]): BulletListNode {
  return { type: 'bulletList', attrs: blockAttrs(), content: items };
}

function orderedList(start: number, items: readonly ListItemNode[]): OrderedListNode {
  return { type: 'orderedList', attrs: { ...blockAttrs(), start }, content: items };
}

function taskItem(checked: boolean, content: readonly EditorBlock[]): TaskItemNode {
  return { type: 'taskItem', attrs: { checked }, content };
}

function taskList(items: readonly TaskItemNode[]): TaskListNode {
  return { type: 'taskList', attrs: blockAttrs(), content: items };
}

function blockquote(content: readonly EditorBlock[]): EditorBlock {
  return { type: 'blockquote', attrs: blockAttrs(), content };
}

function codeBlock(value: string, language?: EditorCodeLanguage): CodeBlockNode {
  const attrs = language === undefined ? blockAttrs() : { ...blockAttrs(), language };
  return value.length === 0
    ? { type: 'codeBlock', attrs }
    : { type: 'codeBlock', attrs, content: [text(value)] };
}

function horizontalRule(): HorizontalRuleNode {
  return { type: 'horizontalRule', attrs: blockAttrs() };
}

function callout(
  tone: CalloutNode['attrs']['tone'],
  emoji: string | null,
  content: readonly EditorBlock[],
): CalloutNode {
  return { type: 'callout', attrs: { ...blockAttrs(), tone, emoji }, content };
}

function detailsSummary(content: readonly EditorInlineNode[]): DetailsSummaryNode {
  return { type: 'detailsSummary', content };
}

function detailsContent(content: readonly EditorBlock[]): DetailsContentNode {
  return { type: 'detailsContent', content };
}

function details(
  open: boolean,
  summary: readonly EditorInlineNode[],
  content: readonly EditorBlock[],
): DetailsNode {
  return {
    type: 'details',
    attrs: { ...blockAttrs(), open },
    content: [detailsSummary(summary), detailsContent(content)],
  };
}

function column(width: number, content: readonly EditorBlock[]): ColumnNode {
  return { type: 'column', attrs: { width }, content };
}

function columns(content: readonly ColumnNode[]): ColumnsNode {
  return { type: 'columns', attrs: blockAttrs(), content };
}

function tableRow(cells: readonly (TableCellNode | TableHeaderNode)[]): TableRowNode {
  return { type: 'tableRow', content: cells };
}

function tableCell(content: readonly EditorBlock[]): TableCellNode {
  return { type: 'tableCell', content };
}

function tableHeader(content: readonly EditorBlock[]): TableHeaderNode {
  return { type: 'tableHeader', content };
}

function table(rows: readonly TableRowNode[]): TableNode {
  return { type: 'table', attrs: blockAttrs(), content: rows };
}

function imageBlock(alt: string, caption: string, width: number | null): ImageBlockNode {
  return {
    type: 'imageBlock',
    attrs: { ...blockAttrs(), fileId: uid(), alt, caption, width },
  };
}

function fileBlock(caption: string): FileBlockNode {
  return { type: 'fileBlock', attrs: { ...blockAttrs(), fileId: uid(), caption } };
}

function databaseBlock(
  view: DatabaseBlockNode['attrs']['view'],
  title: string,
  groupField: string | null,
  sortField: string | null,
  sortDir: 'asc' | 'desc',
): DatabaseBlockNode {
  return {
    type: 'databaseBlock',
    attrs: { ...blockAttrs(), view, title, groupField, sortField, sortDir },
  };
}

function doc(content: readonly EditorBlock[]): EditorDoc {
  return { type: 'doc', attrs: { version: 1 }, content };
}

const BOLD: EditorMark = { type: 'bold' };
const ITALIC: EditorMark = { type: 'italic' };
const STRIKE: EditorMark = { type: 'strike' };
const UNDERLINE: EditorMark = { type: 'underline' };
const CODE: EditorMark = { type: 'code' };
const HIGHLIGHT: EditorMark = { type: 'highlight' };

function link(href: string, title?: string): LinkMark {
  return { type: 'link', attrs: title === undefined ? { href } : { href, title } };
}

const fullDoc: EditorDoc = doc([
  paragraph([text('Olá '), text('mundo', [BOLD]), text('!', [ITALIC])]),
  heading(1, [text('Título')]),
  bulletList([
    listItem([
      paragraph([text('primeiro')]),
      bulletList([listItem([paragraph([text('aninhado')])])]),
    ]),
  ]),
  orderedList(3, [listItem([paragraph([text('terceiro')])])]),
  taskList([taskItem(true, [paragraph([text('feito')])])]),
  blockquote([paragraph([text('citação')])]),
  codeBlock('const resposta = 42;', 'ts'),
  horizontalRule(),
  callout('warning', '⚠️', [paragraph([text('cuidado')])]),
  details(true, [text('Resumo')], [paragraph([text('conteúdo do details')])]),
  columns([column(6, [paragraph([text('esquerda')])]), column(6, [paragraph([text('direita')])])]),
  table([
    tableRow([
      tableHeader([paragraph([text('Coluna')])]),
      tableHeader([paragraph([text('Outra')])]),
    ]),
    tableRow([tableCell([paragraph([text('valor')])]), tableCell([paragraph([text('valor 2')])])]),
  ]),
  imageBlock('Foto', 'Legenda', 50),
  fileBlock('Relatório'),
  databaseBlock('board', 'Tarefas', 'status', 'due', 'asc'),
  paragraph([
    text('Veja '),
    wikilink('Projeto X', uid()),
    hardBreak(),
    text('depois', [link('https://exemplo.com', 'Exemplo')]),
  ]),
  paragraph([text('Almocei com '), personMention(uid(), 'Helena Prado')]),
  paragraph([text('Sonho: '), dreamMention(uid(), 'Casa de pedra')]),
  paragraph([
    text('todas as marcas', [
      BOLD,
      ITALIC,
      STRIKE,
      UNDERLINE,
      CODE,
      HIGHLIGHT,
      link('mailto:ana@exemplo.com'),
    ]),
  ]),
]);

function collectTypes(node: EditorDoc | EditorBlock | EditorInlineNode, found: Set<string>): void {
  found.add(node.type);
  if (node.type === 'doc') {
    for (const child of node.content) collectTypes(child, found);
    return;
  }
  if (
    node.type === 'text' ||
    node.type === 'hardBreak' ||
    node.type === 'wikilink' ||
    node.type === 'personMention' ||
    node.type === 'dreamMention'
  )
    return;
  if (!('content' in node)) return;
  for (const child of node.content ?? []) collectTypes(child, found);
}

function nestedQuotes(count: number): unknown {
  let node: EditorBlock = paragraph([text('fundo')]);
  for (let index = 0; index < count; index += 1) node = blockquote([node]);
  return doc([node]);
}

function docWithHref(href: string): unknown {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: uid() },
        content: [{ type: 'text', text: 'clique', marks: [{ type: 'link', attrs: { href } }] }],
      },
    ],
  };
}

function docWithWikilink(target: string): unknown {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: uid() },
        content: [{ type: 'wikilink', attrs: { target } }],
      },
    ],
  };
}

describe('vocabulário do documento', () => {
  it('tem exatamente os nós da seção 6.1', () => {
    expect(EDITOR_NODES).toEqual([
      'doc',
      'paragraph',
      'heading',
      'bulletList',
      'orderedList',
      'taskList',
      'listItem',
      'taskItem',
      'blockquote',
      'codeBlock',
      'horizontalRule',
      'callout',
      'details',
      'detailsSummary',
      'detailsContent',
      'columns',
      'column',
      'table',
      'tableRow',
      'tableCell',
      'tableHeader',
      'imageBlock',
      'fileBlock',
      'databaseBlock',
      'wikilink',
      'personMention',
      'dreamMention',
      'text',
      'hardBreak',
    ]);
  });

  it('tem exatamente as marcas da seção 6.1', () => {
    expect(EDITOR_MARKS).toEqual([
      'bold',
      'italic',
      'strike',
      'underline',
      'code',
      'highlight',
      'link',
    ]);
  });

  it('o documento com todos os nós é válido', () => {
    expect(editorDocSchema.safeParse(fullDoc).success).toBe(true);
  });

  it('o documento de teste cobre cada nó da lista fechada', () => {
    const found = new Set<string>();
    collectTypes(fullDoc, found);
    expect([...found].sort()).toEqual([...EDITOR_NODES].sort());
  });

  it('aceita documento com um único parágrafo vazio', () => {
    expect(editorDocSchema.safeParse(doc([paragraph()])).success).toBe(true);
  });

  it('o resultado do parse tem a forma do documento', () => {
    const parsed = editorDocSchema.parse(fullDoc);
    expect(parsed.type).toBe('doc');
    expect(parsed.attrs.version).toBe(1);
    expect(parsed.content).toHaveLength(fullDoc.content.length);
  });
});

describe('limites do documento', () => {
  it('aceita profundidade 8 e recusa profundidade 9', () => {
    expect(editorDocSchema.safeParse(nestedQuotes(7)).success).toBe(true);
    expect(editorDocSchema.safeParse(nestedQuotes(8)).success).toBe(false);
  });

  it('aceita 5 000 nós e recusa 5 001', () => {
    const make = (count: number): unknown => ({
      type: 'doc',
      attrs: { version: 1 },
      content: Array.from({ length: count }, () => ({
        type: 'paragraph',
        attrs: { blockId: uid() },
      })),
    });

    expect(editorDocSchema.safeParse(make(NOTE_LIMITS.nodes)).success).toBe(true);
    expect(editorDocSchema.safeParse(make(NOTE_LIMITS.nodes + 1)).success).toBe(false);
  });

  it('aceita 300 000 caracteres de texto e recusa 300 001', () => {
    const make = (length: number): EditorDoc => doc([paragraph([text('a'.repeat(length))])]);

    expect(editorDocSchema.safeParse(make(NOTE_LIMITS.textLength)).success).toBe(true);
    expect(editorDocSchema.safeParse(make(NOTE_LIMITS.textLength + 1)).success).toBe(false);
  });

  it('recusa documento acima de 512 KiB mesmo com poucos nós e sem texto', () => {
    const caption = 'a'.repeat(NOTE_LIMITS.caption);
    const blocks = Array.from({ length: 1_800 }, () => {
      return {
        type: 'imageBlock',
        attrs: { blockId: uid(), fileId: uid(), caption },
      };
    });
    const huge: unknown = { type: 'doc', attrs: { version: 1 }, content: blocks };
    expect(editorDocSchema.safeParse(huge).success).toBe(false);
  });

  it('recusa blockId repetido', () => {
    const blockId = uid();
    const repeated: unknown = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        { type: 'paragraph', attrs: { blockId } },
        { type: 'paragraph', attrs: { blockId } },
      ],
    };
    expect(editorDocSchema.safeParse(repeated).success).toBe(false);
  });
});

describe('recusas do schema', () => {
  it('recusa nó fora da lista', () => {
    const withUnknown: unknown = {
      type: 'doc',
      attrs: { version: 1 },
      content: [{ type: 'script', attrs: { blockId: uid() } }],
    };
    expect(editorDocSchema.safeParse(withUnknown).success).toBe(false);
  });

  it('recusa atributo style no nó', () => {
    const withStyle: unknown = {
      type: 'doc',
      attrs: { version: 1 },
      content: [{ type: 'paragraph', attrs: { blockId: uid(), style: 'color: red' } }],
    };
    expect(editorDocSchema.safeParse(withStyle).success).toBe(false);
  });

  it('recusa atributo extra na marca de link', () => {
    const withExtra: unknown = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: uid() },
          content: [
            {
              type: 'text',
              text: 'x',
              marks: [{ type: 'link', attrs: { href: 'https://exemplo.com', style: 'x' } }],
            },
          ],
        },
      ],
    };
    expect(editorDocSchema.safeParse(withExtra).success).toBe(false);
  });

  it('recusa blockId, fileId e pageId malformados', () => {
    const badBlock: unknown = {
      type: 'doc',
      attrs: { version: 1 },
      content: [{ type: 'paragraph', attrs: { blockId: 'nao-e-uuid' } }],
    };
    const badFile: unknown = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'imageBlock',
          attrs: { blockId: uid(), fileId: '../etc/passwd' },
        },
      ],
    };

    expect(editorDocSchema.safeParse(badBlock).success).toBe(false);
    expect(editorDocSchema.safeParse(badFile).success).toBe(false);
    expect(
      editorDocSchema.safeParse({
        type: 'doc',
        attrs: { version: 1 },
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: uid() },
            content: [{ type: 'wikilink', attrs: { target: 'Projeto', pageId: 'X' } }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('recusa título de wikilink que é URL, tem < ou quebra de linha', () => {
    expect(editorDocSchema.safeParse(docWithWikilink('javascript:alert(1)')).success).toBe(false);
    expect(editorDocSchema.safeParse(docWithWikilink('https://exemplo.com')).success).toBe(false);
    expect(editorDocSchema.safeParse(docWithWikilink('<script>')).success).toBe(false);
    expect(editorDocSchema.safeParse(docWithWikilink('linha\nquebrada')).success).toBe(false);
    expect(editorDocSchema.safeParse(docWithWikilink('Projeto X')).success).toBe(true);
  });

  it('recusa level, tone, view, language e ordenação fora da lista', () => {
    const cases: unknown[] = [
      { type: 'heading', attrs: { blockId: uid(), level: 4 }, content: [] },
      { type: 'callout', attrs: { blockId: uid(), tone: 'error' }, content: [paragraph()] },
      { type: 'databaseBlock', attrs: { blockId: uid(), view: 'kanban' } },
      { type: 'codeBlock', attrs: { blockId: uid(), language: 'rust' }, content: [] },
      { type: 'databaseBlock', attrs: { blockId: uid(), view: 'table', sortDir: 'up' } },
      { type: 'imageBlock', attrs: { blockId: uid(), fileId: uid(), width: 101 } },
      { type: 'imageBlock', attrs: { blockId: uid(), fileId: uid(), height: 9 } },
      {
        type: 'orderedList',
        attrs: { blockId: uid(), start: 1_000 },
        content: [listItem([paragraph()])],
      },
    ];
    for (const node of cases) {
      const document: unknown = { type: 'doc', attrs: { version: 1 }, content: [node] };
      expect(editorDocSchema.safeParse(document).success).toBe(false);
    }
  });
});

describe('S2 — link javascript: é recusado pelo schema e por safeHref', () => {
  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'JAVASCRIPT:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'java script:alert(1)',
    'java\u0000script:alert(1)',
    'javascript&colon;alert(1)',
    'javascript&#58;alert(1)',
    '&#106;avascript:alert(1)',
    'JAVASCRIPT&#58;alert(1)',
    'jav&#x61;script:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'DATA:text/html;base64,PHNjcmlwdD4=',
    'vbscript:msgbox(1)',
    'VBScript:msgbox(1)',
    'file:///etc/passwd',
    'blob:https://exemplo.com/abc',
    '//exemplo.com',
    '/\\exemplo.com',
    '',
    'https://exemplo.com/\njavascript:alert(1)',
    'mailto:ana@exemplo.com javascript:alert(1)',
  ])('recusa %j', (href) => {
    expect(safeHref(href)).toBe(false);
    expect(editorDocSchema.safeParse(docWithHref(href)).success).toBe(false);
  });

  it('aceita http, https, mailto e caminho interno', () => {
    for (const href of [
      'http://exemplo.com',
      'https://exemplo.com/a?b=1#c',
      'HTTPS://Exemplo.com',
      'mailto:ana@exemplo.com',
      'mailto:ana@exemplo.com?subject=Oi',
      '/anotacoes/01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f#b-01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60',
    ]) {
      expect(safeHref(href)).toBe(true);
      expect(editorDocSchema.safeParse(docWithHref(href)).success).toBe(true);
    }
  });
});

describe('docToPlainText', () => {
  it('extrai blocos, listas, wikilink, quebra de linha e tabela', () => {
    const value = doc([
      paragraph([text('Olá mundo')]),
      bulletList([
        listItem([paragraph([text('um')]), bulletList([listItem([paragraph([text('dois')])])])]),
      ]),
      orderedList(1, [listItem([paragraph([text('três')])])]),
      paragraph([text('Veja '), wikilink('Projeto X'), hardBreak(), text('linha 2')]),
      table([
        tableRow([tableCell([paragraph([text('a')])]), tableHeader([paragraph([text('b')])])]),
      ]),
    ]);

    expect(docToPlainText(value)).toBe('Olá mundo\num\ndois\ntrês\nVeja Projeto X\nlinha 2\na b');
  });

  it('é determinístico e não contribui com legenda de imagem nem título de banco', () => {
    const first = docToPlainText(fullDoc);
    const second = docToPlainText(fullDoc);
    expect(first).toBe(second);
    expect(first).toContain('conteúdo do details');
    expect(first).not.toContain('Legenda');
    expect(first).not.toContain('Tarefas');
  });
});

describe('docToMarkdown', () => {
  it('gera front matter, título e blocos', () => {
    const value = doc([
      heading(1, [text('Primeira parte')]),
      paragraph([
        text('Texto com '),
        text('negrito', [BOLD]),
        text(' e '),
        text('link', [link('https://exemplo.com')]),
      ]),
      bulletList([listItem([paragraph([text('item')])])]),
      orderedList(2, [listItem([paragraph([text('passo')])])]),
      taskList([
        taskItem(true, [paragraph([text('feito')])]),
        taskItem(false, [paragraph([text('a fazer')])]),
      ]),
      blockquote([paragraph([text('citação')])]),
      codeBlock('const a = 1;', 'ts'),
      horizontalRule(),
      callout('warning', '⚠️', [paragraph([text('cuidado')])]),
      details(true, [text('Resumo')], [paragraph([text('conteúdo')])]),
      columns([
        column(6, [paragraph([text('esquerda')])]),
        column(6, [paragraph([text('direita')])]),
      ]),
      table([
        tableRow([
          tableHeader([paragraph([text('Nome')])]),
          tableHeader([paragraph([text('Valor')])]),
        ]),
        tableRow([tableCell([paragraph([text('a')])]), tableCell([paragraph([text('1')])])]),
      ]),
    ]);

    const markdown = docToMarkdown(value, {
      title: 'Minha nota',
      icon: '📝',
      tags: ['casa', 'ideias'],
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_100_000,
    });

    expect(markdown.startsWith('---\ntitle: "Minha nota"\nicon: "📝"\n')).toBe(true);
    expect(markdown).toContain('createdAt: 2023-11-14T22:13:20.000Z');
    expect(markdown).toContain('updatedAt: 2023-11-14T22:15:00.000Z');
    expect(markdown).toContain('tags:\n  - "casa"\n  - "ideias"\n---');
    expect(markdown).toContain('# Minha nota');
    expect(markdown).toContain('## Primeira parte');
    expect(markdown).toContain('**negrito**');
    expect(markdown).toContain('[link](https://exemplo.com)');
    expect(markdown).toContain('- item');
    expect(markdown).toContain('2. passo');
    expect(markdown).toContain('- [x] feito');
    expect(markdown).toContain('- [ ] a fazer');
    expect(markdown).toContain('> citação');
    expect(markdown).toContain('```ts\nconst a = 1;\n```');
    expect(markdown).toContain('---\n');
    expect(markdown).toContain('> [!warning] ⚠️\n> cuidado');
    expect(markdown).toContain('**Resumo**');
    expect(markdown).toContain('esquerda');
    expect(markdown).toContain('| Nome | Valor |');
    expect(markdown).toContain('| --- | --- |');
    expect(markdown).toContain('| a | 1 |');
  });

  it('exporta imagem e arquivo como links relativos em anexos/', () => {
    const imageFileId = uid();
    const fileFileId = uid();
    const value: EditorDoc = doc([
      {
        type: 'imageBlock',
        attrs: { blockId: uid(), fileId: imageFileId, alt: 'Gráfico', caption: 'Vendas' },
      },
      {
        type: 'fileBlock',
        attrs: { blockId: uid(), fileId: fileFileId, caption: 'Contrato' },
      },
    ]);

    const markdown = docToMarkdown(value, {
      fileNames: { [imageFileId]: 'grafico.png', [fileFileId]: 'contrato.pdf' },
    });

    expect(markdown).toContain('![Gráfico](anexos/grafico.png)');
    expect(markdown).toContain('[Contrato](anexos/contrato.pdf)');
  });

  it('exporta banco de dados como tabela quando o serviço passa as linhas', () => {
    const blockId = uid();
    const value: EditorDoc = doc([
      {
        type: 'databaseBlock',
        attrs: { blockId, view: 'table', title: 'Tarefas' },
      },
    ]);

    const markdown = docToMarkdown(value, {
      databases: {
        [blockId]: {
          fields: ['Tarefa', 'Status'],
          rows: [['Lavar roupa', 'feito'], ['Pagar conta']],
        },
      },
    });

    expect(markdown).toContain('**Tarefas**');
    expect(markdown).toContain('| Tarefa | Status |');
    expect(markdown).toContain('| Lavar roupa | feito |');
    expect(markdown).toContain('| Pagar conta |  |');
  });

  it('escapa texto e não gera HTML cru', () => {
    const value = doc([
      paragraph([text('<script>alert(1)</script> e <b>negrito</b>')]),
      paragraph([text('*não* _é_ [link](https://mal.example)')]),
    ]);
    const markdown = docToMarkdown(value);

    expect(markdown).not.toContain('<script>');
    expect(markdown).not.toContain('<b>');
    expect(markdown).toContain('&lt;script&gt;');
    expect(markdown).toContain('\\*não\\*');
    expect(markdown).toContain('\\[link\\]');
  });

  it('bloco de código também não deixa HTML cru no .md (SEG-1-11)', () => {
    const value = doc([codeBlock('</script><script>alert(1)</script>', 'ts')]);
    const markdown = docToMarkdown(value);

    expect(markdown).not.toContain('</script>');
    expect(markdown).not.toContain('<script>');
    expect(markdown).toContain('&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(markdown).toContain('```ts');
  });

  it('codifica parênteses do href para não quebrar o link Markdown', () => {
    const value = doc([paragraph([text('link', [link('https://exemplo.com/a(b)c')])])]);
    expect(docToMarkdown(value)).toContain('[link](https://exemplo.com/a%28b%29c)');
  });

  it('é determinístico', () => {
    const options = { title: 'Nota', tags: ['a'] };
    expect(docToMarkdown(fullDoc, options)).toBe(docToMarkdown(fullDoc, options));
  });
});

describe('S9 — front matter, nome de anexo e link hostil na exportação', () => {
  it('título com --- e quebra de linha não quebra o front matter', () => {
    const markdown = docToMarkdown(doc([paragraph([text('corpo')])]), { title: '---\n"x"' });
    const lines = markdown.split('\n');

    expect(lines[0]).toBe('---');
    expect(lines[1]).toBe('title: "---\\n\\"x\\""');
    expect(lines.filter((line) => line === '---')).toHaveLength(2);
  });

  it('nome de arquivo </script>.png não vira HTML nem caminho cru', () => {
    const fileId = uid();
    const value: EditorDoc = doc([
      { type: 'imageBlock', attrs: { blockId: uid(), fileId, alt: 'imagem' } },
    ]);
    const markdown = docToMarkdown(value, {
      title: 'Nota',
      fileNames: { [fileId]: '</script>.png' },
    });

    expect(markdown).not.toContain('</script>');
    expect(markdown).toContain('anexos/%3C%2Fscript%3E.png');
  });

  it('link hostil vira texto na exportação', () => {
    const hostile: EditorDoc = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: uid() },
          content: [
            { type: 'text', text: 'clique', marks: [link('javascript:alert(1)')] },
            {
              type: 'text',
              text: ' aqui',
              marks: [link('data:text/html,<script>alert(1)</script>')],
            },
          ],
        },
      ],
    };

    const markdown = docToMarkdown(hostile);
    expect(markdown).toContain('clique aqui');
    expect(markdown).not.toContain('javascript:');
    expect(markdown).not.toContain('data:text/html');
    expect(markdown).not.toContain('](');
  });
});

describe('S11 — [[ ]] com título hostil não vira link nem HTML', () => {
  it('o schema recusa título com esquema, < ou quebra de linha', () => {
    for (const target of [
      'javascript:alert(1)',
      'data:text/html',
      'vbscript:msgbox(1)',
      '<script>',
      'a\nb',
      'https://exemplo.com',
    ]) {
      expect(editorDocSchema.safeParse(docWithWikilink(target)).success).toBe(false);
    }
  });

  it('a exportação defensiva escapa título inválido vindo de fora do schema', () => {
    const hostile: EditorDoc = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: uid() },
          content: [{ type: 'wikilink', attrs: { target: '<b>\njavascript:alert(1)' } }],
        },
      ],
    };

    const markdown = docToMarkdown(hostile);
    expect(markdown).not.toContain('<b>');
    expect(markdown).not.toContain('](javascript');
    expect(markdown).toContain('&lt;b&gt;');
  });
});

const builtInTemplates: readonly (readonly [string, EditorDoc])[] = [
  [
    'b.meeting',
    doc([
      heading(1, [text('Pauta')]),
      bulletList([
        listItem([paragraph([text('Andamento das tarefas')])]),
        listItem([paragraph([text('Bloqueios')])]),
      ]),
      heading(1, [text('Decisões')]),
      paragraph([text('Registre aqui o que ficou decidido.')]),
      heading(1, [text('Próximos passos')]),
      taskList([
        taskItem(false, [paragraph([text('Enviar a ata')])]),
        taskItem(false, [paragraph([text('Agendar a próxima reunião')])]),
      ]),
    ]),
  ],
  [
    'b.project',
    doc([
      heading(1, [text('Objetivo')]),
      paragraph([text('O que este projeto precisa entregar e até quando.')]),
      heading(1, [text('Próximos passos')]),
      taskList([
        taskItem(false, [paragraph([text('Definir o escopo')])]),
        taskItem(false, [paragraph([text('Listar os riscos')])]),
        taskItem(false, [paragraph([text('Marcar a primeira entrega')])]),
      ]),
      callout('info', '💡', [paragraph([text('Anote aqui a decisão mais recente.')])]),
    ]),
  ],
  [
    'b.trip',
    doc([
      heading(1, [text('Roteiro')]),
      bulletList([
        listItem([paragraph([text('Ida')])]),
        listItem([paragraph([text('Passeios')])]),
        listItem([paragraph([text('Volta')])]),
      ]),
      heading(1, [text('Bagagem')]),
      taskList([
        taskItem(false, [paragraph([text('Documentos')])]),
        taskItem(false, [paragraph([text('Remédios')])]),
        taskItem(false, [paragraph([text('Carregadores')])]),
      ]),
    ]),
  ],
  [
    'b.month',
    doc([
      heading(1, [text('Prioridades do mês')]),
      taskList([
        taskItem(false, [paragraph([text('Prioridade 1')])]),
        taskItem(false, [paragraph([text('Prioridade 2')])]),
        taskItem(false, [paragraph([text('Prioridade 3')])]),
      ]),
      heading(1, [text('Revisão do mês')]),
      paragraph([text('O que funcionou, o que travou e o que muda no mês que vem.')]),
    ]),
  ],
  [
    'b.weekly',
    doc([
      heading(1, [text('O que foi bem')]),
      bulletList([listItem([paragraph([text('Conquistas da semana')])])]),
      heading(1, [text('O que travou')]),
      callout('warning', '⚠️', [paragraph([text('Descreva o bloqueio e o próximo passo.')])]),
      heading(1, [text('Próxima semana')]),
      taskList([
        taskItem(false, [paragraph([text('Três prioridades')])]),
        taskItem(false, [paragraph([text('Um compromisso já marcado')])]),
      ]),
    ]),
  ],
  [
    'b.journal',
    doc([
      paragraph([text('Como foi o dia?')]),
      heading(1, [text('Gratidão')]),
      bulletList([
        listItem([paragraph([text('Algo bom de hoje')])]),
        listItem([paragraph([text('Alguém que ajudou')])]),
      ]),
    ]),
  ],
  [
    'b.reading',
    doc([
      heading(1, [text('Referência')]),
      paragraph([text('Título, autor e por que esta leitura importa.')]),
      heading(1, [text('Ideias')]),
      bulletList([listItem([paragraph([text('Primeira ideia')])])]),
      callout('info', '📚', [paragraph([text('Citação ou trecho favorito.')])]),
    ]),
  ],
];

describe('modelos embutidos (seção 2.12)', () => {
  it.each(builtInTemplates)('%s passa no editorDocSchema', (ref, value) => {
    expect(ref.startsWith('b.')).toBe(true);
    expect(editorDocSchema.safeParse(value).success).toBe(true);
  });

  it.each(builtInTemplates)('%s exporta Markdown determinístico', (ref, value) => {
    const first = docToMarkdown(value, { title: ref });
    expect(first).toBe(docToMarkdown(value, { title: ref }));
    expect(first.length).toBeGreaterThan(0);
  });
});

describe('menção de pessoa no documento (2.7)', () => {
  function mentionDoc(attrs: Record<string, unknown>): unknown {
    return {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: uid() },
          content: [{ type: 'personMention', attrs }],
        },
      ],
    };
  }

  it('aceita personId e nome no meio do texto', () => {
    expect(
      editorDocSchema.safeParse(
        doc([paragraph([text('Almocei com '), personMention(uid(), 'Helena Prado'), text('.')])]),
      ).success,
    ).toBe(true);
  });

  it('recusa atributo de mais e personId que não é UUID', () => {
    expect(
      editorDocSchema.safeParse(
        mentionDoc({ personId: uid(), name: 'Helena Prado', href: 'javascript:alert(1)' }),
      ).success,
    ).toBe(false);
    expect(
      editorDocSchema.safeParse(mentionDoc({ personId: 'helena', name: 'Helena' })).success,
    ).toBe(false);
    expect(editorDocSchema.safeParse(mentionDoc({ name: 'Helena' })).success).toBe(false);
    expect(editorDocSchema.safeParse(mentionDoc({ personId: uid() })).success).toBe(false);
  });

  it('o nome é uma linha de 1 a 120, sem controle', () => {
    expect(editorDocSchema.safeParse(mentionDoc({ personId: uid(), name: 'H' })).success).toBe(
      true,
    );
    expect(
      editorDocSchema.safeParse(mentionDoc({ personId: uid(), name: 'a'.repeat(120) })).success,
    ).toBe(true);
    expect(
      editorDocSchema.safeParse(mentionDoc({ personId: uid(), name: 'a'.repeat(121) })).success,
    ).toBe(false);
    expect(editorDocSchema.safeParse(mentionDoc({ personId: uid(), name: '' })).success).toBe(
      false,
    );
    expect(editorDocSchema.safeParse(mentionDoc({ personId: uid(), name: '  ' })).success).toBe(
      false,
    );
    expect(
      editorDocSchema.safeParse(mentionDoc({ personId: uid(), name: 'Helena\nPrado' })).success,
    ).toBe(false);
    expect(
      editorDocSchema.safeParse(mentionDoc({ personId: uid(), name: 'Helena\u0000Prado' })).success,
    ).toBe(false);
  });

  it('o texto puro e o Markdown usam o nome da menção', () => {
    const value = doc([
      paragraph([text('Almocei com '), personMention(uid(), 'Helena Prado'), text('.')]),
    ]);
    expect(docToPlainText(value)).toBe('Almocei com Helena Prado.');
    expect(docToMarkdown(value)).toContain('@Helena Prado');
    expect(docToMarkdown(doc([paragraph([personMention(uid(), 'Helena *Prado*')])]))).toContain(
      '@Helena \\*Prado\\*',
    );
  });
});

describe('menção de sonho no documento (2.16)', () => {
  function mentionDoc(attrs: Record<string, unknown>): unknown {
    return {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: uid() },
          content: [{ type: 'dreamMention', attrs }],
        },
      ],
    };
  }

  it('aceita dreamId e título no meio do texto', () => {
    expect(
      editorDocSchema.safeParse(
        doc([paragraph([text('Quero '), dreamMention(uid(), 'Casa de pedra'), text('.')])]),
      ).success,
    ).toBe(true);
  });

  it('recusa atributo de mais e dreamId que não é UUID', () => {
    expect(
      editorDocSchema.safeParse(
        mentionDoc({ dreamId: uid(), title: 'Casa de pedra', href: 'javascript:alert(1)' }),
      ).success,
    ).toBe(false);
    expect(editorDocSchema.safeParse(mentionDoc({ dreamId: 'casa', title: 'Casa' })).success).toBe(
      false,
    );
    expect(editorDocSchema.safeParse(mentionDoc({ title: 'Casa' })).success).toBe(false);
    expect(editorDocSchema.safeParse(mentionDoc({ dreamId: uid() })).success).toBe(false);
  });

  it('o título é uma linha de 1 a 120, sem controle', () => {
    expect(editorDocSchema.safeParse(mentionDoc({ dreamId: uid(), title: 'C' })).success).toBe(
      true,
    );
    expect(
      editorDocSchema.safeParse(mentionDoc({ dreamId: uid(), title: 'a'.repeat(120) })).success,
    ).toBe(true);
    expect(
      editorDocSchema.safeParse(mentionDoc({ dreamId: uid(), title: 'a'.repeat(121) })).success,
    ).toBe(false);
    expect(editorDocSchema.safeParse(mentionDoc({ dreamId: uid(), title: '' })).success).toBe(
      false,
    );
    expect(editorDocSchema.safeParse(mentionDoc({ dreamId: uid(), title: '  ' })).success).toBe(
      false,
    );
    expect(
      editorDocSchema.safeParse(mentionDoc({ dreamId: uid(), title: 'Casa\nde pedra' })).success,
    ).toBe(false);
    expect(
      editorDocSchema.safeParse(mentionDoc({ dreamId: uid(), title: 'Casa\u0000de pedra' }))
        .success,
    ).toBe(false);
  });

  it('o texto puro e o Markdown usam o título da menção', () => {
    const value = doc([
      paragraph([text('Quero '), dreamMention(uid(), 'Casa de pedra'), text('.')]),
    ]);
    expect(docToPlainText(value)).toBe('Quero Casa de pedra.');
    expect(docToMarkdown(value)).toContain('@Casa de pedra');
    expect(docToMarkdown(doc([paragraph([dreamMention(uid(), 'Casa *de* pedra')])]))).toContain(
      '@Casa \\*de\\* pedra',
    );
  });
});
