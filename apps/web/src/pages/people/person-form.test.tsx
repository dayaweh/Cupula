import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { PersonForm, type PersonFormProps } from './person-form.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function renderForm(api: FakeApi, props: Partial<PersonFormProps> = {}) {
  api.install();
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <PersonForm open onOpenChange={() => undefined} {...props} />
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, ...view };
}

function addTag(api: FakeApi, name: string) {
  const tag = { id: api.id(), name, color: null, createdAt: api.now, updatedAt: api.now };
  api.tags.push(tag);
  return tag;
}

describe('formulário da pessoa', () => {
  it('cria a pessoa com todos os campos e listas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const familia = api.circles.find((circle) => circle.name === 'Família');
    if (familia === undefined) throw new Error('Sem círculo semeado.');
    const casa = api.addLifeArea('Casa');
    const vizinha = addTag(api, 'Vizinha');
    renderForm(api);

    const dialog = await screen.findByRole('dialog', { name: 'Nova pessoa' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Helena Prado');
    await user.type(within(dialog).getByLabelText('Apelido'), 'Lena');
    await user.type(within(dialog).getByLabelText('Empresa'), 'Ateliê Prado');
    await user.type(within(dialog).getByLabelText('Cargo'), 'Arquiteta');
    await user.type(within(dialog).getByLabelText('Como nos conhecemos'), 'Faculdade');

    await user.click(within(dialog).getByRole('button', { name: 'Adicionar e-mail' }));
    await user.type(within(dialog).getByLabelText('E-mail'), 'helena@exemplo.com');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar telefone' }));
    await user.type(within(dialog).getByLabelText('Telefone'), '+55 11 98765-4321');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar rede' }));
    await user.type(within(dialog).getByLabelText('Rótulo da rede'), 'Instagram');
    await user.type(
      within(dialog).getByLabelText('Link (http ou https)'),
      'https://instagram.com/helena',
    );

    await user.selectOptions(within(dialog).getByLabelText('Mês de nascimento'), '11');
    await user.selectOptions(within(dialog).getByLabelText('Dia de nascimento'), '12');
    await user.type(within(dialog).getByLabelText('Ano de nascimento'), '1992');
    await user.selectOptions(within(dialog).getByLabelText('Área da vida'), casa.id);
    await user.click(within(dialog).getByLabelText('Família'));
    await user.click(within(dialog).getByLabelText('Vizinha'));
    await user.type(within(dialog).getByLabelText('Falar a cada N dias'), '30');

    await user.click(within(dialog).getByRole('button', { name: 'Adicionar data' }));
    await user.type(within(dialog).getByLabelText('Rótulo da data'), 'Casamento');
    await user.selectOptions(within(dialog).getByLabelText('Mês'), '5');
    await user.type(within(dialog).getByLabelText('Dia'), '3');
    await user.type(within(dialog).getByLabelText('Ano (opcional)'), '2018');

    await user.click(within(dialog).getByRole('button', { name: 'Criar pessoa' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/people')).toHaveLength(1);
    });
    expect(api.callsTo('POST', '/people')[0]?.body).toMatchObject({
      name: 'Helena Prado',
      nickname: 'Lena',
      company: 'Ateliê Prado',
      role: 'Arquiteta',
      metWhere: 'Faculdade',
      emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
      phones: [{ label: 'Celular', number: '+55 11 98765-4321' }],
      links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
      birthday: { month: 11, day: 12, year: 1992 },
      dates: [{ label: 'Casamento', month: 5, day: 3, year: 2018, yearly: true }],
      circleIds: [familia.id],
      tagIds: [vizinha.id],
      lifeAreaId: casa.id,
      contactEveryDays: 30,
    });
  });

  it('valida nome e e-mail pelos schemas antes de enviar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    renderForm(api);

    const dialog = await screen.findByRole('dialog', { name: 'Nova pessoa' });
    await user.click(within(dialog).getByRole('button', { name: 'Criar pessoa' }));
    expect(await within(dialog).findByText('Campo obrigatório.')).toBeVisible();
    expect(api.callsTo('POST', '/people')).toHaveLength(0);

    await user.type(within(dialog).getByLabelText('Nome'), 'Helena');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar e-mail' }));
    await user.type(within(dialog).getByLabelText('E-mail'), 'helena');
    await user.click(within(dialog).getByRole('button', { name: 'Criar pessoa' }));

    expect(await within(dialog).findByText('E-mail inválido.')).toBeVisible();
    expect(api.callsTo('POST', '/people')).toHaveLength(0);
  });

  it('edita com revisão e substitui listas, círculos e tags', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const familia = api.circles.find((circle) => circle.name === 'Família');
    const trabalho = api.circles.find((circle) => circle.name === 'Trabalho');
    if (familia === undefined || trabalho === undefined) throw new Error('Sem círculos semeados.');
    const vizinha = addTag(api, 'Vizinha');
    const antiga = addTag(api, 'Antiga');
    const helena = api.addPerson('Helena Prado', {
      emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
      circleIds: [familia.id],
      tagIds: [antiga.id],
      remindDaysBefore: 9,
    });
    renderForm(api, { personId: helena.id });

    const dialog = await screen.findByRole('dialog', { name: 'Editar pessoa' });
    const name = await within(dialog).findByLabelText('Nome');
    expect(within(dialog).getByLabelText('Avisar quantos dias antes')).toHaveValue(9);
    await user.clear(name);
    await user.type(name, 'Helena Prado Silva');
    await user.click(within(dialog).getByRole('button', { name: 'Remover e-mail 1' }));
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar e-mail' }));
    await user.type(within(dialog).getByLabelText('E-mail'), 'helena@trabalho.com');
    await user.click(within(dialog).getByLabelText('Trabalho'));
    await user.click(within(dialog).getByLabelText('Vizinha'));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar pessoa' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/people/${helena.id}`)).toHaveLength(1);
    });
    expect(api.callsTo('PATCH', `/people/${helena.id}`)[0]?.body).toMatchObject({
      baseRevision: 1,
      name: 'Helena Prado Silva',
      emails: [{ label: 'Pessoal', address: 'helena@trabalho.com' }],
      circleIds: [familia.id, trabalho.id],
      tagIds: [antiga.id, vizinha.id],
    });
  });

  it('mostra a barra de conflito quando a revisão venceu', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    renderForm(api, { personId: helena.id });

    const dialog = await screen.findByRole('dialog', { name: 'Editar pessoa' });
    const name = await within(dialog).findByLabelText('Nome');
    await user.clear(name);
    await user.type(name, 'Helena Prado Silva');
    const record = api.people.find((item) => item.id === helena.id);
    if (record === undefined) throw new Error('Pessoa ausente no fake.');
    record.revision = 2;
    await user.click(within(dialog).getByRole('button', { name: 'Salvar pessoa' }));

    expect(await within(dialog).findByText('A pessoa mudou em outra aba.')).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Recarregar' })).toBeVisible();
    expect(screen.getByRole('dialog', { name: 'Editar pessoa' })).toBeVisible();
  });
});
