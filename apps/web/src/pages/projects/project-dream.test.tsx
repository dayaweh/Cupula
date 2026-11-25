import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { renderProjectDetailPage } from './detail-harness.test-utils.tsx';
import { ProjectDream } from './project-dream.tsx';

function renderBlock(dream: { id: string; title: string } | null) {
  const api = new FakeApi();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <ProjectDream dream={dream} />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('origem do sonho no projeto', () => {
  it('mostra "Do Quadro dos Sonhos" com o link do sonho', () => {
    renderBlock({ id: 'dream-2', title: 'Um ateliê com janela grande' });
    expect(screen.getByText('Do Quadro dos Sonhos:')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Um ateliê com janela grande' })).toHaveAttribute(
      'href',
      '/sonhos/sonho/dream-2',
    );
  });

  it('não mostra nada quando o sonho não é legível', () => {
    render(
      <AppProviders initialStatus={new FakeApi().status()}>
        <MemoryRouter>
          <div data-testid="origin">
            <ProjectDream dream={null} />
          </div>
        </MemoryRouter>
      </AppProviders>,
    );
    expect(screen.getByTestId('origin')).toBeEmptyDOMElement();
  });

  it('aparece no detalhe do projeto quando a saída traz o sonho', async () => {
    const api = new FakeApi();
    const dream = api.addDream('Um ateliê com janela grande');
    const project = api.addProject('Reformar o ateliê');
    api.dreamLinks.push({
      id: api.id(),
      dreamId: dream.id,
      targetType: 'project',
      targetId: project.id,
      suggestionDismissedAt: null,
      revision: 1,
      deletedAt: null,
    });
    renderProjectDetailPage(api, project.id);

    expect(await screen.findByText('Do Quadro dos Sonhos:')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Um ateliê com janela grande' })).toHaveAttribute(
      'href',
      `/sonhos/sonho/${dream.id}`,
    );
  });
});
