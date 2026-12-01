import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { shiftDay, todayDayKey } from './people-format.ts';
import { PeoplePage } from './people-page.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderPeople(api = new FakeApi(), path = '/pessoas') {
  api.install();
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[path]}>
        <PeoplePage />
        <LocationProbe />
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, ...view };
}

describe('lista de pessoas', () => {
  it('mostra nome, apelido, empresa e a contagem', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado', {
      nickname: 'Lena',
      company: 'Ateliê Prado',
      role: 'Arquiteta',
    });
    api.addPerson('Tomás Alves');
    renderPeople(api);

    expect(await screen.findByRole('link', { name: 'Helena Prado' })).toBeVisible();
    const list = screen.getByRole('region', { name: 'Pessoas' });
    expect(within(list).getByText('Lena')).toBeVisible();
    expect(within(list).getByText(/Ateliê Prado/)).toBeVisible();
    expect(within(list).getByText('2 pessoas')).toBeVisible();
    expect(within(list).getByRole('link', { name: 'Tomás Alves' })).toBeVisible();
  });

  it('busca com debounce e anuncia a contagem', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado');
    api.addPerson('Tomás Alves');
    renderPeople(api);

    await screen.findByRole('link', { name: 'Helena Prado' });
    await user.type(screen.getByLabelText('Buscar pessoas'), 'tomás');

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Helena Prado' })).toBeNull();
    });
    expect(await screen.findByRole('link', { name: 'Tomás Alves' })).toBeVisible();
    expect(screen.getByText('1 pessoa')).toBeVisible();
  });

  it('filtra por círculo, tag, área e "a contatar"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const familia = api.addCircle('Família', { palette: 'magenta' });
    const trabalho = api.addCircle('Trabalho', { palette: 'blue' });
    const casa = api.addLifeArea('Casa');
    const vizinha = {
      id: api.id(),
      name: 'Vizinha',
      color: null,
      createdAt: api.now,
      updatedAt: api.now,
    };
    api.tags.push(vizinha);
    api.addPerson('Helena Prado', {
      circleIds: [familia.id],
      tagIds: [vizinha.id],
      lifeAreaId: casa.id,
      contactEveryDays: 7,
      cadenceStartedDay: '2026-01-01',
    });
    api.addPerson('Tomás Alves', { circleIds: [trabalho.id] });
    renderPeople(api);

    await screen.findByRole('link', { name: 'Helena Prado' });
    await user.selectOptions(screen.getByLabelText('Círculo'), familia.id);
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Tomás Alves' })).toBeNull();
    });
    expect(screen.getByText('1 pessoa')).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Círculo'), '');
    await user.selectOptions(screen.getByLabelText('Tag'), vizinha.id);
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Tomás Alves' })).toBeNull();
    });
    expect(screen.getByRole('link', { name: 'Helena Prado' })).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Tag'), '');
    await user.selectOptions(screen.getByLabelText('Área'), casa.id);
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Tomás Alves' })).toBeNull();
    });

    await user.selectOptions(screen.getByLabelText('Área'), '');
    await user.click(screen.getByLabelText('A contatar'));
    expect(await screen.findByRole('link', { name: 'Helena Prado' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Tomás Alves' })).toBeNull();
    expect(screen.getByText('1 pessoa')).toBeVisible();
  });

  it('ordena por nome, último contato e próximo prazo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado', {
      contactEveryDays: 7,
      cadenceStartedDay: '2026-01-01',
    });
    const tomas = api.addPerson('Tomás Alves', {
      contactEveryDays: 30,
      cadenceStartedDay: todayDayKey(),
    });
    api.addPersonInteraction(helena.id, { occurredOn: shiftDay(todayDayKey(), -2) });
    api.addPersonInteraction(tomas.id, { occurredOn: todayDayKey() });
    renderPeople(api);

    const list = await screen.findByRole('region', { name: 'Pessoas' });
    await within(list).findByRole('link', { name: 'Helena Prado' });

    await user.selectOptions(screen.getByLabelText('Ordenar por'), 'lastContact');
    await waitFor(() => {
      const links = within(list).getAllByRole('link');
      expect(links.map((link) => link.textContent)).toEqual(['Tomás Alves', 'Helena Prado']);
    });

    await user.selectOptions(screen.getByLabelText('Ordenar por'), 'due');
    await waitFor(() => {
      const links = within(list).getAllByRole('link');
      expect(links.map((link) => link.textContent)).toEqual(['Helena Prado', 'Tomás Alves']);
    });
  });

  it('mostra cada pessoa como cartão e abre os filtros numa folha', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const familia = api.addCircle('Família', { palette: 'magenta' });
    const trabalho = api.addCircle('Trabalho', { palette: 'blue' });
    api.addPerson('Helena Prado', { circleIds: [familia.id] });
    api.addPerson('Tomás Alves', { circleIds: [trabalho.id] });
    renderPeople(api);

    expect(await screen.findByRole('article', { name: 'Helena Prado' })).toBeVisible();
    expect(screen.getByRole('article', { name: 'Tomás Alves' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Filtros' }));
    const sheet = screen.getByRole('dialog', { name: 'Filtros de pessoas' });
    await user.selectOptions(within(sheet).getByLabelText('Círculo'), familia.id);
    await user.click(within(sheet).getByRole('button', { name: 'Ver resultados' }));

    await waitFor(() => {
      expect(screen.queryByRole('article', { name: 'Tomás Alves' })).toBeNull();
    });
    expect(screen.getByRole('article', { name: 'Helena Prado' })).toBeVisible();
  });

  it('navega pela lista com setas, Home e End, e abre com Enter', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    api.addPerson('Marta Lima');
    api.addPerson('Tomás Alves');
    renderPeople(api);

    const list = await screen.findByRole('region', { name: 'Pessoas' });
    const first = await within(list).findByRole('link', { name: 'Helena Prado' });
    first.focus();

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(within(list).getByRole('link', { name: 'Marta Lima' }));

    await user.keyboard('{End}');
    expect(document.activeElement).toBe(within(list).getByRole('link', { name: 'Tomás Alves' }));

    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(within(list).getByRole('link', { name: 'Helena Prado' }));

    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent(`/pessoas/${helena.id}`);
    });
  });

  it('abre a criação rápida com N e cria a pessoa com nome, apelido e círculo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const familia = api.addCircle('Família', { palette: 'magenta' });
    api.addPerson('Helena Prado');
    renderPeople(api);

    await screen.findByRole('link', { name: 'Helena Prado' });
    await user.keyboard('n');

    const dialog = await screen.findByRole('dialog', { name: 'Nova pessoa' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Marina Costa');
    await user.type(within(dialog).getByLabelText('Apelido'), 'Mari');
    await user.selectOptions(within(dialog).getByLabelText('Círculo'), familia.id);
    await user.click(within(dialog).getByRole('button', { name: 'Criar pessoa' }));

    expect(await screen.findByText('Pessoa criada')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Nova pessoa' })).toBeNull();
    });
    expect(await screen.findByRole('link', { name: 'Marina Costa' })).toBeVisible();
    expect(api.callsTo('POST', '/people')[0]?.body).toMatchObject({
      name: 'Marina Costa',
      nickname: 'Mari',
      circleIds: [familia.id],
    });
  });

  it('mostra o prazo da cadência na linha', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const today = todayDayKey();
    const helena = api.addPerson('Helena Prado', { contactEveryDays: 7 });
    api.addPersonInteraction(helena.id, { occurredOn: shiftDay(today, -4) });
    const tomas = api.addPerson('Tomás Alves', { contactEveryDays: 7 });
    api.addPersonInteraction(tomas.id, { occurredOn: shiftDay(today, -10) });
    renderPeople(api);

    expect(await screen.findByText('Vence em 3 dias')).toBeVisible();
    expect(screen.getByText('Atrasada há 3 dias')).toBeVisible();
  });

  it('lê os filtros do endereço e grava a escolha de volta', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const familia = api.addCircle('Família', { palette: 'magenta' });
    api.addPerson('Helena Prado', {
      circleIds: [familia.id],
      contactEveryDays: 7,
      cadenceStartedDay: '2026-01-01',
    });
    api.addPerson('Tomás Alves');
    renderPeople(api, `/pessoas?circulo=${familia.id}&cadencia=due`);

    const list = await screen.findByRole('region', { name: 'Pessoas' });
    await within(list).findByRole('link', { name: 'Helena Prado' });
    expect(screen.getByLabelText('Círculo')).toHaveValue(familia.id);
    expect(screen.getByLabelText('A contatar')).toBeChecked();
    expect(within(list).queryByRole('link', { name: 'Tomás Alves' })).toBeNull();

    await user.selectOptions(screen.getByLabelText('Círculo'), '');
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('cadencia=due');
    });
    expect(screen.getByTestId('location')).not.toHaveTextContent('circulo=');
  });

  it('mostra o vazio do filtro e limpa a busca e os filtros', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado');
    renderPeople(api);

    await screen.findByRole('link', { name: 'Helena Prado' });
    await user.type(screen.getByLabelText('Buscar pessoas'), 'zzz');
    expect(await screen.findByText('Nenhuma pessoa com esses filtros')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(await screen.findByRole('link', { name: 'Helena Prado' })).toBeVisible();
    expect(screen.getByLabelText('Buscar pessoas')).toHaveValue('');
  });

  it('mostra o vazio, o carregando e o erro com tentar de novo', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const view = renderPeople(api);

    expect(screen.getByRole('status', { name: 'Carregando pessoas' })).toBeVisible();
    expect(await screen.findByText('Nenhuma pessoa ainda')).toBeVisible();
    expect(screen.getByText('Crie a primeira.')).toBeVisible();
    view.unmount();

    const broken = new FakeApi();
    broken.now = FIXED_NOW;
    broken.addPerson('Helena Prado');
    broken.force('GET /people', 500, 'internal_error');
    renderPeople(broken);

    expect(await screen.findByText('Não deu para carregar as pessoas')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();

    broken.forced.clear();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('link', { name: 'Helena Prado' })).toBeVisible();
  });
});
