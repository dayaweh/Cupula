import type { EditorDoc } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ALL_EDITOR_SHORTCUTS, TOOLBAR_SHORTCUTS } from './editor-toolbar.tsx';
import { createEmptyNoteDoc } from './extensions.ts';
import { NoteEditor } from './note-editor.tsx';
import { SLASH_MENU_CHARACTER } from './shortcuts.ts';
import { SaveStatus } from './save-status.tsx';

/*
 * Acessibilidade, barra de formatação, link e anúncio do salvamento (contrato da fase 1,
 * seções 7.4, 7.5, 7.6 e 9.4/D5).
 *
 * Cobre o aceite de D5: `role="textbox"` com `aria-labelledby`/`aria-describedby`, títulos do
 * documento como h2/h3/h4, toolbar com navegação por setas e `aria-pressed`, diálogo de link com
 * foco preso, Escape devolvendo o foco e `javascript:` recusado, e o estado de salvamento em
 * `aria-live="polite"`.
 */

/** UUID fixo e válido (o teste não depende de aleatoriedade). */
function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

/* O jsdom não mede layout; o ProseMirror chama estas APIs ao rolar até a seleção. */
function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

/** Documento com os três níveis de título do contrato (§ 7.5). */
const HEADINGS_DOC: EditorDoc = {
  type: 'doc',
  attrs: { version: 1 },
  content: [
    {
      type: 'heading',
      attrs: { blockId: blockId(1), level: 1 },
      content: [{ type: 'text', text: 'Título de seção' }],
    },
    {
      type: 'heading',
      attrs: { blockId: blockId(2), level: 2 },
      content: [{ type: 'text', text: 'Subtítulo' }],
    },
    {
      type: 'heading',
      attrs: { blockId: blockId(3), level: 3 },
      content: [{ type: 'text', text: 'Sub-subtítulo' }],
    },
    {
      type: 'paragraph',
      attrs: { blockId: blockId(4) },
      content: [{ type: 'text', text: 'Corpo da nota.' }],
    },
  ],
};

function renderEditor(
  overrides: {
    readonly doc?: EditorDoc;
    readonly describedBy?: string;
    readonly readOnly?: boolean;
  } = {},
) {
  const onSave = vi.fn<(doc: EditorDoc) => void>();
  const view = render(
    <NoteEditor
      doc={overrides.doc ?? createEmptyNoteDoc()}
      revision={1}
      onSave={onSave}
      onUpload={() => undefined}
      labelledBy="titulo-da-nota"
      describedBy={overrides.describedBy}
      readOnly={overrides.readOnly ?? false}
    />,
  );

  return { onSave, ...view };
}

describe('acessibilidade do editor (D5)', () => {
  it('a superfície é textbox multilinha com aria-labelledby e aria-describedby', () => {
    renderEditor({ describedBy: 'estado-do-salvamento' });

    const textbox = screen.getByRole('textbox');
    expect(textbox).toHaveAttribute('aria-multiline', 'true');
    expect(textbox).toHaveAttribute('aria-labelledby', 'titulo-da-nota');
    expect(textbox).toHaveAttribute('aria-describedby', 'estado-do-salvamento');
    expect(textbox).toHaveAttribute('contenteditable', 'true');
  });

  it('nota somente leitura não mostra barra de formatação', () => {
    renderEditor({ doc: HEADINGS_DOC, readOnly: true });

    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveAttribute('contenteditable', 'false');
  });

  it('os títulos do documento saem como h2/h3/h4 (o h1 é o título da página)', () => {
    const { container } = renderEditor({ doc: HEADINGS_DOC });

    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Título de seção');
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Subtítulo');
    expect(screen.getByRole('heading', { level: 4 })).toHaveTextContent('Sub-subtítulo');

    expect(container.querySelector('h1')).toBeNull();
    expect(container.querySelector('h5')).toBeNull();
    expect(container.querySelector('div[data-level]')).toBeNull();
  });

  it('a barra é um toolbar navegável por setas, com roving tabindex', async () => {
    const user = userEvent.setup();
    renderEditor({});

    const toolbar = screen.getByRole('toolbar', { name: t('editor.toolbar.label') });
    const bold = within(toolbar).getByRole('button', { name: t('editor.toolbar.bold') });
    const italic = within(toolbar).getByRole('button', { name: t('editor.toolbar.italic') });

    bold.focus();
    expect(bold).toHaveFocus();
    expect(bold).toHaveAttribute('tabindex', '0');
    expect(italic).toHaveAttribute('tabindex', '-1');

    await user.keyboard('{ArrowRight}');
    expect(italic).toHaveFocus();
    expect(italic).toHaveAttribute('tabindex', '0');
    expect(bold).toHaveAttribute('tabindex', '-1');

    await user.keyboard('{ArrowLeft}');
    expect(bold).toHaveFocus();

    await user.keyboard('{End}');
    const link = within(toolbar).getByRole('button', { name: t('editor.toolbar.link') });
    expect(link).toHaveFocus();

    await user.keyboard('{Home}');
    expect(bold).toHaveFocus();
  });

  it('cada marca da barra expõe aria-pressed e o atalho documentado', async () => {
    const user = userEvent.setup();
    renderEditor({});

    const toolbar = screen.getByRole('toolbar', { name: t('editor.toolbar.label') });
    const bold = within(toolbar).getByRole('button', { name: t('editor.toolbar.bold') });

    expect(bold).toHaveAttribute('aria-pressed', 'false');
    expect(bold).toHaveAttribute('aria-keyshortcuts', 'Control+B Meta+B');

    bold.focus();
    await user.keyboard('{Enter}');

    expect(bold).toHaveAttribute('aria-pressed', 'true');
    // O comando devolve o foco ao texto (no React o `focus` do TipTap é assíncrono).
    await waitFor(() => {
      expect(screen.getByRole('textbox')).toHaveFocus();
    });
  });

  it('toda chave de atalho da barra tem texto em pt-BR e Mod+K está publicado', () => {
    expect(TOOLBAR_SHORTCUTS.map((shortcut) => shortcut.keys)).toContain('Mod+K');

    for (const shortcut of TOOLBAR_SHORTCUTS) {
      expect(t(shortcut.labelKey), shortcut.keys).not.toBe(shortcut.labelKey);
    }
  });

  it('a lista completa de atalhos soma a barra aos atalhos do editor, sem repetir tecla', () => {
    const keys = ALL_EDITOR_SHORTCUTS.map((shortcut) => shortcut.keys);

    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('Mod+K');
    expect(keys).toContain('Mod+Shift+B');
    expect(keys).toContain(SLASH_MENU_CHARACTER);
  });

  it('Mod+K abre o diálogo de link com foco no campo', async () => {
    const user = userEvent.setup();
    renderEditor({});

    await user.click(screen.getByRole('textbox'));
    await user.keyboard('{Control>}k{/Control}');

    const dialog = screen.getByRole('dialog', { name: t('editor.link.title') });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByRole('textbox', { name: t('editor.link.urlLabel') })).toHaveFocus();
    expect(dialog).toHaveAccessibleDescription(t('editor.link.hint'));
  });

  it('o diálogo de link prende o foco e Escape devolve para o botão que abriu', async () => {
    const user = userEvent.setup();
    renderEditor({});

    const toolbar = screen.getByRole('toolbar', { name: t('editor.toolbar.label') });
    const linkButton = within(toolbar).getByRole('button', { name: t('editor.toolbar.link') });
    await user.click(linkButton);

    const dialog = screen.getByRole('dialog', { name: t('editor.link.title') });
    const urlInput = within(dialog).getByRole('textbox', { name: t('editor.link.urlLabel') });
    const apply = within(dialog).getByRole('button', { name: t('editor.link.apply') });

    expect(urlInput).toHaveFocus();

    // Shift+Tab no primeiro campo vai para o último controle...
    await user.tab({ shift: true });
    expect(apply).toHaveFocus();
    // ...e Tab no último volta para o primeiro: o foco não escapa do diálogo.
    await user.tab();
    expect(urlInput).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(linkButton).toHaveFocus();
  });

  it('javascript: é recusado com erro anunciado e o link não é aplicado', async () => {
    const user = userEvent.setup();
    const { onSave } = renderEditor({});

    await user.click(screen.getByRole('textbox'));
    await user.keyboard('{Control>}k{/Control}');

    const dialog = screen.getByRole('dialog', { name: t('editor.link.title') });
    const urlInput = within(dialog).getByRole('textbox', { name: t('editor.link.urlLabel') });

    await user.type(urlInput, 'javascript:alert(1)');
    await user.click(within(dialog).getByRole('button', { name: t('editor.link.apply') }));

    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(t('editor.link.invalid'));
    expect(urlInput).toHaveAttribute('aria-invalid', 'true');
    expect(urlInput).toHaveFocus();

    // O texto da nota não recebeu marca nenhuma: `onSave` só viu a digitação, se houve.
    for (const [saved] of onSave.mock.calls) {
      expect(JSON.stringify(saved)).not.toContain('javascript:');
    }
  });

  it('link válido fecha o diálogo, aplica a marca e devolve o foco ao editor', async () => {
    const user = userEvent.setup();
    const { onSave } = renderEditor({});

    const textbox = screen.getByRole('textbox');
    await user.click(textbox);
    await user.type(textbox, 'pauta');
    await user.keyboard('{Control>}a{/Control}');
    await user.keyboard('{Control>}k{/Control}');

    const dialog = screen.getByRole('dialog', { name: t('editor.link.title') });
    const urlInput = within(dialog).getByRole('textbox', { name: t('editor.link.urlLabel') });
    await user.clear(urlInput);
    await user.type(urlInput, 'https://example.test/pauta');
    await user.click(within(dialog).getByRole('button', { name: t('editor.link.apply') }));

    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => {
      expect(screen.getByRole('textbox')).toHaveFocus();
    });

    const last = onSave.mock.calls.at(-1)?.[0];
    expect(last).toBeDefined();
    expect(JSON.stringify(last)).toContain('https://example.test/pauta');
  });

  it('o estado do salvamento é anunciado em aria-live="polite"', async () => {
    const user = userEvent.setup();
    const retry = vi.fn();
    const { rerender } = render(<SaveStatus state="saving" id="estado-do-salvamento" />);

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent(t('editor.save.saving'));

    rerender(<SaveStatus state="saved" id="estado-do-salvamento" />);
    expect(screen.getByRole('status')).toHaveTextContent(t('editor.save.saved'));

    rerender(<SaveStatus state="unsaved" id="estado-do-salvamento" />);
    expect(screen.getByRole('status')).toHaveTextContent(t('editor.save.unsaved'));

    rerender(<SaveStatus state="conflict" id="estado-do-salvamento" />);
    expect(screen.getByRole('status')).toHaveTextContent(t('editor.save.conflict'));

    rerender(<SaveStatus state="error" id="estado-do-salvamento" onRetry={retry} />);
    expect(screen.getByRole('status')).toHaveTextContent(t('editor.save.error'));

    await user.click(screen.getByRole('button', { name: t('editor.save.retry') }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
