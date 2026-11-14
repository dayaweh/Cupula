import { describe, expect, it } from 'vitest';
import { docToMarkdown, editorDocSchema } from '@cupula/contracts';
import type { JsonValue } from '@cupula/db';
import {
  BUILTIN_NOTE_TEMPLATES,
  builtinNoteTemplateDoc,
  findBuiltinNoteTemplate,
} from './note-templates.ts';
import { toJsonObject } from './registry.ts';

/**
 * Os sete modelos embutidos (contrato da fase 1, seções 2.12 e 9.2 B5). O teste é o aceite da
 * tarefa: cada documento precisa passar no `editorDocSchema` fechado, com `ref` estável e texto
 * em português do Brasil.
 */

const EXPECTED_REFS = [
  'b.meeting',
  'b.project',
  'b.trip',
  'b.month',
  'b.weekly',
  'b.journal',
  'b.reading',
] as const;

describe('modelos embutidos', () => {
  it('são exatamente os sete refs estáveis da seção 2.12, na ordem', () => {
    expect(BUILTIN_NOTE_TEMPLATES.map((template) => template.ref)).toEqual([...EXPECTED_REFS]);
  });

  it.each(BUILTIN_NOTE_TEMPLATES)('$ref passa no editorDocSchema', (template) => {
    const parsed = editorDocSchema.safeParse(template.doc);
    expect(parsed.success).toBe(true);
    expect(template.doc.content.length).toBeGreaterThan(0);
  });

  it.each(BUILTIN_NOTE_TEMPLATES)('$ref tem nome, descrição e ícone em pt-BR', (template) => {
    expect(template.name.trim().length).toBeGreaterThan(0);
    expect(template.description.trim().length).toBeGreaterThan(0);
    expect(template.icon.trim().length).toBeGreaterThan(0);
    expect(template.doc.type).toBe('doc');
    expect(template.doc.attrs).toEqual({ version: 1 });
  });

  it.each(BUILTIN_NOTE_TEMPLATES)('$ref exporta Markdown determinístico', (template) => {
    const first = docToMarkdown(template.doc, { title: template.name });
    expect(first).toBe(docToMarkdown(template.doc, { title: template.name }));
    expect(first.length).toBeGreaterThan(0);
  });

  it('não repete blockId entre documentos nem dentro de um deles', () => {
    const ids = new Set<string>();
    const visit = (value: JsonValue): void => {
      if (Array.isArray(value)) {
        for (const item of value) visit(item);
        return;
      }
      if (value === null || typeof value !== 'object') return;
      const attrs = value['attrs'];
      if (attrs !== null && typeof attrs === 'object' && !Array.isArray(attrs)) {
        const blockId = attrs['blockId'];
        if (typeof blockId === 'string') {
          expect(ids.has(blockId)).toBe(false);
          ids.add(blockId);
        }
      }
      const content = value['content'];
      if (content !== undefined) visit(content);
    };

    for (const template of BUILTIN_NOTE_TEMPLATES) {
      visit(toJsonObject(editorDocSchema.parse(template.doc)));
    }
    expect(ids.size).toBeGreaterThan(0);
  });

  it('devolve o documento pelo ref e nulo para referência desconhecida', () => {
    const meeting = BUILTIN_NOTE_TEMPLATES[0];
    if (meeting === undefined) {
      throw new Error('faltou o modelo de reunião');
    }
    expect(builtinNoteTemplateDoc('b.meeting')).toBe(meeting.doc);
    expect(builtinNoteTemplateDoc('b.reuniao')).toBeNull();
    expect(builtinNoteTemplateDoc('b.nao_existe')).toBeNull();
    expect(findBuiltinNoteTemplate('b.reading')?.name).toBe('Leitura');
    expect(findBuiltinNoteTemplate('b.nada')).toBeNull();
  });
});
