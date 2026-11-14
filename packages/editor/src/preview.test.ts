import type { EditorDoc } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';

import { NOTE_PREVIEW_MAX_LENGTH, countWords, excerptFromText, notePreview } from './preview.ts';

/*
 * Leitura da nota (contrato da fase 1, seção 9.4/D5): contagem de palavras e trecho inicial a
 * partir de `docToPlainText`. Sem DOM: é a mesma leitura que o resumo/cartão usa.
 */

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const DOC: EditorDoc = {
  type: 'doc',
  attrs: { version: 1 },
  content: [
    {
      type: 'heading',
      attrs: { blockId: blockId(1), level: 1 },
      content: [{ type: 'text', text: 'Reunião de sexta' }],
    },
    {
      type: 'paragraph',
      attrs: { blockId: blockId(2) },
      content: [
        { type: 'text', text: 'Pauta com ' },
        { type: 'text', text: 'duas', marks: [{ type: 'bold' }] },
        { type: 'text', text: ' palavras e um ' },
        {
          type: 'text',
          text: 'link',
          marks: [{ type: 'link', attrs: { href: 'https://x.test' } }],
        },
      ],
    },
    {
      type: 'bulletList',
      attrs: { blockId: blockId(3) },
      content: [
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: blockId(4) },
              content: [{ type: 'text', text: 'primeiro item' }],
            },
          ],
        },
      ],
    },
    {
      type: 'imageBlock',
      attrs: { blockId: blockId(5), fileId: blockId(6) },
    },
  ],
};

const EMPTY_DOC: EditorDoc = {
  type: 'doc',
  attrs: { version: 1 },
  content: [{ type: 'paragraph', attrs: { blockId: blockId(7) } }],
};

describe('preview da nota (D5)', () => {
  it('conta palavras do texto plano, com acento e apóstrofo', () => {
    expect(countWords('Reunião de sexta')).toBe(3);
    expect(countWords('Ação, coração e pão!')).toBe(4);
    expect(countWords("d'água e d'água")).toBe(3);
    expect(countWords('  ')).toBe(0);
    expect(countWords('')).toBe(0);
  });

  it('conta palavras e monta o trecho inicial do documento', () => {
    const preview = notePreview(DOC);

    expect(preview.words).toBe(12);
    expect(preview.excerpt).toBe(
      'Reunião de sexta Pauta com duas palavras e um link primeiro item',
    );
    expect(preview.excerpt.length).toBeLessThanOrEqual(NOTE_PREVIEW_MAX_LENGTH);
  });

  it('documento sem texto devolve zero palavras e trecho vazio', () => {
    expect(notePreview(EMPTY_DOC)).toEqual({ words: 0, excerpt: '' });
  });

  it('corta no limite de palavra inteira e termina em reticências', () => {
    const text = 'uma duas três quatro cinco seis sete oito nove dez onze doze';
    const excerpt = excerptFromText(text, 18);

    expect(excerpt.endsWith('…')).toBe(true);
    expect(excerpt).toBe('uma duas três…');
    expect(text.startsWith(excerpt.slice(0, -1))).toBe(true);
  });

  it('não corta quando o texto cabe no limite', () => {
    expect(excerptFromText('  curto   demais  ', 30)).toBe('curto demais');
  });

  it('aceita limite customizado e nunca devolve menos de um caractere', () => {
    expect(notePreview(DOC, { maxLength: 10 }).excerpt.length).toBeLessThanOrEqual(11);
    expect(excerptFromText('abcdefghij', 0)).toBe('a…');
  });
});
