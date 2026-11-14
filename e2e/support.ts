/** Constantes compartilhadas entre a configuração do Playwright e os testes. */
export const PORT = 4450;
export const BASE_URL = `http://cupula.localhost:${PORT}`;

/** Senha mestra dos testes e2e. Vai para o banco temporário, nunca para o `data/` real. */
export const PASSWORD = 'senha mestra de teste 2026';
export const SHORT_PASSWORD = 'curta';

/** Cabeçalhos que o servidor exige numa alteração (CSRF) quando a chamada não é do front. */
export const CHANGE_HEADERS = {
  Origin: BASE_URL,
  'X-Cupula-Request': '1',
} as const;

/** Pasta de dados da execução, criada pela configuração do Playwright. */
export function dataDir(): string {
  const dir = process.env.CUPULA_E2E_DATA_DIR;
  if (dir === undefined || dir === '') {
    throw new Error('CUPULA_E2E_DATA_DIR não foi definida pela configuração do Playwright.');
  }
  return dir;
}
