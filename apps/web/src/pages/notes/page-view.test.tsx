import type { EditorDoc } from '@cupula/contracts';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

/*
 * O jsdom não mede layout, e o ProseMirror chama `getClientRects`/`getBoundingClientRect`
 * para rolar até a seleção. Sem os stubs, cada tecla vira exceção dentro do observador de DOM
 * (o mesmo ajuste que os testes de `packages/editor` fazem).
 */
function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

/*
 * E3: nota aberta, autosave, conflito, pickers e estados de leitura.
 *
 * Tudo contra a fake-api. O editor é o de verdade (TipTap em jsdom), então a digitação passa
 * pelo mesmo caminho do app: `onSave` → debounce → `PATCH /pages/:id/content`.
 */

const LAZY_TIMEOUT = 10_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function docWith(text: string, api: FakeApi): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: api.id() },
        content: [{ type: 'text', text }],
      },
    ],
  };
}

async function openPage(api: FakeApi, pageId: string) {
  const view = renderApp(`/anotacoes/${pageId}`, { api });
  const title = await screen.findByRole(
    'textbox',
    { name: 'Título da nota' },
    { timeout: LAZY_TIMEOUT },
  );
  return { ...view, title };
}

function editorOf(name: string): HTMLElement {
  return screen.getByRole('textbox', { name });
}

/** Simula outra aba gravando por cima e devolve o documento que ficou no servidor. */
function otherTabWrote(api: FakeApi, text: string): EditorDoc {
  const serverDoc = docWith(text, api);
  const record = api.pages[0];
  if (!record) throw new Error('Página do teste não encontrada no fake.');
  record.doc = serverDoc;
  record.revision += 1;
  record.contentUpdatedAt = api.now;
  return serverDoc;
}

describe('nota aberta', () => {
  it('mostra título editável, editor e estado de salvamento', async () => {
    const api = new FakeApi();
    const page = api.addPage('Minha nota');
    await openPage(api, page.id);

    expect(screen.getByRole('textbox', { name: 'Título da nota' })).toHaveValue('Minha nota');
    expect(screen.getByRole('textbox', { name: 'Minha nota' })).toHaveAttribute(
      'contenteditable',
      'true',
    );
    expect(screen.getByRole('status')).toHaveTextContent('Salvo');
    expect(document.querySelector('.area-atmosphere[data-area="notes"]')).not.toBeNull();
  });

  it('renomeia na linha, favorita, fixa e troca o ícone', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nome antigo');
    const { title } = await openPage(api, page.id);
    const contentPath = `/pages/${page.id}`;

    await user.clear(title);
    await user.type(title, 'Nome novo{Enter}');
    await waitFor(() => {
      expect(api.callsTo('PATCH', contentPath)[0]?.body).toEqual({ title: 'Nome novo' });
    });
    expect(await screen.findByRole('textbox', { name: 'Nome novo' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Favoritar' }));
    await waitFor(() => {
      expect(api.callsTo('PATCH', contentPath).at(-1)?.body).toEqual({ isFavorite: true });
    });
    expect(await screen.findByRole('button', { name: 'Desfavoritar' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: 'Fixar no topo' }));
    await waitFor(() => {
      expect(api.callsTo('PATCH', contentPath).at(-1)?.body).toEqual({ isPinned: true });
    });

    await user.click(screen.getByRole('button', { name: 'Ícone da nota' }));
    await user.click(screen.getByRole('button', { name: 'Usar o ícone 💡' }));
    await waitFor(() => {
      expect(api.callsTo('PATCH', contentPath).at(-1)?.body).toEqual({ icon: '💡' });
    });
    expect(screen.getByRole('button', { name: 'Ícone da nota' })).toHaveTextContent('💡');
  });

  it('não encontra a nota: estado de erro com voltar', async () => {
    renderApp('/anotacoes/00000000-0000-7000-8000-000000000099');

    expect(
      await screen.findByRole(
        'heading',
        { name: 'Esta nota não existe' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Todas as anotações' })).toHaveAttribute(
      'href',
      '/anotacoes',
    );
  });

  it('falha de carregamento: ErrorState com tentar de novo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Vai falhar');
    api.force(`GET /pages/${page.id}`, 500, 'internal_error');
    renderApp(`/anotacoes/${page.id}`, { api });

    expect(
      await screen.findByRole(
        'heading',
        { name: 'Não deu para carregar a nota' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeInTheDocument();

    api.forced.clear();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('textbox', { name: 'Título da nota' })).toHaveValue(
      'Vai falhar',
    );
  });

  it('nota na lixeira: mostra o aviso e não abre editor', async () => {
    const api = new FakeApi();
    const page = api.addPage('Na lixeira');
    const record = api.pages[0];
    if (!record) throw new Error('Página do teste não encontrada no fake.');
    record.deletedAt = api.now;

    renderApp(`/anotacoes/${page.id}`, { api });

    expect(
      await screen.findByRole('heading', { name: 'Na lixeira' }, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
    expect(screen.getByText('Esta nota está na lixeira')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});

describe('autosave', () => {
  it('grava depois do debounce e anuncia "Salvo"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Minha nota');
    await openPage(api, page.id);
    const path = `/pages/${page.id}/content`;

    await user.click(editorOf('Minha nota'));
    await user.keyboard('primeira ideia');

    // Antes dos 800 ms, nada foi enviado.
    expect(api.callsTo('PATCH', path)).toHaveLength(0);

    await waitFor(
      () => {
        expect(api.callsTo('PATCH', path)).toHaveLength(1);
      },
      { timeout: 3_000 },
    );
    const body = api.callsTo('PATCH', path)[0]?.body as
      { baseRevision: number; doc: EditorDoc } | undefined;
    expect(body?.baseRevision).toBe(1);
    expect(JSON.stringify(body?.doc)).toContain('primeira ideia');
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Salvo');
    });
  });

  it('faz flush ao sair da rota, antes do debounce', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota de saída');
    await openPage(api, page.id);
    const path = `/pages/${page.id}/content`;

    await user.click(editorOf('Nota de saída'));
    await user.keyboard('texto ainda no debounce');
    expect(api.callsTo('PATCH', path)).toHaveLength(0);

    await user.click(screen.getByRole('link', { name: 'Todas as anotações' }));

    await waitFor(
      () => {
        expect(api.callsTo('PATCH', path)).toHaveLength(1);
      },
      { timeout: 2_000 },
    );
    expect(JSON.stringify(api.callsTo('PATCH', path)[0]?.body)).toContain(
      'texto ainda no debounce',
    );
  });

  it('faz flush quando a aba é escondida', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota escondida');
    await openPage(api, page.id);
    const path = `/pages/${page.id}/content`;

    await user.click(editorOf('Nota escondida'));
    await user.keyboard('texto da aba escondida');
    expect(api.callsTo('PATCH', path)).toHaveLength(0);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));

    await waitFor(
      () => {
        expect(api.callsTo('PATCH', path)).toHaveLength(1);
      },
      { timeout: 2_000 },
    );

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
  });
});

describe('conflito 409', () => {
  async function conflictOf(api: FakeApi): Promise<HTMLElement> {
    const user = userEvent.setup();
    const page = api.addPage('Nota disputada');
    await openPage(api, page.id);
    const editor = editorOf('Nota disputada');
    await user.click(editor);
    await user.keyboard('meu texto');

    otherTabWrote(api, 'outra aba');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    const bar = await screen.findByRole('alert', { name: 'A nota mudou em outra aba' });
    expect(editor.textContent).toContain('meu texto');
    return bar;
  }

  it('"manter a minha" regrava o texto local com a revisão atual', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const bar = await conflictOf(api);
    const page = api.pages[0];
    if (!page) throw new Error('Página do teste não encontrada no fake.');

    await user.click(within(bar).getByRole('button', { name: 'Manter a minha' }));

    await waitFor(() => {
      expect(page.doc).toEqual(expect.objectContaining({ type: 'doc' }));
      expect(JSON.stringify(page.doc)).toContain('meu texto');
    });
    expect(JSON.stringify(page.doc)).not.toContain('outra aba');
    await waitFor(() => {
      expect(
        screen.queryByRole('alert', { name: 'A nota mudou em outra aba' }),
      ).not.toBeInTheDocument();
    });
  });

  it('"usar a do servidor" aplica o documento mais recente', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const bar = await conflictOf(api);

    await user.click(within(bar).getByRole('button', { name: 'Usar a do servidor' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('alert', { name: 'A nota mudou em outra aba' }),
      ).not.toBeInTheDocument();
    });
    expect(editorOf('Nota disputada').textContent).toContain('outra aba');
  });

  it('"salvar cópia" guarda o texto local como versão e fica com a do servidor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const bar = await conflictOf(api);

    await user.click(
      within(bar).getByRole('button', { name: 'Salvar cópia e usar a do servidor' }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole('alert', { name: 'A nota mudou em outra aba' }),
      ).not.toBeInTheDocument();
    });
    const page = api.pages[0];
    if (!page) throw new Error('Página do teste não encontrada no fake.');
    expect(JSON.stringify(page.doc)).toContain('outra aba');
    expect(JSON.stringify(page.doc)).not.toContain('meu texto');
    const copy = api.pageVersions.find((version) => version.label === 'Cópia em conflito');
    expect(copy).toBeDefined();
    expect(JSON.stringify(copy?.doc)).toContain('meu texto');
    expect(await screen.findByText('Cópia guardada no histórico de versões')).toBeInTheDocument();
  });
});

describe('seletores da nota', () => {
  it('sobe a capa com pageId no multipart e aplica o fileId', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota com capa');
    await openPage(api, page.id);

    await user.click(screen.getByRole('button', { name: 'Capa' }));
    await user.upload(
      screen.getByLabelText('Escolher foto'),
      new File(['imagem'], 'capa.png', { type: 'image/png' }),
    );

    await waitFor(() => {
      const body = api.callsTo('PATCH', `/pages/${page.id}`)[0]?.body;
      expect(isRecord(body) ? typeof body['coverFileId'] : null).toBe('string');
    });
    expect(api.attachments[0]?.pageId).toBe(page.id);
    expect(await screen.findByRole('img', { name: 'Capa da nota' })).toBeInTheDocument();
  });

  it('marca e cria tags da nota', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota com tags');
    api.tags.push({
      id: api.id(),
      name: 'Saúde',
      color: null,
      createdAt: api.now,
      updatedAt: api.now,
    });
    await openPage(api, page.id);

    await user.click(screen.getByRole('button', { name: 'Tags da nota' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Marcar a tag Saúde' }));

    await waitFor(() => {
      expect(api.taggings[0]?.tagIds).toEqual([api.tags[0]?.id]);
    });
    expect(await screen.findAllByText('Saúde')).not.toHaveLength(0);

    await user.type(screen.getByLabelText('Nova tag'), 'Casa');
    await user.click(screen.getByRole('button', { name: 'Criar' }));
    await waitFor(() => {
      expect(api.tags.some((tag) => tag.name === 'Casa')).toBe(true);
    });
    await waitFor(() => {
      expect(api.taggings[0]?.tagIds).toHaveLength(2);
    });
  });

  it('cria lembrete preso a um bloco', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const blockId = api.id();
    const doc: EditorDoc = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId },
          content: [{ type: 'text', text: 'Trecho importante' }],
        },
        { type: 'paragraph', attrs: { blockId: api.id() } },
      ],
    };
    const page = api.addPage('Nota com lembrete', { doc });
    await openPage(api, page.id);

    await user.click(screen.getByRole('button', { name: 'Lembrete' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Quando'), '2026-12-01T09:30');
    await user.selectOptions(within(dialog).getByLabelText('Onde'), blockId);
    expect(within(dialog).getByLabelText('O que lembrar')).toHaveValue('Trecho importante');
    await user.click(within(dialog).getByRole('button', { name: 'Criar lembrete' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/reminders')[0]?.body).toEqual({
        title: 'Trecho importante',
        dueAt: Date.UTC(2026, 11, 1, 12, 30),
        entityType: 'page',
        entityId: page.id,
        blockId,
      });
    });
    expect(await screen.findByText('Lembrete criado')).toBeInTheDocument();
  });
});
