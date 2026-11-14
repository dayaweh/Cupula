import { describe, expect, it } from 'vitest';
import { ValidationError } from './errors.ts';
import { createRegistry } from './entities.ts';

describe('registro de entidades da fase 1', () => {
  it('declara os tipos novos da seção 3.4 com vínculo, desfazer e busca conforme o contrato', () => {
    const registry = createRegistry();

    const page = registry.get('page');
    expect(page).toMatchObject({ linkable: true, undoable: true });
    // Só a página é indexada, e o corpo do texto vem de `page_contents` pelo banco.
    expect(page.searchDoc).toBeTypeOf('function');
    expect(registry.searchableTypes()).toContain('page');

    expect(registry.get('note_template')).toMatchObject({ linkable: false, undoable: true });
    expect(registry.get('note_template').searchDoc).toBeUndefined();
    expect(registry.get('page_version')).toMatchObject({ linkable: false, undoable: false });
    expect(registry.get('note_db_row')).toMatchObject({ linkable: false, undoable: false });
  });

  it('tipo desconhecido continua sendo erro de validação', () => {
    expect(() => createRegistry().get('nave')).toThrow(ValidationError);
  });
});
