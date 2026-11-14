import { t } from '@cupula/i18n';
import type { MessageKey, Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import type { Editor, JSONContent } from '@tiptap/core';
import { Selection } from '@tiptap/pm/state';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Menu `/` do editor (contrato da fase 1, seções 7.2, 7.5 e 9.4/D3).
 *
 * - Abre quando a pessoa digita `/` no começo de um bloco vazio **ou** depois de um espaço, como
 *   no resto do app; a consulta é o texto entre a barra e o cursor.
 * - Filtra em português sem acento obrigatório: "titulo", "codigo" e "banco de dados" acham o
 *   bloco certo.
 * - O foco **não sai do editor**: as setas, `Enter` e `Escape` são tratados num ouvinte de
 *   `keydown` em fase de captura no próprio `.ProseMirror`, e a opção ativa é anunciada por
 *   `aria-activedescendant` + `aria-live` (seção 7.5).
 *
 * A lista é própria (`role="listbox"`) de propósito: o foco continua no texto, então um menu
 * Radix (que move o foco para dentro) atrapalharia (seção 7.2).
 */

export type SlashCommandId =
  | 'table'
  | 'image'
  | 'file'
  | 'list'
  | 'heading'
  | 'quote'
  | 'code'
  | 'toggle'
  | 'columns'
  | 'callout'
  | 'database'
  | 'divider';

export interface SlashCommandDefinition {
  readonly id: SlashCommandId;
  readonly labelKey: MessageKey;
  readonly descriptionKey: MessageKey;
  /** Palavras que também encontram o comando, sem depender do rótulo traduzido. */
  readonly keywords: readonly string[];
}

/** Ordem de exibição com o menu aberto e sem consulta. */
export const SLASH_COMMANDS: readonly SlashCommandDefinition[] = Object.freeze([
  {
    id: 'table',
    labelKey: 'editor.commands.table',
    descriptionKey: 'editor.commands.tableDescription',
    keywords: ['tabela', 'table', 'grade', 'planilha'],
  },
  {
    id: 'image',
    labelKey: 'editor.commands.image',
    descriptionKey: 'editor.commands.imageDescription',
    keywords: ['imagem', 'image', 'foto', 'figura'],
  },
  {
    id: 'file',
    labelKey: 'editor.commands.file',
    descriptionKey: 'editor.commands.fileDescription',
    keywords: ['arquivo', 'file', 'anexo', 'pdf', 'documento'],
  },
  {
    id: 'list',
    labelKey: 'editor.commands.list',
    descriptionKey: 'editor.commands.listDescription',
    keywords: ['lista', 'list', 'marcadores', 'bullets'],
  },
  {
    id: 'heading',
    labelKey: 'editor.commands.heading',
    descriptionKey: 'editor.commands.headingDescription',
    keywords: ['titulo', 'heading', 'h2', 'secao'],
  },
  {
    id: 'quote',
    labelKey: 'editor.commands.quote',
    descriptionKey: 'editor.commands.quoteDescription',
    keywords: ['citacao', 'quote', 'blockquote', 'recuo'],
  },
  {
    id: 'code',
    labelKey: 'editor.commands.code',
    descriptionKey: 'editor.commands.codeDescription',
    keywords: ['codigo', 'code', 'bloco de codigo', 'monoespacado'],
  },
  {
    id: 'toggle',
    labelKey: 'editor.commands.toggle',
    descriptionKey: 'editor.commands.toggleDescription',
    keywords: ['toggle', 'recolhivel', 'acordeao', 'details'],
  },
  {
    id: 'columns',
    labelKey: 'editor.commands.columns',
    descriptionKey: 'editor.commands.columnsDescription',
    keywords: ['colunas', 'columns', 'duas colunas', 'layout'],
  },
  {
    id: 'callout',
    labelKey: 'editor.commands.callout',
    descriptionKey: 'editor.commands.calloutDescription',
    keywords: ['callout', 'destaque', 'aviso', 'nota'],
  },
  {
    id: 'database',
    labelKey: 'editor.commands.database',
    descriptionKey: 'editor.commands.databaseDescription',
    keywords: ['banco de dados', 'database', 'base', 'registros'],
  },
  {
    id: 'divider',
    labelKey: 'editor.commands.divider',
    descriptionKey: 'editor.commands.dividerDescription',
    keywords: ['divisor', 'divider', 'linha', 'separador', 'regua'],
  },
]);

/** Identificador do listbox, referenciado por `aria-controls` no editor. */
export const SLASH_MENU_ID = 'note-slash-menu';

/** Símbolo da barra que abre o menu. */
export const SLASH_TRIGGER = '/';

/** Texto normalizado para comparação: sem acento, minúsculo e sem espaço nas pontas. */
export function normalizeSlashText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .toLowerCase()
    .trim();
}

/**
 * Filtra os comandos pela consulta. Cada palavra digitada precisa aparecer no rótulo, na
 * descrição ou nas palavras-chave — assim "banco dados" também acha "Banco de dados".
 */
export function filterSlashCommands(
  query: string,
  translate: Translate = t,
): readonly SlashCommandDefinition[] {
  const tokens = normalizeSlashText(query)
    .split(/\s+/u)
    .filter((token) => token.length > 0);

  if (tokens.length === 0) return SLASH_COMMANDS;

  return SLASH_COMMANDS.filter((command) => {
    const haystack = normalizeSlashText(
      [
        translate(command.labelKey),
        translate(command.descriptionKey),
        command.id,
        ...command.keywords,
      ].join(' '),
    );

    return tokens.every((token) => haystack.includes(token));
  });
}

/** Onde a barra está e o que já foi digitado depois dela. */
export interface SlashTrigger {
  /** Posição absoluta do caractere `/`. */
  readonly from: number;
  /** Posição do cursor (fim da consulta). */
  readonly to: number;
  /** Texto entre a barra e o cursor. */
  readonly query: string;
}

/**
 * Detecta o gatilho do menu a partir da seleção. Devolve `null` quando não há barra utilizável:
 * seleção com intervalo, bloco de código ou barra colada em palavra ("abc/def" não abre menu).
 */
export function detectSlashTrigger(editor: Editor): SlashTrigger | null {
  if (!editor.isEditable) return null;

  const { selection } = editor.state;
  if (!selection.empty) return null;

  const $from = selection.$from;
  if ($from.parent.type.spec.code === true) return null;

  const text = $from.parent.textBetween(0, $from.parentOffset, '\n', '\n');
  const slashIndex = text.lastIndexOf(SLASH_TRIGGER);
  if (slashIndex < 0) return null;

  const before = slashIndex === 0 ? '' : text.slice(slashIndex - 1, slashIndex);
  if (before !== '' && !/\s/u.test(before)) return null;

  const query = text.slice(slashIndex + 1);
  if (query.includes('\n')) return null;

  return {
    from: $from.start() + slashIndex,
    to: selection.from,
    query,
  };
}

/** Parágrafo vazio usado nos blocos que o contrato exige com conteúdo. */
function paragraph(): JSONContent {
  return { type: 'paragraph' };
}

/** Tabela de 3 por 3 com a primeira linha de cabeçalho. */
function tableContent(): JSONContent {
  const rows: JSONContent[] = [];
  for (let row = 0; row < 3; row += 1) {
    const cells: JSONContent[] = [];
    for (let column = 0; column < 3; column += 1) {
      cells.push({
        type: row === 0 ? 'tableHeader' : 'tableCell',
        content: [paragraph()],
      });
    }
    rows.push({ type: 'tableRow', content: cells });
  }
  return { type: 'table', content: rows };
}

/** Blocos inseridos por cada comando de estrutura. */
function blocksOf(id: SlashCommandId): readonly JSONContent[] | null {
  switch (id) {
    case 'table':
      return [tableContent()];
    case 'toggle':
      return [
        {
          type: 'details',
          attrs: { open: true },
          content: [{ type: 'detailsSummary' }, { type: 'detailsContent', content: [paragraph()] }],
        },
      ];
    case 'columns':
      return [
        {
          type: 'columns',
          content: [
            { type: 'column', content: [paragraph()] },
            { type: 'column', content: [paragraph()] },
          ],
        },
      ];
    case 'callout':
      return [{ type: 'callout', attrs: { tone: 'info' }, content: [paragraph()] }];
    case 'database':
      return [{ type: 'databaseBlock', attrs: { view: 'table' } }];
    case 'divider':
      return [{ type: 'horizontalRule' }, paragraph()];
    default:
      return null;
  }
}

/**
 * Substitui o bloco vazio pelo conteúdo novo, em uma transação só. Com texto antes da barra, o
 * bloco é inserido no cursor (o ProseMirror divide o parágrafo no ponto certo).
 */
function insertBlocks(editor: Editor, blocks: readonly JSONContent[]): boolean {
  const { state } = editor;
  const { $from } = state.selection;
  const emptyTextblock = $from.parent.isTextblock && $from.parent.content.size === 0;

  if (!emptyTextblock) {
    return editor
      .chain()
      .focus()
      .insertContent([...blocks])
      .run();
  }

  const from = $from.before($from.depth);
  const to = $from.after($from.depth);
  const nodes = blocks.map((block) => state.schema.nodeFromJSON(block));
  const tr = state.tr.replaceWith(from, to, nodes);
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(from + 1, tr.doc.content.size))));
  tr.scrollIntoView();
  editor.view.dispatch(tr);
  editor.commands.focus();
  return true;
}

/**
 * Aplica um comando do menu. A barra e a consulta são apagadas antes; cada comando transforma o
 * bloco atual ou insere o bloco novo — nunca um nó fora do vocabulário do contrato.
 */
export function applySlashCommand(
  editor: Editor,
  trigger: SlashTrigger,
  id: SlashCommandId,
): boolean {
  const removed = editor.chain().focus().deleteRange({ from: trigger.from, to: trigger.to }).run();

  if (!removed) return false;

  // O bloco de imagem exige `fileId` existente (seção 6.1): a barra e a consulta saem do texto e
  // quem chamou abre o seletor de arquivo; o upload (D4) insere o bloco com o `fileId` real.
  // O comando "Arquivo" segue o mesmo caminho, com `accept` amplo para PDF, texto e o resto.
  if (id === 'image' || id === 'file') return true;

  const blocks = blocksOf(id);
  if (blocks !== null) return insertBlocks(editor, blocks);

  switch (id) {
    case 'heading':
      return editor.chain().focus().setNode('heading', { level: 2 }).run();
    case 'list':
      return editor.chain().focus().toggleBulletList().run();
    case 'quote':
      return editor.chain().focus().toggleBlockquote().run();
    case 'code':
      return editor.chain().focus().toggleCodeBlock().run();
    default:
      return false;
  }
}

export interface SlashMenuProps {
  readonly editor: Editor;
  readonly trigger: SlashTrigger;
  /** Fecha sem inserir (Escape, clique fora ou comando aplicado). */
  readonly onDismiss: () => void;
  /** Abre o seletor de arquivo do comando "Imagem" (o upload insere o bloco, D4). */
  readonly onPickImage?: (() => void) | undefined;
  /** Abre o seletor de arquivo amplo do comando "Arquivo" (PDF, texto, o resto). */
  readonly onPickFile?: (() => void) | undefined;
}

/** Id estável da opção, usado por `aria-activedescendant`. */
function optionId(id: SlashCommandId): string {
  return `note-slash-option-${id}`;
}

export function SlashMenu({ editor, trigger, onDismiss, onPickImage, onPickFile }: SlashMenuProps) {
  const translate = useT();
  const commands = filterSlashCommands(trigger.query, translate);
  const [activeIndex, setActiveIndex] = useState(0);
  const [query, setQuery] = useState(trigger.query);
  const boxRef = useRef<HTMLDivElement | null>(null);

  // Consulta nova volta a apontar para o primeiro comando (o índice antigo pode não existir).
  if (query !== trigger.query) {
    setQuery(trigger.query);
    setActiveIndex(0);
  }

  const safeIndex = commands.length === 0 ? 0 : Math.min(activeIndex, commands.length - 1);
  const active = commands[safeIndex] ?? null;

  const chooseCommand = useCallback(
    (command: SlashCommandDefinition): void => {
      if (!applySlashCommand(editor, trigger, command.id)) return;
      if (command.id === 'image') onPickImage?.();
      if (command.id === 'file') onPickFile?.();
      onDismiss();
    },
    [editor, onDismiss, onPickFile, onPickImage, trigger],
  );

  useEffect(() => {
    const box = boxRef.current;
    if (box === null) return;

    const { view } = editor;
    try {
      const coords = view.coordsAtPos(trigger.from);
      const rect = view.dom.getBoundingClientRect();
      box.style.setProperty('--note-menu-left', `${Math.max(0, coords.left - rect.left)}px`);
      box.style.setProperty('--note-menu-top', `${Math.max(0, coords.bottom - rect.top + 4)}px`);
    } catch {
      // jsdom não mede layout: sem coordenadas, o CSS posiciona o menu no começo do bloco.
    }
  }, [editor, trigger.from]);

  useEffect(() => {
    const surface = editor.view.dom;
    surface.setAttribute('aria-controls', SLASH_MENU_ID);
    surface.setAttribute('aria-haspopup', 'listbox');

    if (active === null) {
      surface.removeAttribute('aria-activedescendant');
    } else {
      surface.setAttribute('aria-activedescendant', optionId(active.id));
    }

    return () => {
      surface.removeAttribute('aria-controls');
      surface.removeAttribute('aria-haspopup');
      surface.removeAttribute('aria-activedescendant');
    };
  }, [editor, active]);

  useEffect(() => {
    const surface = editor.view.dom;

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.isComposing) return;

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        if (commands.length === 0) return;

        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActiveIndex((current) => {
          const next =
            (Math.min(current, commands.length - 1) + step + commands.length) % commands.length;
          return next;
        });
        return;
      }

      if (event.key === 'Enter' || event.key === 'Tab') {
        if (active === null) return;
        event.preventDefault();
        event.stopPropagation();
        chooseCommand(active);
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onDismiss();
      }
    };

    surface.addEventListener('keydown', onKeyDown, true);
    return () => {
      surface.removeEventListener('keydown', onKeyDown, true);
    };
  }, [active, chooseCommand, commands, editor, onDismiss]);

  const status =
    active === null
      ? translate('editor.slash.empty')
      : translate('editor.slash.announce', { count: commands.length });

  return (
    <div className="note-slash" ref={boxRef}>
      <p className="note-editor__sr-only" role="status" aria-live="polite">
        {status}
      </p>
      <div
        id={SLASH_MENU_ID}
        className="note-slash__list"
        role="listbox"
        aria-label={translate('editor.slash.label')}
      >
        {commands.length === 0 ? (
          <p className="note-slash__empty">{translate('editor.slash.empty')}</p>
        ) : (
          commands.map((command, index) => (
            <div
              key={command.id}
              id={optionId(command.id)}
              role="option"
              aria-selected={index === safeIndex}
              className="note-slash__option"
              data-active={index === safeIndex}
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onMouseEnter={() => {
                setActiveIndex(index);
              }}
              onClick={() => {
                chooseCommand(command);
              }}
            >
              <span className="note-slash__label">{translate(command.labelKey)}</span>
              <span className="note-slash__description">{translate(command.descriptionKey)}</span>
            </div>
          ))
        )}
      </div>
      <p className="note-slash__hint">{translate('editor.slash.hint')}</p>
    </div>
  );
}
