import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { JournalDayPage } from './journal-day-page.tsx';

const FAKE_NOW = Date.UTC(2026, 10, 30, 15, 0);
const LAZY_TIMEOUT = 10_000;

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(FAKE_NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderDay(api: FakeApi, day = '2026-11-30') {
  api.now = FAKE_NOW;
  api.install();
  const router = createMemoryRouter([{ path: '/diario/:day', element: <JournalDayPage /> }], {
    initialEntries: [`/diario/${day}`],
  });
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { api, router, ...view };
}

describe('dia do diário', () => {
  it('abre o dia ao entrar e mostra a nota no editor existente', async () => {
    const api = new FakeApi();
    renderDay(api);

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Diário: 30 de novembro de 2026' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeInTheDocument();
    expect(api.callsTo('POST', '/journal/2026-11-30/open')).toHaveLength(1);
    expect(
      api.pages.filter((page) => page.title === 'Diário: 30 de novembro de 2026'),
    ).toHaveLength(1);
    expect(
      await screen.findByRole(
        'textbox',
        {
          name: 'Diário: 30 de novembro de 2026',
        },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toHaveAttribute('contenteditable', 'true');
  });

  it('marca o humor pelo grupo de rádio e grava na hora', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderDay(api);

    const group = await screen.findByRole(
      'radiogroup',
      { name: 'Humor do dia' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(within(group).getAllByRole('radio')).toHaveLength(5);

    await user.click(within(group).getByRole('radio', { name: 'bom' }));

    await waitFor(() => {
      expect(api.callsTo('PUT', '/journal/2026-11-30')[0]?.body).toEqual({ mood: 4 });
    });
    expect(within(group).getByRole('radio', { name: 'bom' })).toBeChecked();
  });

  it('muda o humor com as setas e marca com Espaço', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderDay(api);

    const group = await screen.findByRole(
      'radiogroup',
      { name: 'Humor do dia' },
      { timeout: LAZY_TIMEOUT },
    );
    within(group).getByRole('radio', { name: 'bom' }).focus();
    await user.keyboard('{ArrowRight}');
    await waitFor(() => {
      expect(api.callsTo('PUT', '/journal/2026-11-30').at(-1)?.body).toEqual({ mood: 5 });
    });
    expect(within(group).getByRole('radio', { name: 'ótimo' })).toHaveFocus();

    within(group).getByRole('radio', { name: 'ruim' }).focus();
    await user.keyboard(' ');
    await waitFor(() => {
      expect(api.callsTo('PUT', '/journal/2026-11-30').at(-1)?.body).toEqual({ mood: 2 });
    });
    expect(within(group).getByRole('radio', { name: 'ruim' })).toBeChecked();
  });

  it('marca e desmarca a estrela do dia', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderDay(api);

    const star = await screen.findByRole(
      'button',
      { name: 'Com estrela' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(star).toHaveAttribute('aria-pressed', 'false');

    await user.click(star);

    await waitFor(() => {
      expect(api.callsTo('PUT', '/journal/2026-11-30')[0]?.body).toEqual({ starred: true });
    });
    const pressed = await screen.findByRole('button', { name: 'Tirar a estrela' });
    expect(pressed).toHaveAttribute('aria-pressed', 'true');

    await user.click(pressed);
    await waitFor(() => {
      expect(api.callsTo('PUT', '/journal/2026-11-30').at(-1)?.body).toEqual({ starred: false });
    });
  });

  it('guarda a frase de destaque com até 280 caracteres ao sair do campo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderDay(api);

    const field = await screen.findByRole(
      'textbox',
      { name: 'Frase de destaque' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(field).toHaveAttribute('maxLength', '280');
    expect(screen.getByText('0 de 280')).toBeInTheDocument();

    await user.type(field, 'Segunda de recomeço.');
    expect(screen.getByText('20 de 280')).toBeInTheDocument();
    await user.tab();

    await waitFor(() => {
      expect(api.callsTo('PUT', '/journal/2026-11-30')[0]?.body).toEqual({
        highlight: 'Segunda de recomeço.',
      });
    });
  });

  it('insere o resumo no editor e o desfaz com Ctrl+Z', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderDay(api);

    const editor = await screen.findByRole(
      'textbox',
      { name: 'Diário: 30 de novembro de 2026' },
      { timeout: LAZY_TIMEOUT },
    );
    const panel = screen.getByRole('complementary', { name: 'O dia' });
    await within(panel).findByText('Nada na agenda');
    const insert = within(panel).getByRole('button', { name: 'Inserir resumo' });
    await waitFor(() => {
      expect(insert).toBeEnabled();
    });
    await user.click(insert);

    expect(
      await screen.findByText('Resumo do dia', {}, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();

    editor.focus();
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() => {
      expect(screen.queryByText('Resumo do dia')).toBeNull();
    });
  });

  it('não abre um dia futuro e explica o motivo', async () => {
    const api = new FakeApi();
    renderDay(api, '2026-12-01');

    expect(
      await screen.findByRole('heading', { name: 'Este dia ainda não chegou' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('O diário só abre a partir do dia em que ele acontece.'),
    ).toBeInTheDocument();
    expect(api.callsTo('POST', '/journal/2026-12-01/open')).toHaveLength(0);
    expect(screen.getByRole('link', { name: 'Voltar para o diário' })).toHaveAttribute(
      'href',
      '/diario',
    );
  });

  it('em 360 px deixa o painel abaixo da nota e recolhido', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      media: query,
      matches: query.includes('max-width: 1023px'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const user = userEvent.setup();
    const api = new FakeApi();
    renderDay(api);

    const title = await screen.findByRole(
      'textbox',
      { name: 'Diário: 30 de novembro de 2026' },
      { timeout: LAZY_TIMEOUT },
    );
    const panel = screen.getByRole('complementary', { name: 'O dia' });
    expect(title.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const toggle = within(panel).getByRole('button', { name: /O dia/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(panel).queryByText('Nada na agenda')).toBeNull();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(await within(panel).findByText('Nada na agenda')).toBeInTheDocument();
  });
});
