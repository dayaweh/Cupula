import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { DreamDetailPage, CopyDreamDialog } from './dream-detail.tsx';

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderDetail(api = new FakeApi(), dreamId = 'dream-1') {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[`/sonhos/sonho/${dreamId}`]}>
        <Routes>
          <Route path="/sonhos/sonho/:dreamId" element={<DreamDetailPage />} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </AppProviders>,
  );
}

function seedDetail(api: FakeApi) {
  api.now = Date.UTC(2026, 10, 25, 12);
  const lar = api.addLifeArea('Lar');
  const tag = {
    id: api.id(),
    name: 'casa',
    color: null,
    createdAt: api.now,
    updatedAt: api.now,
  };
  api.tags.push(tag);
  const board = api.ensureMainDreamBoard();
  const fileId = api.id();
  const thumbId = api.id();
  const sourceId = api.id();
  const dream = api.addDream('Casa de pedra com vista para o mar', {
    phrase: 'Acordar com o mar ao fundo e a manhã inteira pela frente.',
    lifeAreaId: lar.id,
    horizon: { kind: 'year', year: 2027 },
    status: 'on_the_way',
    tagIds: [tag.id],
    image: {
      fileId,
      thumbFileId: thumbId,
      source: 'openverse',
      credit: {
        creator: 'Ana Lima',
        creatorUrl: null,
        license: 'by',
        licenseVersion: '4.0',
        licenseUrl: null,
        landingUrl: 'https://openverse.example/foto',
        sourceId,
      },
    },
  });
  api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
  const goal = api.addGoal('Juntar a entrada da casa', {
    kind: 'numeric',
    targetValue: 45_000,
    completedAt: api.now,
  });
  const linkId = api.id();
  api.dreamLinks.push({
    id: linkId,
    dreamId: dream.id,
    targetType: 'goal',
    targetId: goal.id,
    suggestionDismissedAt: null,
    revision: 1,
    deletedAt: null,
  });
  return { lar, tag, board, dream, goal, fileId, linkId };
}

describe('detalhe do sonho', () => {
  it('mostra imagem, crédito, ficha, tags e o caminho', async () => {
    const api = new FakeApi();
    const seeded = seedDetail(api);
    renderDetail(api, seeded.dream.id);

    expect(
      await screen.findByRole('heading', { name: 'Casa de pedra com vista para o mar' }),
    ).toBeVisible();
    expect(
      screen.getByText('Acordar com o mar ao fundo e a manhã inteira pela frente.'),
    ).toBeVisible();
    expect(screen.getByText('2027')).toBeVisible();
    expect(screen.getByText('Lar')).toBeVisible();
    expect(screen.getByText('casa')).toBeVisible();
    const photo = screen.getByRole('img', {
      name: 'Imagem do sonho Casa de pedra com vista para o mar',
    });
    expect(photo).toHaveAttribute('src', expect.stringContaining(`/api/v1/files/${seeded.fileId}`));
    const originLink = screen.getByRole('link', { name: 'ver origem' });
    const creditLine = originLink.closest('p');
    if (creditLine === null) throw new Error('O crédito não está no parágrafo.');
    expect(creditLine.textContent).toBe('Foto: Ana Lima · CC BY 4.0 · ver origem');
    expect(originLink).toHaveAttribute('href', 'https://openverse.example/foto');
    expect(screen.getByText('Confira a licença antes de publicar.')).toBeVisible();

    const path = screen.getByRole('region', { name: 'Caminho' });
    expect(within(path).getByText('Juntar a entrada da casa')).toBeVisible();
    expect(within(path).getByText('meta 0%')).toBeVisible();
  });

  it('mostra a sugestão de realizado e dispensa com "Agora não"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedDetail(api);
    renderDetail(api, seeded.dream.id);

    const suggestion = await screen.findByRole('region', { name: 'Sugestão de realizado' });
    expect(
      within(suggestion).getByText(
        'Você concluiu "Juntar a entrada da casa". Marcar como realizado?',
      ),
    ).toBeVisible();
    await user.click(within(suggestion).getByRole('button', { name: 'Agora não' }));
    await waitFor(() => {
      expect(
        api.callsTo('POST', `/dreams/${seeded.dream.id}/links/${seeded.linkId}/dismiss`).length,
      ).toBe(1);
    });
  });

  it('desliga uma ligação do caminho', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedDetail(api);
    renderDetail(api, seeded.dream.id);

    await screen.findByRole('region', { name: 'Caminho' });
    await user.click(screen.getByRole('button', { name: 'Desligar' }));
    await waitFor(() => {
      expect(
        api.callsTo('DELETE', `/dreams/${seeded.dream.id}/links/${seeded.linkId}`).length,
      ).toBe(1);
    });
  });

  it('mostra os quadros onde aparece e a nota ligada', async () => {
    const api = new FakeApi();
    const seeded = seedDetail(api);
    renderDetail(api, seeded.dream.id);

    const boards = await screen.findByRole('region', { name: 'Aparece em' });
    expect(within(boards).getByText('Meu quadro')).toBeVisible();
    expect(within(boards).getByText('Principal')).toBeVisible();
    expect(screen.getByText('Sem nota ligada.')).toBeVisible();
  });

  it('cria a nota do sonho e desliga', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedDetail(api);
    renderDetail(api, seeded.dream.id);

    await screen.findByRole('region', { name: 'Nota' });
    await user.click(screen.getByRole('button', { name: 'Criar nota' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/pages').length).toBe(1);
      expect(api.callsTo('PATCH', `/dreams/${seeded.dream.id}`).length).toBe(1);
    });
    expect(await screen.findByText('Nota criada e ligada ao sonho')).toBeVisible();
    expect(
      await screen.findByRole('link', { name: 'Casa de pedra com vista para o mar' }),
    ).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Desligar nota' }));
    await waitFor(() => {
      expect(api.callsTo('PATCH', `/dreams/${seeded.dream.id}`).length).toBe(2);
    });
    expect(await screen.findByText('Nota desligada')).toBeVisible();
  });

  it('abre os diálogos das ações', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedDetail(api);
    renderDetail(api, seeded.dream.id);

    await screen.findByRole('heading', { name: 'Casa de pedra com vista para o mar' });
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    expect(await screen.findByRole('dialog', { name: 'Editar sonho' })).toBeVisible();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Transformar em…' }));
    expect(await screen.findByRole('dialog', { name: 'Transformar em…' })).toBeVisible();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Ligar a…' }));
    expect(await screen.findByRole('dialog', { name: 'Ligar a…' })).toBeVisible();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Pôr no quadro…' }));
    expect(await screen.findByRole('dialog', { name: 'Pôr no quadro' })).toBeVisible();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Copiar para…' }));
    expect(await screen.findByRole('dialog', { name: 'Copiar para…' })).toBeVisible();
    await user.keyboard('{Escape}');
  });

  it('"Copiar para…" lista só cúpulas em que posso editar', async () => {
    const api = new FakeApi();
    const dream = api.addDream('Casa de pedra');
    const viewer = api.addCupola('Só leitura');
    const editor = api.addCupola('Edição');
    api.addCupola('Minha');
    for (const member of api.cupolaMembers) {
      if (member.cupolaId === viewer.id) member.role = 'viewer';
      if (member.cupolaId === editor.id) member.role = 'editor';
    }
    api.install();
    render(
      <AppProviders initialStatus={api.status()}>
        <MemoryRouter>
          <CopyDreamDialog open dream={dream} onOpenChange={() => undefined} />
        </MemoryRouter>
      </AppProviders>,
    );

    const select = await screen.findByLabelText('Escopo de destino');
    await waitFor(() => {
      expect(
        within(select)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['Pessoal', 'Edição', 'Minha']);
    });
  });

  it('"Copiar para…" explica quando nenhuma cúpula aceita a cópia', async () => {
    const api = new FakeApi();
    const dream = api.addDream('Casa de pedra');
    const viewer = api.addCupola('Só leitura');
    for (const member of api.cupolaMembers) {
      if (member.cupolaId === viewer.id) member.role = 'viewer';
    }
    api.install();
    render(
      <AppProviders initialStatus={api.status()}>
        <MemoryRouter>
          <CopyDreamDialog open dream={dream} onOpenChange={() => undefined} />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(
      await screen.findByText(
        'Nenhuma cúpula em que você possa editar. Peça um convite ou crie uma.',
      ),
    ).toBeVisible();
  });

  it('marca como realizado com dia, nota e sem foto', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedDetail(api);
    renderDetail(api, seeded.dream.id);

    await screen.findByRole('heading', { name: 'Casa de pedra com vista para o mar' });
    await user.click(screen.getByRole('button', { name: 'Marcar como realizado' }));
    const dialog = await screen.findByRole('dialog', { name: 'Marcar como realizado' });
    const day = within(dialog).getByLabelText('Dia');
    await user.clear(day);
    await user.type(day, '2026-11-20');
    await user.type(within(dialog).getByLabelText('Como foi'), 'A chave na mão.');
    await user.click(within(dialog).getByRole('button', { name: 'Escolher foto' }));
    expect(await screen.findByRole('dialog', { name: 'Escolher imagem' })).toBeVisible();
    await user.keyboard('{Escape}');
    await user.click(within(dialog).getByRole('button', { name: 'Marcar como realizado' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/realize`).length).toBe(1);
    });
    expect(await screen.findByText('Sonho realizado')).toBeVisible();
    expect(await screen.findByRole('region', { name: 'Realizado' })).toBeVisible();
  });

  it('apaga com o impacto e desfaz pelo aviso', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedDetail(api);
    renderDetail(api, seeded.dream.id);

    await screen.findByRole('heading', { name: 'Casa de pedra com vista para o mar' });
    await user.click(screen.getByRole('button', { name: 'Apagar' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(
      within(dialog).getByText('Apagar o sonho "Casa de pedra com vista para o mar"?'),
    ).toBeVisible();
    expect(within(dialog).getByText(/Sai de 1 quadro\./)).toBeVisible();
    expect(within(dialog).getByText(/Desliga 1 ligação/)).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Apagar sonho' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/sonhos/todos');
    });
    expect(await screen.findByText('Sonho apagado')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeVisible();
  });

  it('mostra erro com voltar para a biblioteca', async () => {
    const api = new FakeApi();
    api.force('GET /dreams/ausente', 404, 'not_found', 'Sonho não encontrado.');
    renderDetail(api, 'ausente');

    expect(await screen.findByText('Não foi possível carregar o sonho')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ver todos os sonhos' })).toHaveAttribute(
      'href',
      '/sonhos/todos',
    );
  });
});
