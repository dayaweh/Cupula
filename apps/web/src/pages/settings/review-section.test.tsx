import { DEFAULT_REVIEW_QUESTIONS } from '@cupula/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

describe('Ajustes: revisão semanal (2.6 e 2.12)', () => {
  it('vem ligada, no domingo às 18h', async () => {
    const api = new FakeApi();
    renderApp('/configuracoes/revisao', { api });

    const card = await screen.findByRole('group', { name: 'Revisão semanal' });
    expect(within(card).getByRole('switch', { name: 'Lembrete da revisão' })).toBeChecked();
    expect(within(card).getByLabelText('Dia da semana')).toHaveValue('0');
    expect(within(card).getByLabelText('Horário da revisão')).toHaveValue('18:00');
  });

  it('muda o dia e o horário do lembrete', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/configuracoes/revisao', { api });

    const card = await screen.findByRole('group', { name: 'Revisão semanal' });
    await user.selectOptions(within(card).getByLabelText('Dia da semana'), '1');
    await waitFor(() => {
      expect(api.settings.review.reminder.weekday).toBe(1);
    });

    const time = within(card).getByLabelText('Horário da revisão');
    fireEvent.change(time, { target: { value: '19:15' } });
    await waitFor(() => {
      expect(api.settings.review.reminder.time).toBe('19:15');
    });
  });

  it('renomeia "Destaque da semana" sem apagar a pergunta fixa', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/configuracoes/revisao', { api });

    const card = await screen.findByRole('group', { name: 'Revisão semanal' });
    expect(
      within(card).queryByRole('button', { name: 'Remover a pergunta Destaque da semana' }),
    ).toBeNull();
    const highlight = within(card).getByLabelText('Pergunta 4');
    await user.clear(highlight);
    await user.type(highlight, 'O melhor da semana');
    await user.tab();

    await waitFor(() => {
      expect(api.settings.review.questions[3]?.text).toBe('O melhor da semana');
    });
    expect(api.settings.review.questions).toHaveLength(4);
    expect(within(card).queryByRole('button', { name: /Remover a pergunta.*Destaque/ })).toBeNull();
    expect(
      within(card).getByText(
        'A pergunta "Destaque da semana" alimenta o Meu ano e não pode ser apagada.',
      ),
    ).toBeInTheDocument();
  });

  it('adiciona uma pergunta nova', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/configuracoes/revisao', { api });

    const card = await screen.findByRole('group', { name: 'Revisão semanal' });
    await user.click(within(card).getByRole('button', { name: 'Adicionar pergunta' }));

    await waitFor(() => {
      expect(api.settings.review.questions).toHaveLength(5);
    });
    expect(api.settings.review.questions[4]?.text).toBe('Nova pergunta');
    expect(within(card).getByLabelText('Pergunta 5')).toHaveValue('Nova pergunta');
  });

  it('remove uma pergunta que não é a fixa', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/configuracoes/revisao', { api });

    const card = await screen.findByRole('group', { name: 'Revisão semanal' });
    await user.click(
      within(card).getByRole('button', { name: 'Remover a pergunta O que travou?' }),
    );
    await user.click(
      within(card).getByRole('button', { name: 'Remover a pergunta O que foi bom?' }),
    );

    await waitFor(() => {
      expect(api.settings.review.questions).toHaveLength(2);
    });
    expect(api.settings.review.questions.map((item) => item.id)).toEqual(['learning', 'highlight']);
  });

  it('não deixa passar de oito perguntas', async () => {
    const api = new FakeApi();
    api.settings.review.questions = Array.from({ length: 8 }, (_, index) => ({
      id: index === 7 ? 'highlight' : `q${String(index + 1)}`,
      text: index === 7 ? 'Destaque da semana' : `Pergunta ${String(index + 1)}`,
    }));
    renderApp('/configuracoes/revisao', { api });

    const card = await screen.findByRole('group', { name: 'Revisão semanal' });
    expect(within(card).getByRole('button', { name: 'Adicionar pergunta' })).toBeDisabled();
    expect(within(card).getByText('Você já tem 8 perguntas, o máximo.')).toBeInTheDocument();
  });

  it('mantém as perguntas padrão quando nada mudou', async () => {
    const api = new FakeApi();
    renderApp('/configuracoes/revisao', { api });

    const card = await screen.findByRole('group', { name: 'Revisão semanal' });
    for (const [index, question] of DEFAULT_REVIEW_QUESTIONS.entries()) {
      expect(within(card).getByLabelText(`Pergunta ${String(index + 1)}`)).toHaveValue(
        question.text,
      );
    }
  });
});
