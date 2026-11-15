import type { EditorDoc } from '@cupula/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

/*
 * E4: painéis de versões/backlinks, grafo, lixeira e modelos.
 *
 * O editor é o de verdade; os stubs de layout são os mesmos dos testes de `packages/editor`
 * (o ProseMirror mede a seleção para rolar e o jsdom não tem layout).
 */

const LAZY_TIMEOUT = 10_000;

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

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

async function openNote(api: FakeApi, pageId: string) {
  const view = renderApp(`/anotacoes/${pageId}`, { api });
  await screen.findByRole('textbox', { name: 'Título da nota' }, { timeout: LAZY_TIMEOUT });
  return view;
}

function markDeleted(api: FakeApi, pageId: string): void {
  const record = api.pages.find((page) => page.id === pageId);
  if (!record) throw new Error('Página do teste não encontrada no fake.');
  record.deletedAt = api.now;
}

describe('painel de versões', () => {
  it('lista, mostra a prévia, salva agora e restaura com confirmação', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota com histórico');
    const version = api.addVersion(page.id, 'manual', 'Rascunho antigo');
    const record = api.pages[0];
    if (!record) throw new Error('Página do teste não encontrada no fake.');
    record.doc = docWith('texto atual', api);
    record.revision = 2;

    await openNote(api, page.id);
    const panel = await screen.findByRole('region', { name: 'Versões da nota' });

    expect(await within(panel).findByRole('button', { name: /Rascunho antigo/ })).toBeVisible();
    await user.click(within(panel).getByRole('button', { name: /Rascunho antigo/ }));
    expect(
      await within(panel).findByRole('heading', { name: 'Prévia da versão' }),
    ).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: 'Restaurar esta versão' }));
    const dialog = await screen.findByRole('alertdialog', { name: /Restaurar a versão de/ });
    await user.click(within(dialog).getByRole('button', { name: 'Restaurar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/pages/${page.id}/versions/${version.id}/restore`)).toHaveLength(
        1,
      );
    });
    expect(await screen.findByText('Versão restaurada')).toBeInTheDocument();
    expect(JSON.stringify(api.pages[0]?.doc)).not.toContain('texto atual');
    expect(api.pages[0]?.revision).toBe(3);

    await user.click(within(panel).getByRole('button', { name: 'Salvar versão agora' }));
    await waitFor(() => {
      expect(api.callsTo('POST', `/pages/${page.id}/versions`)).toHaveLength(1);
    });
    expect(await screen.findByText('Versão salva')).toBeInTheDocument();
  });

  it('pagina o histórico', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota longa');
    for (let index = 0; index < 55; index += 1) {
      api.addVersion(page.id, 'manual', `Versão ${index}`);
    }
    await openNote(api, page.id);
    const panel = await screen.findByRole('region', { name: 'Versões da nota' });

    expect(await within(panel).findAllByRole('button', { name: /Manual/ })).toHaveLength(50);
    await user.click(within(panel).getByRole('button', { name: 'Carregar mais versões' }));
    await waitFor(() => {
      expect(within(panel).getAllByRole('button', { name: /Manual/ })).toHaveLength(55);
    });
  });

  it('avisa quando a versão é parcial e quando a restauração vem parcial', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota parcial');
    api.addVersion(page.id, 'manual', 'Retrato sem banco');
    const version = api.pageVersions[0];
    if (!version) throw new Error('Versão do teste não encontrada no fake.');
    version.partial = true;

    await openNote(api, page.id);
    const panel = await screen.findByRole('region', { name: 'Versões da nota' });
    expect(await within(panel).findByText('Parcial')).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: /Retrato sem banco/ }));
    expect(
      await within(panel).findByText('Esta versão não trouxe os dados do banco de dados.'),
    ).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Restaurar esta versão' }));
    const dialog = await screen.findByRole('alertdialog', { name: /Restaurar a versão de/ });
    expect(dialog).toHaveTextContent('Esta versão não trouxe os dados do banco de dados.');
    await user.click(within(dialog).getByRole('button', { name: 'Restaurar' }));

    expect(
      await screen.findByText(
        'Só o documento foi restaurado; os dados do banco não vieram nesta versão.',
      ),
    ).toBeInTheDocument();
  });
});

describe('painel de backlinks', () => {
  it('lista menções, marca pendente e lixeira, e navega para a origem', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const target = api.addPage('Alvo');
    const source = api.addPage('Fonte');
    const pending = api.addPage('Fonte pendente');
    const trashed = api.addPage('Fonte na lixeira');
    api.addBacklink(source.id, target.id);
    api.addPendingLink(pending.id, 'Alvo');
    api.addBacklink(trashed.id, target.id);
    markDeleted(api, trashed.id);

    const { router } = await openNote(api, target.id);
    await user.click(screen.getByRole('tab', { name: 'Backlinks' }));
    const panel = await screen.findByRole('region', { name: 'Backlinks da nota' });

    const sourceLink = await within(panel).findByRole('link', {
      name: 'Abrir a nota que menciona: Fonte',
    });
    expect(within(panel).getByText('Pendente')).toBeInTheDocument();
    expect(within(panel).getByText('Na lixeira')).toBeInTheDocument();

    await user.click(sourceLink);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/anotacoes/${source.id}`);
    });
  });

  it('pagina por cursor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const target = api.addPage('Alvo');
    const source = api.addPage('Fonte repetida');
    for (let index = 0; index < 55; index += 1) {
      api.addBacklink(source.id, target.id);
    }

    await openNote(api, target.id);
    await user.click(screen.getByRole('tab', { name: 'Backlinks' }));
    const panel = await screen.findByRole('region', { name: 'Backlinks da nota' });

    expect(await within(panel).findAllByRole('link')).toHaveLength(50);
    await user.click(within(panel).getByRole('button', { name: 'Carregar mais backlinks' }));
    await waitFor(() => {
      expect(within(panel).getAllByRole('link')).toHaveLength(55);
    });
  });
});

describe('grafo de links', () => {
  it('desenha, oferece lista acessível e filtra por texto e por tag', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const alfa = api.addPage('Alfa');
    const beta = api.addPage('Beta');
    const gama = api.addPage('Gama');
    api.addBacklink(alfa.id, beta.id);
    api.addBacklink(beta.id, gama.id);
    api.tags.push({
      id: api.id(),
      name: 'Pessoal',
      color: null,
      createdAt: api.now,
      updatedAt: api.now,
    });

    renderApp('/anotacoes/grafo', { api });
    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Grafo de links' },
        {
          timeout: LAZY_TIMEOUT,
        },
      ),
    ).toBeInTheDocument();

    const diagram = await screen.findByRole('img', { name: /Grafo com 3 páginas e 2 links/ });
    expect(diagram.tagName.toLocaleLowerCase('pt-BR')).toBe('svg');
    const list = screen.getByRole('region', { name: 'Páginas do grafo' });
    expect(within(list).getAllByRole('link')).toHaveLength(3);

    await user.type(screen.getByLabelText('Página'), 'Alfa');
    const results = await screen.findByRole('region', { name: 'Páginas encontradas' });
    await user.click(await within(results).findByRole('button', { name: /Alfa/ }));
    await waitFor(() => {
      expect(api.callsTo('GET', '/pages/graph').at(-1)?.query.get('pageId')).toBe(alfa.id);
    });
    expect(await screen.findByText('Vizinhança de Alfa')).toBeInTheDocument();

    await screen.findByRole('option', { name: /Pessoal/ });
    await user.selectOptions(screen.getByLabelText('Tag'), api.tags[0]?.id ?? '');
    await waitFor(() => {
      expect(api.callsTo('GET', '/pages/graph').at(-1)?.query.get('tagId')).toBe(api.tags[0]?.id);
    });
    expect(await screen.findByRole('heading', { name: 'Nada neste filtro' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(await screen.findByRole('img', { name: /Grafo com 3 páginas/ })).toBeInTheDocument();
  });

  it('usa plural correto e ajusta o desenho ao número de nós (QA-1-12)', async () => {
    const api = new FakeApi();
    const unica = api.addPage('Referências de estudo');
    renderApp('/anotacoes/grafo', { api });

    const diagram = await screen.findByRole(
      'img',
      { name: 'Grafo com 1 página e 0 links' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(diagram.getAttribute('viewBox')).not.toBe('0 0 800 520');
    const circle = diagram.querySelector('circle');
    expect(circle).not.toBeNull();
    expect(Number(circle?.getAttribute('r'))).toBeGreaterThanOrEqual(18);
    // O rótulo cabe inteiro: com um nó, o nome longo não nasce truncado.
    expect(diagram.textContent).toContain('Referências de estudo');
    expect(unica.title).toBe('Referências de estudo');
  });

  it('singular do link também concorda (QA-1-12)', async () => {
    const api = new FakeApi();
    const alfa = api.addPage('Alfa');
    const beta = api.addPage('Beta');
    api.addBacklink(alfa.id, beta.id);
    renderApp('/anotacoes/grafo', { api });

    expect(
      await screen.findByRole(
        'img',
        { name: 'Grafo com 2 páginas e 1 link' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeInTheDocument();
  });

  it('sem links: estado vazio', async () => {
    const api = new FakeApi();
    renderApp('/anotacoes/grafo', { api });
    expect(
      await screen.findByRole('heading', { name: 'Nenhum link ainda' }, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
  });

  it('avisa quando o grafo vem truncado e para em 500 nós', async () => {
    const api = new FakeApi();
    for (let index = 0; index < 501; index += 1) {
      api.addPage(`Nota ${index}`);
    }
    renderApp('/anotacoes/grafo', { api });

    expect(
      await screen.findByText(/O grafo foi cortado em 500 nós/, undefined, {
        timeout: LAZY_TIMEOUT,
      }),
    ).toBeInTheDocument();
    const list = screen.getByRole('region', { name: 'Páginas do grafo' });
    expect(within(list).getAllByRole('link')).toHaveLength(500);
  });

  it('falha ao carregar: ErrorState com tentar de novo', async () => {
    const api = new FakeApi();
    api.force('GET /pages/graph', 500, 'internal_error');
    renderApp('/anotacoes/grafo', { api });
    expect(
      await screen.findByRole(
        'heading',
        { name: 'Não deu para carregar o grafo' },
        {
          timeout: LAZY_TIMEOUT,
        },
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});

describe('lixeira', () => {
  it('abre a nota na lixeira em leitura, a partir da lista', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota arquivada');
    markDeleted(api, page.id);

    const { router } = renderApp('/anotacoes/lixeira', { api });
    await screen.findByRole('heading', { level: 1, name: 'Lixeira' }, { timeout: LAZY_TIMEOUT });

    await user.click(
      await screen.findByRole('link', { name: 'Abrir a nota na lixeira: Nota arquivada' }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/anotacoes/${page.id}`);
    });
    expect(
      await screen.findByRole('heading', { name: 'Nota arquivada' }, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
    expect(screen.getByText('Esta nota está na lixeira')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('restaura, exclui de vez e esvazia com confirmação', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const restoreMe = api.addPage('Restaurar nota');
    const purgeMe = api.addPage('Excluir nota');
    const emptyMe = api.addPage('Última nota');
    markDeleted(api, restoreMe.id);
    markDeleted(api, purgeMe.id);
    markDeleted(api, emptyMe.id);

    renderApp('/anotacoes/lixeira', { api });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Lixeira' }, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
    expect(screen.getByText(/30 dias/)).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: 'Restaurar Restaurar nota' }));
    await waitFor(() => {
      expect(api.callsTo('POST', `/pages/${restoreMe.id}/restore`)).toHaveLength(1);
    });
    expect(await screen.findByText('Nota restaurada')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Restaurar Restaurar nota' }),
      ).not.toBeInTheDocument();
    });

    await user.click(await screen.findByRole('button', { name: 'Excluir de vez Excluir nota' }));
    const purgeDialog = await screen.findByRole('alertdialog', {
      name: 'Excluir "Excluir nota" de vez?',
    });
    await user.click(within(purgeDialog).getByRole('button', { name: 'Excluir de vez' }));
    await waitFor(() => {
      expect(api.callsTo('DELETE', `/pages/${purgeMe.id}/purge`)).toHaveLength(1);
    });
    expect(await screen.findByText('Nota excluída de vez')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Esvaziar lixeira' }));
    const emptyDialog = await screen.findByRole('alertdialog', { name: 'Esvaziar a lixeira?' });
    await user.click(within(emptyDialog).getByRole('button', { name: 'Esvaziar' }));
    await waitFor(() => {
      expect(api.callsTo('DELETE', '/pages/trash')).toHaveLength(1);
    });
    expect(
      await screen.findByRole('heading', { name: 'A lixeira está vazia' }),
    ).toBeInTheDocument();
  });

  it('falha ao carregar: ErrorState com tentar de novo', async () => {
    const api = new FakeApi();
    api.force('GET /pages/trash', 500, 'internal_error');
    renderApp('/anotacoes/lixeira', { api });
    expect(
      await screen.findByRole(
        'heading',
        { name: 'Não deu para carregar a lixeira' },
        {
          timeout: LAZY_TIMEOUT,
        },
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});

describe('modelos', () => {
  it('lista embutidos e próprios e usa um modelo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addOwnTemplate('Meu modelo');

    const { router } = renderApp('/anotacoes/modelos', { api });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Modelos' }, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Embutidos' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Seus modelos' })).toBeInTheDocument();

    const builtinCard = await screen.findByRole('listitem', { name: 'Reunião' });
    expect(within(builtinCard).getByText('Embutido')).toBeInTheDocument();
    const ownCard = screen.getByRole('listitem', { name: 'Meu modelo' });
    expect(within(ownCard).getByText('Seu')).toBeInTheDocument();

    await user.click(within(builtinCard).getByRole('button', { name: 'Usar modelo' }));
    await waitFor(() => {
      expect(api.callsTo('POST', '/pages')[0]?.body).toEqual({
        title: 'Reunião',
        templateRef: 'b.meeting',
      });
    });
    const created = api.pages.find((page) => page.title === 'Reunião');
    expect(created).toBeDefined();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/anotacoes/${created?.id ?? ''}`);
    });
    expect(
      await screen.findByRole('textbox', { name: 'Título da nota' }, { timeout: LAZY_TIMEOUT }),
    ).toHaveValue('Reunião');
  });

  it('cria, edita e apaga um modelo próprio', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/anotacoes/modelos', { api });

    expect(
      await screen.findByRole(
        'heading',
        { name: 'Nenhum modelo seu ainda' },
        {
          timeout: LAZY_TIMEOUT,
        },
      ),
    ).toBeInTheDocument();

    const newButton = screen.getAllByRole('button', { name: 'Novo modelo' })[0];
    if (!newButton) throw new Error('Botão de novo modelo não encontrado.');
    await user.click(newButton);
    let dialog = await screen.findByRole('dialog', { name: 'Novo modelo' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Rotina da manhã');
    await user.type(within(dialog).getByLabelText('Descrição'), 'O que abrir o dia');
    await user.type(within(dialog).getByLabelText('Ícone'), '☀️');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar modelo' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/templates')).toHaveLength(1);
    });
    const createdBody = api.callsTo('POST', '/templates')[0]?.body;
    expect(isRecord(createdBody) ? createdBody['name'] : null).toBe('Rotina da manhã');
    expect(isRecord(createdBody) ? createdBody['icon'] : null).toBe('☀️');
    expect(isRecord(createdBody) ? createdBody['doc'] : null).toBeDefined();
    expect(await screen.findByText('Modelo criado')).toBeInTheDocument();

    const card = await screen.findByRole('listitem', { name: 'Rotina da manhã' });
    await user.click(within(card).getByRole('button', { name: 'Editar modelo' }));
    dialog = await screen.findByRole('dialog', { name: 'Editar modelo' });
    const nameField = await within(dialog).findByLabelText('Nome');
    await user.clear(nameField);
    await user.type(nameField, 'Rotina nova');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar modelo' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/templates/${api.noteTemplates[0]?.ref ?? ''}`)).toHaveLength(1);
    });
    expect(await screen.findByText('Modelo atualizado')).toBeInTheDocument();
    const renamed = await screen.findByRole('listitem', { name: 'Rotina nova' });

    await user.click(within(renamed).getByRole('button', { name: 'Excluir modelo' }));
    const deletedRef = api.noteTemplates[0]?.ref ?? '';
    const deleteDialog = await screen.findByRole('alertdialog', {
      name: 'Excluir o modelo "Rotina nova"?',
    });
    await user.click(within(deleteDialog).getByRole('button', { name: 'Excluir modelo' }));
    await waitFor(() => {
      expect(api.callsTo('DELETE', `/templates/${deletedRef}`)).toHaveLength(1);
    });
    expect(await screen.findByText('Modelo excluído')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('listitem', { name: 'Rotina nova' })).not.toBeInTheDocument();
    });
  });

  it('duplica um embutido com o mesmo ícone e documento', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/anotacoes/modelos', { api });

    const card = await screen.findByRole(
      'listitem',
      { name: 'Reunião' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(within(card).queryByRole('button', { name: 'Editar modelo' })).not.toBeInTheDocument();

    await user.click(within(card).getByRole('button', { name: 'Duplicar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/templates')).toHaveLength(1);
    });
    const body = api.callsTo('POST', '/templates')[0]?.body;
    expect(isRecord(body) ? body['name'] : null).toBe('Reunião (cópia)');
    expect(isRecord(body) ? body['icon'] : null).toBe('🗓️');
    expect(isRecord(body) ? body['doc'] : null).toBeDefined();
    expect(await screen.findByText('Modelo duplicado')).toBeInTheDocument();
    expect(await screen.findByRole('listitem', { name: 'Reunião (cópia)' })).toBeInTheDocument();
  });

  it('duplica um modelo próprio preservando o documento', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addOwnTemplate('Modelo base', docWith('conteúdo original do modelo', api));
    renderApp('/anotacoes/modelos', { api });

    const card = await screen.findByRole(
      'listitem',
      { name: 'Modelo base' },
      { timeout: LAZY_TIMEOUT },
    );
    await user.click(within(card).getByRole('button', { name: 'Duplicar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/templates')).toHaveLength(1);
    });
    const body = api.callsTo('POST', '/templates')[0]?.body;
    expect(isRecord(body) ? body['name'] : null).toBe('Modelo base (cópia)');
    expect(JSON.stringify(body)).toContain('conteúdo original do modelo');
  });

  it('edita o documento de um modelo próprio', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const own = api.addOwnTemplate('Modelo editável', docWith('texto original', api));
    renderApp('/anotacoes/modelos', { api });

    const card = await screen.findByRole(
      'listitem',
      { name: 'Modelo editável' },
      { timeout: LAZY_TIMEOUT },
    );
    await user.click(within(card).getByRole('button', { name: 'Editar modelo' }));

    const dialog = await screen.findByRole('dialog', { name: 'Editar modelo' });
    const editor = await within(dialog).findByRole('textbox', { name: 'Conteúdo do modelo' });
    expect(editor.textContent).toContain('texto original');

    await user.click(editor);
    await user.keyboard(' novo');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar modelo' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/templates/${own.ref}`)).toHaveLength(1);
    });
    expect(JSON.stringify(api.callsTo('PATCH', `/templates/${own.ref}`)[0]?.body)).toContain(
      'novo',
    );
    expect(await screen.findByText('Modelo atualizado')).toBeInTheDocument();
  });

  it('salva a nota atual como modelo pelo menu da nota', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota virando modelo', { doc: docWith('texto da nota', api) });
    await openNote(api, page.id);

    await user.click(screen.getByRole('button', { name: 'Mais ações da nota' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Salvar como modelo' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/templates')).toHaveLength(1);
    });
    const body = api.callsTo('POST', '/templates')[0]?.body;
    expect(isRecord(body) ? body['name'] : null).toBe('Nota virando modelo');
    expect(JSON.stringify(body)).toContain('texto da nota');
    expect(await screen.findByText('Nota salva como modelo')).toBeInTheDocument();
  });

  it('falha ao carregar: ErrorState com tentar de novo', async () => {
    const api = new FakeApi();
    api.force('GET /templates', 500, 'internal_error');
    renderApp('/anotacoes/modelos', { api });
    expect(
      await screen.findByRole(
        'heading',
        { name: 'Não deu para carregar os modelos' },
        {
          timeout: LAZY_TIMEOUT,
        },
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
