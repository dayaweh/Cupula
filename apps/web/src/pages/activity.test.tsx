import { render, screen, waitFor } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../app.tsx';
import { FakeApi } from '../test/fake-api.ts';
import { ActivityPage } from './activity.tsx';

const TYPES: readonly (readonly [string, string])[] = [
  ['habit', 'Hábito'],
  ['habit_log', 'Registro de hábito'],
  ['habit_order', 'Ordem dos hábitos'],
  ['goal', 'Meta'],
  ['goal_checkin', 'Registro de meta'],
  ['goal_milestone', 'Marco da meta'],
  ['goal_order', 'Ordem das metas'],
  ['goal_convert', 'Conversão da meta'],
  ['life_wheel_month', 'Avaliação da Roda'],
  ['life_wheel_score', 'Nota da Roda'],
  ['life_area_delete', 'Área da vida'],
  ['event', 'Evento'],
  ['event_series', 'Série do evento'],
  ['task', 'Tarefa'],
  ['routine', 'Rotina'],
  ['calendar', 'Calendário'],
  ['finance_account', 'Conta'],
  ['finance_account_order', 'Ordem das contas'],
  ['finance_category', 'Categoria de finanças'],
  ['finance_category_delete', 'Exclusão de categoria'],
  ['finance_category_order', 'Ordem das categorias'],
  ['finance_transaction', 'Lançamento'],
  ['finance_transaction_edit', 'Lançamento'],
  ['finance_recurrence', 'Recorrência'],
  ['finance_budget', 'Orçamento'],
  ['finance_import_batch', 'Importação de extrato'],
  ['finance_import_batch_edit', 'Importação de extrato'],
];

function renderActivity(api: FakeApi) {
  const router = createMemoryRouter([{ path: '/', element: <ActivityPage /> }], {
    initialEntries: ['/'],
  });
  return render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

describe('Atividades: rótulos dos tipos de entidade', () => {
  it('traduz os tipos da fase 4 e os da fase 2/3, sem identificador cru', async () => {
    const api = new FakeApi().install();
    for (const [type, label] of TYPES) {
      api.log('create', type, `id-${type}`, `Resumo de ${label}`);
    }
    renderActivity(api);

    await waitFor(() => {
      expect(screen.getAllByText('Hábito').length).toBeGreaterThan(0);
    });
    for (const [type, label] of TYPES) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      expect(screen.queryByText(type)).not.toBeInTheDocument();
    }
  });
});

const PEOPLE_TYPES: readonly (readonly [string, string])[] = [
  ['person_delete', 'Exclusão de pessoa'],
  ['person_circles', 'Círculos da pessoa'],
  ['person_contact', 'Contato com a pessoa'],
  ['person_cadence', 'Cadência da pessoa'],
  ['person_interaction_delete', 'Exclusão de interação'],
  ['person_date_delete', 'Exclusão de data'],
  ['person_photo', 'Foto da pessoa'],
  ['circle_delete', 'Exclusão de círculo'],
  ['person_import', 'Importação de contatos'],
  ['person_import_undo', 'Importação de contatos'],
  ['person_import_batch', 'Lote de importação de contatos'],
];

const TRAVEL_TYPES: readonly (readonly [string, string])[] = [
  ['travel_trip_edit', 'Viagem'],
  ['travel_itinerary_item', 'Item de roteiro'],
  ['travel_reservation', 'Reserva'],
  ['travel_reservation_paid', 'Reserva paga'],
  ['travel_reservation_file', 'Anexo da reserva'],
  ['travel_budget_plan', 'Planejamento do orçamento'],
  ['travel_checklist_template', 'Modelo de checklist'],
];

describe('Atividades: rótulos dos tipos de Viagens (fase 8, 2.12)', () => {
  it('traduz os sete tipos que faltavam, sem identificador cru', async () => {
    const api = new FakeApi().install();
    for (const [type, label] of TRAVEL_TYPES) {
      api.log('create', type, `id-${type}`, `Resumo de ${label}`);
    }
    renderActivity(api);

    await waitFor(() => {
      expect(screen.getAllByText('Viagem').length).toBeGreaterThan(0);
    });
    for (const [type, label] of TRAVEL_TYPES) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      expect(screen.queryByText(type)).not.toBeInTheDocument();
    }
  });
});

describe('Atividades: rótulos dos tipos de Pessoas (fase 7, 2.12)', () => {
  it('traduz os onze tipos novos, sem identificador cru', async () => {
    const api = new FakeApi().install();
    for (const [type, label] of PEOPLE_TYPES) {
      api.log('create', type, `id-${type}`, `Resumo de ${label}`);
    }
    renderActivity(api);

    await waitFor(() => {
      expect(screen.getAllByText('Exclusão de pessoa').length).toBeGreaterThan(0);
    });
    for (const [type, label] of PEOPLE_TYPES) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      expect(screen.queryByText(type)).not.toBeInTheDocument();
    }
  });
});

const DREAM_TYPES: readonly (readonly [string, string])[] = [
  ['dream', 'Sonho'],
  ['dream_edit', 'Sonho alterado'],
  ['dream_delete', 'Sonho excluído'],
  ['dream_realize', 'Sonho realizado'],
  ['dream_unrealize', 'Sonho levado de volta'],
  ['dream_transform', 'Sonho transformado'],
  ['dream_link', 'Ligação do sonho'],
  ['dream_copy', 'Sonho copiado'],
  ['dream_board', 'Quadro dos Sonhos'],
  ['dream_board_edit', 'Quadro renomeado'],
  ['dream_board_delete', 'Quadro excluído'],
  ['dream_board_main', 'Quadro principal'],
  ['dream_board_item', 'Item do quadro'],
  ['dream_board_item_delete', 'Item do quadro excluído'],
  ['dream_board_layout', 'Layout do quadro'],
  ['dream_board_mosaic', 'Ordem do mosaico'],
];

describe('Atividades: rótulos dos tipos do Quadro dos Sonhos (fase 9, 2.16)', () => {
  it('traduz os dezesseis tipos dream*, sem identificador cru', async () => {
    const api = new FakeApi().install();
    for (const [type, label] of DREAM_TYPES) {
      api.log('create', type, `id-${type}`, `Resumo de ${label}`);
    }
    renderActivity(api);

    await waitFor(() => {
      expect(screen.getAllByText('Sonho').length).toBeGreaterThan(0);
    });
    for (const [type, label] of DREAM_TYPES) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      expect(screen.queryByText(type)).not.toBeInTheDocument();
    }
  });
});

const TARGET_DELETE_TYPES: readonly (readonly [string, string])[] = [
  ['goal_delete', 'Exclusão de meta'],
  ['travel_place_delete', 'Lugar excluído'],
];

describe('Atividades: exclusões de meta e de lugar com ligação (revisão da fase 9)', () => {
  it('traduz os dois tipos novos, sem identificador cru', async () => {
    const api = new FakeApi().install();
    for (const [type, label] of TARGET_DELETE_TYPES) {
      api.log('create', type, `id-${type}`, `Resumo de ${label}`);
    }
    renderActivity(api);

    await waitFor(() => {
      expect(screen.getAllByText('Exclusão de meta').length).toBeGreaterThan(0);
    });
    for (const [type, label] of TARGET_DELETE_TYPES) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      expect(screen.queryByText(type)).not.toBeInTheDocument();
    }
  });
});

const TODAY_TYPES: readonly (readonly [string, string])[] = [
  ['journal_open', 'Diário aberto'],
  ['journal_star', 'Estrela do dia'],
  ['review_complete', 'Revisão concluída'],
  ['review_skip', 'Revisão pulada'],
  ['task_focus', 'Foco da semana'],
  ['task_unfocus', 'Foco solto'],
];

describe('Atividades: rótulos do diário, da revisão e do foco (fase 10, 2.16)', () => {
  it('traduz os seis tipos novos, sem identificador cru', async () => {
    const api = new FakeApi().install();
    for (const [type, label] of TODAY_TYPES) {
      api.log('create', type, `id-${type}`, `Resumo de ${label}`);
    }
    renderActivity(api);

    await waitFor(() => {
      expect(screen.getAllByText('Diário aberto').length).toBeGreaterThan(0);
    });
    for (const [type, label] of TODAY_TYPES) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      expect(screen.queryByText(type)).not.toBeInTheDocument();
    }
  });
});

describe('Atividades: ator da IA conectada (fase 11, 2.10)', () => {
  it('mostra "MCP · nome do cliente" quando o cliente existe', async () => {
    const api = new FakeApi().install();
    const cliente = api.addAiClient('Claude Desktop', 'write');
    const entrada = api.log('create', 'task', 'tarefa-1', 'Tarefa criada pela IA');
    entrada.actorType = 'mcp';
    entrada.actorId = cliente.id;
    renderActivity(api);

    await waitFor(() => {
      expect(screen.getByText('MCP · Claude Desktop')).toBeInTheDocument();
    });
    expect(screen.queryByText('Integração')).not.toBeInTheDocument();
  });

  it('mostra "MCP · cliente removido" quando o cliente não existe mais', async () => {
    const api = new FakeApi().install();
    const entrada = api.log('update', 'task', 'tarefa-2', 'Tarefa alterada pela IA');
    entrada.actorType = 'mcp';
    entrada.actorId = 'cliente-apagado';
    renderActivity(api);

    await waitFor(() => {
      expect(screen.getByText('MCP · cliente removido')).toBeInTheDocument();
    });
    expect(screen.queryByText('Integração')).not.toBeInTheDocument();
  });
});
