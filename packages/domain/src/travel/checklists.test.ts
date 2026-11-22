import { describe, expect, it } from 'vitest';
import { applyTemplate, progress } from './checklists.ts';

describe('checklists: progress', () => {
  it('conta os marcados sobre o total', () => {
    expect(
      progress({
        items: [{ checked: true }, { checked: true }, { checked: true }, { checked: false }],
      }),
    ).toEqual({ checkedCount: 3, itemCount: 4, percent: 75 });
  });

  it('checklist vazia tem progresso zero', () => {
    expect(progress({ items: [] })).toEqual({ checkedCount: 0, itemCount: 0, percent: 0 });
  });

  it('arredonda o percentual inteiro', () => {
    expect(
      progress({ items: [{ checked: true }, { checked: false }, { checked: false }] }).percent,
    ).toBe(33);
  });
});

describe('checklists: applyTemplate', () => {
  it('copia os itens na ordem, sem marcar e com posição nova', () => {
    expect(
      applyTemplate({
        id: 'tpl-1',
        name: 'Mala',
        position: 0,
        revision: 1,
        items: [
          { id: 'i-2', title: 'Remédios', position: 20 },
          { id: 'i-1', title: 'Documentos', position: 10 },
          { id: 'i-3', title: 'Roupas', position: 30 },
        ],
      }),
    ).toEqual({
      name: 'Mala',
      templateId: 'tpl-1',
      items: [
        { title: 'Documentos', position: 0 },
        { title: 'Remédios', position: 1 },
        { title: 'Roupas', position: 2 },
      ],
    });
  });
});
