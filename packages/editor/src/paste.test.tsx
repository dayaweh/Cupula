import { docToPlainText, editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createEmptyNoteDoc, createNoteExtensions } from './extensions.ts';
import { filesFromTransfer, sanitizePastedHtml } from './paste.ts';

/*
 * S1 (contrato da fase 1, seção 6.6): colar HTML com `<img onerror>`, `<script>`, `javascript:`
 * em `href`, `<style>`, `<iframe>`, `<svg onload>`, atributos `on*` e `style` não produz nó nem
 * atributo perigoso. Cobre variações com entidades HTML e maiúsculas.
 *
 * O caminho testado é o de produção: a extensão `NotePaste` instala `transformPastedHTML`
 * (DOMPurify com lista de permissão) e o parser do ProseMirror aplica o schema do contrato em
 * seguida. O documento resultante é validado com `editorDocSchema`.
 */

const editors: Editor[] = [];

/*
 * O jsdom não mede layout e não tem `ClipboardEvent` (o `view.pasteHTML` cria um por padrão).
 * Os stubs são só para o ProseMirror conseguir despachar a transação de colagem.
 */
function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

beforeEach(() => {
  vi.stubGlobal('ClipboardEvent', class ClipboardEventPolyfill extends Event {});
  Range.prototype.getClientRects = emptyRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
  Element.prototype.getClientRects = emptyRectList;
  Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
});

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

interface PastedNote {
  readonly doc: EditorDoc;
  readonly dom: string;
}

/** Cola o HTML no editor real (saneamento + parser) e valida o documento pelo contrato. */
function paste(html: string): PastedNote {
  const element = document.createElement('div');
  document.body.append(element);

  const editor = new Editor({
    element,
    extensions: createNoteExtensions(),
    content: null,
    injectCSS: false,
  });
  editors.push(editor);

  editor.commands.setContent(editor.schema.nodeFromJSON(createEmptyNoteDoc()), {
    emitUpdate: false,
  });
  editor.view.pasteHTML(html);

  const parsed = editorDocSchema.safeParse(editor.getJSON());
  if (!parsed.success) {
    throw new Error(`documento colado fora do contrato: ${parsed.error.message}`);
  }

  return { doc: parsed.data, dom: editor.view.dom.innerHTML };
}

/** Nada disto pode aparecer no DOM montado nem no JSON que iria para o servidor. */
const DANGEROUS_DOM = [
  /<script/iu,
  /<style/iu,
  /<iframe/iu,
  /<svg/iu,
  /<img/iu,
  /javascript:/iu,
  /onerror/iu,
  /onload/iu,
  /\son[a-z]+\s*=/iu,
  /\sstyle\s*=/iu,
] as const;

function expectNoDanger(note: PastedNote): void {
  for (const pattern of DANGEROUS_DOM) {
    expect(note.dom).not.toMatch(pattern);
    expect(JSON.stringify(note.doc)).not.toMatch(pattern);
  }
}

const HOSTILE_CASES: readonly { readonly name: string; readonly html: string }[] = [
  {
    name: '<img onerror>',
    html: '<p>texto seguro</p><img src="https://externo.test/foto.png" onerror="alert(1)">',
  },
  { name: '<script>', html: '<p>texto seguro</p><script>alert(1)</script>' },
  {
    name: 'javascript: em href',
    html: '<p>texto seguro <a href="javascript:alert(1)">clique</a></p>',
  },
  {
    name: '<style> com url()',
    html: '<style>p{background:url(javascript:alert(1))}</style><p>texto seguro</p>',
  },
  { name: '<iframe>', html: '<iframe src="https://externo.test"></iframe><p>texto seguro</p>' },
  { name: '<svg onload>', html: '<svg onload="alert(1)"><circle/></svg><p>texto seguro</p>' },
  {
    name: 'atributos on* e style',
    html: '<p onclick="alert(1)" onmouseover="x()" style="color:red">texto seguro</p>',
  },
  {
    name: 'maiúsculas e entidades',
    html: '<P>texto seguro</P><IMG SRC=x ONERROR=alert(1)><A HREF="jav&#x61;script:alert(1)">x</A><ScRiPt>alert(1)</sCrIpT>',
  },
  {
    name: 'entidade de tabulação no esquema',
    html: '<p>texto seguro <a href="java&#9;script:alert(1)">x</a></p>',
  },
  {
    name: 'bloco de imagem forjado com fileId',
    html: '<figure data-type="imageBlock" data-file-id="00000000-0000-4000-8000-000000000042"><img src="https://externo.test/foto.png"></figure><p>texto seguro</p>',
  },
  {
    name: 'link com data: e href enorme',
    html: `<p>texto seguro <a href="data:text/html;base64,PHNjcmlwdD4=">x</a> <a href="https://ok.test/${'a'.repeat(3000)}">grande</a></p>`,
  },
];

describe('colagem de HTML (S1)', () => {
  it.each(HOSTILE_CASES)('não produz nó nem atributo perigoso: $name', ({ html }) => {
    const note = paste(html);

    expectNoDanger(note);
    expect(docToPlainText(note.doc)).toContain('texto seguro');
  });

  it('nunca cria imageBlock a partir de HTML colado (src remoto é descartado)', () => {
    const note = paste(
      '<p>antes</p><img src="https://externo.test/foto.png" alt="foto"><img src="data:image/png;base64,AAAA">',
    );

    expect(note.dom).not.toContain('<img');
    expect(JSON.stringify(note.doc)).not.toContain('imageBlock');
    expect(docToPlainText(note.doc)).toContain('antes');
  });

  it('mantém o que é do contrato: texto, negrito, link https, lista e tabela', () => {
    const note = paste(
      '<p>texto <strong>forte</strong> <a href="https://ok.test/pauta" title="pauta">link</a></p><ul><li>item</li></ul><table><tbody><tr><th>cabeça</th><td>célula</td></tr></tbody></table>',
    );

    const json = JSON.stringify(note.doc);
    expect(json).toContain('"type":"bold"');
    expect(json).toContain('"href":"https://ok.test/pauta"');
    expect(json).toContain('"type":"bulletList"');
    expect(json).toContain('"type":"tableHeader"');
  });

  it('normaliza atributos numéricos para os limites do contrato', () => {
    const note = paste(
      '<ol start="5000"><li>x</li></ol><table><tbody><tr><td colspan="99" rowspan="0" colwidth="1,9999,120">c</td></tr></tbody></table>',
    );

    const cells = JSON.stringify(note.doc);
    expect(cells).not.toContain('"colspan":99');
    expect(cells).not.toContain('"rowspan":0');
    expect(cells).not.toContain('9999');
  });

  it('saneia direto a string de HTML antes de qualquer parser', () => {
    const clean = sanitizePastedHtml(
      '<P STYLE="color:red" ONCLICK="x()">ok</P><SCRIPT>alert(1)</SCRIPT><A HREF="JAVASCRIPT:alert(1)">y</A>',
    );

    expect(clean).toContain('ok');
    expect(clean.toLowerCase()).not.toContain('<script');
    expect(clean.toLowerCase()).not.toContain('javascript:');
    expect(clean.toLowerCase()).not.toContain('onclick');
    expect(clean.toLowerCase()).not.toContain('style');
  });

  it.each([
    '<table></table>',
    '<ul></ul>',
    '<ol></ol>',
    '<blockquote></blockquote>',
    '<pre></pre>',
    '<div><br></div>',
    '<h1></h1>',
    '<table><tbody><tr><td><p>x</p></td></tr></tbody></table>',
  ])('estrutura vazia ou parcial continua válida: %s', (html) => {
    expect(() => paste(html)).not.toThrow();
  });
});

describe('arquivos da transferência', () => {
  it('lê files e completa por items, sem repetir', () => {
    const primeiro = new File(['a'], 'a.png', { type: 'image/png' });
    const segundo = new File(['b'], 'b.pdf', { type: 'application/pdf' });
    const mesmo = new File(['a'], 'a.png', { type: 'image/png' });

    const files = filesFromTransfer({
      files: [primeiro],
      items: [
        { kind: 'file', getAsFile: () => segundo },
        { kind: 'string', getAsFile: () => mesmo },
      ],
    });

    expect(files).toEqual([primeiro, segundo]);
  });

  it('devolve lista vazia sem transferência ou sem arquivo', () => {
    expect(filesFromTransfer(null)).toEqual([]);
    expect(filesFromTransfer({ files: [], items: [] })).toEqual([]);
  });
});
