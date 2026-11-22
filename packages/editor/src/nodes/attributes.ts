import type { Attrs } from '@tiptap/pm/model';

export function readStringAttribute(attrs: Attrs, name: string): string | null {
  const value: unknown = attrs[name];
  return typeof value === 'string' ? value : null;
}

export function readNumberAttribute(attrs: Attrs, name: string): number | null {
  const value: unknown = attrs[name];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function readBooleanAttribute(attrs: Attrs, name: string, fallback = false): boolean {
  const value: unknown = attrs[name];
  return typeof value === 'boolean' ? value : fallback;
}
