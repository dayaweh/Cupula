import { editorDocSchema } from '@cupula/contracts';
import type { EditorBlock, EditorDoc } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { Editor } from '@tiptap/core';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createEmptyNoteDoc, createNoteExtensions } from './extensions.ts';
import { NoteEditor } from './note-editor.tsx';
import {
  SLASH_COMMANDS,
  applySlashCommand,
  filterSlashCommands,
  normalizeSlashText,
} from './slash-menu.tsx';
import type { SlashCommandId, SlashTrigger } from './slash-menu.tsx';

/*
 * Menu `/` do editor (contrato da fase 1, seções 7.3, 7.5 e 9.4/D3).
 *
 * Cobre filtro em português sem acento, abertura no bloco vazio (e só nele), inserção de bloco,
 * teclado com o foco no editor, `aria-activedescendant` e o placeholder vindo do i18n.
 */

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

function renderEditor() {
  const onSave = vi.fn<(doc: EditorDoc) => void>();
  const view = render(
    <NoteEditor
      doc={createEmptyNoteDoc()}
      revision={1}
      onSave={onSave}
      onUpload={() => undefined}
      labelledBy="titulo-da-nota"
    />,
  );

  return { onSave, textbox: screen.getByRole('textbox'), ...view };
}

function lastSaved(onSave: ReturnType<typeof vi.fn<(doc: EditorDoc) => void>>): EditorDoc {
  const saved = onSave.mock.calls.at(-1)?.[0];
  expect(saved).toBeDefined();
  if (saved === undefined) throw new Error('onSave não foi chamado');
  expect(editorDocSchema.safeParse(saved).success).toBe(true);
  return saved;
}

function blockTypes(doc: EditorDoc): readonly string[] {
  const blocks: readonly EditorBlock[] = doc.content;
  return blocks.map((block) => block.type);
}

describe('menu / (D3)', () => {
  it('filtra em português sem acento obrigatório', () => {
    expect(normalizeSlashText('Título')).toBe('titulo');

    const idsFor = (query: string): readonly string[] =>
      filterSlashCommands(query).map((command) => command.id);

    expect(idsFor('titulo')).toEqual(['heading']);
    expect(idsFor('título')).toEqual(['heading']);
    expect(idsFor('citacao')).toEqual(['quote']);
    expect(idsFor('codigo')).toEqual(['code']);
    expect(idsFor('imagem')).toEqual(['image']);
    expect(idsFor('arquivo')).toEqual(['file']);
    expect(idsFor('lista')).toEqual(['list']);
    expect(idsFor('divisor')).toEqual(['divider']);
    expect(idsFor('banco de dados')).toEqual(['database']);
  });

  it('tem os doze blocos do critério de aceite', () => {
    expect(SLASH_COMMANDS.map((command) => command.id)).toEqual([
      'table',
      'image',
      'file',
      'list',
      'heading',
      'quote',
      'code',
      'toggle',
      'columns',
      'callout',
      'database',
      'divider',
    ]);

    for (const command of SLASH_COMMANDS) {
      expect(t(command.labelKey)).not.toBe(command.labelKey);
      expect(t(command.descriptionKey)).not.toBe(command.descriptionKey);
    }
  });

  it('cada palavra do critério acha o bloco certo primeiro', () => {
    const expected: readonly (readonly [string, SlashCommandId])[] = [
      ['tabela', 'table'],
      ['imagem', 'image'],
      ['arquivo', 'file'],
      ['lista', 'list'],
      ['titulo', 'heading'],
      ['citacao', 'quote'],
      ['codigo', 'code'],
      ['toggle', 'toggle'],
      ['colunas', 'columns'],
      ['callout', 'callout'],
      ['banco de dados', 'database'],
      ['divisor', 'divider'],
    ];

    for (const [query, id] of expected) {
      expect({ query, id: filterSlashCommands(query)[0]?.id }).toEqual({ query, id });
    }
  });

  it('abre no bloco vazio, anuncia e aponta a opção ativa', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor();

    await user.click(textbox);
    await user.type(textbox, '/');

    const listbox = screen.getByRole('listbox', { name: 'Menu de blocos' });
    expect(listbox).toBeVisible();
    expect(screen.getAllByRole('option')).toHaveLength(SLASH_COMMANDS.length);
    expect(textbox).toHaveAttribute('aria-activedescendant', 'note-slash-option-table');
    expect(textbox).toHaveAttribute('aria-controls', 'note-slash-menu');
    expect(screen.getByRole('status')).toHaveTextContent('Menu de blocos, 12 opções');
  });

  it('não abre no meio de uma palavra', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor();

    await user.click(textbox);
    await user.type(textbox, 'texto/');

    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('abre também depois de um espaço', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor();

    await user.click(textbox);
    await user.type(textbox, 'veja /');

    expect(screen.getByRole('listbox', { name: 'Menu de blocos' })).toBeVisible();
    expect(screen.getAllByRole('option')).toHaveLength(SLASH_COMMANDS.length);
  });

  it('filtra pelo que foi digitado depois da barra', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor();

    await user.click(textbox);
    await user.type(textbox, '/imag');

    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('Imagem');
    expect(textbox).toHaveAttribute('aria-activedescendant', 'note-slash-option-image');
  });

  it('insere a tabela com Enter sem tirar o foco do editor', async () => {
    const user = userEvent.setup();
    const { onSave, textbox } = renderEditor();

    await user.click(textbox);
    await user.type(textbox, '/tabela');
    await user.keyboard('{Enter}');

    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(textbox);

    const saved = lastSaved(onSave);
    expect(blockTypes(saved)).toContain('table');
  });

  it('setas escolhem e Enter insere o bloco escolhido', async () => {
    const user = userEvent.setup();
    const { onSave, textbox } = renderEditor();

    await user.click(textbox);
    await user.type(textbox, '/');
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');

    // Quarta opção da lista: lista com marcadores (imagem e arquivo abrem seletor).
    expect(blockTypes(lastSaved(onSave))).toContain('bulletList');
    expect(document.activeElement).toBe(textbox);
  });

  it('Escape fecha o menu e o foco continua no editor', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor();

    await user.click(textbox);
    await user.type(textbox, '/');
    expect(screen.getByRole('listbox')).toBeVisible();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(textbox);

    // Enquanto a barra continua no bloco, o menu não reabre sozinho.
    await user.type(textbox, 'tab');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('a opção de imagem pede o arquivo (o bloco exige fileId)', async () => {
    const user = userEvent.setup();
    const onPickImage = vi.fn();
    render(
      <NoteEditor
        doc={createEmptyNoteDoc()}
        revision={1}
        onSave={() => undefined}
        onUpload={() => undefined}
        onPickImage={onPickImage}
        labelledBy="titulo-da-nota"
      />,
    );
    const textbox = screen.getByRole('textbox');

    await user.click(textbox);
    await user.type(textbox, '/imagem');
    await user.click(screen.getByRole('option', { name: /Imagem/ }));

    expect(onPickImage).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(textbox.textContent).toBe('');
  });

  it('a opção de arquivo pede um anexo amplo', async () => {
    const user = userEvent.setup();
    const onPickFile = vi.fn();
    render(
      <NoteEditor
        doc={createEmptyNoteDoc()}
        revision={1}
        onSave={() => undefined}
        onUpload={() => undefined}
        onPickFile={onPickFile}
        labelledBy="titulo-da-nota"
      />,
    );
    const textbox = screen.getByRole('textbox');

    await user.click(textbox);
    await user.type(textbox, '/arquivo');
    await user.click(screen.getByRole('option', { name: /Arquivo/ }));

    expect(onPickFile).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(textbox.textContent).toBe('');
  });

  it('mostra o placeholder no bloco vazio via i18n', () => {
    renderEditor();

    const empty = document.querySelector('[data-placeholder]');
    expect(empty).not.toBeNull();
    expect(empty).toHaveAttribute('data-placeholder', t('editor.placeholder'));
    expect(t('editor.placeholder')).toBe('Digite / para comandos');
  });

  it('não injeta <style> ao abrir o menu (CSP style-src self)', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor();

    await user.click(textbox);
    await user.type(textbox, '/');

    expect(document.querySelectorAll('style')).toHaveLength(0);
  });
});

const editors: Editor[] = [];

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});

function mountEmptyEditor(): Editor {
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
  editor.commands.setTextSelection(1);

  return editor;
}

/** Gatilho no começo do parágrafo vazio (a barra já foi apagada). */
const TRIGGER: SlashTrigger = { from: 1, to: 1, query: '' };

describe('inserção e conversão de blocos pelo menu (D3)', () => {
  const STRUCTURE: readonly (readonly [SlashCommandId, string])[] = [
    ['table', 'table'],
    ['toggle', 'details'],
    ['columns', 'columns'],
    ['callout', 'callout'],
    ['database', 'databaseBlock'],
    ['divider', 'horizontalRule'],
  ];

  it.each(STRUCTURE)('%s insere %s', (id, expected) => {
    const editor = mountEmptyEditor();

    expect(applySlashCommand(editor, TRIGGER, id)).toBe(true);

    const json = editor.getJSON();
    expect(
      json.content.some((block) => block.type === expected),
      expected,
    ).toBe(true);
    expect(editorDocSchema.safeParse(json).success).toBe(true);
  });

  const CONVERSIONS: readonly (readonly [SlashCommandId, string])[] = [
    ['heading', 'heading'],
    ['list', 'bulletList'],
    ['quote', 'blockquote'],
    ['code', 'codeBlock'],
  ];

  it.each(CONVERSIONS)('%s converte o parágrafo em %s', (id, expected) => {
    const editor = mountEmptyEditor();

    expect(applySlashCommand(editor, TRIGGER, id)).toBe(true);

    const json = editor.getJSON();
    expect(json.content[0]?.type).toBe(expected);
    expect(editorDocSchema.safeParse(json).success).toBe(true);
  });

  it('imagem não inventa um bloco inválido: só limpa a consulta', () => {
    const editor = mountEmptyEditor();

    expect(applySlashCommand(editor, TRIGGER, 'image')).toBe(true);

    const json = editor.getJSON();
    expect(json.content.some((block) => block.type === 'imageBlock')).toBe(false);
    expect(editorDocSchema.safeParse(json).success).toBe(true);
  });
});
