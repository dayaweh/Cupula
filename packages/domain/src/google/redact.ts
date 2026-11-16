/**
 * Redação de segredo em texto de erro/log (contrato da fase 3, 6.4).
 *
 * A regra da casa é "nenhum token em log, erro, notificação, `activity_log` ou
 * `jobs.last_error`". Esta função é a rede de baixo: recebe um texto qualquer (mensagem de
 * exceção, linha de log, corpo de erro) e substitui por `[token]` o que tiver forma de
 * token, sem tocar no resto. É idempotente: aplicar de novo não muda o resultado.
 */

const REDACTED = '[token]';

const PATTERNS: readonly { readonly pattern: RegExp; readonly replacement: string }[] = [
  // Cabeçalho `Authorization: Bearer …` (e variações de caixa).
  { pattern: /\b(bearer)\s+[A-Za-z0-9._~+/=-]{8,}/giu, replacement: `$1 ${REDACTED}` },
  // Parâmetro de formulário ou query string com nome sensível.
  {
    pattern:
      /\b(access_token|refresh_token|id_token|client_secret|code_verifier|token|code)=([^&\s"'<>]+)/giu,
    replacement: `$1=${REDACTED}`,
  },
  // Campo de JSON com nome sensível.
  {
    pattern:
      /("(?:access_token|refresh_token|id_token|client_secret|code_verifier)"\s*:\s*")[^"]*(")/giu,
    replacement: `$1${REDACTED}$2`,
  },
  // Formatos típicos de token do Google: `ya29.…` e `1//…`.
  { pattern: /\bya29\.[0-9A-Za-z._-]{8,}/gu, replacement: REDACTED },
  { pattern: /\b1\/\/[0-9A-Za-z._-]{16,}/gu, replacement: REDACTED },
];

/** Substitui tokens por `[token]`; texto sem token volta igual. */
export function redactToken(text: string): string {
  let output = text;
  for (const { pattern, replacement } of PATTERNS) {
    output = output.replace(pattern, replacement);
  }
  return output;
}

/** Interface mínima de log que a redação precisa (mesma forma de `ctx.Logger`). */
export interface RedactableLogger {
  info(message: string, fields?: Readonly<Record<string, string | number | boolean>>): void;
  warn(message: string, fields?: Readonly<Record<string, string | number | boolean>>): void;
  error(message: string, fields?: Readonly<Record<string, string | number | boolean>>): void;
}

function redactFields(
  fields: Readonly<Record<string, string | number | boolean>> | undefined,
): Readonly<Record<string, string | number | boolean>> | undefined {
  if (fields === undefined) {
    return undefined;
  }
  const output: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(fields)) {
    output[key] = typeof value === 'string' ? redactToken(value) : value;
  }
  return output;
}

/**
 * Envolve um logger aplicando a redação ao texto e aos campos de texto (contrato 6.4 e
 * SEG-3-07). É a rede de baixo do motor: o formato do log já exclui token, mas uma mensagem de
 * exceção de biblioteca não passa pelo formato — e passa por aqui.
 */
export function createRedactingLogger(logger: RedactableLogger): RedactableLogger {
  return {
    info(message, fields) {
      const clean = redactFields(fields);
      if (clean === undefined) {
        logger.info(redactToken(message));
      } else {
        logger.info(redactToken(message), clean);
      }
    },
    warn(message, fields) {
      const clean = redactFields(fields);
      if (clean === undefined) {
        logger.warn(redactToken(message));
      } else {
        logger.warn(redactToken(message), clean);
      }
    },
    error(message, fields) {
      const clean = redactFields(fields);
      if (clean === undefined) {
        logger.error(redactToken(message));
      } else {
        logger.error(redactToken(message), clean);
      }
    },
  };
}

/**
 * Junta o erro num texto seguro para `jobs.last_error`/log: a mensagem passa pela redação e
 * o nome da exceção fica só quando é um nome simples (sem caminho nem conteúdo).
 */
export function redactErrorText(error: unknown): string {
  if (error instanceof Error) {
    const name = /^[A-Za-z]{1,60}$/u.test(error.name) ? error.name : 'Error';
    return redactToken(`${name}: ${error.message}`);
  }
  return redactToken('Erro interno.');
}
