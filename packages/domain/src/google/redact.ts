const REDACTED = '[token]';

const PATTERNS: readonly { readonly pattern: RegExp; readonly replacement: string }[] = [
  { pattern: /\b(bearer)\s+[A-Za-z0-9._~+/=-]{8,}/giu, replacement: `$1 ${REDACTED}` },
  {
    pattern:
      /\b(access_token|refresh_token|id_token|client_secret|code_verifier|token|code)=([^&\s"'<>]+)/giu,
    replacement: `$1=${REDACTED}`,
  },
  {
    pattern:
      /("(?:access_token|refresh_token|id_token|client_secret|code_verifier)"\s*:\s*")[^"]*(")/giu,
    replacement: `$1${REDACTED}$2`,
  },
  // Formatos típicos de token do Google: `ya29.…` e `1//…`.
  { pattern: /\bya29\.[0-9A-Za-z._-]{8,}/gu, replacement: REDACTED },
  { pattern: /\b1\/\/[0-9A-Za-z._-]{16,}/gu, replacement: REDACTED },
];

export function redactToken(text: string): string {
  let output = text;
  for (const { pattern, replacement } of PATTERNS) {
    output = output.replace(pattern, replacement);
  }
  return output;
}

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

export function redactErrorText(error: unknown): string {
  if (error instanceof Error) {
    const name = /^[A-Za-z]{1,60}$/u.test(error.name) ? error.name : 'Error';
    return redactToken(`${name}: ${error.message}`);
  }
  return redactToken('Erro interno.');
}
