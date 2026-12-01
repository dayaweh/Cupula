import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { dateGuardRules } from './date-guard.ts';

async function lint(code: string, filePath: string) {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: [
      { files: ['**/*.ts', '**/*.tsx'], rules: {} },
      {
        files: ['**/*.test.ts', '**/*.test.tsx'],
        rules: { 'no-restricted-syntax': ['error', ...dateGuardRules] },
      },
    ],
  });
  const results = await eslint.lintText(code, { filePath });
  return results[0]?.messages ?? [];
}

describe('regra de lint contra a data real nos testes', () => {
  it('recusa Date.now() com mensagem em português pedindo o relógio fixo do setup', async () => {
    const messages = await lint('const agora = Date.now();\n', 'amostra.test.ts');
    expect(messages).toHaveLength(1);
    expect(messages[0]?.ruleId).toBe('no-restricted-syntax');
    expect(messages[0]?.message).toContain('relógio fixo do setup');
    expect(messages[0]?.message).toContain('vi.setSystemTime');
  });

  it('recusa new Date() sem argumento', async () => {
    const messages = await lint('const agora = new Date();\n', 'amostra.test.tsx');
    expect(messages).toHaveLength(1);
    expect(messages[0]?.ruleId).toBe('no-restricted-syntax');
    expect(messages[0]?.message).toContain('relógio fixo do setup');
  });

  it('recusa Date() chamado sem new, que também devolve a data real', async () => {
    const messages = await lint('const agora = Date();\n', 'amostra.test.ts');
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message).toContain('relógio fixo do setup');
  });

  it('recusa o relógio real lido por globalThis ou window', async () => {
    const messages = await lint(
      [
        'const a = globalThis.Date.now();',
        'const b = window.Date.now();',
        'const c = new globalThis.Date();',
        'const d = new window.Date();',
        'const e = globalThis.Date();',
        'const f = window.Date();',
        '',
      ].join('\n'),
      'amostra.test.ts',
    );
    expect(messages).toHaveLength(6);
  });

  it('recusa relógios que o Date falso não controla: Intl sem data, Temporal.Now e timeOrigin', async () => {
    const messages = await lint(
      [
        "const a = new Intl.DateTimeFormat('pt-BR').format();",
        "const b = new Intl.DateTimeFormat('pt-BR').formatToParts();",
        'const c = Temporal.Now.instant();',
        'const d = performance.timeOrigin;',
        '',
      ].join('\n'),
      'amostra.test.ts',
    );
    expect(messages).toHaveLength(4);
  });

  it('aceita Intl formatando um instante explícito', async () => {
    const messages = await lint(
      "const texto = new Intl.DateTimeFormat('pt-BR').format(new Date(0));\n",
      'amostra.test.ts',
    );
    expect(messages).toEqual([]);
  });

  it('aceita instante explícito e performance.now()', async () => {
    const messages = await lint(
      'const agora = new Date(0);\nconst medida = performance.now();\n',
      'amostra.test.ts',
    );
    expect(messages).toEqual([]);
  });

  it('não vale fora de arquivo de teste', async () => {
    const messages = await lint('const agora = Date.now();\n', 'amostra.ts');
    expect(messages).toEqual([]);
  });
});
