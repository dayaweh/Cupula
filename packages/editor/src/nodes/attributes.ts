import type { Attrs } from '@tiptap/pm/model';

/**
 * Leitura segura de atributos de nó (contrato da fase 1, seção 6.1).
 *
 * O `Attrs` do ProseMirror é `Record<string, any>`; o contrato do documento exige tipos
 * estreitos. Em vez de espalhar `as` e `any` pelos nós de D2, a leitura passa por estas
 * funções, que devolvem `null` para valor ausente ou de tipo errado.
 */

/** Texto do atributo, ou `null` quando ausente/não textual. */
export function readStringAttribute(attrs: Attrs, name: string): string | null {
  const value: unknown = attrs[name];
  return typeof value === 'string' ? value : null;
}

/** Número finito do atributo, ou `null`. */
export function readNumberAttribute(attrs: Attrs, name: string): number | null {
  const value: unknown = attrs[name];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Booleano do atributo; `fallback` cobre atributo ausente. */
export function readBooleanAttribute(attrs: Attrs, name: string, fallback = false): boolean {
  const value: unknown = attrs[name];
  return typeof value === 'boolean' ? value : fallback;
}
