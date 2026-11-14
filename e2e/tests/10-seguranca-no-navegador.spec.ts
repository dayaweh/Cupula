import { expect, test } from './fixtures.ts';
import { expectHome, signIn } from './helpers.ts';

test.describe('segurança no navegador', () => {
  test('páginas do app sem erro de console, sem violação de CSP e sem requisição externa', async ({
    page,
  }) => {
    await signIn(page);

    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    const headers = response?.headers() ?? {};
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('no-referrer');
    await expectHome(page);

    // O cookie de sessão é o combinado na ADR 0003.
    const cookies = await page.context().cookies();
    const session = cookies.find((cookie) => cookie.name === '__Host-cupula_session');
    expect(session, 'cookie de sessão').toBeDefined();
    expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });

    const pages: { path: string; level: 1 | 2; name: string | RegExp }[] = [
      { path: '/', level: 1, name: /^(Bom dia|Boa tarde|Boa noite)\.$/ },
      { path: '/configuracoes/aparencia', level: 2, name: 'Aparência' },
      { path: '/configuracoes/seguranca', level: 2, name: 'Segurança' },
      { path: '/configuracoes/backup', level: 2, name: 'Backup' },
      { path: '/configuracoes/exportar', level: 2, name: 'Exportar dados' },
      { path: '/configuracoes/areas', level: 2, name: 'Áreas da vida' },
      { path: '/configuracoes/tags', level: 2, name: 'Tags' },
      { path: '/configuracoes/privacidade', level: 2, name: 'Privacidade e conexões' },
      { path: '/configuracoes/sistema', level: 2, name: 'Sistema' },
      { path: '/atividades', level: 1, name: 'Atividades' },
      { path: '/styleguide', level: 1, name: 'Guia de estilo' },
      { path: '/calendario', level: 1, name: 'Calendário' },
      { path: '/nao-existe', level: 2, name: 'Esta página não existe' },
    ];

    for (const item of pages) {
      await page.goto(item.path);
      await expect(
        page.getByRole('heading', { level: item.level, name: item.name, exact: true }),
      ).toBeVisible();
      if (item.path === '/') {
        await expect(page.getByRole('region', { name: 'Lembretes' })).toBeVisible();
      }
    }
  });
});

test.describe('redirecionamento para o nome canônico', () => {
  // A requisição inicial vai para o apelido; é a única que sai de cupula.localhost.
  test.use({ externalHosts: ['127.0.0.1', 'localhost'] });

  test('127.0.0.1 e localhost recebem 308 para cupula.localhost', async ({ page }) => {
    await signIn(page);

    const first = await page.goto('http://127.0.0.1:4450/');
    expect(first?.status()).toBe(200);
    expect(page.url()).toBe('http://cupula.localhost:4450/');
    await expectHome(page);

    await page.goto('http://localhost:4450/atividades');
    expect(page.url()).toBe('http://cupula.localhost:4450/atividades');
    await expect(page.getByRole('heading', { level: 1, name: 'Atividades' })).toBeVisible();
  });
});
