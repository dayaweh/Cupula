import type { EditorDoc, NoteDbField, NoteDbRow } from '@cupula/contracts';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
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

/** Abre uma nota, digita e provoca o 409 de outra aba; devolve a barra de conflito. */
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
    expect(screen.getByText('Salvo')).toBeInTheDocument();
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
      expect(screen.getByText('Salvo')).toBeInTheDocument();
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

  it('exporta em Markdown pelo menu da nota (QA-1-11)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Minha nota');
    const created = vi.fn(() => 'blob:nota');
    const revoke = vi.fn();
    const originalCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const originalRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: created });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke });
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    try {
      await openPage(api, page.id);
      await user.click(screen.getByRole('button', { name: 'Mais ações da nota' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Exportar em Markdown' }));

      await waitFor(() => {
        expect(api.callsTo('GET', `/pages/${page.id}/export.md`)).toHaveLength(1);
      });
      await waitFor(() => {
        expect(anchorClick).toHaveBeenCalledTimes(1);
      });
      expect(created).toHaveBeenCalledTimes(1);
      expect(await screen.findByText('Markdown exportado')).toBeInTheDocument();
    } finally {
      anchorClick.mockRestore();
      if (originalCreate === undefined) {
        Reflect.deleteProperty(URL, 'createObjectURL');
      } else {
        Object.defineProperty(URL, 'createObjectURL', originalCreate);
      }
      if (originalRevoke === undefined) {
        Reflect.deleteProperty(URL, 'revokeObjectURL');
      } else {
        Object.defineProperty(URL, 'revokeObjectURL', originalRevoke);
      }
    }
  });
});

describe('restaurar versão com autosave pendente (REV-1-07)', () => {
  it('faz flush antes, usa a revisão salva e adota o documento restaurado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota com versão');
    const version = api.addVersion(page.id, 'manual', 'Rascunho antigo');
    const record = api.pages[0];
    if (!record) throw new Error('Página do teste não encontrada no fake.');
    record.doc = docWith('texto do servidor', api);
    record.revision = 2;
    const stored = api.pageVersions.find((item) => item.id === version.id);
    if (!stored) throw new Error('Versão do teste não encontrada no fake.');
    stored.doc = docWith('versão antiga', api);

    await openPage(api, page.id);
    const contentPath = `/pages/${page.id}/content`;
    await user.click(editorOf('Nota com versão'));
    await user.keyboard(' edição pendente');
    expect(api.callsTo('PATCH', contentPath)).toHaveLength(0);

    const panel = screen.getByRole('region', { name: 'Versões da nota' });
    await user.click(within(panel).getByRole('button', { name: /Rascunho antigo/ }));
    await user.click(within(panel).getByRole('button', { name: 'Restaurar esta versão' }));
    const dialog = await screen.findByRole('alertdialog', { name: /Restaurar a versão de/ });
    await user.click(within(dialog).getByRole('button', { name: 'Restaurar' }));

    const restorePath = `/pages/${page.id}/versions/${version.id}/restore`;
    await waitFor(() => {
      expect(api.callsTo('POST', restorePath)).toHaveLength(1);
    });
    // O flush gravou a edição pendente (revisão 3) antes; restaurar usa essa revisão.
    expect(api.callsTo('PATCH', contentPath)).toHaveLength(1);
    expect(JSON.stringify(api.callsTo('PATCH', contentPath)[0]?.body)).toContain('edição pendente');
    expect(api.callsTo('POST', restorePath)[0]?.body).toEqual({ baseRevision: 3 });

    // Nenhum 409 contra a própria restauração, e o editor mostra o documento restaurado.
    expect(
      screen.queryByRole('alert', { name: 'A nota mudou em outra aba' }),
    ).not.toBeInTheDocument();
    await waitFor(() => {
      expect(editorOf('Nota com versão').textContent).toContain('versão antiga');
    });
    expect(editorOf('Nota com versão').textContent).not.toContain('edição pendente');
  });
});

describe('lembrete de bloco (REV-1-08)', () => {
  it('lê o hash, rola até o bloco e o realça', async () => {
    const api = new FakeApi();
    const blockId = api.id();
    const doc: EditorDoc = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: api.id() },
          content: [{ type: 'text', text: 'Antes' }],
        },
        {
          type: 'paragraph',
          attrs: { blockId },
          content: [{ type: 'text', text: 'Trecho do lembrete' }],
        },
      ],
    };
    const page = api.addPage('Nota com lembrete', { doc });

    renderApp(`/anotacoes/${page.id}#b-${blockId}`, { api });
    await screen.findByRole('textbox', { name: 'Título da nota' }, { timeout: LAZY_TIMEOUT });

    expect(
      await screen.findByText('Trecho do lembrete', undefined, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
    const highlighted = await waitFor(() => {
      const element = document.querySelector<HTMLElement>('[data-reminder-highlight="true"]');
      expect(element).not.toBeNull();
      return element;
    });
    expect(highlighted).not.toBeNull();
    if (highlighted === null) throw new Error('O realce do lembrete não apareceu.');
    expect(highlighted).toHaveAttribute('data-reminder-block', blockId);
    // QA-1-06: o realce é portal para o `body`, fora de qualquer bloco de contenção.
    expect(highlighted.parentElement).toBe(document.body);
  });
});

describe('fim de sessão (REV-1-09)', () => {
  it('pede a versão de fim de sessão ao sair, depois do flush', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota de sessão');
    await openPage(api, page.id);
    const contentPath = `/pages/${page.id}/content`;

    await user.click(editorOf('Nota de sessão'));
    await user.keyboard('texto da sessão');
    expect(api.callsTo('PATCH', contentPath)).toHaveLength(0);

    await user.click(screen.getByRole('link', { name: 'Todas as anotações' }));
    await screen.findByRole('heading', { level: 1, name: 'Anotações' }, { timeout: LAZY_TIMEOUT });

    const sessionPath = `/pages/${page.id}/versions/session-end`;
    await waitFor(() => {
      expect(api.callsTo('POST', sessionPath)).toHaveLength(1);
    });
    const order = api.calls.map((call) => `${call.method} ${call.path}`);
    expect(order.indexOf(`PATCH ${contentPath}`)).toBeLessThan(
      order.indexOf(`POST ${sessionPath}`),
    );
  });

  it('não pede versão de sessão quando nada foi editado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota intocada');
    await openPage(api, page.id);

    await user.click(screen.getByRole('link', { name: 'Todas as anotações' }));
    await screen.findByRole('heading', { level: 1, name: 'Anotações' }, { timeout: LAZY_TIMEOUT });

    expect(api.callsTo('POST', `/pages/${page.id}/versions/session-end`)).toHaveLength(0);
  });

  it('pede a versão de fim de sessão ao fechar a janela', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota fechada');
    await openPage(api, page.id);

    await user.click(editorOf('Nota fechada'));
    await user.keyboard('texto antes de fechar');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    await waitFor(() => {
      expect(api.callsTo('POST', `/pages/${page.id}/versions/session-end`)).toHaveLength(1);
    });
  });
});

describe('apagar a nota aberta (REV-1-22)', () => {
  it('salva a última digitação antes do DELETE', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota aberta');
    await openPage(api, page.id);
    const contentPath = `/pages/${page.id}/content`;

    await user.click(editorOf('Nota aberta'));
    await user.keyboard('última digitação');
    expect(api.callsTo('PATCH', contentPath)).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Mais opções de Nota aberta' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mover para a lixeira' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Mover "Nota aberta" para a lixeira?',
    });
    await user.click(within(dialog).getByRole('button', { name: 'Mover para a lixeira' }));

    await waitFor(() => {
      expect(api.callsTo('DELETE', `/pages/${page.id}`)).toHaveLength(1);
    });
    const order = api.calls.map((call) => `${call.method} ${call.path}`);
    expect(order.indexOf(`PATCH ${contentPath}`)).toBeLessThan(
      order.indexOf(`DELETE /pages/${page.id}`),
    );
    expect(JSON.stringify(api.pages[0]?.doc)).toContain('última digitação');
  });
});

describe('salvar cópia e usar a do servidor (REV-1-23)', () => {
  it('versiona o texto do servidor antes de trocar e mantém o local se a troca falhar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const bar = await conflictOf(api);
    const page = api.pages[0];
    if (!page) throw new Error('Página do teste não encontrada no fake.');

    // A troca final (o PATCH que devolve o documento "outra aba") falha.
    api.forceWhen(
      `PATCH /pages/${page.id}/content`,
      (call) => JSON.stringify(call.body).includes('outra aba'),
      500,
      'internal_error',
    );

    await user.click(
      within(bar).getByRole('button', { name: 'Salvar cópia e usar a do servidor' }),
    );

    await waitFor(() => {
      expect(
        api.pageVersions.some((version) => version.label === 'Cópia do servidor em conflito'),
      ).toBe(true);
      expect(api.pageVersions.some((version) => version.label === 'Cópia em conflito')).toBe(true);
    });
    const serverCopy = api.pageVersions.find(
      (version) => version.label === 'Cópia do servidor em conflito',
    );
    const mineCopy = api.pageVersions.find((version) => version.label === 'Cópia em conflito');
    expect(JSON.stringify(serverCopy?.doc)).toContain('outra aba');
    expect(JSON.stringify(mineCopy?.doc)).toContain('meu texto');

    // A troca falhou: o editor continua com o texto local e a barra segue aberta.
    expect(editorOf('Nota disputada').textContent).toContain('meu texto');
    expect(screen.getByRole('alert', { name: 'A nota mudou em outra aba' })).toBeInTheDocument();
    expect(JSON.stringify(api.pages[0]?.doc)).toContain('meu texto');
  });
});

describe('banco de dados do bloco (QA-1-05)', () => {
  const BLOCK = '00000000-0000-4000-8000-0000000000bb';
  const NOW = 1_700_000_000_000;

  function databaseDoc(): EditorDoc {
    return {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'databaseBlock',
          attrs: {
            blockId: BLOCK,
            view: 'table',
            title: 'Tarefas',
            groupField: null,
            sortField: null,
            sortDir: 'asc',
          },
        },
        { type: 'paragraph', attrs: { blockId: '00000000-0000-4000-8000-0000000000cc' } },
      ],
    };
  }

  function titleField(): NoteDbField {
    return {
      id: '00000000-0000-4000-8000-0000000000d1',
      pageId: 'page-id',
      blockId: BLOCK,
      key: 'titulo',
      label: 'Título',
      fieldType: 'text',
      options: null,
      position: 0,
      createdAt: NOW,
      updatedAt: NOW,
    };
  }

  function firstRow(pageId: string): NoteDbRow {
    return {
      id: '00000000-0000-4000-8000-0000000000e1',
      pageId,
      blockId: BLOCK,
      values: { titulo: 'Pauta' },
      position: 0,
      createdAt: NOW,
      updatedAt: NOW,
    };
  }

  it('carrega, cria e edita linha, troca a visão e não regrava o conteúdo ao editar célula', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Base de tarefas', { doc: databaseDoc() });
    const field = titleField();
    api.noteDbFields.push({ ...field, pageId: page.id });
    api.noteDbRows.push(firstRow(page.id));

    renderApp(`/anotacoes/${page.id}`, { api });

    const group = await screen.findByRole(
      'group',
      { name: 'Banco de dados' },
      { timeout: LAZY_TIMEOUT },
    );
    const firstCell = await within(group).findByRole('textbox', { name: 'Título, linha 1' });
    expect(firstCell).toHaveValue('Pauta');

    await user.click(within(group).getByRole('button', { name: 'Adicionar linha' }));
    const secondCell = await within(group).findByRole('textbox', { name: 'Título, linha 2' });
    await user.type(secondCell, 'Nova tarefa');
    await user.tab();

    await waitFor(() => {
      expect(api.noteDbRows.at(-1)?.values['titulo']).toBe('Nova tarefa');
    });
    // Editar célula não toca no documento da nota (2.3).
    expect(api.callsTo('PATCH', `/pages/${page.id}/content`)).toHaveLength(0);

    await user.click(within(group).getByRole('button', { name: 'Lista' }));
    await waitFor(() => {
      expect(screen.getByRole('group', { name: 'Banco de dados' })).toHaveAttribute(
        'data-view',
        'list',
      );
    });

    // A configuração de visão vai no documento e o autosave grava.
    await waitFor(
      () => {
        const saved = api.pages.find((item) => item.id === page.id);
        const block = saved?.doc.content.find((node) => node.type === 'databaseBlock');
        expect(block?.attrs).toMatchObject({ view: 'list' });
      },
      { timeout: LAZY_TIMEOUT },
    );

    await user.click(
      within(screen.getByRole('group', { name: 'Banco de dados' })).getByRole('button', {
        name: 'Excluir a linha 2',
      }),
    );
    await waitFor(() => {
      expect(api.noteDbRows).toHaveLength(1);
    });
  });

  it('inserir o bloco salva a nota antes e já cria o campo título', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Base nova');
    renderApp(`/anotacoes/${page.id}`, { api });

    const editor = await screen.findByRole(
      'textbox',
      { name: 'Base nova' },
      { timeout: LAZY_TIMEOUT },
    );
    await user.click(editor);
    await user.type(editor, '/banco');
    await user.keyboard('{Enter}');

    const group = await screen.findByRole(
      'group',
      { name: 'Banco de dados' },
      { timeout: LAZY_TIMEOUT },
    );

    await waitFor(() => {
      expect(api.noteDbFields).toHaveLength(1);
    });
    expect(api.noteDbFields[0]).toMatchObject({ key: 'titulo', label: 'Título' });
    expect(within(group).getByRole('columnheader', { name: 'Título' })).toBeInTheDocument();

    // O serviço exige o bloco no documento salvo: o PATCH do conteúdo vem antes do GET de campos.
    const order = api.calls.map((call) => `${call.method} ${call.path}`);
    const contentIndex = order.indexOf(`PATCH /pages/${page.id}/content`);
    const fieldsIndex = order.findIndex((call) =>
      /^GET \/pages\/[^/]+\/databases\/[^/]+\/fields$/u.test(call),
    );
    expect(contentIndex).toBeGreaterThanOrEqual(0);
    expect(fieldsIndex).toBeGreaterThan(contentIndex);
  });
});
