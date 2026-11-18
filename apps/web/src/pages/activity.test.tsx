import { render, screen, waitFor } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../app.tsx';
import { FakeApi } from '../test/fake-api.ts';
import { ActivityPage } from './activity.tsx';

/*
 * Tela de Atividades (REV-4-18).
 *
 * Todo tipo de entidade que o log grava aparece com rótulo traduzido; o identificador cru é só
 * o fallback para um tipo desconhecido. A fase 4 estreou hábito, meta, Roda, `goal_convert` (a
 * conversão da meta para manual) e `life_area_delete`, e a fase 2/3 já gravava evento, tarefa,
 * rotina e calendário.
 */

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
  // Fase 5: a escrita de finanças aparece legível, inclusive os tipos com sufixo (REV-5-15).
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
