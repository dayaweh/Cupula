import { NOTE_LIMITS, safeHref } from '@cupula/contracts';
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import DOMPurify from 'dompurify';
import type { Config } from 'dompurify';

/**
 * Colagem de HTML no editor (contrato da fase 1, seções 6.2 e 9.4/D4).
 *
 * Duas barreiras, como o contrato manda:
 *
 * 1. **DOMPurify** com lista de permissão alinhada a `EDITOR_NODES`/`EDITOR_MARKS`: só entram
 *    as tags que o parser do ProseMirror sabe transformar em nó ou marca do contrato, sem
 *    `style`, `script`, `iframe`, `svg`, `img`, atributos `on*` nem `href` fora de
 *    `safeHref` (`http`, `https`, `mailto` ou caminho interno).
 * 2. **Schema do ProseMirror**, que descarta por construção tudo o que não está no vocabulário
 *    fechado (seção 6.1).
 *
 * Imagem **nunca** vem de HTML colado: `<img>` não está na lista de permissão, então um `src`
 * remoto (ou `data:`) não vira bloco nem dispara download — a promessa da seção 2.10 é nunca
 * buscar URL externa. Imagem que chega como arquivo no clipboard sobe por `media/upload.ts`.
 *
 * O HTML saneado continua sendo só um intermediário: quem guarda o conteúdo é o JSON do
 * editor, e a saída do `NoteEditor` sempre passa em `editorDocSchema`.
 */

/** Tags que podem sobreviver à colagem, uma para cada nó/marca do contrato que tem HTML. */
export const PASTE_ALLOWED_TAGS = [
  // blocos do contrato
  'p',
  'h1',
  'h2',
  'h3',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'hr',
  // inline do contrato
  'br',
  'strong',
  'b',
  'em',
  'i',
  's',
  'strike',
  'del',
  'u',
  'mark',
  'a',
  // tabela do contrato
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  // contêineres neutros que o navegador e editores de texto usam para agrupar parágrafos;
  // não viram nó (os atributos caem), só preservam o texto e as quebras.
  'div',
  'span',
  'figure',
  'figcaption',
  'aside',
] as const;

/**
 * Atributos permitidos. `href`/`title` são da marca de link; `start` é da lista ordenada;
 * `colspan`/`rowspan`/`colwidth` são das células — todos normalizados logo depois do
 * saneamento para caber nos limites do contrato.
 */
export const PASTE_ALLOWED_ATTRIBUTES = [
  'href',
  'title',
  'start',
  'colspan',
  'rowspan',
  'colwidth',
] as const;

/**
 * Tags que nunca podem aparecer, mesmo que alguém mexa na lista de permissão: mídia embutida,
 * script, estilo e tudo o que executa ou carrega recurso externo.
 */
const PASTE_FORBIDDEN_TAGS = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'link',
  'meta',
  'base',
  'svg',
  'math',
  'img',
  'picture',
  'source',
  'video',
  'audio',
  'canvas',
  'template',
  'slot',
] as const;

/** Atributos que nunca sobrevivem, mesmo que a lista de atributos mude. */
const PASTE_FORBIDDEN_ATTRIBUTES = ['style', 'class', 'id', 'src', 'srcset', 'data'] as const;

/**
 * Mesma regra de `safeHref`, em regex: `http`, `https`, `mailto` ou caminho interno absoluto.
 * O DOMPurify decide por regex antes de qualquer verificação nossa; o passe de normalização
 * confere com `safeHref` de novo, que também olha tamanho e caracteres de controle.
 */
export const SAFE_NOTE_HREF_PATTERN = /^(?:(?:https?|mailto):[^\s]+|\/(?!\/)[^\s\\]+)$/iu;

/**
 * Configuração do DOMPurify. `ALLOWED_URI_REGEXP` repete a regra de `safeHref` como regex
 * porque o DOMPurify decide por regex antes de qualquer verificação nossa; a verificação
 * exata vem no passe de normalização, abaixo.
 */
const PASTE_PURIFY_CONFIG = {
  ALLOWED_TAGS: [...PASTE_ALLOWED_TAGS],
  ALLOWED_ATTR: [...PASTE_ALLOWED_ATTRIBUTES],
  FORBID_TAGS: [...PASTE_FORBIDDEN_TAGS],
  FORBID_ATTR: [...PASTE_FORBIDDEN_ATTRIBUTES],
  // Sem `data-*` e sem `aria-*`: um bloco nosso (`figure[data-type="imageBlock"]`) colado de
  // outra nota não pode trazer `fileId` de terceiro nem atributo que o contrato não aceita.
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ALLOW_UNKNOWN_PROTOCOLS: false,
  ALLOWED_URI_REGEXP: SAFE_NOTE_HREF_PATTERN,
  KEEP_CONTENT: true,
} satisfies Config;

/** Inteiro dentro do intervalo, ou `null` quando o atributo não é um número utilizável. */
function parseIntInRange(value: string | null, min: number, max: number): number | null {
  if (value === null) return null;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

/** Normaliza `colspan`/`rowspan` (1–10) para o contrato; valor inválido sai do HTML. */
function normalizeSpan(element: Element, name: 'colspan' | 'rowspan'): void {
  const raw = element.getAttribute(name);
  if (raw === null) return;
  const value = parseIntInRange(raw, 1, NOTE_LIMITS.tableSpanMax);
  if (value === null) element.removeAttribute(name);
  else element.setAttribute(name, String(value));
}

/** Normaliza `colwidth` (até 12 inteiros de 20 a 2 000); lista vazia sai do HTML. */
function normalizeColwidth(element: Element): void {
  const raw = element.getAttribute('colwidth');
  if (raw === null) return;

  const widths: number[] = [];
  for (const part of raw.split(',')) {
    const value = parseIntInRange(part.trim(), NOTE_LIMITS.colwidthMin, NOTE_LIMITS.colwidthMax);
    if (value !== null) widths.push(value);
    if (widths.length >= NOTE_LIMITS.colwidthCount) break;
  }

  if (widths.length === 0) element.removeAttribute('colwidth');
  else element.setAttribute('colwidth', widths.join(','));
}

/**
 * Última conferência antes de entregar o HTML ao parser: `href` passa por `safeHref` de novo
 * (o regex do DOMPurify não vê espaços e caracteres de controle), `title` é truncado e os
 * atributos numéricos entram nos limites do contrato. Assim o que sai daqui gera documento
 * que `editorDocSchema` aceita.
 */
function normalizePastedFragment(fragment: DocumentFragment): void {
  for (const anchor of fragment.querySelectorAll('a')) {
    const href = anchor.getAttribute('href');
    if (href === null || !safeHref(href)) anchor.removeAttribute('href');

    const title = anchor.getAttribute('title');
    if (title !== null && title.length > NOTE_LIMITS.linkTitle) {
      anchor.setAttribute('title', title.slice(0, NOTE_LIMITS.linkTitle));
    }
  }

  for (const list of fragment.querySelectorAll('ol[start]')) {
    const raw = list.getAttribute('start');
    const start = parseIntInRange(raw, 1, NOTE_LIMITS.orderedListStartMax);
    if (start === null) list.removeAttribute('start');
    else list.setAttribute('start', String(start));
  }

  for (const cell of fragment.querySelectorAll(
    'th[colspan], th[rowspan], th[colwidth], td[colspan], td[rowspan], td[colwidth]',
  )) {
    normalizeSpan(cell, 'colspan');
    normalizeSpan(cell, 'rowspan');
    normalizeColwidth(cell);
  }
}

/**
 * Saneia o HTML que veio do clipboard. Devolve uma string pronta para o parser do ProseMirror;
 * nunca é renderizada no DOM da aplicação por conta própria.
 */
export function sanitizePastedHtml(html: string): string {
  const fragment = DOMPurify.sanitize(html, {
    ...PASTE_PURIFY_CONFIG,
    RETURN_DOM_FRAGMENT: true,
  });

  normalizePastedFragment(fragment);

  const holder = fragment.ownerDocument.createElement('div');
  holder.append(fragment);
  return holder.innerHTML;
}

/* ---------- Arquivos do clipboard e do arrasto ---------- */

/** Item de transferência com a forma mínima que o navegador garante (`DataTransferItem`). */
export interface TransferItemLike {
  readonly kind: string;
  getAsFile(): File | null;
}

/**
 * Transferência com a forma mínima usada aqui; `DataTransfer` do navegador casa por estrutura,
 * e o teste passa um objeto simples.
 */
export interface FileTransferLike {
  readonly files?: ArrayLike<File> | null | undefined;
  readonly items?: ArrayLike<TransferItemLike> | null | undefined;
}

/**
 * Arquivos de um `clipboardData`/`dataTransfer`: `files` primeiro (Chrome/Firefox) e `items`
 * como reserva (Safari expõe imagem em `items` com `files` vazio). Deduplica por identidade.
 */
export function filesFromTransfer(transfer: FileTransferLike | null | undefined): File[] {
  if (transfer === null || transfer === undefined) return [];

  const files: File[] = [];
  const seen = new Set<File>();

  const list = transfer.files;
  if (list !== undefined && list !== null) {
    for (let index = 0; index < list.length; index += 1) {
      const file = list[index];
      if (file === undefined || seen.has(file)) continue;
      seen.add(file);
      files.push(file);
    }
  }

  const items = transfer.items;
  if (items !== undefined && items !== null) {
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (item === undefined || item.kind !== 'file') continue;
      const file = item.getAsFile();
      if (file === null || seen.has(file)) continue;
      seen.add(file);
      files.push(file);
    }
  }

  return files;
}

/* ---------- Extensão ---------- */

/**
 * Plugue a sanitização no caminho de colagem do ProseMirror. `transformPastedHTML` é chamado
 * antes do parser; o schema do editor continua sendo a barreira que vale (seção 6.2).
 */
export const NotePaste = Extension.create({
  name: 'notePaste',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('notePaste'),
        props: {
          transformPastedHTML: (html) => sanitizePastedHtml(html),
        },
      }),
    ];
  },
});
