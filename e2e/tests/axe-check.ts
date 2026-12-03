import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

export const REGRAS_DE_ACESSIBILIDADE = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22aa',
  'best-practice',
] as const;

export interface AchadoDeAcessibilidade {
  readonly regra: string;
  readonly gravidade: string;
  readonly seletor: string;
  readonly resumo: string;
  readonly html: string;
}

export async function accessibilityFindings(page: Page): Promise<AchadoDeAcessibilidade[]> {
  const resultado = await new AxeBuilder({ page })
    .withTags([...REGRAS_DE_ACESSIBILIDADE])
    .analyze();
  const achados: AchadoDeAcessibilidade[] = [];
  for (const violacao of resultado.violations) {
    for (const no of violacao.nodes) {
      achados.push({
        regra: violacao.id,
        gravidade: violacao.impact ?? 'não informada',
        seletor: no.target.join(' '),
        resumo: no.failureSummary ?? violacao.help,
        html: no.html.replace(/\s+/gu, ' ').trim().slice(0, 180),
      });
    }
  }
  return achados;
}

export async function expectAccessible(page: Page, contexto: string): Promise<void> {
  const achados = await accessibilityFindings(page);
  if (achados.length === 0) return;
  const linhas = achados.map(
    (achado) =>
      `- [${achado.gravidade}] ${achado.regra} em ${achado.seletor}: ${achado.resumo.replace(/\n+/gu, ' ')}\n  html: ${achado.html}`,
  );
  throw new Error(
    `Problemas de acessibilidade em ${contexto} (${String(achados.length)} achados):\n${linhas.join('\n')}`,
  );
}
