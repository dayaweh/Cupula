import type { EditorDoc, PageAttached } from '@cupula/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { AttachedLists } from './attached-panel.tsx';

const LAZY_TIMEOUT = 10_000;
const BLOCK_ID = '00000000-0000-7000-8000-0000000000c1';

function docWithChecklist(api: FakeApi, itemBlockId: string, text: string): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      { type: 'paragraph', attrs: { blockId: api.id() } },
      {
        type: 'taskList',
        attrs: { blockId: api.id() },
        content: [
          {
            type: 'taskItem',
            attrs: { checked: false },
            content: [
              {
                type: 'paragraph',
                attrs: { blockId: itemBlockId },
                content: [{ type: 'text', text }],
              },
            ],
          },
        ],
      },
    ],
  };
}

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

async function openAttachedPanel(api: FakeApi, pageId: string): Promise<HTMLElement> {
  const user = userEvent.setup();
  renderApp(`/anotacoes/${pageId}`, { api });
  await screen.findByRole('textbox', { name: 'Título da nota' }, { timeout: LAZY_TIMEOUT });
  await user.click(screen.getByRole('tab', { name: 'Itens da nota' }));
  return screen.findByRole('region', { name: 'Itens desta nota' });
}

function attachedFixture(pageId: string): PageAttached {
  return {
    tasks: [],
    events: [],
    reminders: [],
    habits: [
      {
        id: '00000000-0000-7000-8000-0000000000b1',
        title: 'Beber água',
        pageId,
        archived: false,
      },
      {
        id: '00000000-0000-7000-8000-0000000000b2',
        title: 'Alongar',
        pageId,
        archived: true,
      },
    ],
    goals: [
      {
        id: '00000000-0000-7000-8000-0000000000b3',
        title: 'Ler 600 páginas',
        pageId,
        archived: false,
      },
    ],
    financeAccounts: [
      {
        id: '00000000-0000-7000-8000-0000000000c1',
        title: 'Nubank',
        pageId,
        archived: false,
      },
    ],
    financeTransactions: [
      {
        id: '00000000-0000-7000-8000-0000000000c2',
        title: 'Mercado do mês',
        pageId,
        archived: false,
      },
    ],
    financeRecurrences: [
      {
        id: '00000000-0000-7000-8000-0000000000c3',
        title: 'Aluguel',
        pageId,
        archived: false,
      },
    ],
    project: null,
    travelTrip: {
      id: '00000000-0000-7000-8000-0000000000d1',
      name: 'Lisboa e Porto 2027',
    },
  };
}

function renderAttachedLists(attached: PageAttached): HTMLElement {
  render(
    <AppProviders>
      <MemoryRouter initialEntries={['/']}>
        <section aria-label="Itens desta nota">
          <AttachedLists attached={attached} />
        </section>
      </MemoryRouter>
    </AppProviders>,
  );
  return screen.getByRole('region', { name: 'Itens desta nota' });
}

describe('painel de itens da nota', () => {
  it('mostra hábito e meta presos à nota, com link para o detalhe (I5)', () => {
    const pageId = '00000000-0000-7000-8000-0000000000f1';
    const panel = renderAttachedLists(attachedFixture(pageId));

    expect(within(panel).getByRole('heading', { name: 'Hábitos' })).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Abrir o hábito Beber água' })).toHaveAttribute(
      'href',
      `/metas/habitos/00000000-0000-7000-8000-0000000000b1`,
    );
    const archived = within(panel).getByRole('link', { name: 'Abrir o hábito Alongar' });
    expect(within(archived).getByText('Arquivado')).toBeInTheDocument();

    expect(within(panel).getByRole('heading', { name: 'Metas' })).toBeInTheDocument();
    expect(
      within(panel).getByRole('link', { name: 'Abrir a meta Ler 600 páginas' }),
    ).toHaveAttribute('href', `/metas/metas/00000000-0000-7000-8000-0000000000b3`);
  });

  it('lista conta, lançamento e recorrência presos à nota (I4)', () => {
    const pageId = '00000000-0000-7000-8000-0000000000f2';
    const panel = renderAttachedLists(attachedFixture(pageId));

    expect(within(panel).getByRole('heading', { name: 'Contas' })).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Abrir a conta Nubank' })).toHaveAttribute(
      'href',
      '/financas/contas/00000000-0000-7000-8000-0000000000c1',
    );
    expect(
      within(panel).getByRole('link', { name: 'Abrir o lançamento Mercado do mês' }),
    ).toHaveAttribute(
      'href',
      '/financas/lancamentos?lancamento=00000000-0000-7000-8000-0000000000c2',
    );
    expect(within(panel).getByRole('link', { name: 'Ver a recorrência Aluguel' })).toHaveAttribute(
      'href',
      '/financas/recorrencias',
    );
  });

  it('mostra a viagem ligada ao diário, com link para a viagem (fase 8)', () => {
    const pageId = '00000000-0000-7000-8000-0000000000f3';
    const panel = renderAttachedLists(attachedFixture(pageId));

    expect(within(panel).getByRole('heading', { name: 'Viagens' })).toBeInTheDocument();
    expect(
      within(panel).getByRole('link', { name: 'Abrir a viagem Lisboa e Porto 2027' }),
    ).toHaveAttribute('href', '/viagens/00000000-0000-7000-8000-0000000000d1');
  });

  it('lista os sonhos mencionados e o sonho da nota ligada (2.16)', () => {
    const pageId = '00000000-0000-7000-8000-0000000000f4';
    const attached = attachedFixture(pageId);
    const panel = renderAttachedLists({
      ...attached,
      dreams: [
        { id: '00000000-0000-7000-8000-0000000000e1', title: 'Casa de pedra' },
        { id: '00000000-0000-7000-8000-0000000000e2', title: 'Morar perto de um farol' },
      ],
    });

    expect(within(panel).getByRole('heading', { name: 'Sonhos' })).toBeInTheDocument();
    expect(
      within(panel).getByRole('link', { name: 'Abrir o sonho Casa de pedra' }),
    ).toHaveAttribute('href', '/sonhos/sonho/00000000-0000-7000-8000-0000000000e1');
    expect(
      within(panel).getByRole('link', { name: 'Abrir o sonho Morar perto de um farol' }),
    ).toHaveAttribute('href', '/sonhos/sonho/00000000-0000-7000-8000-0000000000e2');
  });

  it('sem sonhos, o grupo Sonhos não aparece', () => {
    const pageId = '00000000-0000-7000-8000-0000000000f5';
    const panel = renderAttachedLists({ ...attachedFixture(pageId), dreams: [] });

    expect(within(panel).queryByRole('heading', { name: 'Sonhos' })).toBeNull();
  });

  it('lista tarefas, eventos e lembretes presos à nota (I5)', async () => {
    const api = new FakeApi();
    const page = api.addPage('Reforma da cozinha');
    const task = api.addTask('Comprar cimento', { pageId: page.id });
    const calendar = api.addCalendar('Pessoal');
    const event = api.addEvent({
      title: 'Reunião com o pedreiro',
      calendarId: calendar.id,
      pageId: page.id,
    });
    api.addReminder('Ligar para o mestre', api.now + 3_600_000, 'pending', {
      entityType: 'page',
      entityId: page.id,
      blockId: BLOCK_ID,
    });

    const panel = await openAttachedPanel(api, page.id);

    expect(
      await within(panel).findByRole('link', { name: 'Abrir a tarefa Comprar cimento' }),
    ).toHaveAttribute('href', `/calendario/tarefas?tarefa=${task.id}`);
    expect(
      within(panel).getByRole('link', { name: 'Abrir o evento Reunião com o pedreiro' }),
    ).toHaveAttribute('href', `/calendario?evento=${event.id}`);
    expect(within(panel).getByText('Ligar para o mestre')).toBeInTheDocument();
  });

  it('item de checklist vira tarefa ligada à nota (I6)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Lista da semana', {
      doc: docWithChecklist(api, BLOCK_ID, 'Comprar café'),
    });
    const panel = await openAttachedPanel(api, page.id);

    const button = await within(panel).findByRole('button', { name: 'Virar tarefa: Comprar café' });
    await user.click(button);

    await waitFor(() => {
      expect(api.callsTo('POST', '/tasks/from-checklist')).toHaveLength(1);
    });
    expect(JSON.parse(api.callsTo('POST', '/tasks/from-checklist')[0]?.rawBody ?? '{}')).toEqual({
      pageId: page.id,
      blockId: BLOCK_ID,
      text: 'Comprar café',
    });

    expect(
      await within(panel).findByRole('link', { name: 'Abrir a tarefa Comprar café' }),
    ).toBeInTheDocument();
    expect(await within(panel).findByText('Já é tarefa')).toBeInTheDocument();
  });

  it('erro dos itens presos não esconde os itens de checklist (7.5)', async () => {
    const api = new FakeApi();
    const page = api.addPage('Lista da semana', {
      doc: docWithChecklist(api, BLOCK_ID, 'Comprar café'),
    });
    api.force(`GET /pages/${page.id}/attached`, 500, 'internal_error');
    const panel = await openAttachedPanel(api, page.id);

    expect(
      await within(panel).findByRole('heading', {
        name: 'Não deu para carregar os itens da nota',
      }),
    ).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
    expect(
      within(panel).getByRole('button', { name: 'Virar tarefa: Comprar café' }),
    ).toBeInTheDocument();
  });

  it('nota sem itens nem checklist explica o vazio (7.5)', async () => {
    const api = new FakeApi();
    const page = api.addPage('Nota limpa');
    const panel = await openAttachedPanel(api, page.id);

    expect(
      await within(panel).findByRole('heading', { name: 'Nada preso a esta nota' }),
    ).toBeInTheDocument();
    expect(within(panel).getByText('Nenhum item de checklist nesta nota.')).toBeInTheDocument();
  });
});
