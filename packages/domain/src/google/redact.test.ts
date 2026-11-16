import { describe, expect, it } from 'vitest';
import { createRedactingLogger, redactErrorText, redactToken } from './redact.ts';

/**
 * Redação de token em erro/log (contrato da fase 3, 2.3 e 6.4).
 */

describe('redactToken (6.4)', () => {
  it('redige o cabeçalho Bearer', () => {
    expect(redactToken('Authorization: Bearer ya29.abcdefghijklmnop')).toBe(
      'Authorization: Bearer [token]',
    );
    expect(redactToken('authorization: bearer abcdefgh')).toBe('authorization: bearer [token]');
  });

  it('redige parâmetro de formulário e query string', () => {
    expect(redactToken('access_token=abc123&expires_in=3600')).toBe(
      'access_token=[token]&expires_in=3600',
    );
    expect(redactToken('refresh_token=1//0gabcdefghijklmnop')).toBe('refresh_token=[token]');
    expect(redactToken('client_secret=segredo')).toBe('client_secret=[token]');
    expect(redactToken('code=code_1&state=abc')).toBe('code=[token]&state=abc');
    expect(redactToken('token=test-refresh-1')).toBe('token=[token]');
  });

  it('redige campo de JSON', () => {
    expect(redactToken('{"access_token":"abc","ok":true}')).toBe(
      '{"access_token":"[token]","ok":true}',
    );
    expect(redactToken('{"refresh_token": "abc"}')).toBe('{"refresh_token": "[token]"}');
  });

  it('redige os formatos típicos de token do Google', () => {
    expect(redactToken('token ya29.a0AfH6SMBx123456789')).toBe('token [token]');
    expect(redactToken('token 1//0gAbCdEfGhIjKlMnOpQrSt')).toBe('token [token]');
  });

  it('texto sem token volta igual', () => {
    const text = 'network: sem conexão com o Google';
    expect(redactToken(text)).toBe(text);
    expect(redactToken('')).toBe('');
  });

  it('é idempotente', () => {
    for (const text of [
      'Authorization: Bearer abcdefgh',
      'access_token=abc&x=1',
      '{"refresh_token":"abc"}',
      'token ya29.abcdefghijklmnop',
    ]) {
      const once = redactToken(text);
      expect(redactToken(once)).toBe(once);
    }
  });

  it('redactErrorText junta nome e mensagem sem vazar token', () => {
    const text = redactErrorText(new Error('falhou com access_token=abc123'));
    expect(text).toBe('Error: falhou com access_token=[token]');
    expect(redactErrorText('string solta')).toBe('Erro interno.');
  });
});

describe('createRedactingLogger (SEG-3-07)', () => {
  it('redige mensagem e campos de texto antes de entregar ao log', () => {
    const lines: string[] = [];
    const logger = createRedactingLogger({
      info: (message, fields) => lines.push(`info ${message} ${JSON.stringify(fields ?? {})}`),
      warn: (message, fields) => lines.push(`warn ${message} ${JSON.stringify(fields ?? {})}`),
      error: (message, fields) => lines.push(`error ${message} ${JSON.stringify(fields ?? {})}`),
    });

    logger.warn('falhou com Bearer ya29.a0AfH6SMBx123456789', {
      code: 'network',
      detail: 'access_token=abc123',
      attempts: 2,
    });
    const raw = lines.join('\n');
    expect(raw).toContain('Bearer [token]');
    expect(raw).toContain('access_token=[token]');
    expect(raw).toContain('network');
    expect(raw).toContain('2');
    expect(raw).not.toContain('ya29.');
  });
});
