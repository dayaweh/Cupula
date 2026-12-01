import { PEOPLE_IMPORT_MAX_BYTES } from '@cupula/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { PeoplePage } from './people-page.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

const VCARD = [
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:Nina Ribeiro',
  'EMAIL;TYPE=INTERNET:nina@exemplo.com',
  'TEL;TYPE=CELL:+55 11 91234-5678',
  'PHOTO;ENCODING=b;TYPE=PNG:iVBORw0KGgo=',
  'END:VCARD',
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:Helena Repetida',
  'TEL;TYPE=CELL:(11) 98765-4321',
  'END:VCARD',
  'BEGIN:VCARD',
  'VERSION:3.0',
  'EMAIL:anonimo@exemplo.com',
  'END:VCARD',
  '',
].join('\r\n');

function vcardFile(name = 'contatos.vcf'): File {
  return new File([VCARD], name, { type: 'text/vcard' });
}

function renderPeople(api = new FakeApi(), path = '/pessoas') {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[path]}>
        <PeoplePage />
      </MemoryRouter>
    </AppProviders>,
  );
}

async function openImport(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name: 'Importar e exportar contatos' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Importar contatos (.vcf)' }));
  return screen.findByRole('dialog', { name: 'Importar contatos' });
}

async function previewCards(
  user: ReturnType<typeof userEvent.setup>,
  api: FakeApi,
): Promise<HTMLElement> {
  const dialog = await openImport(user);
  await user.upload(within(dialog).getByLabelText('Arquivo .vcf'), vcardFile());
  await user.click(within(dialog).getByRole('button', { name: 'Ver prévia' }));
  await waitFor(() => {
    expect(api.callsTo('POST', '/people/imports/preview')).toHaveLength(1);
  });
  return dialog;
}

describe('importação e exportação de contatos', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('mostra a prévia, pula o duplicado, importa o resto e desfaz o lote', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado', {
      phones: [{ label: 'Celular', number: '(11) 98765-4321' }],
    });
    renderPeople(api);
    await screen.findByRole('link', { name: 'Helena Prado' });

    const dialog = await previewCards(user, api);
    const cards = within(dialog).getByRole('list', { name: 'Contatos do arquivo' });

    expect(within(dialog).getByText('contatos.vcf')).toBeVisible();
    expect(
      within(dialog).getByText('3 cartões · 1 duplicado · 1 com erro · 1 foto ignorada'),
    ).toBeVisible();
    expect(within(cards).getByText('Nina Ribeiro')).toBeVisible();
    expect(within(cards).getByText('nina@exemplo.com')).toBeVisible();
    expect(within(cards).getByText('+55 11 91234-5678')).toBeVisible();
    expect(within(cards).getByText('Foto ignorada: não é PNG, JPG ou WEBP')).toBeVisible();
    expect(within(cards).getByText('Duplicado: mesmo telefone de Helena Prado')).toBeVisible();
    expect(within(cards).getByText('Sem nome')).toBeVisible();
    expect(within(cards).getByText('Erro: cartão sem nome')).toBeVisible();
    expect(within(dialog).getByLabelText('Importar a linha 1')).toBeChecked();
    expect(within(dialog).getByLabelText('Criar mesmo assim a linha 2')).not.toBeChecked();
    expect(within(dialog).queryByLabelText('Importar a linha 3')).toBeNull();
    expect(within(dialog).getByText('1 de 3 marcados para importar')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Importar 1 contato' }));

    expect(await screen.findByText('Contatos importados')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Importar contatos' })).toBeNull();
    });
    const commit = api.callsTo('POST', '/people/imports')[0];
    expect(commit?.body).toMatchObject({
      rows: [
        { line: 1, include: true },
        { line: 2, include: false },
        { line: 3, include: false },
      ],
    });
    expect(await screen.findByRole('link', { name: 'Nina Ribeiro' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Helena Repetida' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(await screen.findByText('Lote desfeito')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Nina Ribeiro' })).toBeNull();
    });
  });

  it('importa o duplicado quando o dono marca "criar mesmo assim"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado', {
      phones: [{ label: 'Celular', number: '(11) 98765-4321' }],
    });
    renderPeople(api);
    await screen.findByRole('link', { name: 'Helena Prado' });

    const dialog = await previewCards(user, api);
    await user.click(within(dialog).getByLabelText('Criar mesmo assim a linha 2'));
    expect(within(dialog).getByText('2 de 3 marcados para importar')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Importar 2 contatos' }));

    expect(await screen.findByText('Contatos importados')).toBeVisible();
    expect(await screen.findByRole('link', { name: 'Helena Repetida' })).toBeVisible();
    expect(api.callsTo('POST', '/people/imports')[0]?.body).toMatchObject({
      rows: expect.arrayContaining([{ line: 2, include: true }]) as unknown,
    });
  });

  it('recusa arquivo acima de 10 MB antes de chamar a prévia', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado');
    renderPeople(api);
    await screen.findByRole('link', { name: 'Helena Prado' });

    const dialog = await openImport(user);
    const big = vcardFile('grande.vcf');
    Object.defineProperty(big, 'size', { value: PEOPLE_IMPORT_MAX_BYTES + 1 });
    await user.upload(within(dialog).getByLabelText('Arquivo .vcf'), big);
    await user.click(within(dialog).getByRole('button', { name: 'Ver prévia' }));

    expect(await within(dialog).findByText('O arquivo passa de 10 MB.')).toBeVisible();
    expect(api.callsTo('POST', '/people/imports/preview')).toHaveLength(0);
  });

  it('explica a prévia vencida sem fechar o diálogo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado', {
      phones: [{ label: 'Celular', number: '(11) 98765-4321' }],
    });
    api.force('POST /people/imports', 409, 'invalid_state', 'Prévia expirada.');
    renderPeople(api);
    await screen.findByRole('link', { name: 'Helena Prado' });

    const dialog = await previewCards(user, api);
    await user.click(within(dialog).getByRole('button', { name: 'Importar 1 contato' }));

    expect(
      await within(dialog).findByText('A prévia expirou. Envie o arquivo de novo.'),
    ).toBeVisible();
    expect(screen.getByRole('dialog', { name: 'Importar contatos' })).toBeVisible();
  });

  it('exporta todas as pessoas e o filtro atual em .vcf', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const familia = api.addCircle('Família', { palette: 'magenta' });
    api.addPerson('Helena Prado', { circleIds: [familia.id] });
    const clicked = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const createObjectUrl = vi.fn(() => 'blob:contatos');
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectUrl,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    renderPeople(api);
    await screen.findByRole('link', { name: 'Helena Prado' });

    await user.click(screen.getByRole('button', { name: 'Importar e exportar contatos' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Exportar todas as pessoas (.vcf)' }),
    );

    expect(await screen.findByText('Exportação pronta')).toBeVisible();
    const all = api.callsTo('GET', '/people/export.vcf')[0];
    expect(all?.query.get('photos')).toBe('1');
    expect(all?.query.get('circleId')).toBeNull();
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('exporta o filtro de círculo da lista', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const familia = api.addCircle('Família', { palette: 'magenta' });
    api.addPerson('Helena Prado', { circleIds: [familia.id] });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:contatos'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    renderPeople(api, `/pessoas?circulo=${familia.id}`);
    await screen.findByRole('link', { name: 'Helena Prado' });

    await user.click(screen.getByRole('button', { name: 'Importar e exportar contatos' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Exportar o filtro atual (.vcf)' }),
    );

    expect(await screen.findByText('Exportação pronta')).toBeVisible();
    expect(api.callsTo('GET', '/people/export.vcf')[0]?.query.get('circleId')).toBe(familia.id);
  });
});
