import { describe, expect, it } from 'vitest';
import { createLineLogger } from './logger.ts';

const DENIED = ['body', 'cookie', 'password', 'token', 'authorization', 'secret', 'passphrase'];

describe('logger de linha', () => {
  it('descarta as chaves sensíveis se chegarem em tempo de execução', () => {
    const lines: string[] = [];
    const logger = createLineLogger(
      (line) => {
        lines.push(line);
      },
      () => 0,
    );

    logger.info('teste', {
      requestId: 'req-1',
      status: 200,
      body: 'corpo',
      cookie: 'sessao',
      password: 'senha',
      token: 'segredo',
      authorization: 'Bearer',
      secret: 'chave',
      passphrase: 'frase',
    } as never);

    const [line] = lines;
    expect(line).toBeDefined();
    const parsed: unknown = JSON.parse(line ?? '');
    expect(parsed).toMatchObject({
      level: 'info',
      message: 'teste',
      requestId: 'req-1',
      status: 200,
    });
    for (const key of DENIED) {
      expect(parsed).not.toHaveProperty(key);
    }
  });
});
