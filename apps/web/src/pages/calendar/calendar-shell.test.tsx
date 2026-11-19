import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import {
  addDays,
  addMonths,
  dayStartInZone,
  isDayKey,
  periodLabel,
  periodWindow,
  shiftPeriod,
  shouldSyncOnFocus,
  startOfWeek,
  todayInZone,
} from './calendar-shell.tsx';

/*
 * Casca e barra do calendário (contrato da fase 2, seções 7.1, 7.2, 7.4–7.7 e 9.5/E2; fase 3,
 * seções 7.4 e 7.5).
 *
 * O que este teste protege é o que a casca é dona: período e visão no endereço (`?view=`,
 * `?data=`), abas Calendário/Tarefas/Rotinas, calendários e fontes com visibilidade,
 * atalhos de teclado, a atmosfera azul da área, os estados da 7.5 e a gaveta do celular.
 * As visões (D2) entram pelos encaixes e são exercitadas nos testes delas.
 *
 * Fase 3: o status do Google e o "sincronizar agora" na barra lateral, a sincronização ao
 * voltar o foco com o intervalo mínimo de 30 s (2.5) e a marca de espelhado no diálogo (7.4).
 */

const LAZY_TIMEOUT = 10_000;
const SP = 'America/Sao_Paulo';
/** O fake nasce em 2026-11-13 15:00 UTC: 12:00 em São Paulo. */
const TODAY = '2026-11-13';
/** "Hoje" é o dia em que o teste roda, no fuso do produto; não o do fake. */
const REAL_TODAY = todayInZone(SP);

function toMillis(day: string, hour: number): number {
  return Date.UTC(2026, 10, Number(day.slice(8, 10)), hour + 3);
}

describe('datas e janelas do período', () => {
  it('só aceita dia de calendário que existe', () => {
    expect(isDayKey('2026-11-15')).toBe(true);
    expect(isDayKey('2026-02-30')).toBe(false);
    expect(isDayKey('2026-13-01')).toBe(false);
    expect(isDayKey('15/11/2026')).toBe(false);
    expect(isDayKey(null)).toBe(false);
  });

  it('soma dias e meses sem passar pelo fuso, preservando o dia quando existe', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2026-11-15', 12)).toBe('2027-11-15');
  });

  it('começa a semana no dia configurado (domingo por padrão)', () => {
    expect(startOfWeek('2026-11-15', 0)).toBe('2026-11-15');
    expect(startOfWeek('2026-11-15', 1)).toBe('2026-11-09');
    expect(startOfWeek('2026-11-11', 0)).toBe('2026-11-08');
  });

  it('converte dia local em instante UTC no fuso do usuário, com horário de verão', () => {
    expect(dayStartInZone('2026-11-15', SP)).toBe(Date.UTC(2026, 10, 15, 3));
    // 8 de março de 2026: Nova York sai do horário de verão às 2h; a meia-noite ainda é EST.
    expect(dayStartInZone('2026-03-08', 'America/New_York')).toBe(Date.UTC(2026, 2, 8, 5));
    expect(dayStartInZone('2026-07-01', 'America/New_York')).toBe(Date.UTC(2026, 6, 1, 4));
  });

  it('a janela do mês cobre as seis semanas da grade e respeita o teto de 62 dias', () => {
    const month = periodWindow('month', '2026-11-15', SP, 0);
    expect(month.from).toBe(dayStartInZone('2026-11-01', SP));
    expect(month.to).toBe(dayStartInZone('2026-12-13', SP));
    expect(month.to - month.from).toBe(42 * 86_400_000);
    expect(month.to - month.from).toBeLessThanOrEqual(62 * 86_400_000);

    const week = periodWindow('week', '2026-11-15', SP, 0);
    expect(week.from).toBe(dayStartInZone('2026-11-15', SP));
    expect(week.to).toBe(dayStartInZone('2026-11-22', SP));

    const day = periodWindow('day', '2026-11-15', SP, 0);
    expect(day.to - day.from).toBe(86_400_000);
  });

  it('anda o período na unidade da visão', () => {
    expect(shiftPeriod('day', '2026-11-15', 1)).toBe('2026-11-16');
    expect(shiftPeriod('day', '2026-11-15', -1)).toBe('2026-11-14');
    expect(shiftPeriod('week', '2026-11-15', 1)).toBe('2026-11-22');
    expect(shiftPeriod('month', '2026-01-31', 1)).toBe('2026-02-28');
    expect(shiftPeriod('agenda', '2026-11-13', 1)).toBe('2026-12-14');
  });

  it('escreve o período por extenso no fuso do usuário', () => {
    expect(periodLabel('month', '2026-11-15', SP)).toContain('novembro');
    expect(periodLabel('month', '2026-11-15', SP)).toContain('2026');
    expect(periodLabel('day', '2026-11-15', SP)).toContain('domingo');
    expect(periodLabel('week', '2026-11-15', SP)).toContain('21/11/2026');
    expect(periodLabel('agenda', '2026-11-13', SP)).toContain('13/11/2026');
  });
});

interface Scenario {
  readonly api: FakeApi;
  readonly calendarId: string;
}

/** Um calendário, um evento, uma tarefa e uma rotina nos dias do fake. */
function scenario(): Scenario {
  const api = new FakeApi();
  const calendar = api.addCalendar('Pessoal');
  api.addEvent({
    title: 'Dentista',
    calendarId: calendar.id,
    startAt: toMillis('2026-11-13', 9),
    endAt: toMillis('2026-11-13', 10),
  });
  api.addTask('Pagar conta', { dueDate: '2026-11-14' });
  api.addRoutine('Rotina da manhã', {
    startTime: '07:00',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    steps: ['Alongar', 'Água', 'Café'],
  });
  return { api, calendarId: calendar.id };
}

async function openArea(path: string, api: FakeApi) {
  const view = renderApp(path, { api });
  await screen.findByRole('heading', { name: 'Calendário' }, { timeout: LAZY_TIMEOUT });
  return view;
}

/** Abre a visão Agenda, onde os itens de dia inteiro (prazo e marco) são botões próprios. */
function openProjectCalendar(api: FakeApi) {
  return openArea(`/calendario?view=agenda&data=${TODAY}`, api);
}

describe('casca do calendário', () => {
  it('abre no mês com cabeçalho, abas, calendários e fontes', async () => {
    const { api } = scenario();
    await openArea(`/calendario?data=${TODAY}`, api);

    const tabs = screen.getByRole('navigation', { name: 'Seções do calendário' });
    expect(within(tabs).getByRole('link', { name: 'Calendário' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(tabs).getByRole('link', { name: 'Tarefas' })).toBeInTheDocument();
    expect(within(tabs).getByRole('link', { name: 'Rotinas' })).toBeInTheDocument();

    // A visão de mês da D2 entra pelo encaixe, com a grade e o evento do feed.
    const month = await screen.findByRole('region', { name: 'Mês' }, { timeout: LAZY_TIMEOUT });
    expect(within(month).getAllByText(/Dentista/).length).toBeGreaterThan(0);

    expect(await screen.findByRole('checkbox', { name: 'Pessoal' })).toBeVisible();
    expect(screen.getByRole('checkbox', { name: 'Tarefas' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Novo evento' })).toBeInTheDocument();
  });

  it('troca a visão por ?view= e pelos botões, sem perder a data', async () => {
    const user = userEvent.setup();
    const { api } = scenario();
    const { router } = await openArea(`/calendario?view=agenda&data=${TODAY}`, api);

    const agenda = await screen.findByRole(
      'region',
      { name: 'Agenda por dia' },
      {
        timeout: LAZY_TIMEOUT,
      },
    );
    expect(within(agenda).getAllByText(/Dentista/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('tab', { name: 'Semana' }));
    await waitFor(() => {
      expect(router.state.location.search).toContain('view=week');
    });
    // A D3 publicou a visão de semana: o encaixe da casca agora é a grade de horários.
    expect(
      await screen.findByRole('region', { name: 'Semana' }, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
    expect(router.state.location.search).toContain(`data=${TODAY}`);

    await user.click(screen.getByRole('tab', { name: 'Mês' }));
    await waitFor(() => {
      expect(router.state.location.search).toContain('view=month');
    });
    expect(
      await screen.findByRole('region', { name: 'Mês' }, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
  });

  it('navega o período (anterior, hoje, próximo) pelo ?data=', async () => {
    const user = userEvent.setup();
    const { api } = scenario();
    const { router } = await openArea('/calendario?view=day&data=2026-11-20', api);

    await user.click(screen.getByRole('button', { name: 'Hoje' }));
    await waitFor(() => {
      expect(router.state.location.search).toContain(`data=${REAL_TODAY}`);
    });

    await user.click(screen.getByRole('button', { name: 'Próximo período' }));
    await waitFor(() => {
      expect(router.state.location.search).toContain(`data=${addDays(REAL_TODAY, 1)}`);
    });

    await user.click(screen.getByRole('button', { name: 'Período anterior' }));
    await waitFor(() => {
      expect(router.state.location.search).toContain(`data=${REAL_TODAY}`);
    });
  });

  it('a agenda mostra evento, tarefa e rotina do período', async () => {
    const { api } = scenario();
    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    const agenda = await screen.findByRole(
      'region',
      { name: 'Agenda por dia' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(await within(agenda).findByRole('button', { name: /Dentista/ })).toBeInTheDocument();
    expect(within(agenda).getByRole('button', { name: /Pagar conta/ })).toBeInTheDocument();
    expect(
      within(agenda).getAllByRole('button', { name: /Rotina da manhã/ }).length,
    ).toBeGreaterThan(0);
  });

  it('esconde calendário e fonte pela barra lateral', async () => {
    const user = userEvent.setup();
    const { api, calendarId } = scenario();
    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    expect(await screen.findByRole('button', { name: /Dentista/ })).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Pessoal' }));
    await waitFor(() => {
      expect(api.callsTo('PATCH', `/calendars/${calendarId}`)[0]?.body).toEqual({
        isVisible: false,
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Dentista/ })).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('checkbox', { name: 'Tarefas' }));
    await waitFor(() => {
      expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
        calendar: { hiddenSources: ['tasks'] },
      });
    });
  });

  it('cofre novo ganha "Pessoal" na primeira leitura e cria o segundo pelo botão (REV-2-02)', async () => {
    const user = userEvent.setup();
    // Cofre recém-criado: `GET /calendars` vazio. O servidor cria "Pessoal" na primeira
    // leitura (`ensureDefault`), e o duplo reproduz isso — é o que faz o primeiro uso criar
    // evento sem tela extra.
    const api = new FakeApi();
    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    expect(await screen.findByRole('checkbox', { name: 'Pessoal' })).toBeVisible();
    expect(screen.getByText('Padrão')).toBeInTheDocument();

    // O botão da barra lateral cria o segundo calendário, com nome e cor da paleta.
    await user.click(screen.getByRole('button', { name: 'Novo calendário' }));

    const dialog = await screen.findByRole('dialog', { name: 'Novo calendário' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Trabalho');
    await user.selectOptions(within(dialog).getByLabelText('Cor'), 'violet');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/calendars')[0]?.body).toEqual({
        name: 'Trabalho',
        palette: 'violet',
      });
    });
    // A lista da barra lateral é refeita com o calendário novo.
    expect(await screen.findByRole('checkbox', { name: 'Trabalho' })).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Novo calendário' })).not.toBeInTheDocument();
    });
  });

  it('renomeia o calendário pelo menu da linha (REV-2-02)', async () => {
    const user = userEvent.setup();
    const { api, calendarId } = scenario();
    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    await user.click(await screen.findByRole('button', { name: 'Ações de Pessoal' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Renomear e mudar a cor' }));

    const dialog = await screen.findByRole('dialog', { name: 'Renomear calendário' });
    const name = within(dialog).getByLabelText('Nome');
    await user.clear(name);
    await user.type(name, 'Casa');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/calendars/${calendarId}`)[0]?.body).toEqual({
        name: 'Casa',
        palette: 'blue',
      });
    });
    expect(await screen.findByRole('checkbox', { name: 'Casa' })).toBeVisible();
  });

  it('apaga um calendário vazio pelo menu, com confirmação (REV-2-02)', async () => {
    const user = userEvent.setup();
    const { api } = scenario();
    const extra = api.addCalendar('Trabalho');
    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    await user.click(await screen.findByRole('button', { name: 'Ações de Trabalho' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Apagar calendário' }));

    const confirm = await screen.findByRole('alertdialog', { name: 'Apagar este calendário?' });
    await user.click(within(confirm).getByRole('button', { name: 'Excluir' }));

    await waitFor(() => {
      expect(api.callsTo('DELETE', `/calendars/${extra.id}`)).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('checkbox', { name: 'Trabalho' })).not.toBeInTheDocument();
    });
  });

  /*
   * Fase 6, I2 (2.7 e 7.7): o prazo e cada marco de projeto são itens de dia inteiro na fonte
   * "Projetos". A cor e o ícone vêm do projeto; clicar leva ao detalhe. Esconder a fonte
   * esconde só os marcadores, nunca as tarefas (que são `tasks`).
   */
  it('prazo e marco de projeto aparecem na fonte Projetos e abrem o projeto', async () => {
    const user = userEvent.setup();
    const { api } = scenario();
    const project = api.addProject('Reforma da cozinha', {
      dueDay: '2026-11-15',
      palette: 'violet',
      icon: '🔨',
    });
    api.addProjectMilestone(project.id, 'Demolição', '2026-11-20');

    const { router } = await openProjectCalendar(api);

    const deadline = await screen.findByRole(
      'button',
      { name: 'dia inteiro, Reforma da cozinha, projeto' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(deadline).toHaveAttribute('data-palette', 'violet');
    expect(deadline).toHaveAttribute('data-icon', 'folder-kanban');
    expect(
      screen.getByRole('button', {
        name: 'dia inteiro, Reforma da cozinha · Demolição, projeto',
      }),
    ).toBeInTheDocument();

    await user.click(deadline);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/projetos/${project.id}`);
    });
  });

  it('tarefa de projeto veste a cor e leva o nome do projeto na Agenda', async () => {
    const { api } = scenario();
    const project = api.addProject('Reforma da cozinha', { palette: 'violet' });
    api.addTask('Comprar tinta', { projectId: project.id, dueDate: '2026-11-16' });

    await openProjectCalendar(api);

    const item = await screen.findByRole(
      'button',
      { name: 'dia inteiro, Comprar tinta, tarefa, projeto Reforma da cozinha' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(item).toHaveAttribute('data-palette', 'violet');
    expect(item).toHaveAttribute('data-area', 'projects');
    expect(within(item).getByText('Reforma da cozinha')).toBeInTheDocument();
  });

  it('esconder "Projetos" tira só os marcadores, não as tarefas (2.7)', async () => {
    const { api } = scenario();
    const project = api.addProject('Reforma da cozinha', { dueDay: '2026-11-15' });
    api.addTask('Comprar tinta', { projectId: project.id, dueDate: '2026-11-16' });
    api.settings = {
      ...api.settings,
      calendar: { ...api.settings.calendar, hiddenSources: ['projects'] },
    };

    await openProjectCalendar(api);

    expect(
      await screen.findByRole(
        'button',
        { name: /Comprar tinta, tarefa/ },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Projetos/ })).not.toBeChecked();
    expect(
      screen.queryByRole('button', { name: 'dia inteiro, Reforma da cozinha, projeto' }),
    ).not.toBeInTheDocument();
  });

  /* Fase 6, 2.7 e 7.7: o painel lista as tarefas abertas, o menu abre o diálogo com dia, hora
     e duração e o salvar cria o bloco pela rota de bloco — sempre em calendário local. */
  it('o painel "Tarefas para agendar" cria o bloco pela rota de bloco (2.7 e 7.7)', async () => {
    const user = userEvent.setup();
    const { api } = scenario();
    const task = api.addTask('Comprar tinta', {
      dueDate: '2026-11-16',
      estimateMinutes: 45,
    });
    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    const panel = await screen.findByRole(
      'region',
      { name: 'Tarefas para agendar' },
      { timeout: LAZY_TIMEOUT },
    );
    await user.click(
      await within(panel).findByRole(
        'button',
        { name: 'Agendar bloco: Comprar tinta' },
        { timeout: LAZY_TIMEOUT },
      ),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Agendar bloco' });
    expect(within(dialog).getByLabelText('Dia')).toHaveValue(TODAY);
    expect(within(dialog).getByLabelText('Início')).toHaveValue('09:00');
    expect(within(dialog).getByLabelText('Duração (minutos)')).toHaveValue(45);
    // O seletor só tem o calendário local do cenário.
    expect(within(dialog).queryByRole('option', { name: /Google/ })).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/tasks/${task.id}/time-blocks`)).toHaveLength(1);
    });
    const body = api.callsTo('POST', `/tasks/${task.id}/time-blocks`)[0]?.body as
      { startAt: number; endAt: number; calendarId?: string } | undefined;
    expect(body?.startAt).toBe(Date.UTC(2026, 10, 13, 12));
    expect((body?.endAt ?? 0) - (body?.startAt ?? 0)).toBe(45 * 60_000);
    expect(body?.calendarId).toEqual(expect.any(String));

    // O bloco entra no feed como evento; concluir a tarefa mantém o bloco (2.7).
    expect(
      await screen.findByRole(
        'button',
        { name: /09:00–09:45, Comprar tinta/ },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeInTheDocument();
  });

  it('bloco de tarefa concluída aparece marcado na Agenda (2.7)', async () => {
    const { api, calendarId } = scenario();
    const task = api.addTask('Comprar tinta', {
      dueDate: '2026-11-14',
      status: 'done',
    });
    api.addEvent({
      title: 'Comprar tinta',
      calendarId,
      startAt: toMillis('2026-11-14', 9),
      endAt: toMillis('2026-11-14', 10),
      taskId: task.id,
    });

    await openProjectCalendar(api);

    const block = await screen.findByRole(
      'button',
      { name: /09:00–10:00, Comprar tinta, evento do calendário Pessoal, concluída/ },
      { timeout: LAZY_TIMEOUT },
    );
    expect(block).toHaveAttribute('data-done', 'true');
    expect(block.querySelector('svg.lucide-check')).not.toBeNull();
  });

  it('fonte desligada nas preferências não aparece na grade', async () => {
    const { api } = scenario();
    // O fake ainda não mescla o bloco `calendar` no PATCH (lacuna da E1); aqui o estado
    // inicial já vem com a fonte desligada, que é o que a casca precisa respeitar.
    api.settings = {
      ...api.settings,
      calendar: { ...api.settings.calendar, hiddenSources: ['tasks'] },
    };
    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    expect(await screen.findByRole('button', { name: /Dentista/ })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Tarefas' })).not.toBeChecked();
    const agenda = screen.getByRole('region', { name: 'Agenda por dia' });
    expect(within(agenda).queryByRole('button', { name: /Pagar conta/ })).not.toBeInTheDocument();
  });

  /*
   * Fase 5, decisão 15 e QA-5-06: o vencimento aparece sem passar pela barra lateral — a
   * fonte "Finanças" nasce ligada (só "Hábitos" tem padrão próprio, fora da grade, decisão
   * 14). Quem já desligou continua desligado: é o `hiddenSources` gravado, não outro padrão.
   */
  it('fonte "Finanças" nasce ligada e o vencimento aparece na Agenda e na grade (QA-5-06)', async () => {
    const { api } = scenario();
    const account = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
    api.addFinanceTransaction('Netflix', {
      kind: 'expense',
      day: '2026-11-14',
      amountCents: 3_990,
      accountId: account.id,
      status: 'planned',
    });

    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    expect(await screen.findByRole('checkbox', { name: /Finanças/ })).toBeChecked();
    expect(
      await screen.findByRole('button', { name: /dia inteiro, Netflix, conta/ }),
    ).toBeInTheDocument();
    // "Hábitos" continua fora da grade por padrão (decisão 14).
    expect(screen.getByRole('checkbox', { name: /Hábitos/ })).not.toBeChecked();
  });

  it('usuário que desligou "Finanças" continua sem o vencimento (QA-5-06)', async () => {
    const { api } = scenario();
    const account = api.addFinanceAccount('Nubank', 'checking');
    api.addFinanceTransaction('Netflix', {
      kind: 'expense',
      day: '2026-11-14',
      amountCents: 3_990,
      accountId: account.id,
      status: 'planned',
    });
    api.settings = {
      ...api.settings,
      calendar: { ...api.settings.calendar, hiddenSources: ['finance'] },
    };

    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    expect(await screen.findByRole('button', { name: /Dentista/ })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Finanças/ })).not.toBeChecked();
    expect(screen.queryByRole('button', { name: /Netflix/ })).not.toBeInTheDocument();
  });

  // QA-5-03: o chip da grade é o lugar mais visível do vencimento (I1) e precisa abrir o
  // mesmo destino que a linha da Agenda, não ficar inerte.
  it('clique no vencimento da grade abre o destino que a Agenda usa (QA-5-03)', async () => {
    const user = userEvent.setup();
    const { api } = scenario();
    const account = api.addFinanceAccount('Nubank', 'checking');
    api.addFinanceTransaction('Aluguel', {
      kind: 'expense',
      day: '2026-11-20',
      amountCents: 150_000,
      accountId: account.id,
      status: 'planned',
    });
    const { router } = await openArea(`/calendario?view=month&data=${TODAY}`, api);

    const chip = await screen.findByRole('button', { name: /Aluguel/ }, { timeout: LAZY_TIMEOUT });
    await user.click(chip);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/financas/contas/${account.id}`);
    });
  });

  it('atalhos de teclado andam o período, trocam a visão e abrem o novo evento', async () => {
    const { api } = scenario();
    const { router } = await openArea(`/calendario?view=agenda&data=${TODAY}`, api);

    fireEvent.keyDown(window, { key: 'PageDown' });
    await waitFor(() => {
      expect(router.state.location.search).toContain('data=2026-12-14');
    });

    fireEvent.keyDown(window, { key: 'm' });
    await waitFor(() => {
      expect(router.state.location.search).toContain('view=month');
    });

    fireEvent.keyDown(window, { key: 't' });
    await waitFor(() => {
      expect(router.state.location.search).toContain(`data=${REAL_TODAY}`);
    });

    fireEvent.keyDown(window, { key: 'n' });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Novo evento')).toBeInTheDocument();
  });

  it('atalho não dispara enquanto a pessoa digita', async () => {
    const user = userEvent.setup();
    const { api } = scenario();
    const { router } = await openArea('/calendario?view=day&data=2026-11-20', api);
    const before = router.state.location.search;

    const search = screen.getByRole('button', { name: /Buscar ou comandar/ });
    // Campo de texto de verdade: o menu de comandos tem um campo de busca.
    await user.click(search);
    const field = await screen.findByRole('combobox');
    await user.type(field, 'm');

    expect(router.state.location.search).toBe(before);
  });

  it('erro do feed fica na grade e a barra de ferramentas continua utilizável', async () => {
    const { api } = scenario();
    api.force('GET /agenda/feed', 500, 'internal_error', 'Falha simulada.');

    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    expect(
      await screen.findByText('Não deu para carregar a agenda', undefined, {
        timeout: LAZY_TIMEOUT,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Novo evento' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });

  it('a gaveta do celular abre os calendários e fontes', async () => {
    const user = userEvent.setup();
    const { api } = scenario();
    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    await user.click(await screen.findByRole('button', { name: 'Abrir calendários e fontes' }));
    const drawer = await screen.findByRole('dialog');
    // O diálogo modal esconde o resto do app da árvore de acessibilidade: só a gaveta conta.
    expect(within(drawer).getByRole('checkbox', { name: 'Pessoal' })).toBeVisible();
    expect(within(drawer).getByRole('checkbox', { name: 'Rotinas' })).toBeChecked();

    await user.click(within(drawer).getByRole('button', { name: 'Fechar calendários e fontes' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('a aba Tarefas leva à visão de Projetos e Rotinas continua no calendário (2.10)', async () => {
    const user = userEvent.setup();
    const { api } = scenario();
    const { router } = renderApp(`/calendario?data=${TODAY}`, { api });
    await screen.findByRole('heading', { name: 'Calendário' }, { timeout: LAZY_TIMEOUT });

    const tabs = screen.getByRole('navigation', { name: 'Seções do calendário' });
    // A aba aponta para a rota nova de Projetos; `/calendario/tarefas` deixou de ser tela.
    await user.click(within(tabs).getByRole('link', { name: 'Tarefas' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projetos/tarefas');
    });
    expect(await screen.findByRole('heading', { name: 'Tarefas' })).toBeInTheDocument();
    // A visão de Tarefas de Projetos (D4) tem a criação inline no lugar das abas do calendário.
    expect(
      (await screen.findAllByLabelText('Nova tarefa', undefined, { timeout: LAZY_TIMEOUT })).length,
    ).toBeGreaterThan(0);

    await router.navigate('/calendario');
    await screen.findByRole('heading', { name: 'Calendário' }, { timeout: LAZY_TIMEOUT });
    const calendarTabs = screen.getByRole('navigation', { name: 'Seções do calendário' });
    await user.click(within(calendarTabs).getByRole('link', { name: 'Rotinas' }));
    expect(await screen.findByRole('heading', { name: 'Rotinas' })).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Nova rotina' }, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
    // A rotina do cenário aparece no bloco do dia e na lista completa.
    expect((await screen.findAllByText('Rotina da manhã')).length).toBeGreaterThan(0);
  });
});

/*
 * Diálogo de evento ligado à API (2.2, 2.8, 2.10, 2.13 e 2.14): criar pelo botão e pelo
 * atalho, editar clicando no item da agenda, abrir por `?evento=`, salvar com escopo e
 * tratar o `409` com as duas saídas. Os corpos das chamadas são os do contrato, não os do
 * formulário: é isto que o teste confere no fake.
 */
describe('diálogo de evento', () => {
  it('cria um evento pelo botão da barra e ele entra no feed', async () => {
    const user = userEvent.setup();
    const { api, calendarId } = scenario();
    renderApp(`/calendario?view=day&data=2026-11-20`, { api });

    // A grade de dia (D3) chega por import lazy; o botão já está na barra.
    await screen.findByRole('region', { name: 'Dia' }, { timeout: LAZY_TIMEOUT });
    await user.click(screen.getByRole('button', { name: 'Novo evento' }));

    const dialog = await screen.findByRole('dialog', { name: 'Novo evento' });
    await user.type(within(dialog).getByLabelText('Título'), 'Consulta');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      const created = api.callsTo('POST', '/events')[0];
      expect(created?.body).toMatchObject({
        calendarId,
        title: 'Consulta',
        allDay: false,
        startAt: toMillis('2026-11-20', 9),
        endAt: toMillis('2026-11-20', 10),
        timeZone: SP,
        pageId: null,
      });
    });
    // O diálogo fecha depois de salvar.
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Novo evento' })).not.toBeInTheDocument();
    });
  });

  it('cria o evento no calendário escolhido no diálogo (QA-3-05)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addCalendar('Pessoal');
    const work = api.addCalendar('Trabalho', {
      palette: 'teal',
      origin: 'google',
      googleCalendarId: 'trabalho@example.com',
    });
    renderApp(`/calendario?view=day&data=2026-11-20`, { api });

    await screen.findByRole('region', { name: 'Dia' }, { timeout: LAZY_TIMEOUT });
    const createButton = screen.getAllByRole('button', { name: 'Novo evento' }).at(0);
    if (createButton === undefined) throw new Error('sem botão de novo evento');
    await user.click(createButton);

    const dialog = await screen.findByRole('dialog', { name: 'Novo evento' });
    expect(within(dialog).getByRole('radio', { name: 'Pessoal' })).toBeChecked();
    // O espelho do Google entra na lista com a marca e aceita o evento novo.
    expect(within(dialog).getByRole('img', { name: 'do Google' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('radio', { name: 'Trabalho' }));
    await user.type(within(dialog).getByLabelText('Título'), 'Planejamento');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/events')[0]?.body).toMatchObject({
        calendarId: work.id,
        title: 'Planejamento',
      });
    });
  });

  it('novo evento começa no calendário padrão das Configurações (QA-3-05)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addCalendar('Pessoal');
    const work = api.addCalendar('Trabalho', {
      palette: 'teal',
      origin: 'google',
      googleCalendarId: 'trabalho@example.com',
    });
    // Mesmo bloco que a tela de Configurações › Calendário grava pela rota de settings.
    api.settings = {
      ...api.settings,
      calendar: { ...api.settings.calendar, defaultCalendarId: work.id },
    };
    renderApp(`/calendario?view=day&data=2026-11-20`, { api });

    await screen.findByRole('region', { name: 'Dia' }, { timeout: LAZY_TIMEOUT });
    const createButton = screen.getAllByRole('button', { name: 'Novo evento' }).at(0);
    if (createButton === undefined) throw new Error('sem botão de novo evento');
    await user.click(createButton);

    const dialog = await screen.findByRole('dialog', { name: 'Novo evento' });
    await waitFor(() => {
      expect(within(dialog).getByRole('radio', { name: 'Trabalho' })).toBeChecked();
    });
  });

  it('move um evento local único para outro calendário local (QA-3-05)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const personal = api.addCalendar('Pessoal');
    const work = api.addCalendar('Trabalho');
    const event = api.addEvent({ title: 'Mudar de casa', calendarId: personal.id });
    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    await user.click(await screen.findByRole('button', { name: /Mudar de casa/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar evento' });
    await user.click(within(dialog).getByRole('radio', { name: 'Trabalho' }));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/events/${event.id}`)[0]?.body).toMatchObject({
        calendarId: work.id,
      });
    });
  });

  it('abre a edição ao clicar no item da agenda, com os dados do evento', async () => {
    const user = userEvent.setup();
    const { api } = scenario();
    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    await user.click(await screen.findByRole('button', { name: /Dentista/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Editar evento' });
    expect(within(dialog).getByLabelText('Título')).toHaveValue('Dentista');
  });

  it('sem data no link, abre a próxima ocorrência a partir de hoje (REV-2-15)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const calendar = api.addCalendar('Pessoal');
    // Próxima ocorrência a dez dias: a paleta manda só `?evento=`, sem `data`.
    const day = addDays(REAL_TODAY, 10);
    const start = dayStartInZone(day, SP) + 9 * 3_600_000;
    const series = api.addEvent({
      title: 'Retorno',
      calendarId: calendar.id,
      startAt: start,
      endAt: start + 3_600_000,
      rrule: 'FREQ=MONTHLY',
    });

    renderApp(`/calendario?evento=${series.id}`, { api });

    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Editar evento' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(within(dialog).getByLabelText('Título')).toHaveValue('Retorno');
    // O formulário abre no dia da próxima ocorrência (e não na série com a janela de hoje).
    expect(within(dialog).getByDisplayValue(`${day}T09:00`)).toBeInTheDocument();

    // E a ocorrência está em foco: salvar pergunta o escopo (2.10). Sem a resolução, o
    // diálogo abriria a série e o "Salvar" aplicaria "todos" sem perguntar.
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    const scope = await screen.findByRole('alertdialog', { name: 'Alterar a repetição' });
    expect(within(scope).getByRole('radio', { name: /Só este/ })).toBeChecked();
  });

  it('abre o evento pelo link ?evento=<id>&data= da notificação e da busca', async () => {
    const api = new FakeApi();
    const calendar = api.addCalendar('Pessoal');
    const event = api.addEvent({
      title: 'Dentista',
      calendarId: calendar.id,
      startAt: toMillis('2026-11-13', 9),
      endAt: toMillis('2026-11-13', 10),
    });

    renderApp(`/calendario?view=day&data=2026-11-13&evento=${event.id}`, { api });

    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Editar evento' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(within(dialog).getByLabelText('Título')).toHaveValue('Dentista');
    expect(within(dialog).getByDisplayValue('2026-11-13T09:00')).toBeInTheDocument();
  });

  it('salva uma ocorrência da série com o escopo escolhido', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const calendar = api.addCalendar('Pessoal');
    const series = api.addEvent({
      title: 'Reunião',
      calendarId: calendar.id,
      startAt: toMillis('2026-11-13', 9),
      endAt: toMillis('2026-11-13', 10),
      rrule: 'FREQ=WEEKLY;BYDAY=FR',
    });

    renderApp(`/calendario?view=day&data=2026-11-13&evento=${series.id}`, { api });

    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Editar evento' },
      { timeout: LAZY_TIMEOUT },
    );
    const title = within(dialog).getByLabelText('Título');
    await user.clear(title);
    await user.type(title, 'Reunião com o time');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    // Série pergunta o escopo (2.10); "só este" já vem escolhido.
    const scope = await screen.findByRole('alertdialog', { name: 'Alterar a repetição' });
    expect(within(scope).getByRole('radio', { name: /Só este/ })).toBeChecked();
    await user.click(within(scope).getByRole('button', { name: 'Alterar' }));

    await waitFor(() => {
      const patch = api.callsTo('PATCH', `/events/${series.id}`)[0];
      expect(patch?.body).toMatchObject({
        baseRevision: 1,
        scope: 'this',
        occurrence: series.startAt,
        title: 'Reunião com o time',
      });
      // A exceção não guarda nota, lembretes nem regra: o corpo de "só este" não os leva
      // (REV-2-01) e o duplo, fiel ao servidor, responderia 400 se levassem (REV-2-06).
      expect(patch?.body).not.toHaveProperty('pageId');
      expect(patch?.body).not.toHaveProperty('reminderMinutes');
      expect(patch?.body).not.toHaveProperty('rrule');
    });
    // A edição "só este" fecha o diálogo: o servidor aceitou a exceção.
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Editar evento' })).not.toBeInTheDocument();
    });
  });

  it('"só este" grava lembretes e nota pelas rotas dedicadas (REV-2-01 e REV-2-17)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const calendar = api.addCalendar('Pessoal');
    const page = api.addPage('Pauta da reunião');
    const series = api.addEvent({
      title: 'Reunião',
      calendarId: calendar.id,
      startAt: toMillis('2026-11-13', 9),
      endAt: toMillis('2026-11-13', 10),
      rrule: 'FREQ=WEEKLY;BYDAY=FR',
    });

    renderApp(`/calendario?view=day&data=2026-11-13&evento=${series.id}`, { api });
    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Editar evento' },
      { timeout: LAZY_TIMEOUT },
    );

    // Um lembrete e uma nota escolhidos no formulário.
    await user.click(within(dialog).getByRole('checkbox', { name: '10 minutos antes' }));
    await user.click(within(dialog).getByRole('button', { name: 'Ligar a uma nota' }));
    const picker = await screen.findByRole('dialog', { name: 'Ligar a uma nota' });
    await user.type(within(picker).getByLabelText('Buscar nota'), 'Pauta');
    await user.click(await within(picker).findByRole('button', { name: 'Pauta da reunião' }));

    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    const scope = await screen.findByRole('alertdialog', { name: 'Alterar a repetição' });
    await user.click(within(scope).getByRole('button', { name: 'Alterar' }));

    await waitFor(() => {
      expect(api.callsTo('PUT', `/events/${series.id}/reminders`)[0]?.body).toEqual({
        minutes: [10],
      });
      expect(api.callsTo('PUT', `/events/${series.id}/page`)[0]?.body).toEqual({ pageId: page.id });
    });
    // O PATCH em si continua sem os campos da série, e a exceção nasce com o título.
    const patch = api.callsTo('PATCH', `/events/${series.id}`)[0];
    expect(patch?.body).not.toHaveProperty('reminderMinutes');
    expect(patch?.body).not.toHaveProperty('pageId');
    expect(api.eventExceptions[0]).toMatchObject({ recurrenceAt: series.startAt });
  });

  it('"Duplicar este" cria um evento único na mesma ocorrência (REV-2-17)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const calendar = api.addCalendar('Pessoal');
    const series = api.addEvent({
      title: 'Reunião',
      calendarId: calendar.id,
      startAt: toMillis('2026-11-13', 9),
      endAt: toMillis('2026-11-13', 10),
      rrule: 'FREQ=WEEKLY;BYDAY=FR',
    });

    renderApp(`/calendario?view=day&data=2026-11-13&evento=${series.id}`, { api });
    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Editar evento' },
      { timeout: LAZY_TIMEOUT },
    );
    await user.click(within(dialog).getByRole('button', { name: 'Duplicar este' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/events/${series.id}/duplicate`)[0]?.body).toEqual({
        occurrence: series.startAt,
      });
    });
    // O evento novo é uma cópia única, sem regra (4.3).
    await waitFor(() => {
      expect(api.events.filter((item) => item.deletedAt === null)).toHaveLength(2);
    });
    expect(api.events[1]?.rrule).toBeNull();
  });

  it('Escape no diálogo devolve o foco ao item que o abriu (QA-2-11)', async () => {
    const user = userEvent.setup();
    const { api } = scenario();
    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    const item = await screen.findByRole('button', { name: /Dentista/ });
    item.focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog', { name: 'Editar evento' });
    expect(dialog).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Editar evento' })).not.toBeInTheDocument();
    });
    expect(item).toHaveFocus();
  });

  it('lembrete avulso no calendário abre o cartão de lembretes da Início (QA-2-08)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addCalendar('Pessoal');
    const reminder = api.addReminder('Tomar remédio', toMillis('2026-11-13', 17));
    const { router } = renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    const item = await screen.findByRole(
      'button',
      { name: /Tomar remédio/ },
      { timeout: LAZY_TIMEOUT },
    );
    await user.click(item);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    // Destino montado pelo servidor no feed (`meta.link`), não adivinhado pela tela.
    expect(router.state.location.search).toBe(`?lembrete=${reminder.id}`);
  });

  it('no 409 oferece manter a minha e usar a do servidor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const calendar = api.addCalendar('Pessoal');
    const event = api.addEvent({
      title: 'Dentista',
      calendarId: calendar.id,
      startAt: toMillis('2026-11-13', 9),
      endAt: toMillis('2026-11-13', 10),
    });

    renderApp(`/calendario?view=day&data=2026-11-13&evento=${event.id}`, { api });

    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Editar evento' },
      { timeout: LAZY_TIMEOUT },
    );
    // Outra aba grava primeiro: a revisão do servidor passa a 2.
    await fetch(`/api/v1/events/${event.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Cupula-Request': '1' },
      body: JSON.stringify({ baseRevision: 1, title: 'Dentista (outra aba)' }),
    });

    const title = within(dialog).getByLabelText('Título');
    await user.clear(title);
    await user.type(title, 'Dentista (aqui)');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    // Barra de conflito com as duas saídas (2.8); o texto digitado continua no formulário.
    expect(await screen.findByText('O evento mudou em outra aba')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Título')).toHaveValue('Dentista (aqui)');

    await user.click(within(dialog).getByRole('button', { name: 'Manter a minha' }));
    await waitFor(() => {
      const patches = api.callsTo('PATCH', `/events/${event.id}`);
      expect(patches.at(-1)?.body).toMatchObject({
        baseRevision: 2,
        title: 'Dentista (aqui)',
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Editar evento' })).not.toBeInTheDocument();
    });
  });

  it('no 409, usar a do servidor recarrega o evento no formulário', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const calendar = api.addCalendar('Pessoal');
    const event = api.addEvent({
      title: 'Dentista',
      calendarId: calendar.id,
      startAt: toMillis('2026-11-13', 9),
      endAt: toMillis('2026-11-13', 10),
    });

    renderApp(`/calendario?view=day&data=2026-11-13&evento=${event.id}`, { api });

    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Editar evento' },
      { timeout: LAZY_TIMEOUT },
    );
    await fetch(`/api/v1/events/${event.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Cupula-Request': '1' },
      body: JSON.stringify({ baseRevision: 1, title: 'Dentista (outra aba)' }),
    });

    const title = within(dialog).getByLabelText('Título');
    await user.clear(title);
    await user.type(title, 'Dentista (aqui)');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('O evento mudou em outra aba')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Usar a do servidor' }));

    // O formulário remonta com o que está no servidor, e a barra de conflito some.
    await waitFor(() => {
      expect(within(dialog).getByLabelText('Título')).toHaveValue('Dentista (outra aba)');
    });
    expect(screen.queryByText('O evento mudou em outra aba')).not.toBeInTheDocument();
  });

  it('liga o evento a uma nota pelo seletor e envia o pageId', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addCalendar('Pessoal');
    const page = api.addPage('Plano de viagem');

    renderApp(`/calendario?view=day&data=2026-11-20`, { api });
    await screen.findByRole('region', { name: 'Dia' }, { timeout: LAZY_TIMEOUT });
    // O dia vazio tem o botão no estado vazio **e** na barra: qualquer um abre o diálogo.
    const [newEventButton] = screen.getAllByRole('button', { name: 'Novo evento' });
    expect(newEventButton).toBeDefined();
    if (newEventButton === undefined) return;
    await user.click(newEventButton);

    const dialog = await screen.findByRole('dialog', { name: 'Novo evento' });
    await user.type(within(dialog).getByLabelText('Título'), 'Passagens');
    await user.click(within(dialog).getByRole('button', { name: 'Ligar a uma nota' }));

    const picker = await screen.findByRole('dialog', { name: 'Ligar a uma nota' });
    await user.type(within(picker).getByLabelText('Buscar nota'), 'Viagem');
    await user.click(await within(picker).findByRole('button', { name: 'Plano de viagem' }));

    expect(await within(dialog).findByText('Ligada à nota “Plano de viagem”.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      const created = api.callsTo('POST', '/events')[0];
      expect(created?.body).toMatchObject({ title: 'Passagens', pageId: page.id });
    });
  });
});

describe('casca do calendário: Google Calendar (fase 3, 7.4, 7.5 e I18)', () => {
  /** Conta conectada, um calendário local e o espelho do Google escolhido. */
  function googleScenario(): FakeApi {
    const api = new FakeApi();
    // O relógio do fake anda com o do teste: o status relativo da 7.5 depende disso.
    api.now = Date.now();
    api.connectGoogle('dona@exemplo.com');
    api.addCalendar('Pessoal');
    api.addGoogleCalendar('Pessoal', { isSelected: true });
    return api;
  }

  it('conectado: status curto na barra e "sincronizar agora" sem recarregar (I18)', async () => {
    const user = userEvent.setup();
    const api = googleScenario();
    await openArea(`/calendario?data=${TODAY}`, api);

    expect(await screen.findByText('Ainda não sincronizou')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sincronizar agora' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/integrations/google/sync')).toHaveLength(1);
    });
    const live = await screen.findByRole('status', { name: 'Status da sincronização' });
    await waitFor(() => {
      expect(live).toHaveTextContent('agora mesmo');
    });
  });

  it('voltar o foco sincroniza quando a última rodada é antiga (2.5)', async () => {
    const api = googleScenario();
    api.google.lastSyncAt = Date.now() - 5 * 60_000;
    api.google.lastManualSyncAt = null;
    await openArea(`/calendario?data=${TODAY}`, api);
    await screen.findByRole('button', { name: 'Sincronizar agora' });

    fireEvent(window, new Event('focus'));

    await waitFor(() => {
      expect(api.callsTo('POST', '/integrations/google/sync')).toHaveLength(1);
    });
  });

  it('voltar o foco pouco depois de sincronizar não chama o servidor', async () => {
    const api = googleScenario();
    api.google.lastSyncAt = Date.now() - 5_000;
    api.google.lastManualSyncAt = null;
    await openArea(`/calendario?data=${TODAY}`, api);
    await screen.findByRole('button', { name: 'Sincronizar agora' });

    fireEvent(window, new Event('focus'));

    expect(api.callsTo('POST', '/integrations/google/sync')).toHaveLength(0);
  });

  it('sem conexão, o foco não chama a rota do Google', async () => {
    const api = new FakeApi();
    api.addCalendar('Pessoal');
    await openArea(`/calendario?data=${TODAY}`, api);
    await screen.findByRole('checkbox', { name: 'Pessoal' });

    fireEvent(window, new Event('focus'));

    expect(api.callsTo('POST', '/integrations/google/sync')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Sincronizar agora' })).toBeNull();
  });

  it('evento do Google abre o diálogo com a marca de espelhado (7.4)', async () => {
    const api = new FakeApi();
    const calendar = api.addCalendar('Trabalho', {
      origin: 'google',
      googleCalendarId: 'cal-1',
    });
    const event = api.addEvent({
      title: 'Reunião',
      calendarId: calendar.id,
      origin: 'google',
      startAt: toMillis('2026-11-13', 9),
      endAt: toMillis('2026-11-13', 10),
    });

    renderApp(`/calendario?view=day&data=2026-11-13&evento=${event.id}`, { api });

    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Editar evento' },
      { timeout: LAZY_TIMEOUT },
    );
    expect(within(dialog).getByRole('img', { name: 'Espelhado do Google' })).toBeInTheDocument();
  });
});

describe('regra do foco para sincronizar (contrato da fase 3, 2.5)', () => {
  const NOW = 1_000_000_000;

  it('só sincroniza conectado, sem rodada em andamento e fora do intervalo mínimo', () => {
    expect(
      shouldSyncOnFocus({ connected: false, syncing: false, lastSyncAt: null, now: NOW }),
    ).toBe(false);
    expect(shouldSyncOnFocus({ connected: true, syncing: true, lastSyncAt: null, now: NOW })).toBe(
      false,
    );
    expect(shouldSyncOnFocus({ connected: true, syncing: false, lastSyncAt: null, now: NOW })).toBe(
      true,
    );
    expect(
      shouldSyncOnFocus({ connected: true, syncing: false, lastSyncAt: NOW - 5_000, now: NOW }),
    ).toBe(false);
    // A borda dos 30 s já libera a rodada.
    expect(
      shouldSyncOnFocus({ connected: true, syncing: false, lastSyncAt: NOW - 30_000, now: NOW }),
    ).toBe(true);
  });
});

/* ------------------------------------------------------------------------------------------------
 * Fase 4, decisão 14 (pergunta 1): hábito fora da grade por padrão, com a fonte "Hábitos"
 * ligando a grade; a visão Agenda mostra sempre.
 * ---------------------------------------------------------------------------------------------- */

describe('hábitos no calendário (fase 4, decisão 14)', () => {
  function withHabit(): { api: FakeApi; habitId: string } {
    const api = new FakeApi();
    const calendar = api.addCalendar('Pessoal');
    api.addEvent({
      title: 'Dentista',
      calendarId: calendar.id,
      startAt: toMillis('2026-11-13', 9),
      endAt: toMillis('2026-11-13', 10),
    });
    const habit = api.addHabit('Água', {
      kind: 'quantity',
      target: 1_000,
      unit: 'ml',
      step: 250,
      startDay: '2026-11-01',
    });
    api.addHabitLog(habit.id, '2026-11-13', 250);
    return { api, habitId: habit.id };
  }

  it('fica fora da grade por padrão e entra quando a fonte é ligada na barra lateral', async () => {
    const user = userEvent.setup();
    const { api } = withHabit();
    renderApp(`/calendario?view=month&data=${TODAY}`, { api });

    const month = await screen.findByRole('region', { name: 'Mês' }, { timeout: LAZY_TIMEOUT });
    // O evento prova que o feed da grade carregou; o hábito não está nele.
    expect(await within(month).findByText(/Dentista/)).toBeInTheDocument();
    expect(within(month).queryByText('Água')).toBeNull();

    const source = screen.getByRole('checkbox', { name: /Hábitos/ });
    expect(source).not.toBeChecked();
    await user.click(source);

    await waitFor(() => {
      expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
        calendar: { habitsInGrid: true },
      });
    });
    expect((await within(month).findAllByText('Água')).length).toBeGreaterThan(0);
  });

  it('a visão Agenda mostra o hábito mesmo com a grade desligada', async () => {
    const { api } = withHabit();
    renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    await screen.findByRole('region', { name: 'Agenda por dia' }, { timeout: LAZY_TIMEOUT });
    expect(await screen.findByRole('button', { name: /Água.*250\/1\.000 ml/ })).toBeInTheDocument();
  });

  it('clicar no hábito da Agenda abre o detalhe, como na Início (QA-4-02)', async () => {
    const user = userEvent.setup();
    const { api, habitId } = withHabit();
    const { router } = renderApp(`/calendario?view=agenda&data=${TODAY}`, { api });

    await screen.findByRole('region', { name: 'Agenda por dia' }, { timeout: LAZY_TIMEOUT });
    await user.click(await screen.findByRole('button', { name: /Água.*250\/1\.000 ml/ }));

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe(`/metas/habitos/${habitId}`);
      },
      { timeout: LAZY_TIMEOUT },
    );
  });
});
