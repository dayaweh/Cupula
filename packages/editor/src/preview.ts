import { docToPlainText } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';

/**
 * Leitura da nota para listas, cartões e resumos (contrato da fase 1, seções 2.1 e 9.4/D5).
 *
 * A fonte do texto é `docToPlainText` de `@cupula/contracts` — a mesma função usada no índice de
 * busca e no `content_text` —, então a contagem e a prévia batem com o que o servidor indexa.
 * Nada aqui toca DOM: `preview.ts` roda em Node (teste, exportação, resumo no servidor).
 */

/** Tamanho padrão do trecho inicial, em caracteres (medida de 68 caracteres do corpo). */
export const NOTE_PREVIEW_MAX_LENGTH = 160;

/**
 * Palavra = sequência de letras/números, com apóstrofo interno (`d'água`) contando junto.
 * Acentuação entra pela classe `\p{L}`; hífen separa duas palavras, como na leitura humana.
 */
const WORD_PATTERN = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;

/** Quantidade de palavras de um texto já em texto plano. */
export function countWords(text: string): number {
  return text.match(WORD_PATTERN)?.length ?? 0;
}

/**
 * Trecho inicial do texto: espaços e quebras viram um espaço só, o corte acontece na última
 * palavra inteira antes do limite e o resultado termina em reticências. Texto vazio devolve
 * string vazia (quem exibe decide o estado vazio da seção 7.3).
 */
export function excerptFromText(text: string, maxLength = NOTE_PREVIEW_MAX_LENGTH): string {
  const collapsed = text.replace(/\s+/gu, ' ').trim();
  if (collapsed.length === 0) return '';

  const limit = Number.isFinite(maxLength)
    ? Math.max(1, Math.trunc(maxLength))
    : NOTE_PREVIEW_MAX_LENGTH;
  if (collapsed.length <= limit) return collapsed;

  // Um caractere a mais permite achar o espaço que fecha a última palavra inteira.
  const head = collapsed.slice(0, limit + 1);
  const lastSpace = head.lastIndexOf(' ');
  const cut = lastSpace > 0 ? head.slice(0, lastSpace) : collapsed.slice(0, limit);

  return `${cut.trimEnd()}…`;
}

export interface NotePreview {
  /** Palavras contadas pelo mesmo texto plano do índice de busca. */
  readonly words: number;
  /** Trecho inicial de uma linha, pronto para o cartão da nota. */
  readonly excerpt: string;
}

export interface NotePreviewOptions {
  /** Tamanho do trecho inicial; padrão `NOTE_PREVIEW_MAX_LENGTH`. */
  readonly maxLength?: number | undefined;
}

/** Contagem de palavras e trecho inicial de um documento do editor. */
export function notePreview(doc: EditorDoc, options: NotePreviewOptions = {}): NotePreview {
  const text = docToPlainText(doc);
  const maxLength = options.maxLength ?? NOTE_PREVIEW_MAX_LENGTH;

  return {
    words: countWords(text),
    excerpt: excerptFromText(text, maxLength),
  };
}
