import path from 'node:path';
import { ValidationError } from './errors.ts';

/** Plataforma cujas regras de caminho valem. Os testes passam a outra para cobrir as duas. */
export type PathPlatform = 'win32' | 'posix';

const INVALID_MESSAGE =
  'A pasta de backup precisa ser um caminho absoluto deste computador, com letra de unidade no Windows (ex.: D:\\Backups\\Cupula).';

// Caractere de controle ou de formatação invisível (inclui NUL e os de direção do texto).
const CONTROL = /[\p{Cc}\p{Cf}]/u;
// No Windows: letra de unidade, dois-pontos e separador. Barra dupla (UNC, `\\?\`, `\\.\`),
// raiz sem unidade (`\pasta`) e caminho relativo à unidade (`C:pasta`) não casam.
const WINDOWS_DRIVE_ROOT = /^[A-Za-z]:[\\/]/;
// Caracteres que o Windows não aceita em nome de pasta (o `:` também barra fluxos alternativos).
const WINDOWS_FORBIDDEN = /[<>:"|?*]/;
// Nomes de dispositivo: valem com qualquer extensão e espaços no fim (`NUL.txt`, `con `).
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)$/i;

function fail(): never {
  throw new ValidationError(INVALID_MESSAGE);
}

function checkWindows(value: string): string {
  if (!WINDOWS_DRIVE_ROOT.test(value)) {
    fail();
  }
  const segments = value.slice(3).split(/[\\/]/);
  for (const [index, segment] of segments.entries()) {
    if (segment === '') {
      // Só a barra final é tolerada; `C:\a\\b` não.
      if (index === segments.length - 1) {
        continue;
      }
      fail();
    }
    if (segment === '.' || segment === '..') {
      fail();
    }
    if (WINDOWS_FORBIDDEN.test(segment)) {
      fail();
    }
    // O Windows apaga ponto e espaço no fim do nome: o caminho gravado não seria o usado.
    if (/[. ]$/.test(segment)) {
      fail();
    }
    const stem = segment.split('.')[0]?.trimEnd() ?? '';
    if (WINDOWS_DEVICE.test(stem)) {
      fail();
    }
  }
  const normalized = path.win32.normalize(value);
  return normalized.length > 3 ? normalized.replace(/\\+$/, '') : normalized;
}

function checkPosix(value: string): string {
  // `//x` tem sentido próprio em alguns sistemas (rede); só uma barra no começo.
  if (!value.startsWith('/') || value.startsWith('//')) {
    fail();
  }
  const segments = value.slice(1).split('/');
  for (const [index, segment] of segments.entries()) {
    if (segment === '' && index !== segments.length - 1) {
      fail();
    }
    if (segment === '.' || segment === '..') {
      fail();
    }
  }
  const normalized = path.posix.normalize(value);
  return normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized;
}

/**
 * Confere a pasta de backup escolhida pela pessoa e devolve a forma normalizada. Aceita só
 * caminho absoluto local: com letra de unidade no Windows, começando em `/` nos outros.
 * Recusa caminho de rede (UNC), prefixos `\\?\` e `\\.\`, relativo, sem unidade, com `.` ou
 * `..`, com caractere de controle e com nome de dispositivo reservado. Função pura: não
 * toca no disco.
 */
export function validateBackupDir(
  value: string,
  platform: PathPlatform = process.platform === 'win32' ? 'win32' : 'posix',
): string {
  if (value.length === 0 || value !== value.trim() || CONTROL.test(value)) {
    fail();
  }
  return platform === 'win32' ? checkWindows(value) : checkPosix(value);
}
