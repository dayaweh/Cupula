import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { trashPage } from '../../api/notes.ts';
import { FakeApi } from '../../test/fake-api.ts';
import { DetailNote } from './detail-note.tsx';
import { loadProject, renderDetailView } from './detail-harness.test-utils.tsx';

/*
 * Nota compartilhada no detalhe do projeto (contrato da fase 6, seções 2.2, 4.5 e 7.4).
 *
 * O editor da nota é da pista D7; aqui fica o bloco: prévia com link, vincular e desvincular
 * para `editor`/`owner`, e o `owner` também move para a lixeira e restaura. O `viewer` só lê.
 */

describe('nota do projeto', () => {
  it('mostra a prévia e o link da nota para o leitor, sem ações de escrita', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const page = api.addPage('Diário da obra');
    const project = api.addProject('Reforma da cozinha', { cupolaId: casa.id, pageId: page.id });
    const detail = await loadProject(api, project.id);
    renderDetailView(api, `/projetos/${project.id}`, <DetailNote project={detail} role="viewer" />);

    expect(await screen.findByText('Diário da obra')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Abrir nota' })).toHaveAttribute(
      'href',
      `/anotacoes/${page.id}`,
    );
    expect(screen.getByText('Seu papel nesta nota: Leitor')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Desvincular' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mover para a lixeira' })).toBeNull();
  });

  it('o editor vincula uma nota pessoal sem subpáginas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const page = api.addPage('Diário da obra');
    const project = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    const detail = await loadProject(api, project.id);
    renderDetailView(api, `/projetos/${project.id}`, <DetailNote project={detail} role="editor" />);

    expect(await screen.findByText('Nenhuma nota ligada')).toBeVisible();
    const select = await screen.findByLabelText('Nota pessoal');
    await user.selectOptions(select, page.id);
    await user.click(screen.getByRole('button', { name: 'Vincular' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/projects/${project.id}`)[0]?.body).toMatchObject({
        pageId: page.id,
      });
    });
  });

  it('o editor desvincula depois de confirmar, devolvendo a nota ao estado pessoal', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const page = api.addPage('Diário da obra');
    const project = api.addProject('Reforma da cozinha', { cupolaId: casa.id, pageId: page.id });
    const detail = await loadProject(api, project.id);
    renderDetailView(api, `/projetos/${project.id}`, <DetailNote project={detail} role="editor" />);

    await user.click(await screen.findByRole('button', { name: 'Desvincular' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Desvincular a nota?' });
    expect(within(dialog).getByText(/volta a ser pessoal/)).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Desvincular nota' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/projects/${project.id}`)[0]?.body).toMatchObject({
        pageId: null,
      });
    });
  });

  it('o dono move a nota para a lixeira e a restaura', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const page = api.addPage('Diário da obra');
    const project = api.addProject('Reforma da cozinha', { cupolaId: casa.id, pageId: page.id });
    const detail = await loadProject(api, project.id);
    const first = renderDetailView(
      api,
      `/projetos/${project.id}`,
      <DetailNote project={detail} role="owner" />,
    );

    await user.click(await screen.findByRole('button', { name: 'Mover para a lixeira' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Mover a nota para a lixeira?' });
    await user.click(within(dialog).getByRole('button', { name: 'Mover para a lixeira' }));
    await waitFor(() => {
      expect(api.callsTo('DELETE', `/pages/${page.id}`)).toHaveLength(1);
    });
    first.unmount();

    const trashed = await loadProject(api, project.id);
    renderDetailView(api, `/projetos/${project.id}`, <DetailNote project={trashed} role="owner" />);
    expect(await screen.findByText('Nota na lixeira')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Restaurar nota' }));
    await waitFor(() => {
      expect(api.callsTo('POST', `/pages/${page.id}/restore`)).toHaveLength(1);
    });
  });

  it('o leitor vê "nota na lixeira" sem restaurar', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const page = api.addPage('Diário da obra');
    const project = api.addProject('Reforma da cozinha', { cupolaId: casa.id, pageId: page.id });
    api.install();
    await trashPage(page.id);
    const detail = await loadProject(api, project.id);
    renderDetailView(api, `/projetos/${project.id}`, <DetailNote project={detail} role="viewer" />);

    expect(await screen.findByText('Nota na lixeira')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Restaurar nota' })).toBeNull();
  });
});
