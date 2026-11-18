import { describe, expect, it } from 'vitest';
import type { AgendaOccurrence, AgendaSourceId } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';
import { AgendaRegistry } from './registry.ts';
import type { AgendaProvider } from './registry.ts';

/**
 * `AgendaRegistry` (contrato da fase 2, seções 2.7 e 4.6): o mesmo padrão do
 * `EntityRegistry` — fonte repetida é erro de construção, fonte desconhecida é `400` e a
 * ordem de registro é a ordem apresentada. É o que garante que uma fase futura entre com um
 * provedor novo sem tocar no serviço (I11).
 */

function provider(id: AgendaSourceId, label = 'Fonte'): AgendaProvider {
  return {
    id,
    label,
    palettes: ['blue'],
    icon: 'calendar-days',
    expand(): AgendaOccurrence[] {
      return [];
    },
  };
}

describe('registro das fontes da agenda', () => {
  it('guarda a ordem de registro e devolve a identidade visual de cada fonte', () => {
    const registry = new AgendaRegistry();
    registry.register(provider('events', 'Eventos'));
    registry.register(provider('tasks', 'Tarefas'));

    expect(registry.ids()).toEqual(['events', 'tasks']);
    expect(registry.list().map((item) => item.label)).toEqual(['Eventos', 'Tarefas']);
    expect(registry.sources()).toEqual([
      { id: 'events', label: 'Eventos', icon: 'calendar-days', palettes: ['blue'] },
      { id: 'tasks', label: 'Tarefas', icon: 'calendar-days', palettes: ['blue'] },
    ]);
  });

  it('recusa a mesma fonte duas vezes', () => {
    const registry = new AgendaRegistry();
    registry.register(provider('routines'));
    function registerDuplicate(): void {
      registry.register(provider('routines', 'Outra'));
    }
    expect(registerDuplicate).toThrow('Fonte de agenda registrada duas vezes: routines');
  });

  it('recusa fonte sem rótulo e fonte sem paleta', () => {
    const registry = new AgendaRegistry();
    function registerWithoutLabel(): void {
      registry.register({ ...provider('events'), label: '  ' });
    }
    function registerWithoutPalette(): void {
      registry.register({ ...provider('events'), palettes: [] });
    }
    expect(registerWithoutLabel).toThrow('Fonte de agenda sem rótulo: events');
    expect(registerWithoutPalette).toThrow('Fonte de agenda sem paleta: events');
  });

  it('fonte desconhecida é erro de validação, inclusive fora da lista fechada', () => {
    const registry = new AgendaRegistry();
    registry.register(provider('events'));

    expect(registry.has('events')).toBe(true);
    expect(registry.has('habits')).toBe(false);
    expect(registry.find('habits')).toBeUndefined();
    expect(() => registry.get('routines')).toThrow(ValidationError);
    expect(() => registry.get('habits')).toThrow(ValidationError);
  });

  it('fonte registrada depois do serviço já montado entra no feed e nas fontes (I11)', () => {
    const registry = new AgendaRegistry();
    registry.register(provider('events', 'Eventos'));
    const before = registry.sources().map((source) => source.id);

    registry.register(provider('reminders', 'Lembretes'));

    expect(before).toEqual(['events']);
    expect(registry.sources().map((source) => source.id)).toEqual(['events', 'reminders']);
  });

  it('a fonte de hábitos da fase 4 é uma fonte válida do registro (2.8)', () => {
    const registry = new AgendaRegistry();
    registry.register({
      ...provider('habits', 'Hábitos'),
      palettes: ['orange'],
      icon: 'list-checks',
    });

    expect(registry.has('habits')).toBe(true);
    expect(registry.sources()).toEqual([
      { id: 'habits', label: 'Hábitos', icon: 'list-checks', palettes: ['orange'] },
    ]);
  });

  it('a fonte de finanças da fase 5 é uma fonte válida do registro e veste a área (I1)', () => {
    const registry = new AgendaRegistry();
    registry.register({
      ...provider('finance', 'Finanças'),
      palettes: ['green'],
      icon: 'wallet',
    });

    expect(registry.has('finance')).toBe(true);
    expect(registry.get('finance')).toMatchObject({
      id: 'finance',
      label: 'Finanças',
      icon: 'wallet',
    });
    expect(registry.sources()).toEqual([
      { id: 'finance', label: 'Finanças', icon: 'wallet', palettes: ['green'] },
    ]);
  });
});
