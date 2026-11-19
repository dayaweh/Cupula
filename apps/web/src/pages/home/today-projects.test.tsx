import { render, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { TodayProjects } from './today-projects.tsx';

/*
 * Cartão "Projetos" da Início (contrato da fase 6, seções 2.9/I6, 7.9 e 9.4/D6).
 *
 * O servidor manda o overview pronto: até três projetos ativos com progresso e prazo, e os
 * prazos/marcos dos próximos 30 dias. A tela não soma tarefas nem recalcula percentual; cada
 * item leva ao detalhe do projeto.
 */

function addActiveProject(api: FakeApi, name: string, dueDay: string | null) {
  const cupola = api.addCupola(`${name} — cúpula`);
  const status = api.addProjectStatus(cupola.id, `${name} em andamento`, { kind: 'active' });
  return api.addProject(name, { cupolaId: cupola.id, statusId: status.id, dueDay });
}

function renderCard(api: FakeApi) {
  api.install();
  const router = createMemoryRouter(
    [
      { path: '/', element: <TodayProjects /> },
      { path: '/projetos/:projectId', element: <p>detalhe do projeto</p> },
    ],
    { initialEntries: ['/'] },
  );
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { api, router, ...view };
}

describe('cartão de projetos da Início', () => {
  it('mostra os projetos ativos com progresso e prazo, cada um levando ao detalhe', async () => {
    const api = new FakeApi();
    const project = addActiveProject(api, 'Reforma da cozinha', '2026-11-20');
    api.addTask('Demolir', { projectId: project.id, status: 'done' });
    api.addTask('Comprar piso', { projectId: project.id });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Projetos' });
    expect(await within(card).findByRole('heading', { name: 'Em andamento' })).toBeInTheDocument();
    expect(within(card).getByText('50%')).toBeInTheDocument();
    expect(within(card).getByText('Prazo: 20/11/2026')).toBeInTheDocument();

    const links = within(card).getAllByRole('link', { name: /Reforma da cozinha/ });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link).toHaveAttribute('href', `/projetos/${project.id}`);
    }
  });

  it('mostra os próximos prazos e marcos de 30 dias, cada um levando ao projeto', async () => {
    const api = new FakeApi();
    const cupola = api.addCupola('Casa');
    const planned = api.addProjectStatus(cupola.id, 'Planejado', { kind: 'not_started' });
    const project = api.addProject('Reforma da cozinha', {
      cupolaId: cupola.id,
      statusId: planned.id,
      dueDay: '2026-11-20',
    });
    api.addProjectMilestone(project.id, 'Demolição', '2026-11-25');
    api.addProjectMilestone(project.id, 'Troca do piso', '2027-02-01');

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Projetos' });
    expect(
      await within(card).findByRole('heading', { name: 'Próximos prazos e marcos' }),
    ).toBeInTheDocument();
    expect(within(card).getByText('Prazo')).toBeInTheDocument();
    expect(within(card).getByText('Marco')).toBeInTheDocument();

    expect(within(card).getByRole('link', { name: 'Reforma da cozinha' })).toHaveAttribute(
      'href',
      `/projetos/${project.id}`,
    );
    expect(
      within(card).getByRole('link', { name: 'Reforma da cozinha · Demolição' }),
    ).toHaveAttribute('href', `/projetos/${project.id}`);
    expect(within(card).getByText('25/11/2026')).toBeInTheDocument();
    expect(within(card).queryByText('Troca do piso')).not.toBeInTheDocument();
  });

  it('aparece na Início quando há projeto ativo', async () => {
    const api = new FakeApi();
    addActiveProject(api, 'Reforma da cozinha', '2026-11-20');

    renderApp('/', { api });

    const card = await screen.findByRole('region', { name: 'Projetos' });
    expect((await within(card).findAllByText('Reforma da cozinha')).length).toBeGreaterThan(0);
  });

  it('some da Início quando não há projeto ativo nem prazo próximo', async () => {
    const api = new FakeApi();

    renderApp('/', { api });

    expect(await screen.findByRole('region', { name: 'Agenda de hoje' })).toBeInTheDocument();
    await waitFor(() => {
      expect(api.callsTo('GET', '/projects/overview')).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Projetos' })).not.toBeInTheDocument();
    });
  });

  it('projeto ativo sem prazo fica no cartão sem a lista de próximos', async () => {
    const api = new FakeApi();
    addActiveProject(api, 'Horta de casa', null);

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Projetos' });
    expect(await within(card).findByRole('heading', { name: 'Em andamento' })).toBeInTheDocument();
    expect(within(card).getByText('Sem prazo')).toBeInTheDocument();
    expect(
      within(card).queryByRole('heading', { name: 'Próximos prazos e marcos' }),
    ).not.toBeInTheDocument();
  });

  it('erro do overview mantém o cartão com tentar de novo (7.10)', async () => {
    const api = new FakeApi();
    api.force('GET /projects/overview', 500, 'internal_error');

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Projetos' });
    expect(
      await within(card).findByRole('heading', { name: 'Os projetos não carregaram' }),
    ).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
