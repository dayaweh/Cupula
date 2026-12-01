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
