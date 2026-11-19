import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { DetailManualProgress } from './detail-manual-progress.tsx';
import { loadProject, renderDetailView } from './detail-harness.test-utils.tsx';

/*
 * Progresso manual (contrato da fase 6, seções 2.5 e 7.4).
 *
 * O controle só existe quando `progress.mode` é `manual` ou `empty` — projeto sem tarefa
 * contável. O valor é inteiro de 0 a 100 e sobe pela `PATCH /projects/:id`, com `baseRevision`.
 */

describe('progresso manual do projeto', () => {
  it('salva um valor de 0 a 100 quando não há tarefa contável', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    const detail = await loadProject(api, project.id);
    renderDetailView(
      api,
      `/projetos/${project.id}`,
      <DetailManualProgress project={detail} canEdit />,
    );

    const input = await screen.findByLabelText('Progresso em porcentagem');
    expect(input).toHaveValue(0);
    await user.clear(input);
    await user.type(input, '40');
    await user.click(screen.getByRole('button', { name: 'Salvar progresso' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/projects/${project.id}`)[0]?.body).toMatchObject({
        manualProgress: 40,
      });
    });
    expect(await screen.findByText('Progresso salvo')).toBeVisible();
  });

  it('esconde o controle quando há tarefa contável', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    api.addTask('Demolir', { projectId: project.id });
    const detail = await loadProject(api, project.id);
    renderDetailView(
      api,
      `/projetos/${project.id}`,
      <DetailManualProgress project={detail} canEdit />,
    );

    expect(screen.queryByLabelText('Progresso em porcentagem')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Salvar progresso' })).toBeNull();
  });

  it('leitor vê o percentual sem o formulário', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    const detail = await loadProject(api, project.id);
    renderDetailView(
      api,
      `/projetos/${project.id}`,
      <DetailManualProgress project={detail} canEdit={false} />,
    );

    expect(await screen.findByText('0%')).toBeVisible();
    expect(screen.queryByLabelText('Progresso em porcentagem')).toBeNull();
  });
});
