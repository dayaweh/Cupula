import { parseLocalDateTime } from '@cupula/i18n';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FAKE_PASSWORD, FakeApi } from '../test/fake-api.ts';
import { renderApp } from '../test/render-app.tsx';

describe('lembretes na Tela Inicial', () => {
  it('mostra carregamento, depois o estado vazio', async () => {
    renderApp();
    expect(await screen.findByRole('status', { name: 'Carregando lembretes' })).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: 'Nenhum lembrete pendente' }),
    ).toBeInTheDocument();
  });

  it('cria um lembrete com título e data', async () => {
    const user = userEvent.setup();
    const { api } = renderApp();
    const card = await screen.findByRole('region', { name: 'Lembretes' });
    await user.type(within(card).getByLabelText('O que lembrar'), 'Ligar para a dentista');
    fireEvent.change(within(card).getByLabelText('Quando'), {
      target: { value: '2026-12-01T09:30' },
    });
    await user.click(within(card).getByRole('button', { name: 'Criar lembrete' }));

    expect(await within(card).findByText('Ligar para a dentista')).toBeInTheDocument();
    expect(api.callsTo('POST', '/reminders')[0]?.body).toEqual({
      title: 'Ligar para a dentista',
      dueAt: parseLocalDateTime('2026-12-01T09:30'),
    });
    expect(parseLocalDateTime('2026-12-01T09:30')).toBe(Date.UTC(2026, 11, 1, 12, 30));
    expect(await screen.findByText('Lembrete criado')).toBeInTheDocument();
    expect(within(card).getByLabelText('O que lembrar')).toHaveValue('');
    expect(within(card).getByText('1 pendente')).toBeInTheDocument();
  });

  it('não envia sem título ou sem data, e diz o que falta', async () => {
    const user = userEvent.setup();
    const { api } = renderApp();
    const card = await screen.findByRole('region', { name: 'Lembretes' });
    await user.click(within(card).getByRole('button', { name: 'Criar lembrete' }));

    expect(within(card).getByText('Escreva o que você quer lembrar.')).toBeInTheDocument();
    expect(within(card).getByText('Escolha a data e a hora.')).toBeInTheDocument();
    expect(within(card).getByLabelText('O que lembrar')).toHaveFocus();
    expect(api.callsTo('POST', '/reminders')).toHaveLength(0);
  });

  it('conclui um lembrete e ele sai da lista', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const reminder = api.addReminder('Regar as plantas', api.now + 3_600_000);
    api.addReminder('Já resolvido', api.now, 'done');
    renderApp('/', { api });

    await user.click(await screen.findByRole('button', { name: 'Concluir: Regar as plantas' }));
    await waitFor(() => {
      expect(screen.queryByText('Regar as plantas')).not.toBeInTheDocument();
    });
    expect(screen.queryByText('Já resolvido')).not.toBeInTheDocument();
    expect(api.callsTo('PATCH', `/reminders/${reminder.id}`)[0]?.body).toEqual({ status: 'done' });
    expect(await screen.findByText('Lembrete concluído')).toBeInTheDocument();
  });

  it('o link ?lembrete=<id> abre o lembrete no cartão da Início (QA-2-08)', async () => {
    const api = new FakeApi();
    const target = api.addReminder('Tomar remédio', api.now + 3_600_000);
    api.addReminder('Outro lembrete', api.now + 7_200_000);
    renderApp(`/?lembrete=${target.id}`, { api });

    const action = await screen.findByRole('button', { name: 'Concluir: Tomar remédio' });
    await waitFor(() => {
      expect(action).toHaveFocus();
    });
    expect(action.closest('li')).toHaveAttribute('data-highlighted', 'true');
    expect(
      screen.getByRole('button', { name: 'Concluir: Outro lembrete' }).closest('li'),
    ).not.toHaveAttribute('data-highlighted');
  });

  it('exclui um lembrete', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const reminder = api.addReminder('Renovar o seguro', api.now + 3_600_000);
    renderApp('/', { api });

    await user.click(await screen.findByRole('button', { name: 'Excluir: Renovar o seguro' }));
    await waitFor(() => {
      expect(screen.queryByText('Renovar o seguro')).not.toBeInTheDocument();
    });
    expect(api.callsTo('DELETE', `/reminders/${reminder.id}`)).toHaveLength(1);
  });

  it('falha ao carregar: estado de erro com tentar de novo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.force('GET /reminders', 500, 'internal_error');
    renderApp('/', { api });
    expect(
      await screen.findByRole('heading', { name: 'Não deu para carregar os lembretes' }),
    ).toBeInTheDocument();

    api.forced.clear();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(
      await screen.findByRole('heading', { name: 'Nenhum lembrete pendente' }),
    ).toBeInTheDocument();
  });

  it('conta "20+" enquanto houver páginas e o total exato depois de carregar tudo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    for (let index = 1; index <= 23; index += 1) {
      api.addReminder(`Pendência ${index}`, api.now + index * 60_000);
    }
    renderApp('/', { api });
    const card = await screen.findByRole('region', { name: 'Lembretes' });

    expect(await within(card).findByText('20+ pendentes')).toBeInTheDocument();
    expect(within(card).queryByText('20 pendentes')).not.toBeInTheDocument();

    await user.click(within(card).getByRole('button', { name: 'Ver mais' }));

    expect(await within(card).findByText('23 pendentes')).toBeInTheDocument();
    expect(within(card).queryByText('20+ pendentes')).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Ver mais' })).not.toBeInTheDocument();
  });
});

describe('notificações', () => {
  it('o sino conta as não lidas e marca como lida', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const first = api.addNotification('Lembrete: regar as plantas');
    api.addNotification('Lembrete: pagar o aluguel');
    api.addNotification('Backup concluído', true);
    renderApp('/', { api });

    const bell = await screen.findByRole('button', { name: 'Notificações, 2 não lidas' });
    expect(api.callsTo('GET', '/notifications')[0]?.query.get('unreadOnly')).toBe('true');
    await user.click(bell);

    const popover = await screen.findByRole('dialog');
    expect(await within(popover).findAllByRole('listitem')).toHaveLength(3);
    await user.click(
      within(popover).getByRole('button', {
        name: 'Marcar como lida: Lembrete: regar as plantas',
      }),
    );

    expect(
      await screen.findByRole('button', { name: 'Notificações, 1 não lida' }),
    ).toBeInTheDocument();
    expect(api.callsTo('POST', `/notifications/${first.id}/read`)).toHaveLength(1);
    await waitFor(() => {
      expect(
        within(popover).queryByRole('button', {
          name: 'Marcar como lida: Lembrete: regar as plantas',
        }),
      ).not.toBeInTheDocument();
    });
  });

  it('sem notificações: contador zerado e estado vazio', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(await screen.findByRole('button', { name: 'Notificações' }));
    expect(await screen.findByRole('heading', { name: 'Tudo em dia' })).toBeInTheDocument();
  });

  it('clicar numa notificação de lembrete navega para o link da nota e do bloco', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota do lembrete');
    const blockId = api.id();
    const notification = api.addNotification('Lembrete: revisar o bloco');
    notification.link = `/anotacoes/${page.id}#b-${blockId}`;

    const { router } = renderApp('/', { api });
    await user.click(await screen.findByRole('button', { name: /Notificações/ }));
    const popover = await screen.findByRole('dialog');
    await user.click(
      await within(popover).findByRole('link', { name: /Lembrete: revisar o bloco/ }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/anotacoes/${page.id}`);
      expect(router.state.location.hash).toBe(`#b-${blockId}`);
    });
  });
});

describe('atividades', () => {
  it('lista com ator, ação e tipo, e desfaz uma entrada', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const reminder = api.addReminder('Regar as plantas', api.now + 3_600_000);
    const entry = api.log('create', 'reminder', reminder.id, 'Lembrete criado');
    api.log('custom', 'session', 'x', 'Sessão desbloqueada');
    renderApp('/atividades', { api });

    const row = (await screen.findByText('Lembrete criado')).closest('li');
    if (!row) throw new Error('Linha da atividade não encontrada.');
    expect(within(row).getByText('Você')).toBeInTheDocument();
    expect(within(row).getByText('Criação')).toBeInTheDocument();
    expect(within(row).getByText('Lembrete')).toBeInTheDocument();
    expect(row.querySelector('time')).toHaveAttribute('title');
    expect(
      screen.queryByRole('button', { name: 'Desfazer: Sessão desbloqueada' }),
    ).not.toBeInTheDocument();

    await user.click(within(row).getByRole('button', { name: 'Desfazer: Lembrete criado' }));
    expect(await screen.findByText('Ação desfeita')).toBeInTheDocument();
    expect(api.callsTo('POST', `/activity/${entry.id}/undo`)).toHaveLength(1);
    expect(api.reminders).toHaveLength(0);
    expect(await screen.findByText('Desfeita')).toBeInTheDocument();
    expect(await screen.findByText('Criação desfeita')).toBeInTheDocument();
  });

  it('conflito no desfazer vira aviso amigável e a entrada fica', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const reminder = api.addReminder('Regar as plantas', api.now + 3_600_000);
    const entry = api.log('create', 'reminder', reminder.id, 'Lembrete criado');
    api.force(`POST /activity/${entry.id}/undo`, 409, 'conflict', 'alterado depois');
    renderApp('/atividades', { api });

    await user.click(await screen.findByRole('button', { name: 'Desfazer: Lembrete criado' }));
    expect(
      await screen.findByText(
        'Este item foi alterado depois. Desfaça primeiro a alteração mais recente.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Lembrete criado')).toBeInTheDocument();
    expect(api.reminders).toHaveLength(1);
  });

  it('pagina com "Carregar mais"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    for (let index = 1; index <= 35; index += 1) {
      api.log('update', 'tag', api.id(), `Alteração ${index}`);
    }
    renderApp('/atividades', { api });

    expect(await screen.findByText('Alteração 35')).toBeInTheDocument();
    expect(screen.queryByText('Alteração 1')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('Alteração 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).not.toBeInTheDocument();
  });

  it('tem entrada na barra lateral e estado vazio', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(
      within(screen.getByRole('complementary')).getByRole('link', { name: 'Atividades' }),
    );
    expect(await screen.findByRole('heading', { name: 'Nenhuma atividade ainda' })).toBeVisible();
  });
});

describe('busca global na paleta', () => {
  it('mostra os resultados do servidor em um grupo próprio', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.searchHits = [
      {
        entityType: 'reminder',
        entityId: api.id(),
        title: 'Consulta no cardiologista',
        snippet: '',
      },
    ];
    renderApp('/', { api });
    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('cardio');

    const palette = screen.getByRole('dialog', { name: 'Paleta de comandos' });
    expect(
      await within(palette).findByRole('option', { name: /Consulta no cardiologista/ }),
    ).toBeInTheDocument();
    expect(within(palette).getByText('Resultados da busca')).toBeInTheDocument();
    expect(api.callsTo('GET', '/search').at(-1)?.query.get('q')).toBe('cardio');
  });

  it('sem resultado, oferece "Buscar em tudo" em vez do grupo de resultados (2.11)', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp();
    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('zzzxqw');
    await waitFor(() => {
      expect(api.callsTo('GET', '/search')).toHaveLength(1);
    });
    expect(screen.queryByText('Resultados da busca')).not.toBeInTheDocument();
    const option = await screen.findByRole('option', { name: 'Buscar em tudo' });
    await user.click(option);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/busca');
    });
    expect(router.state.location.search).toBe('?q=zzzxqw');
  });
});

describe('configurações', () => {
  it('abre em Aparência e navega entre as seções', async () => {
    const user = userEvent.setup();
    renderApp('/configuracoes');
    const nav = await screen.findByRole('navigation', { name: 'Seções das configurações' });
    const links = within(nav).getAllByRole('link');
    expect(links).toHaveLength(18);
    expect(links.map((link) => link.textContent)).toEqual([
      'Aparência',
      'Calendário',
      'Início',
      'Diário',
      'Revisão',
      'Clima',
      'Frases',
      'Integrações',
      'Recursos online',
      'IA conectada',
      'Quadro dos Sonhos',
      'Segurança',
      'Backup',
      'Exportar dados',
      'Áreas da vida',
      'Tags',
      'Privacidade e conexões',
      'Sistema',
    ]);
    expect(within(nav).getByRole('link', { name: 'Recursos online' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Quadro dos Sonhos' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Início' })).toHaveAttribute(
      'href',
      '/configuracoes/inicio',
    );
    expect(within(nav).getByRole('link', { name: 'Diário' })).toHaveAttribute(
      'href',
      '/configuracoes/diario',
    );
    expect(within(nav).getByRole('link', { name: 'Revisão' })).toHaveAttribute(
      'href',
      '/configuracoes/revisao',
    );
    expect(within(nav).getByRole('link', { name: 'Clima' })).toHaveAttribute(
      'href',
      '/configuracoes/clima',
    );
    expect(within(nav).getByRole('link', { name: 'Frases' })).toHaveAttribute(
      'href',
      '/configuracoes/frases',
    );
    expect(within(nav).getByRole('link', { name: 'Aparência' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await user.click(within(nav).getByRole('link', { name: 'Privacidade e conexões' }));
    expect(
      screen.getByRole('heading', { level: 2, name: 'Privacidade e conexões' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Nenhum dado sai deste computador')).toBeInTheDocument();
    expect(screen.getByText('Atende só em 127.0.0.1, neste computador')).toBeInTheDocument();
    expect(screen.getByText('Desligada')).toBeInTheDocument();
  });

  it('no celular, a faixa de seções avisa que rola e traz a seção atual para a vista', async () => {
    const user = userEvent.setup();
    renderApp('/configuracoes');
    const nav = await screen.findByRole('navigation', { name: 'Seções das configurações' });
    const strip = within(nav).getByRole('list');
    expect(strip).toHaveClass('scroll-fade-x');

    Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 640 });
    Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 390 });
    const scrolled: HTMLElement[] = [];
    const target = within(nav).getByRole('link', { name: 'Sistema' });
    Object.defineProperty(target, 'scrollIntoView', {
      configurable: true,
      value: function (this: HTMLElement) {
        scrolled.push(this);
      },
    });

    await user.click(target);
    expect(await screen.findByRole('heading', { level: 2, name: 'Sistema' })).toBeInTheDocument();
    expect(scrolled).toEqual([target]);
    expect(target).toHaveAttribute('aria-current', 'page');
  });

  it('aparência: troca o tema na hora e salva no servidor', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/configuracoes/aparencia');
    const main = screen.getByRole('main');
    await user.click(await within(main).findByRole('radio', { name: 'Escuro' }));

    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    await waitFor(() => {
      expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({ theme: 'dark' });
    });
    await user.click(within(main).getByRole('radio', { name: 'Compacta' }));
    expect(document.documentElement).toHaveAttribute('data-density', 'compact');
    await waitFor(() => {
      expect(api.settings.density).toBe('compact');
    });
  });

  it('o tema salvo no servidor vale ao abrir', async () => {
    const api = new FakeApi();
    api.settings = { ...api.settings, theme: 'dark' };
    renderApp('/', { api });
    await waitFor(() => {
      expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    });
  });

  it('segurança: muda o tempo de bloqueio', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/configuracoes/seguranca');
    await user.selectOptions(await screen.findByLabelText('Bloquear depois de'), '30');
    expect(await screen.findByText('Preferências salvas')).toBeInTheDocument();
    expect(api.settings.autoLockMinutes).toBe(30);
  });

  it('segurança: troca a senha mestra e limpa os campos', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/configuracoes/seguranca');
    expect(await screen.findByText(/as outras sessões abertas são encerradas/)).toBeVisible();

    await user.type(screen.getByLabelText('Senha atual'), FAKE_PASSWORD);
    await user.type(screen.getByLabelText('Nova senha'), 'nova frase bem comprida');
    await user.type(screen.getByLabelText('Repita a nova senha'), 'nova frase diferente');
    await user.click(screen.getByRole('button', { name: 'Trocar senha' }));
    expect(screen.getByRole('alert')).toHaveTextContent('As duas senhas não são iguais.');
    expect(api.callsTo('POST', '/auth/change-password')).toHaveLength(0);

    await user.clear(screen.getByLabelText('Repita a nova senha'));
    await user.type(screen.getByLabelText('Repita a nova senha'), 'nova frase bem comprida');
    await user.click(screen.getByRole('button', { name: 'Trocar senha' }));

    expect(await screen.findByText('Senha mestra trocada')).toBeInTheDocument();
    expect(api.callsTo('POST', '/auth/change-password')[0]?.body).toEqual({
      currentPassword: FAKE_PASSWORD,
      newPassword: 'nova frase bem comprida',
    });
    for (const label of ['Senha atual', 'Nova senha', 'Repita a nova senha']) {
      expect(screen.getByLabelText(label)).toHaveValue('');
    }
  });

  it('segurança: senha atual errada aparece no campo e não derruba a sessão', async () => {
    const user = userEvent.setup();
    renderApp('/configuracoes/seguranca');
    await user.type(await screen.findByLabelText('Senha atual'), 'não é a senha certa');
    await user.type(screen.getByLabelText('Nova senha'), 'nova frase bem comprida');
    await user.type(screen.getByLabelText('Repita a nova senha'), 'nova frase bem comprida');
    await user.click(screen.getByRole('button', { name: 'Trocar senha' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('A senha atual não confere.');
    expect(screen.getByRole('heading', { level: 1, name: 'Configurações' })).toBeInTheDocument();
  });

  it('backup: faz um agora e verifica', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/configuracoes/backup');
    expect(await screen.findByRole('heading', { name: 'Nenhum backup ainda' })).toBeVisible();
    expect(screen.getByText('npm run restore')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Fazer backup agora' }));
    expect(await screen.findByText('Backup concluído')).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Backups feitos' });
    const row = within(list).getByRole('listitem');
    expect(within(row).getByText('Manual')).toBeInTheDocument();
    expect(within(row).getByText('1,5 MB')).toBeInTheDocument();
    expect(within(row).getByText('Ainda não verificado')).toBeInTheDocument();

    await user.click(within(row).getByRole('button', { name: /^Verificar o backup de/ }));
    expect(await within(row).findByText('Íntegro')).toBeInTheDocument();
    expect(await within(row).findByText(/^Verificado em/)).toBeInTheDocument();
    expect(api.callsTo('POST', `/backups/${api.backups[0]?.id ?? ''}/verify`)).toHaveLength(1);
  });

  it('backup: salva a agenda', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/configuracoes/backup');
    const keep = await screen.findByLabelText('Quantos manter');
    await user.clear(keep);
    await user.type(keep, '0');
    await user.click(screen.getByRole('button', { name: 'Salvar agenda' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Use um número inteiro de 1 a 365.');

    await user.clear(keep);
    await user.type(keep, '30');
    await user.click(screen.getByRole('switch', { name: 'Fazer backup todo dia' }));
    await user.click(screen.getByRole('button', { name: 'Salvar agenda' }));
    expect(await screen.findByText('Preferências salvas')).toBeInTheDocument();
    expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
      backup: { enabled: false, time: '03:00', keep: 30, dir: null },
    });
  });

  it('exportar: só exporta com o aviso "em claro" e a senha mestra', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/configuracoes/exportar');
    await user.click(screen.getByRole('button', { name: 'Exportar dados' }));

    let dialog = screen.getByRole('dialog', { name: 'Exportar sem criptografia?' });
    expect(dialog).toHaveTextContent('A exportação sai em claro, sem criptografia');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.callsTo('POST', '/export')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Exportar dados' }));
    dialog = screen.getByRole('dialog', { name: 'Exportar sem criptografia?' });
    await user.click(within(dialog).getByRole('button', { name: 'Exportar em claro' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Digite a senha mestra.');
    expect(api.callsTo('POST', '/export')).toHaveLength(0);

    await user.type(within(dialog).getByLabelText(/Senha mestra/), 'senha errada qualquer');
    await user.click(within(dialog).getByRole('button', { name: 'Exportar em claro' }));
    expect(await within(dialog).findByText('A senha não confere.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Senha mestra/)).toHaveValue('');
    expect(screen.queryByText('C:\\dados\\exports\\2026-11-13')).not.toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/Senha mestra/), FAKE_PASSWORD);
    await user.click(within(dialog).getByRole('button', { name: 'Exportar em claro' }));
    expect(await screen.findByText('C:\\dados\\exports\\2026-11-13')).toBeInTheDocument();
    expect(
      screen.getByText('17 tabelas, 42 registros e 0 arquivos, sem criptografia.'),
    ).toBeInTheDocument();
    expect(api.callsTo('POST', '/export').map((call) => call.body)).toEqual([
      { password: 'senha errada qualquer' },
      { password: FAKE_PASSWORD },
    ]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    for (const storage of [localStorage, sessionStorage]) {
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index) ?? '';
        expect(`${key}=${storage.getItem(key) ?? ''}`).not.toContain(FAKE_PASSWORD);
      }
    }
  });

  it('backup: trocar a pasta pede a senha; caminho de rede é recusado no campo', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/configuracoes/backup');
    const dir = await screen.findByLabelText(/Pasta dos backups/);

    await user.type(dir, '\\\\atacante\\share');
    await user.click(screen.getByRole('button', { name: 'Salvar agenda' }));
    let dialog = screen.getByRole('dialog', { name: 'Confirmar a nova pasta' });
    await user.type(within(dialog).getByLabelText(/Senha mestra/), FAKE_PASSWORD);
    await user.click(within(dialog).getByRole('button', { name: 'Trocar a pasta' }));
    expect(
      await screen.findByText('A pasta de backup precisa ser um caminho absoluto.'),
    ).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.settings.backup.dir).toBeNull();

    await user.clear(dir);
    await user.type(dir, 'D:\\Backups');
    await user.click(screen.getByRole('button', { name: 'Salvar agenda' }));
    dialog = screen.getByRole('dialog', { name: 'Confirmar a nova pasta' });
    await user.type(within(dialog).getByLabelText(/Senha mestra/), 'senha errada qualquer');
    await user.click(within(dialog).getByRole('button', { name: 'Trocar a pasta' }));
    expect(await within(dialog).findByText('A senha não confere.')).toBeInTheDocument();
    expect(api.settings.backup.dir).toBeNull();

    await user.type(within(dialog).getByLabelText(/Senha mestra/), FAKE_PASSWORD);
    await user.click(within(dialog).getByRole('button', { name: 'Trocar a pasta' }));
    expect(await screen.findByText('Preferências salvas')).toBeInTheDocument();
    expect(api.settings.backup.dir).toBe('D:\\Backups');
    expect(api.callsTo('PATCH', '/settings').at(-1)?.body).toEqual({
      backup: { enabled: true, time: '03:00', keep: 14, dir: 'D:\\Backups' },
      password: FAKE_PASSWORD,
    });
  });

  it('tags: cria, e nome repetido mostra o conflito no campo', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/configuracoes/tags');
    expect(await screen.findByRole('heading', { name: 'Nenhuma tag ainda' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Nova tag' }));
    let dialog = screen.getByRole('dialog', { name: 'Nova tag' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Saúde{Enter}');
    expect(await screen.findByText('Tag criada')).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Tags' });
    expect(within(list).getByText('Saúde')).toBeInTheDocument();
    expect(api.callsTo('POST', '/tags')[0]?.body).toEqual({ name: 'Saúde', color: null });

    await user.click(screen.getByRole('button', { name: 'Nova tag' }));
    dialog = screen.getByRole('dialog', { name: 'Nova tag' });
    const name = within(dialog).getByLabelText('Nome');
    expect(name).toHaveValue('');
    await user.type(name, 'saúde{Enter}');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Já existe uma tag com esse nome. Escolha outro.',
    );
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(within(list).getAllByRole('listitem', { hidden: true })).toHaveLength(1);

    await user.type(name, ' mental{Enter}');
    expect(await within(list).findByText('saúde mental')).toBeInTheDocument();
  });

  it('tags: renomeia e exclui com confirmação', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.tags.push({
      id: api.id(),
      name: 'Casa',
      color: null,
      createdAt: api.now,
      updatedAt: api.now,
    });
    renderApp('/configuracoes/tags', { api });

    await user.click(await screen.findByRole('button', { name: 'Editar Casa' }));
    const name = within(screen.getByRole('dialog', { name: 'Editar tag' })).getByLabelText('Nome');
    expect(name).toHaveValue('Casa');
    await user.clear(name);
    await user.type(name, 'Lar{Enter}');
    expect(await screen.findByText('Tag alterada')).toBeInTheDocument();
    expect(api.tags[0]?.name).toBe('Lar');

    await user.click(await screen.findByRole('button', { name: 'Excluir Lar' }));
    const confirm = screen.getByRole('alertdialog', { name: 'Excluir a tag Lar?' });
    expect(api.tags).toHaveLength(1);
    await user.click(within(confirm).getByRole('button', { name: 'Excluir' }));
    expect(await screen.findByRole('heading', { name: 'Nenhuma tag ainda' })).toBeVisible();
    expect(api.tags).toHaveLength(0);
  });

  it('áreas da vida: cria e reordena com subir e descer', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/configuracoes/areas');
    for (const area of ['Saúde', 'Família']) {
      await user.click(await screen.findByRole('button', { name: 'Nova área' }));
      await user.type(
        within(screen.getByRole('dialog', { name: 'Nova área da vida' })).getByLabelText('Nome'),
        `${area}{Enter}`,
      );
      await screen.findByRole('button', { name: `Editar ${area}` });
    }
    const list = screen.getByRole('list', { name: 'Áreas da vida' });
    const names = () =>
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent);
    expect(names()).toEqual(['Saúde', 'Família']);
    expect(screen.getByRole('button', { name: 'Subir Saúde' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Descer Saúde' }));
    await waitFor(() => {
      expect(names()).toEqual(['Família', 'Saúde']);
    });
    expect(
      [...api.lifeAreas]
        .sort((a, b) => a.position - b.position)
        .map((area) => [area.name, area.position]),
    ).toEqual([
      ['Família', 0],
      ['Saúde', 1],
    ]);
  });

  it('sistema: versão e tarefas do agendador', async () => {
    const api = new FakeApi();
    api.jobs.push({
      id: api.id(),
      kind: 'backup.daily',
      status: 'failed',
      runAt: api.now + 3_600_000,
      attempts: 2,
      lastError: 'Disco cheio.',
      lockedAt: null,
      finishedAt: null,
      createdAt: api.now,
      updatedAt: api.now,
    });
    renderApp('/configuracoes/sistema', { api });
    expect(screen.getByText('0.0.0-teste')).toBeInTheDocument();
    expect(await screen.findByText('Backup diário')).toBeInTheDocument();
    expect(screen.getByText('Último erro: Disco cheio.')).toBeInTheDocument();
    expect(screen.getByText('Falhou')).toBeInTheDocument();
    expect(screen.getByText(/^Próxima execução: 13\/11\/2026, 13:00$/)).toBeInTheDocument();
  });

  it('seção desconhecida cai na página 404', () => {
    renderApp('/configuracoes/nao-existe');
    expect(screen.getByRole('heading', { name: 'Esta página não existe' })).toBeInTheDocument();
  });
});
