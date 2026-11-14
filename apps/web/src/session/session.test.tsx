import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FAKE_PASSWORD, FakeApi } from '../test/fake-api.ts';
import { renderApp } from '../test/render-app.tsx';

const GREETING = /^(Bom dia|Boa tarde|Boa noite)\.$/;
/** Os `waitFor` de foco esperam efeitos e diálogos do Radix: 10 s cobrem a suíte inteira. */
const FOCUS_TIMEOUT = { timeout: 10_000 };

function apiIn(state: Partial<Pick<FakeApi, 'state' | 'authenticated' | 'locked'>>): FakeApi {
  return Object.assign(new FakeApi(), state);
}

/** Chaves e valores guardados, em sequência. */
function storedEntries(storage: Storage): string[] {
  const entries: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key !== null) entries.push(key, storage.getItem(key) ?? '');
  }
  return entries;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('portão de sessão', () => {
  it('mostra o carregamento enquanto consulta o servidor', () => {
    renderApp('/', { gate: true });
    expect(screen.getByRole('status', { name: 'Abrindo a Cúpula' })).toBeInTheDocument();
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
  });

  it('uninitialized: leva às boas-vindas para criar a senha', async () => {
    const { api } = renderApp('/', {
      gate: true,
      api: apiIn({ state: 'uninitialized', authenticated: false }),
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Boas-vindas à Cúpula' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Não existe recuperação de senha')).toBeInTheDocument();
    // Nenhuma rota protegida é chamada antes de haver sessão.
    expect(api.calls.map((call) => call.path)).toEqual(['/status']);
  });

  it('sealed: leva à tela Entrar', async () => {
    renderApp('/', { gate: true, api: apiIn({ state: 'sealed', authenticated: false }) });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Que bom ver você' }),
    ).toBeVisible();
    expect(screen.getByLabelText('Senha mestra')).toHaveFocus();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  it('aberto, mas sem sessão: também leva à tela Entrar', async () => {
    renderApp('/financas', { gate: true, api: apiIn({ authenticated: false }) });
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Finanças' })).not.toBeInTheDocument();
  });

  it('sessão bloqueada: mostra Desbloquear por cima da casca', async () => {
    renderApp('/', { gate: true, api: apiIn({ locked: true }) });
    const dialog = await screen.findByRole('dialog', { name: 'Sessão bloqueada' });
    expect(within(dialog).getByRole('button', { name: 'Desbloquear' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Sair' })).toBeInTheDocument();
  });

  it('sessão válida: monta a casca', async () => {
    renderApp('/', { gate: true });
    expect(await screen.findByRole('heading', { level: 1, name: GREETING })).toBeInTheDocument();
    expect(screen.getByRole('complementary')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('servidor fora do ar: estado de erro com "tentar de novo"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.offline = true;
    renderApp('/', { gate: true, api });
    expect(await screen.findByRole('heading', { name: 'A Cúpula não respondeu' })).toBeVisible();

    api.offline = false;
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('heading', { level: 1, name: GREETING })).toBeInTheDocument();
  });
});

describe('criar a senha mestra', () => {
  async function openSetup() {
    const user = userEvent.setup();
    const view = renderApp('/', {
      gate: true,
      api: apiIn({ state: 'uninitialized', authenticated: false }),
    });
    await screen.findByRole('heading', { name: 'Boas-vindas à Cúpula' });
    return { user, ...view };
  }

  it('recusa senha curta, com o erro ligado ao campo', async () => {
    const { user, api } = await openSetup();
    const password = screen.getByLabelText('Senha mestra');
    await user.type(password, 'curta');
    expect(screen.getByText('Faltam 5 caracteres.')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Criar senha e entrar' }));

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('A senha precisa ter no mínimo 10 caracteres.');
    expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(password.getAttribute('aria-describedby')).toContain(alert.id);
    expect(password).toHaveFocus();
    expect(api.callsTo('POST', '/auth/setup')).toHaveLength(0);
  });

  it('recusa confirmação diferente', async () => {
    const { user, api } = await openSetup();
    await user.type(screen.getByLabelText('Senha mestra'), FAKE_PASSWORD);
    await user.type(screen.getByLabelText('Repita a senha'), `${FAKE_PASSWORD}!`);
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Criar senha e entrar' }));

    expect(screen.getByRole('alert')).toHaveTextContent('As duas senhas não são iguais.');
    expect(screen.getByLabelText('Repita a senha')).toHaveFocus();
    expect(api.callsTo('POST', '/auth/setup')).toHaveLength(0);
  });

  it('exige a caixa "entendi que não há como recuperar"', async () => {
    const { user, api } = await openSetup();
    await user.type(screen.getByLabelText('Senha mestra'), FAKE_PASSWORD);
    await user.type(screen.getByLabelText('Repita a senha'), FAKE_PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Criar senha e entrar' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Marque a caixa para continuar.');
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-invalid', 'true');
    expect(api.callsTo('POST', '/auth/setup')).toHaveLength(0);
  });

  it('mostra e oculta a senha', async () => {
    const { user } = await openSetup();
    const password = screen.getByLabelText('Senha mestra');
    expect(password).toHaveAttribute('type', 'password');
    await user.click(screen.getAllByRole('button', { name: 'Mostrar senha' })[0] ?? password);
    expect(password).toHaveAttribute('type', 'text');
    expect(screen.getAllByRole('button', { name: 'Ocultar senha' })).toHaveLength(2);
  });

  it('cria a senha e entra na casca', async () => {
    const { user, api } = await openSetup();
    await user.type(screen.getByLabelText('Senha mestra'), FAKE_PASSWORD);
    expect(screen.getByText('Ótimo comprimento.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Repita a senha'), FAKE_PASSWORD);
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Criar senha e entrar' }));

    expect(await screen.findByRole('heading', { level: 1, name: GREETING })).toBeInTheDocument();
    expect(api.callsTo('POST', '/auth/setup')[0]?.body).toEqual({ password: FAKE_PASSWORD });
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveFocus();
    }, FOCUS_TIMEOUT);
  });
});

describe('entrar', () => {
  it('senha errada: erro genérico, campo limpo, e depois entra com a certa', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/', {
      gate: true,
      api: apiIn({ state: 'sealed', authenticated: false }),
    });
    const password = await screen.findByLabelText('Senha mestra');
    await user.type(password, 'senha errada mesmo{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível autenticar. Confira a senha e tente de novo.',
    );
    expect(password).toHaveValue('');
    expect(password).toHaveFocus();

    await user.type(password, `${FAKE_PASSWORD}{Enter}`);
    expect(await screen.findByRole('heading', { level: 1, name: GREETING })).toBeInTheDocument();
    expect(api.callsTo('POST', '/auth/login')).toHaveLength(2);
  });

  it('429: contagem regressiva com o botão desabilitado até poder tentar de novo', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    const api = apiIn({ state: 'sealed', authenticated: false });
    api.retryAfterSeconds = 30;
    renderApp('/', { gate: true, api });

    await user.type(await screen.findByLabelText('Senha mestra'), `${FAKE_PASSWORD}{Enter}`);
    const waiting = await screen.findByRole('button', { name: 'Aguarde 0:30' });
    expect(waiting).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Muitas tentativas seguidas. Aguarde a contagem para tentar de novo.',
    );

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByRole('button', { name: /^Aguarde 0:(20|19)$/ })).toBeDisabled();
    // Enter no campo não fura a espera.
    await user.type(screen.getByLabelText('Senha mestra'), `${FAKE_PASSWORD}{Enter}`);
    expect(api.callsTo('POST', '/auth/login')).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(21_000);
    });
    const submit = screen.getByRole('button', { name: 'Entrar' });
    expect(submit).toBeEnabled();

    api.retryAfterSeconds = null;
    await user.click(submit);
    expect(await screen.findByRole('heading', { level: 1, name: GREETING })).toBeInTheDocument();
  });
});

describe('bloqueio', () => {
  it('423 no meio do uso abre Desbloquear e volta à mesma tela', async () => {
    const user = userEvent.setup();
    await import('../pages/activity.tsx');
    const api = new FakeApi();
    api.addReminder('Regar as plantas', api.now + 3_600_000);
    api.log('create', 'reminder', api.reminders[0]?.id ?? '', 'Lembrete criado');
    renderApp('/atividades', { api });
    const undo = await screen.findByRole('button', { name: 'Desfazer: Lembrete criado' });

    // O servidor bloqueou por inatividade; o cliente só descobre na próxima chamada.
    api.locked = true;
    await user.click(undo);

    const dialog = await screen.findByRole('dialog', { name: 'Sessão bloqueada' });
    const password = within(dialog).getByLabelText('Senha mestra');
    await waitFor(() => {
      expect(password).toHaveFocus();
    }, FOCUS_TIMEOUT);
    // Nada de toast de erro: a tela de bloqueio já explica.
    expect(screen.queryByText('Não deu para desfazer')).not.toBeInTheDocument();

    await user.type(password, 'senha errada mesmo{Enter}');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Não foi possível autenticar.',
    );
    expect(screen.getByRole('dialog', { name: 'Sessão bloqueada' })).toBeInTheDocument();

    await user.type(password, `${FAKE_PASSWORD}{Enter}`);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Atividades' })).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Desfazer: Lembrete criado' }),
    ).toBeInTheDocument();
  });

  it('"Bloquear agora" pelo menu da sessão, e "Sair" pela tela de bloqueio', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/pessoas');
    await user.click(screen.getByRole('button', { name: 'Sessão' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Bloquear agora' }));

    const dialog = await screen.findByRole('dialog', { name: 'Sessão bloqueada' });
    expect(api.callsTo('POST', '/auth/lock')).toHaveLength(1);
    expect(api.locked).toBe(true);

    await user.click(within(dialog).getByRole('button', { name: 'Sair' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Que bom ver você' }),
    ).toBeVisible();
    expect(api.callsTo('POST', '/auth/logout')).toHaveLength(1);
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  it('"Bloquear agora" e "Sair" também estão na paleta de comandos', async () => {
    const user = userEvent.setup();
    const { api } = renderApp();
    await user.keyboard('{Control>}k{/Control}');
    const palette = screen.getByRole('dialog', { name: 'Paleta de comandos' });
    expect(within(palette).getByRole('option', { name: 'Bloquear agora' })).toBeInTheDocument();
    await user.keyboard('sair{Enter}');

    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    expect(api.authenticated).toBe(false);
  });

  it('401 em qualquer chamada leva à tela Entrar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addReminder('Pagar o aluguel', api.now + 3_600_000);
    renderApp('/', { api });
    const done = await screen.findByRole('button', { name: 'Concluir: Pagar o aluguel' });

    api.authenticated = false;
    await user.click(done);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Que bom ver você' }),
    ).toBeVisible();
  });
});

describe('a senha nunca vai para o armazenamento do navegador', () => {
  it('em nenhum fluxo: criar, entrar errado, entrar, bloquear, desbloquear e trocar', async () => {
    const written: string[] = [];
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      written.push(key, value);
    });
    const user = userEvent.setup();
    const newPassword = 'outra frase bem comprida';
    const wrongPassword = 'senha errada e secreta';
    const { api, router } = renderApp('/', {
      gate: true,
      api: apiIn({ state: 'uninitialized', authenticated: false }),
    });

    // Criar a senha.
    await user.type(await screen.findByLabelText('Senha mestra'), FAKE_PASSWORD);
    await user.type(screen.getByLabelText('Repita a senha'), FAKE_PASSWORD);
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Criar senha e entrar' }));
    await screen.findByRole('heading', { level: 1, name: GREETING });

    // Bloquear e desbloquear.
    await user.click(screen.getByRole('button', { name: 'Sessão' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Bloquear agora' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sessão bloqueada' });
    await user.type(within(dialog).getByLabelText('Senha mestra'), `${FAKE_PASSWORD}{Enter}`);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Trocar a senha.
    await import('../pages/settings/settings-page.tsx');
    await act(() => router.navigate('/configuracoes/seguranca'));
    await user.type(await screen.findByLabelText('Senha atual'), FAKE_PASSWORD);
    await user.type(screen.getByLabelText('Nova senha'), newPassword);
    await user.type(screen.getByLabelText('Repita a nova senha'), newPassword);
    await user.click(screen.getByRole('button', { name: 'Trocar senha' }));
    await screen.findByText('Senha mestra trocada');

    // Sair, errar a senha e entrar.
    await user.click(screen.getByRole('button', { name: 'Sessão' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Sair' }));
    const password = await screen.findByLabelText('Senha mestra');
    await user.type(password, `${wrongPassword}{Enter}`);
    await screen.findByRole('alert');
    await user.type(password, `${FAKE_PASSWORD}{Enter}`);
    await screen.findByRole('heading', { level: 1, name: 'Configurações' });

    expect(api.callsTo('POST', '/auth/setup')).toHaveLength(1);
    expect(api.callsTo('POST', '/auth/unlock')).toHaveLength(1);
    expect(api.callsTo('POST', '/auth/change-password')).toHaveLength(1);
    expect(api.callsTo('POST', '/auth/login')).toHaveLength(2);

    setItem.mockRestore();
    const stored = [
      ...written,
      ...storedEntries(window.localStorage),
      ...storedEntries(window.sessionStorage),
    ].join('\n');
    const secrets = [FAKE_PASSWORD, newPassword, wrongPassword];
    for (const secret of secrets) {
      expect(stored).not.toContain(secret);
      expect(window.location.href).not.toContain(encodeURIComponent(secret));
      expect(document.cookie).not.toContain(secret);
      // A senha também não fica em campo nenhum depois de enviada.
      expect(document.body.innerHTML).not.toContain(secret);
    }
    // Só as chamadas de autenticação levaram senha, e só no corpo.
    for (const call of api.calls) {
      const carriesSecret = secrets.some((secret) => (call.rawBody ?? '').includes(secret));
      expect(carriesSecret).toBe(call.path.startsWith('/auth/') && call.rawBody !== '{}');
      expect(call.query.toString()).not.toContain('senha');
    }
  });
});
