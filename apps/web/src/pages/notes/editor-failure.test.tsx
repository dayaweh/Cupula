import type { EditorDoc } from '@cupula/contracts';
import type * as EditorModule from '@cupula/editor';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { NOTE_AUTOSAVE_DELAY_MS } from './use-note-autosave.ts';

/*
 * QA-1-01 (parte da tela): o editor falha ao abrir um documento e, antes da correção, o
 * autosave ainda gravava um documento vazio. O mock do `NoteEditor` reproduz exatamente essa
 * ordem: ele entrega um documento vazio ao autosave e, em seguida, lança o erro do editor.
 * A tela precisa mostrar o estado de erro (com “Abrir versões”) e não pode emitir nenhum
 * `PATCH /pages/:id/content` depois disso.
 */
vi.mock('@cupula/editor', async (importOriginal) => {
  const actual = await importOriginal<typeof EditorModule>();
  const { useEffect } = await import('react');

  function NoteEditor(props: EditorModule.NoteEditorProps) {
    const shouldCrash = JSON.stringify(props.doc).includes('quebra ao carregar');
    const { onSave } = props;

    useEffect(() => {
      if (!shouldCrash) return;
      // O defeito real: o editor reporta um documento vazio e logo depois estoura.
      onSave({
        type: 'doc',
        attrs: { version: 1 },
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: '11111111-1111-4111-8111-111111111111' },
          },
        ],
      });
      throw new Error('Position 21 outside of fragment (<paragraph>)');
    }, [onSave, shouldCrash]);

    return actual.NoteEditor(props);
  }

  return { ...actual, NoteEditor };
});

const LAZY_TIMEOUT = 10_000;

describe('falha ao montar o editor (QA-1-01)', () => {
  it('mostra estado de erro, abre as versões e não grava nada depois do erro', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const api = new FakeApi();
    const safeDoc: EditorDoc = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: api.id() },
          content: [{ type: 'text', text: 'Versão segura que abre.' }],
        },
      ],
    };
    const page = api.addPage('Nota com documento quebrado', { doc: safeDoc });
    const version = api.addVersion(page.id, 'manual', 'Rascunho seguro');
    const record = api.pages[0];
    if (!record) throw new Error('Página do teste não encontrada no fake.');
    const doc: EditorDoc = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: api.id() },
          content: [{ type: 'text', text: 'Este documento quebra ao carregar.' }],
        },
      ],
    };
    record.doc = doc;
    record.revision = 2;
    const contentPath = `/pages/${page.id}/content`;

    renderApp(`/anotacoes/${page.id}`, { api });

    expect(
      await screen.findByRole(
        'heading',
        { name: 'Não deu para abrir o editor desta nota' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Nota com documento quebrado' })).toBeNull();

    // O debounce do autosave já teria disparado; o flush de saída também não pode gravar.
    await act(async () => {
      await new Promise((resolve) => {
        window.setTimeout(resolve, NOTE_AUTOSAVE_DELAY_MS + 200);
      });
    });
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(new Event('beforeunload'));
    });
    expect(api.callsTo('PATCH', contentPath)).toHaveLength(0);

    // O detalhe técnico foi para o console, não para a tela.
    expect(document.body.textContent).not.toContain('Position 21');
    expect(
      consoleError.mock.calls.some(
        (args) => args[0] === '[cupula/web] falha ao montar o editor da nota:',
      ),
    ).toBe(true);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Abrir versões' }));
    const dialog = await screen.findByRole('dialog', { name: 'Histórico de versões' });

    // A restauração continua disponível mesmo com o editor congelado.
    await user.click(await within(dialog).findByRole('button', { name: /Rascunho seguro/ }));
    await user.click(await within(dialog).findByRole('button', { name: 'Restaurar esta versão' }));
    const confirm = await screen.findByRole('alertdialog', { name: /Restaurar a versão de/ });
    await user.click(within(confirm).getByRole('button', { name: 'Restaurar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/pages/${page.id}/versions/${version.id}/restore`)).toHaveLength(
        1,
      );
    });
    await user.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    const restored = await screen.findByRole(
      'textbox',
      { name: 'Nota com documento quebrado' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(restored.textContent).toContain('Versão segura que abre.');
    expect(api.callsTo('PATCH', contentPath)).toHaveLength(0);

    consoleError.mockRestore();
  });
});
