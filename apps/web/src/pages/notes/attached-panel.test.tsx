import type { EditorDoc, PageAttached } from '@cupula/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { AttachedLists } from './attached-panel.tsx';

/*
 * Painel "Itens desta nota" da nota aberta (contrato da fase 2, seções 2.13, 7.2 e 9.5/E5,
 * testes de integração I5 e I6).
 *
 * O painel lê `GET /pages/:id/attached` (tarefas, eventos e lembretes presos à nota) e oferece
 * "virar tarefa" para cada item de checklist do documento, criando a tarefa com `page_id` por
 * `POST /tasks/from-checklist`. O item continua na nota.
 */

const LAZY_TIMEOUT = 10_000;
const BLOCK_ID = '00000000-0000-7000-8000-0000000000c1';

/** Documento com uma lista de tarefas de um item só: o caso do checklist da nota. */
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

// O editor mede o documento; jsdom não implementa medidas (mesmo preparo de e5.test.tsx).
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

/** Resultado de `GET /pages/:id/attached` para montar as listas sem passar pelo servidor. */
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
    // O arquivado aparece como a tarefa concluída: na lista, com a marca do estado.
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

    // A lista de itens presos é refeita: a tarefa criada aparece e o item deixa de oferecer o botão.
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
