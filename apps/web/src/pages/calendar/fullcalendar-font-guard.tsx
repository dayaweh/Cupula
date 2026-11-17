/*
 * Guarda do `@font-face` dos ícones do FullCalendar (QA-3-02 e QA-4-03).
 *
 * O FullCalendar injeta o CSS **durante o import** de cada pacote (`injectStyles` no topo do
 * módulo), antes de qualquer corpo de componente rodar. Instalar o filtro de `insertRule` no
 * corpo do adaptador chegava tarde: quando a regra `@font-face` entrava, o Chrome já pedia a
 * fonte `data:` e acusava violação de `font-src 'self'` no console (QA-4-03). Por isso este
 * módulo é importado **antes** de `@fullcalendar/*` no adaptador: a ordem de avaliação dos
 * imports garante que o filtro existe antes das regras.
 *
 * O filtro descarta a regra na inserção; a remoção por CSSOM continua como rede de segurança
 * para uma folha que já estivesse no documento (HMR, navegador sem o filtro). A CSP **não** é
 * afrouxada: `font-src 'self'` continua valendo.
 */

/** Regra `@font-face` dos ícones (`fcicons`, `data:`): a que a CSP `font-src 'self'` bloqueia. */
export function isIconFontRule(rule: string): boolean {
  return /^@font-face\b[\s\S]*\b(?:fcicons|data:)/iu.test(rule);
}

let restoreIconFontRuleFilter: (() => void) | null = null;

/** Assinatura de `CSSStyleSheet.insertRule`, para recuperar o original sem `any`. */
type InsertRule = (this: CSSStyleSheet, rule: string, index?: number) => number;

function isInsertRule(value: unknown): value is InsertRule {
  return typeof value === 'function';
}

/**
 * Descarta o `@font-face` dos ícones **na inserção** (QA-3-02).
 *
 * O índice é limitado ao tamanho atual da folha porque o chamador conta as posições antes do
 * lote — sem isso, o `insertRule` seguinte lançaria `IndexSizeError`.
 *
 * Devolve a restauração do `insertRule` original; o módulo instala uma vez, no import.
 */
export function installIconFontRuleFilter(): () => void {
  if (restoreIconFontRuleFilter !== null) return restoreIconFontRuleFilter;
  if (typeof CSSStyleSheet === 'undefined') return () => undefined;
  const proto = CSSStyleSheet.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'insertRule');
  if (descriptor === undefined || !isInsertRule(descriptor.value)) return () => undefined;
  const original: InsertRule = descriptor.value;
  proto.insertRule = function insertRuleWithoutIconFont(
    this: CSSStyleSheet,
    rule: string,
    index?: number,
  ): number {
    if (isIconFontRule(rule)) return -1;
    const target =
      index === undefined ? this.cssRules.length : Math.min(index, this.cssRules.length);
    return original.call(this, rule, target);
  };
  const restore = (): void => {
    proto.insertRule = original;
    restoreIconFontRuleFilter = null;
  };
  restoreIconFontRuleFilter = restore;
  return restore;
}

/**
 * Rede de segurança do QA-2-13: remove um `@font-face` que já esteja na folha. Com o filtro
 * de inserção, a regra não chega a entrar e isto devolve zero — fica para folha antiga, HMR
 * ou navegador sem o filtro. Devolve quantas regras saíram.
 */
export function stripInjectedIconFont(root: ParentNode = document): number {
  const styles = root.querySelectorAll<HTMLStyleElement>('style[data-fullcalendar]');
  let removed = 0;
  for (const style of styles) {
    const sheet = style.sheet;
    if (sheet === null) continue;
    // De trás para a frente: `deleteRule` desloca os índices seguintes.
    for (let index = sheet.cssRules.length - 1; index >= 0; index -= 1) {
      const rule = sheet.cssRules[index];
      if (rule !== undefined && rule.cssText.startsWith('@font-face')) {
        sheet.deleteRule(index);
        removed += 1;
      }
    }
  }
  return removed;
}

// Instalado no import: precisa valer antes de o primeiro pacote do FullCalendar ser avaliado.
installIconFontRuleFilter();
stripInjectedIconFont();
