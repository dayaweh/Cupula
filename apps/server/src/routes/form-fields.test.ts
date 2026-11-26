import { describe, expect, it } from 'vitest';
import { prototypeSafeFormFields } from './form-fields.ts';

describe('prototypeSafeFormFields', () => {
  it('mantém __proto__ como propriedade própria sem trocar o protótipo', () => {
    const form = new FormData();
    form.append('__proto__', 'valor-do-campo');
    form.append('originalName', 'nota.txt');

    const fields = prototypeSafeFormFields(form, 'file');

    expect(Object.hasOwn(fields, '__proto__')).toBe(true);
    expect(fields['__proto__']).toBe('valor-do-campo');
    expect(Object.getPrototypeOf(fields)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>)['valor-do-campo']).toBeUndefined();
  });

  it('exclui o campo do arquivo e devolve os outros campos de texto', () => {
    const form = new FormData();
    form.append('file', new Blob(['conteúdo']), 'extrato.csv');
    form.append('originalName', 'extrato.csv');
    form.append('pageId', '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f');

    expect(prototypeSafeFormFields(form, 'file')).toEqual({
      originalName: 'extrato.csv',
      pageId: '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f',
    });
  });
});
