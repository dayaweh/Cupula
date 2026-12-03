export const PORT = 4450;
export const BASE_URL = `http://cupula.localhost:${PORT}`;

export const NOTES_VISUAL_PORT = 4451;
export const NOTES_VISUAL_BASE_URL = `http://cupula.localhost:${NOTES_VISUAL_PORT}`;

export const VIAGENS_VISUAL_PORT = 4465;
export const VIAGENS_VISUAL_BASE_URL = `http://cupula.localhost:${VIAGENS_VISUAL_PORT}`;

export const FINANCAS_VISUAL_PORT = 4468;
export const FINANCAS_VISUAL_BASE_URL = `http://cupula.localhost:${FINANCAS_VISUAL_PORT}`;

export const PROJETOS_VISUAL_PORT = 4469;
export const PROJETOS_VISUAL_BASE_URL = `http://cupula.localhost:${PROJETOS_VISUAL_PORT}`;

export const PESSOAS_VISUAL_PORT = 4470;
export const PESSOAS_VISUAL_BASE_URL = `http://cupula.localhost:${PESSOAS_VISUAL_PORT}`;

export const HOJE_VISUAL_PORT = 4471;
export const HOJE_VISUAL_BASE_URL = `http://cupula.localhost:${HOJE_VISUAL_PORT}`;

export const PASSWORD = 'senha mestra de teste 2026';
export const SHORT_PASSWORD = 'curta';

export const CHANGE_HEADERS: { readonly Origin: string; readonly 'X-Cupula-Request': string } = {
  get Origin(): string {
    const origin = process.env.CUPULA_E2E_ORIGIN?.trim() ?? '';
    return origin === '' ? BASE_URL : origin;
  },
  'X-Cupula-Request': '1',
};

export function dataDir(): string {
  const dir = process.env.CUPULA_E2E_DATA_DIR;
  if (dir === undefined || dir === '') {
    throw new Error('CUPULA_E2E_DATA_DIR não foi definida pela configuração do Playwright.');
  }
  return dir;
}

export function notesVisualDataDir(): string {
  const dir = process.env.CUPULA_E2E_NOTES_DATA_DIR;
  if (dir === undefined || dir === '') {
    throw new Error('CUPULA_E2E_NOTES_DATA_DIR não foi definida pela configuração do Playwright.');
  }
  return dir;
}
