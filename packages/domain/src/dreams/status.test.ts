import { describe, expect, it } from 'vitest';
import { afterLink, afterUnrealize, realizedSuggestion } from './status.ts';

const READING_GOAL = {
  targetType: 'goal',
  targetId: 'goal_1',
  title: 'Juntar a entrada',
  fulfilled: true,
} as const;

describe('status: afterLink', () => {
  it('sonhando vira a caminho', () => {
    expect(afterLink('dreaming')).toBe('on_the_way');
  });

  it('a caminho continua a caminho', () => {
    expect(afterLink('on_the_way')).toBe('on_the_way');
  });

  it('realizado nunca é rebaixado', () => {
    expect(afterLink('realized')).toBe('realized');
  });
});

describe('status: afterUnrealize', () => {
  it('com ligação volta a caminho', () => {
    expect(afterUnrealize(true)).toBe('on_the_way');
  });

  it('sem ligação volta a sonhando', () => {
    expect(afterUnrealize(false)).toBe('dreaming');
  });
});

describe('status: realizedSuggestion', () => {
  it('sugere o alvo cumprido', () => {
    expect(
      realizedSuggestion(
        { status: 'on_the_way' },
        [{ targetType: 'goal', targetId: 'goal_1', suggestionDismissedAt: null }],
        [READING_GOAL],
      ),
    ).toEqual({ targetType: 'goal', targetId: 'goal_1', title: 'Juntar a entrada' });
  });

  it('não sugere nada para sonho já realizado', () => {
    expect(
      realizedSuggestion(
        { status: 'realized' },
        [{ targetType: 'goal', targetId: 'goal_1', suggestionDismissedAt: null }],
        [READING_GOAL],
      ),
    ).toBeNull();
  });

  it('não sugere o alvo ainda não cumprido', () => {
    expect(
      realizedSuggestion(
        { status: 'dreaming' },
        [{ targetType: 'goal', targetId: 'goal_1', suggestionDismissedAt: null }],
        [{ ...READING_GOAL, fulfilled: false }],
      ),
    ).toBeNull();
  });

  it('não sugere o que foi dispensado', () => {
    expect(
      realizedSuggestion(
        { status: 'dreaming' },
        [{ targetType: 'goal', targetId: 'goal_1', suggestionDismissedAt: 1_764_000_000_000 }],
        [READING_GOAL],
      ),
    ).toBeNull();
  });

  it('escolhe a primeira ligação cumprida e não dispensada', () => {
    expect(
      realizedSuggestion(
        { status: 'on_the_way' },
        [
          { targetType: 'goal', targetId: 'goal_1', suggestionDismissedAt: 1_764_000_000_000 },
          { targetType: 'project', targetId: 'project_1', suggestionDismissedAt: null },
          { targetType: 'travel_trip', targetId: 'trip_1', suggestionDismissedAt: null },
        ],
        [
          READING_GOAL,
          {
            targetType: 'project',
            targetId: 'project_1',
            title: 'Reforma do quintal',
            fulfilled: true,
          },
          {
            targetType: 'travel_trip',
            targetId: 'trip_1',
            title: 'Sintra',
            fulfilled: true,
          },
        ],
      ),
    ).toEqual({ targetType: 'project', targetId: 'project_1', title: 'Reforma do quintal' });
  });

  it('sem ligação não há sugestão', () => {
    expect(realizedSuggestion({ status: 'dreaming' }, [], [])).toBeNull();
  });
});
