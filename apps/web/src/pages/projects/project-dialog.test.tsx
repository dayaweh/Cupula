import type { LifeArea } from '@cupula/contracts';
import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { ProjectsBoardPage } from './board.tsx';

/*
 * Diálogo de projeto (contrato da fase 6, seções 2.2, 7.2 e 7.3), contra a fake-api.
 *
 * Cria pelo botão do quadro e pelo atalho N, valida nome e ordem das datas, edita pelo menu do
 * card e liga uma nota pessoal sem subpáginas. O card aparece na coluna do status escolhido.
 */

function renderBoard(api: FakeApi, entry = '/projetos') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  return render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={[entry]}>
            <ProjectsBoardPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
}

function lifeArea(api: FakeApi, name: string): LifeArea {
  const area: LifeArea = {
    id: api.id(),
    name,
    color: null,
    icon: null,
    position: api.lifeAreas.length,
    createdAt: api.now,
    updatedAt: api.now,
  };
  api.lifeAreas.push(area);
  return area;
}

function setDate(element: HTMLElement, value: string): void {
  fireEvent.change(element, { target: { value } });
}

describe('diálogo de projeto', () => {
  it('cria pelo quadro e o card aparece na coluna do status escolhido', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const area = lifeArea(api, 'Casa');
    const statuses = api.projectStatuses.filter((item) => item.cupolaId === casa.id);
    const planned = statuses.find((item) => item.name === 'Planejado');
    if (planned === undefined) throw new Error('Status ausente no fake.');
    renderBoard(api, `/projetos?cupula=${casa.id}`);

    await user.click(await screen.findByRole('button', { name: 'Novo projeto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo projeto' });
    expect(within(dialog).getByLabelText('Cúpula')).toHaveValue(casa.id);

    await user.type(within(dialog).getByLabelText('Nome'), 'Reforma da cozinha');
    await user.type(within(dialog).getByLabelText('Descrição curta'), 'Trocar piso e armários');
    await user.type(within(dialog).getByLabelText('Ícone ou emoji'), '🍳');
    await user.selectOptions(within(dialog).getByLabelText('Cor'), 'violet');
    await user.selectOptions(within(dialog).getByLabelText('Status inicial'), planned.id);
    setDate(within(dialog).getByLabelText('Início'), '2026-12-01');
    setDate(within(dialog).getByLabelText('Prazo'), '2026-12-20');
    await user.selectOptions(within(dialog).getByLabelText('Prioridade'), 'high');
    const areaSelect = within(dialog).getByLabelText('Minha área');
    await user.selectOptions(areaSelect, within(areaSelect).getByRole('option', { name: 'Casa' }));
    await user.click(within(dialog).getByRole('button', { name: 'Criar projeto' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/projects')[0]?.body).toMatchObject({
        cupolaId: casa.id,
        name: 'Reforma da cozinha',
        description: 'Trocar piso e armários',
        icon: '🍳',
        palette: 'violet',
        statusId: planned.id,
        startDay: '2026-12-01',
        dueDay: '2026-12-20',
        priority: 'high',
        lifeAreaId: area.id,
      });
    });
    expect(await screen.findByText('Projeto criado')).toBeVisible();
    const board = await screen.findByRole('region', { name: 'Quadro de projetos' });
    const column = within(board).getByRole('region', { name: /Planejado/ });
    expect(await within(column).findByText('Reforma da cozinha')).toBeVisible();
  });

  it('valida nome vazio e prazo antes do início sem chamar a API', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    renderBoard(api, `/projetos?cupula=${casa.id}`);

    await user.click(await screen.findByRole('button', { name: 'Novo projeto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo projeto' });
    await user.click(within(dialog).getByRole('button', { name: 'Criar projeto' }));
    expect(within(dialog).getByText('Dê um nome ao projeto.')).toBeVisible();
    expect(api.callsTo('POST', '/projects')).toHaveLength(0);

    await user.type(within(dialog).getByLabelText('Nome'), 'Reforma');
    setDate(within(dialog).getByLabelText('Início'), '2026-12-20');
    setDate(within(dialog).getByLabelText('Prazo'), '2026-12-01');
    await user.click(within(dialog).getByRole('button', { name: 'Criar projeto' }));
    expect(
      within(dialog).getByText('O prazo precisa ser no mesmo dia do início ou depois.'),
    ).toBeVisible();
    expect(api.callsTo('POST', '/projects')).toHaveLength(0);
  });

  it('edita pelo menu do card e move o card para o novo status', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const statuses = api.projectStatuses.filter((item) => item.cupolaId === casa.id);
    const active = statuses.find((item) => item.kind === 'active');
    const done = statuses.find((item) => item.kind === 'done');
    if (active === undefined || done === undefined) throw new Error('Status ausente.');
    const project = api.addProject('Reforma da cozinha', {
      cupolaId: casa.id,
      statusId: active.id,
    });
    renderBoard(api, `/projetos?cupula=${casa.id}`);

    await user.click(await screen.findByRole('button', { name: 'Ações de Reforma da cozinha' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Editar projeto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar projeto' });

    const name = await within(dialog).findByLabelText('Nome');
    await user.clear(name);
    await user.type(name, 'Reforma pronta');
    await user.selectOptions(within(dialog).getByLabelText('Prioridade'), 'high');
    await user.selectOptions(within(dialog).getByLabelText('Status inicial'), done.id);
    await user.click(within(dialog).getByRole('button', { name: 'Salvar projeto' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/projects/${project.id}`)[0]?.body).toMatchObject({
        baseRevision: 1,
        name: 'Reforma pronta',
        priority: 'high',
        statusId: done.id,
      });
    });
    expect(await screen.findByText('Projeto salvo')).toBeVisible();
    const board = await screen.findByRole('region', { name: 'Quadro de projetos' });
    const column = within(board).getByRole('region', { name: /Concluído/ });
    expect(await within(column).findByText('Reforma pronta')).toBeVisible();
  });

  it('liga uma nota sem filhos e recusa a que tem subpáginas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const free = api.addPage('Nota livre');
    const busy = api.addPage('Nota com filha');
    api.addPage('Filha', { parentId: busy.id });
    renderBoard(api, `/projetos?cupula=${casa.id}`);

    await user.click(await screen.findByRole('button', { name: 'Novo projeto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo projeto' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Reforma');
    await user.click(within(dialog).getByRole('button', { name: 'Escolher nota' }));

    let picker = await screen.findByRole('dialog', { name: 'Ligar a uma nota' });
    await user.type(within(picker).getByLabelText('Buscar nota'), 'Nota com filha');
    await user.click(await within(picker).findByRole('button', { name: 'Nota com filha' }));
    expect(
      within(dialog).getByText('Essa nota tem subpáginas; escolha uma nota sem filhas.'),
    ).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Escolher nota' }));
    picker = await screen.findByRole('dialog', { name: 'Ligar a uma nota' });
    await user.type(within(picker).getByLabelText('Buscar nota'), 'Nota livre');
    await user.click(await within(picker).findByRole('button', { name: 'Nota livre' }));
    expect(within(dialog).getByText('Nota livre')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Criar projeto' }));
    await waitFor(() => {
      expect(api.callsTo('POST', '/projects')[0]?.body).toMatchObject({ pageId: free.id });
    });
  });

  it('abre a criação pelo botão do estado vazio', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    renderBoard(api, `/projetos?cupula=${casa.id}`);

    await user.click(await screen.findByRole('button', { name: 'Criar o primeiro projeto' }));
    expect(await screen.findByRole('dialog', { name: 'Novo projeto' })).toBeVisible();
  });

  it('abre a criação pelo atalho N', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    renderBoard(api, `/projetos?cupula=${casa.id}`);
    await screen.findByRole('button', { name: 'Novo projeto' });

    fireEvent.keyDown(document, { key: 'n' });
    expect(await screen.findByRole('dialog', { name: 'Novo projeto' })).toBeVisible();
  });
});
