/*
 * O FullCalendar injeta o CSS no import dos pacotes, e o `@font-face` em `data:` viola
 * `font-src 'self'`; este módulo é importado antes dele para filtrar a regra na inserção.
 */

export function isIconFontRule(rule: string): boolean {
  return /^@font-face\b[\s\S]*\b(?:fcicons|data:)/iu.test(rule);
}

let restoreIconFontRuleFilter: (() => void) | null = null;

type InsertRule = (this: CSSStyleSheet, rule: string, index?: number) => number;

function isInsertRule(value: unknown): value is InsertRule {
  return typeof value === 'function';
}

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

export function stripInjectedIconFont(root: ParentNode = document): number {
  const styles = root.querySelectorAll<HTMLStyleElement>('style[data-fullcalendar]');
  let removed = 0;
  for (const style of styles) {
    const sheet = style.sheet;
    if (sheet === null) continue;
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

installIconFontRuleFilter();
stripInjectedIconFont();
