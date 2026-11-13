import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Zero cor fixa fora dos tokens. Varre o código do design system e do app e
 * falha se achar hex, função de cor, nome de cor ou classe da paleta padrão do
 * Tailwind. O único arquivo que pode ter cor é `tokens.css`.
 */

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SCAN_DIRS = ['packages/ui/src', 'apps/web/src'];
const TOKENS_FILE = 'packages/ui/src/styles/tokens.css';
const EXTENSIONS = new Set(['.ts', '.tsx', '.css']);

const NAMED_COLORS =
  'white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|gold|brown|beige|ivory|' +
  'navy|teal|aqua|cyan|magenta|fuchsia|lime|maroon|olive|indigo|violet|coral|salmon|crimson|' +
  'tomato|khaki|lavender|tan|turquoise|orchid|plum|linen|snow|whitesmoke|gainsboro|' +
  'aliceblue|ghostwhite|darkgray|darkgrey|lightgray|lightgrey|dimgray|slategray|rebeccapurple';

const TAILWIND_HUES =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|' +
  'indigo|violet|purple|fuchsia|pink|rose';

const TAILWIND_PREFIXES =
  'bg|text|border|border-[trblxyse]|ring|ring-offset|outline|fill|stroke|from|via|to|shadow|' +
  'inset-shadow|drop-shadow|decoration|divide|accent|caret|placeholder';

const RULES: readonly { name: string; pattern: RegExp }[] = [
  // #rgb, #rgba, #rrggbb, #rrggbbaa (âncoras e ids nunca são só dígitos hex nesses tamanhos aqui).
  { name: 'cor em hexadecimal', pattern: /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/i },
  {
    name: 'função de cor',
    pattern:
      /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(\s*(?!var\()[\d.+-]|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i,
  },
  {
    name: 'classe da paleta padrão do Tailwind',
    pattern: new RegExp(
      `(?<![\\w-])(?:${TAILWIND_PREFIXES})-(?:(?:${TAILWIND_HUES})-(?:50|[1-9]00|950)|white|black)(?![\\w-])`,
    ),
  },
  {
    name: 'nome de cor em propriedade CSS ou atributo',
    pattern: new RegExp(
      `(?:color|background|background-color|backgroundColor|border-color|borderColor|fill|stroke|stop-color|stopColor|flood-color|floodColor|outline-color|caret-color)\\s*[:=]\\s*\\{?\\s*["'\`]?\\s*(?:${NAMED_COLORS})\\b`,
      'i',
    ),
  },
  {
    name: 'nome de cor como valor de classe arbitrária',
    pattern: new RegExp(`\\[(?:color:)?(?:${NAMED_COLORS})\\]`, 'i'),
  },
];

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full);
    return EXTENSIONS.has(path.extname(entry.name)) ? [full] : [];
  });
}

function toPosix(file: string): string {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

function findViolations(source: string): string[] {
  return source
    .split('\n')
    .flatMap((line, index) =>
      RULES.filter((rule) => rule.pattern.test(line)).map(
        (rule) => `linha ${index + 1}: ${rule.name}: ${line.trim().slice(0, 120)}`,
      ),
    );
}

const files = SCAN_DIRS.flatMap((dir) => listFiles(path.join(ROOT, dir)))
  .map((file) => ({ file, relative: toPosix(file) }))
  // Este arquivo descreve as cores proibidas, então as contém por definição.
  .filter(
    ({ relative }) => relative !== TOKENS_FILE && !relative.endsWith('no-fixed-colors.test.ts'),
  );

describe('zero cor fixa fora dos tokens', () => {
  it('encontra os arquivos do design system e do app', () => {
    expect(files.length).toBeGreaterThan(20);
    expect(files.some(({ relative }) => relative.endsWith('components/button.tsx'))).toBe(true);
    expect(files.some(({ relative }) => relative.endsWith('styles/base.css'))).toBe(true);
    expect(files.some(({ relative }) => relative.endsWith('shell/app-shell.tsx'))).toBe(true);
  });

  it('o detector pega os casos que deve pegar', () => {
    const bad = [
      'color: #fff;',
      'background: #1a2B3c;',
      'fill="#12345678"',
      'color: rgb(0 0 0 / 50%);',
      'background: hsl(120, 50%, 50%);',
      'border-color: oklch(50% 0.1 152);',
      'className="bg-blue-500"',
      'className="hover:text-slate-900/50"',
      'className="border-t-red-200"',
      'className="bg-white"',
      'className="text-black"',
      'color: red;',
      'style={{ backgroundColor: "white" }}',
      '<path fill="black" />',
      'className="text-[red]"',
    ];
    for (const sample of bad) {
      expect(findViolations(sample), sample).not.toHaveLength(0);
    }
  });

  it('o detector não acusa o uso correto de tokens', () => {
    const good = [
      'className="bg-surface text-ink border-line-strong"',
      'className="bg-area-soft text-area-deep data-[state=checked]:bg-action"',
      'background: var(--paper);',
      'color-mix(in oklch, var(--atmosphere) 60%, transparent)',
      'style={{ background: `var(${token})` }}',
      'stroke="currentColor" fill="none"',
      'className="text-on-action shadow-card to-transparent"',
      '<a href={`#${item.id}`}>',
      "const label = t('theme.dark');",
      'className="bg-paper/85 backdrop-blur-md"',
      "tokens: ['--ink', '--ink-2']",
    ];
    for (const sample of good) {
      expect(findViolations(sample), sample).toHaveLength(0);
    }
  });

  it.each(files.map(({ file, relative }) => [relative, file]))('%s', (_relative, file) => {
    expect(findViolations(readFileSync(file, 'utf8'))).toEqual([]);
  });

  it('o arquivo de tokens existe e é onde as cores moram', () => {
    const tokens = readFileSync(path.join(ROOT, TOKENS_FILE), 'utf8');
    expect(tokens).toMatch(/--paper:\s*oklch\(/);
    expect(tokens).not.toMatch(/#[0-9a-f]{6}\b/i);
  });
});
