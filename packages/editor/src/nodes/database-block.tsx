import { EDITOR_DATABASE_VIEWS } from '@cupula/contracts';
import type { EditorDatabaseView } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { mergeAttributes, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { NodeViewProps } from '@tiptap/react';
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';

import { readStringAttribute } from './attributes.ts';

/**
 * Bloco `databaseBlock` (contrato da fase 1, seções 2.3, 6.1, 7.5 e pergunta 7 do dono).
 *
 * Nesta fase o documento guarda só a configuração de exibição: `blockId`, `view`, `title`,
 * `groupField`, `sortField` e `sortDir`. As linhas moram em `note_db_rows` e chegam por API
 * (B4/E) — por isso o editor renderiza um placeholder acessível, nunca dados inventados.
 *
 * Acessibilidade da 7.5: o bloco é um grupo rotulado, com o título visível e a visão atual em
 * texto (não só ícone ou cor).
 */

const VIEW_LABEL_KEYS = {
  table: 'editor.database.views.table',
  list: 'editor.database.views.list',
  gallery: 'editor.database.views.gallery',
  board: 'editor.database.views.board',
} as const satisfies Readonly<Record<EditorDatabaseView, MessageKey>>;

/** Visão válida do contrato; fora dela, tabela (defesa para HTML colado). */
export function isDatabaseView(value: string | null): value is EditorDatabaseView {
  if (value === null) return false;
  return EDITOR_DATABASE_VIEWS.some((view) => view === value);
}

function databaseViewOf(node: ProseMirrorNode): EditorDatabaseView {
  const view = readStringAttribute(node.attrs, 'view');
  return isDatabaseView(view) ? view : 'table';
}

/** Placeholder do bloco enquanto as linhas não chegam da API. */
export function DatabaseBlockPlaceholder({ node }: NodeViewProps) {
  const t = useT();
  const view = databaseViewOf(node);
  const title = readStringAttribute(node.attrs, 'title');
  const label = title !== null && title.length > 0 ? title : t('editor.database.untitled');
  const blockId = readStringAttribute(node.attrs, 'blockId');

  return (
    <NodeViewWrapper
      className="note-database"
      role="group"
      aria-label={t('editor.database.label')}
      data-view={view}
      data-block-id={blockId ?? undefined}
    >
      <span className="note-database__head">
        <span className="note-database__title">{label}</span>
        <span className="note-database__view">{t(VIEW_LABEL_KEYS[view])}</span>
      </span>
      <span className="note-database__hint">{t('editor.database.loading')}</span>
    </NodeViewWrapper>
  );
}

const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

/** Chave de campo válida do contrato (seção 3.1); fora da regra, o atributo não entra. */
function readFieldKey(value: string | null): string | null {
  return value !== null && FIELD_KEY_PATTERN.test(value) ? value : null;
}

/** Título do bloco limitado ao teto do contrato. */
function readDatabaseTitle(value: string | null): string | undefined {
  if (value === null) return undefined;
  return value.slice(0, 120);
}

export interface DatabaseBlockOptions {
  readonly HTMLAttributes: Record<string, string>;
}

export const DatabaseBlock = Node.create<DatabaseBlockOptions>({
  name: 'databaseBlock',

  group: 'block',

  atom: true,

  addOptions() {
    return { HTMLAttributes: {} };
  },

  addAttributes() {
    return {
      view: {
        default: 'table',
        parseHTML: (element) => element.getAttribute('data-view'),
        renderHTML: (attributes) => {
          const view = readStringAttribute(attributes, 'view');
          return { 'data-view': isDatabaseView(view) ? view : 'table' };
        },
      },
      title: {
        default: undefined,
        parseHTML: (element) => readDatabaseTitle(element.getAttribute('data-title')),
        renderHTML: (attributes) => {
          const title = readStringAttribute(attributes, 'title');
          return title === null ? {} : { 'data-title': readDatabaseTitle(title) ?? '' };
        },
      },
      groupField: {
        default: null,
        parseHTML: (element) => readFieldKey(element.getAttribute('data-group-field')),
        renderHTML: (attributes) => {
          const field = readFieldKey(readStringAttribute(attributes, 'groupField'));
          return field === null ? {} : { 'data-group-field': field };
        },
      },
      sortField: {
        default: null,
        parseHTML: (element) => readFieldKey(element.getAttribute('data-sort-field')),
        renderHTML: (attributes) => {
          const field = readFieldKey(readStringAttribute(attributes, 'sortField'));
          return field === null ? {} : { 'data-sort-field': field };
        },
      },
      sortDir: {
        default: undefined,
        parseHTML: (element) => {
          const value = element.getAttribute('data-sort-dir');
          return value === 'asc' || value === 'desc' ? value : undefined;
        },
        renderHTML: (attributes) => {
          const sortDir = readStringAttribute(attributes, 'sortDir');
          return sortDir === 'asc' || sortDir === 'desc' ? { 'data-sort-dir': sortDir } : {};
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="databaseBlock"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': 'databaseBlock',
        role: 'group',
        'aria-label': t('editor.database.label'),
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(DatabaseBlockPlaceholder);
  },
});
