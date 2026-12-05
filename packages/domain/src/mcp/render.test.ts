import { beforeEach, describe, expect, it } from 'vitest';
import { editorDocSchema, MCP_LIMITS } from '@cupula/contracts';
import type {
  BlockquoteNode,
  BulletListNode,
  CodeBlockNode,
  EditorBlock,
  EditorDoc,
  EditorInlineNode,
  EditorMark,
  FileBlockNode,
  HeadingNode,
  HorizontalRuleNode,
  ImageBlockNode,
  OrderedListNode,
  ParagraphNode,
  TableNode,
  TaskListNode,
  TextNode,
} from '@cupula/contracts';
import { ValidationError } from '../errors.ts';
import { docToMarkdown, markdownToDoc } from './render.ts';

let ids = 0;

function blockId(): string {
  ids += 1;
  return `00000000-0000-4000-8000-${String(ids).padStart(12, '0')}`;
}

function doc(content: readonly EditorBlock[]): EditorDoc {
  return { type: 'doc', attrs: { version: 1 }, content };
}

function text(value: string, marks?: readonly EditorMark[]): TextNode {
  return marks !== undefined && marks.length > 0
    ? { type: 'text', text: value, marks: [...marks] }
    : { type: 'text', text: value };
}

function paragraph(...content: EditorInlineNode[]): ParagraphNode {
  return content.length > 0
    ? { type: 'paragraph', attrs: { blockId: blockId() }, content }
    : { type: 'paragraph', attrs: { blockId: blockId() } };
}

function heading(level: 1 | 2 | 3, value: string): HeadingNode {
  return { type: 'heading', attrs: { blockId: blockId(), level }, content: [text(value)] };
}

function bulletList(items: readonly string[]): BulletListNode {
  return {
    type: 'bulletList',
    attrs: { blockId: blockId() },
    content: items.map((item) => ({
      type: 'listItem',
      content: [{ type: 'paragraph', attrs: { blockId: blockId() }, content: [text(item)] }],
    })),
  };
}

function orderedList(start: number, items: readonly string[]): OrderedListNode {
  return {
    type: 'orderedList',
    attrs: { blockId: blockId(), start },
    content: items.map((item) => ({
      type: 'listItem',
      content: [{ type: 'paragraph', attrs: { blockId: blockId() }, content: [text(item)] }],
    })),
  };
}

function taskList(
  items: readonly { readonly label: string; readonly checked: boolean }[],
): TaskListNode {
  return {
    type: 'taskList',
    attrs: { blockId: blockId() },
    content: items.map((item) => ({
      type: 'taskItem',
      attrs: { checked: item.checked },
      content: [{ type: 'paragraph', attrs: { blockId: blockId() }, content: [text(item.label)] }],
    })),
  };
}

function blockquote(...content: EditorBlock[]): BlockquoteNode {
  return { type: 'blockquote', attrs: { blockId: blockId() }, content };
}

function codeBlock(language: CodeBlockNode['attrs']['language'], value: string): CodeBlockNode {
  return {
    type: 'codeBlock',
    attrs: { blockId: blockId(), language },
    content: [{ type: 'text', text: value }],
  };
}

function rule(): HorizontalRuleNode {
  return { type: 'horizontalRule', attrs: { blockId: blockId() } };
}

function firstBlock(value: EditorDoc): EditorBlock {
  const block = value.content[0];
  if (block === undefined) throw new Error('o documento não tem blocos');
  return block;
}

function paragraphContent(block: EditorBlock): readonly EditorInlineNode[] {
  if (block.type !== 'paragraph') throw new Error(`esperava parágrafo, veio ${block.type}`);
  return block.content ?? [];
}

function paragraphText(block: EditorBlock): string {
  return paragraphContent(block)
    .map((node) => (node.type === 'text' ? node.text : ''))
    .join('');
}

function markTypes(node: EditorInlineNode): readonly string[] {
  if (node.type !== 'text') return [];
  return (node.marks ?? []).map((mark) => mark.type).sort();
}

beforeEach(() => {
  ids = 0;
});

describe('docToMarkdown', () => {
  it('converte parágrafo', () => {
    expect(docToMarkdown(doc([paragraph(text('Olá mundo'))]))).toEqual({
      markdown: 'Olá mundo',
      truncated: false,
    });
  });

  it('converte títulos de 1 a 3', () => {
    const result = docToMarkdown(doc([heading(1, 'Um'), heading(2, 'Dois'), heading(3, 'Três')]));
    expect(result.markdown).toBe('# Um\n\n## Dois\n\n### Três');
  });

  it('converte lista com marcadores', () => {
    const result = docToMarkdown(doc([bulletList(['café', 'pão'])]));
    expect(result.markdown).toBe('- café\n- pão');
  });

  it('respeita o início da lista numerada', () => {
    const result = docToMarkdown(doc([orderedList(3, ['um', 'dois'])]));
    expect(result.markdown).toBe('3. um\n4. dois');
  });

  it('converte lista de tarefas', () => {
    const result = docToMarkdown(
      doc([
        taskList([
          { label: 'feita', checked: true },
          { label: 'pendente', checked: false },
        ]),
      ]),
    );
    expect(result.markdown).toBe('- [x] feita\n- [ ] pendente');
  });

  it('converte citação', () => {
    const result = docToMarkdown(doc([blockquote(paragraph(text('citado')))]));
    expect(result.markdown).toBe('> citado');
  });

  it('converte bloco de código com e sem linguagem', () => {
    const result = docToMarkdown(doc([codeBlock('ts', 'const x = 1;'), codeBlock(null, 'bruto')]));
    expect(result.markdown).toBe('```ts\nconst x = 1;\n```\n\n```\nbruto\n```');
  });

  it('converte régua', () => {
    const result = docToMarkdown(
      doc([paragraph(text('antes')), rule(), paragraph(text('depois'))]),
    );
    expect(result.markdown).toBe('antes\n\n---\n\ndepois');
  });

  it('converte marcas inline e link', () => {
    const result = docToMarkdown(
      doc([
        paragraph(
          text('forte', [{ type: 'bold' }]),
          text(' '),
          text('ênfase', [{ type: 'italic' }]),
          text(' '),
          text('código', [{ type: 'code' }]),
          text(' '),
          text('site', [{ type: 'link', attrs: { href: 'https://exemplo.com' } }]),
        ),
      ]),
    );
    expect(result.markdown).toBe('**forte** *ênfase* `código` [site](https://exemplo.com)');
  });

  it('converte tabela em linhas de texto', () => {
    const table: TableNode = {
      type: 'table',
      attrs: { blockId: blockId() },
      content: [
        {
          type: 'tableRow',
          content: [
            {
              type: 'tableHeader',
              content: [
                { type: 'paragraph', attrs: { blockId: blockId() }, content: [text('Nome')] },
              ],
            },
            {
              type: 'tableHeader',
              content: [
                { type: 'paragraph', attrs: { blockId: blockId() }, content: [text('Idade')] },
              ],
            },
          ],
        },
        {
          type: 'tableRow',
          content: [
            {
              type: 'tableCell',
              content: [
                { type: 'paragraph', attrs: { blockId: blockId() }, content: [text('Ana')] },
              ],
            },
            {
              type: 'tableCell',
              content: [
                { type: 'paragraph', attrs: { blockId: blockId() }, content: [text('30')] },
              ],
            },
          ],
        },
      ],
    };
    const result = docToMarkdown(doc([table]));
    expect(result.markdown).toBe('Nome | Idade\nAna | 30');
  });

  it('mostra menção pelo texto visível e esconde ids', () => {
    const personId = '11111111-1111-4111-8111-111111111111';
    const dreamId = '22222222-2222-4222-8222-222222222222';
    const result = docToMarkdown(
      doc([
        paragraph(
          text('A: '),
          { type: 'personMention', attrs: { personId, name: 'Ana' } },
          text(' | '),
          { type: 'dreamMention', attrs: { dreamId, title: 'Sonho' } },
          text(' | '),
          { type: 'wikilink', attrs: { target: 'Projetos', pageId: null } },
        ),
      ]),
    );
    expect(result.markdown).toBe('A: Ana | Sonho | Projetos');
    expect(result.markdown).not.toContain(personId);
    expect(result.markdown).not.toContain(dreamId);
  });

  it('não deixa imagem nem anexo saírem', () => {
    const imageId = '33333333-3333-4333-8333-333333333333';
    const fileId = '44444444-4444-4444-8444-444444444444';
    const image: ImageBlockNode = {
      type: 'imageBlock',
      attrs: {
        blockId: blockId(),
        fileId: imageId,
        alt: 'foto-secreta.png',
        caption: 'legenda privada',
      },
    };
    const file: FileBlockNode = {
      type: 'fileBlock',
      attrs: { blockId: blockId(), fileId, caption: 'relatorio.pdf' },
    };
    const result = docToMarkdown(doc([image, file]));
    expect(result.markdown).toBe('');
    for (const secret of [
      imageId,
      fileId,
      'foto-secreta.png',
      'legenda privada',
      'relatorio.pdf',
    ]) {
      expect(result.markdown).not.toContain(secret);
    }
  });

  it('extrai só o texto de um callout', () => {
    const result = docToMarkdown(
      doc([
        {
          type: 'callout',
          attrs: { blockId: blockId(), tone: 'info', emoji: null },
          content: [paragraph(text('atenção'), text(' ', [{ type: 'bold' }]), text('aqui'))],
        },
      ]),
    );
    expect(result.markdown).toBe('atenção aqui');
  });

  it('corta no limite sem quebrar par substituto', () => {
    const value = doc([paragraph(text('a😀b'))]);
    expect(docToMarkdown(value, { maxChars: 2 })).toEqual({ markdown: 'a', truncated: true });
    expect(docToMarkdown(value, { maxChars: 3 })).toEqual({ markdown: 'a😀', truncated: true });
    expect(docToMarkdown(value, { maxChars: 4 })).toEqual({ markdown: 'a😀b', truncated: false });
  });

  it('usa o teto padrão de caracteres', () => {
    const result = docToMarkdown(doc([paragraph(text('a'.repeat(MCP_LIMITS.maxNoteChars + 1)))]));
    expect(result.markdown.length).toBe(MCP_LIMITS.maxNoteChars);
    expect(result.truncated).toBe(true);
  });
});

describe('markdownToDoc', () => {
  it('converte parágrafo', () => {
    const result = markdownToDoc('Olá mundo');
    expect(result.content).toHaveLength(1);
    expect(firstBlock(result).type).toBe('paragraph');
    expect(paragraphText(firstBlock(result))).toBe('Olá mundo');
  });

  it('converte título', () => {
    const result = markdownToDoc('## Um título');
    const block = firstBlock(result);
    expect(block.type).toBe('heading');
    if (block.type === 'heading') {
      expect(block.attrs.level).toBe(2);
      expect(
        paragraphText({
          type: 'paragraph',
          attrs: { blockId: block.attrs.blockId },
          content: block.content,
        }),
      ).toBe('Um título');
    }
  });

  it('converte lista com marcadores', () => {
    const result = markdownToDoc('- café\n- pão');
    const block = firstBlock(result);
    expect(block.type).toBe('bulletList');
    if (block.type === 'bulletList') {
      expect(block.content).toHaveLength(2);
    }
  });

  it('converte lista numerada com início', () => {
    const result = markdownToDoc('3. um\n4. dois');
    const block = firstBlock(result);
    expect(block.type).toBe('orderedList');
    if (block.type === 'orderedList') {
      expect(block.attrs.start).toBe(3);
      expect(block.content).toHaveLength(2);
    }
  });

  it('converte lista de tarefas', () => {
    const result = markdownToDoc('- [x] feita\n- [ ] pendente');
    const block = firstBlock(result);
    expect(block.type).toBe('taskList');
    if (block.type === 'taskList') {
      expect(block.content.map((item) => item.attrs.checked)).toEqual([true, false]);
    }
  });

  it('converte citação', () => {
    const result = markdownToDoc('> citado');
    expect(firstBlock(result).type).toBe('blockquote');
  });

  it('converte bloco de código com linguagem', () => {
    const result = markdownToDoc('```ts\nconst x = 1;\nconsole.log(x);\n```');
    const block = firstBlock(result);
    expect(block.type).toBe('codeBlock');
    if (block.type === 'codeBlock') {
      expect(block.attrs.language).toBe('ts');
      expect(block.content?.map((node) => node.text).join('')).toBe(
        'const x = 1;\nconsole.log(x);',
      );
    }
  });

  it('converte régua', () => {
    const result = markdownToDoc('antes\n\n---\n\ndepois');
    expect(result.content.map((block) => block.type)).toEqual([
      'paragraph',
      'horizontalRule',
      'paragraph',
    ]);
  });

  it('converte link e marcas inline', () => {
    const result = markdownToDoc('**forte** *ênfase* `código` [site](https://exemplo.com)');
    const content = paragraphContent(firstBlock(result));
    expect(content).toHaveLength(7);
    expect(markTypes(content[0] as EditorInlineNode)).toEqual(['bold']);
    expect(markTypes(content[2] as EditorInlineNode)).toEqual(['italic']);
    expect(markTypes(content[4] as EditorInlineNode)).toEqual(['code']);
    expect(markTypes(content[6] as EditorInlineNode)).toEqual(['link']);
  });

  it('faz link inseguro virar texto', () => {
    const result = markdownToDoc('[clique](javascript:alert)');
    const content = paragraphContent(firstBlock(result));
    expect(content).toHaveLength(1);
    expect(content[0]?.type).toBe('text');
    expect(markTypes(content[0] as EditorInlineNode)).toEqual([]);
    expect(paragraphText(firstBlock(result))).toBe('clique');
  });

  it('faz HTML cru virar texto literal', () => {
    const result = markdownToDoc('<script>alert(1)</script>');
    expect(result.content.map((block) => block.type)).toEqual(['paragraph']);
    expect(paragraphText(firstBlock(result))).toBe('<script>alert(1)</script>');
    expect(docToMarkdown(result).markdown).toBe('<script>alert(1)</script>');
  });

  it('recusa entrada acima do limite de bytes', () => {
    const tooBig = 'a'.repeat(MCP_LIMITS.maxWriteBytes + 1);
    expect(() => markdownToDoc(tooBig)).toThrow(ValidationError);
    expect(() => markdownToDoc(tooBig)).toThrow(/bytes/i);
  });

  it('transforma documento vazio em parágrafo vazio válido', () => {
    const result = markdownToDoc('');
    expect(() => editorDocSchema.parse(result)).not.toThrow();
    expect(result.content).toHaveLength(1);
    expect(firstBlock(result).type).toBe('paragraph');
    expect(docToMarkdown(result).markdown).toBe('');
  });

  it('não cria parágrafo vazio entre blocos', () => {
    const result = markdownToDoc('# Título\n\n\nTexto');
    expect(result.content.map((block) => block.type)).toEqual(['heading', 'paragraph']);
  });

  it('mantém quebra de linha dentro do parágrafo', () => {
    const result = markdownToDoc('linha um\nlinha dois');
    const content = paragraphContent(firstBlock(result));
    expect(content.map((node) => node.type)).toEqual(['text', 'hardBreak', 'text']);
    expect(docToMarkdown(result).markdown).toBe('linha um\nlinha dois');
  });

  it('passa no schema do documento', () => {
    expect(() =>
      editorDocSchema.parse(markdownToDoc('# T\n\n- [ ] a\n\n```\nx\n```')),
    ).not.toThrow();
  });

  it('ida e volta preserva a estrutura', () => {
    const source = doc([
      paragraph(text('Introdução')),
      heading(1, 'Título'),
      heading(2, 'Seção'),
      heading(3, 'Detalhe'),
      bulletList(['café', 'pão']),
      orderedList(3, ['um', 'dois']),
      taskList([
        { label: 'feita', checked: true },
        { label: 'pendente', checked: false },
      ]),
      blockquote(paragraph(text('citado'))),
      codeBlock('ts', 'const x = 1;\nconsole.log(x);'),
      rule(),
      paragraph(
        text('Texto '),
        text('forte', [{ type: 'bold' }]),
        text(' '),
        text('ênfase', [{ type: 'italic' }]),
        text(' '),
        text('código', [{ type: 'code' }]),
        text(' e '),
        text('site', [{ type: 'link', attrs: { href: 'https://exemplo.com' } }]),
      ),
    ]);
    const markdown = docToMarkdown(source).markdown;
    const back = markdownToDoc(markdown);
    expect(() => editorDocSchema.parse(back)).not.toThrow();
    expect(back.content.map((block) => block.type)).toEqual(
      source.content.map((block) => block.type),
    );
    expect(docToMarkdown(back).markdown).toBe(markdown);
  });
});

describe('markdownToDoc com aninhamento hostil', () => {
  it('citações aninhadas demais dão ValidationError, não estouro de pilha', () => {
    expect(() => markdownToDoc('>'.repeat(60000))).toThrow(ValidationError);
  });

  it('lista aninhada demais dá ValidationError', () => {
    const deep = Array.from({ length: 2000 }, (_, level) => `${'  '.repeat(level)}- item`).join(
      '\n',
    );
    expect(() => markdownToDoc(deep)).toThrow(ValidationError);
  });

  it('três níveis de citação continuam aceitos', () => {
    const doc = markdownToDoc('> > > fundo');
    expect(doc.content[0]?.type).toBe('blockquote');
  });
});
