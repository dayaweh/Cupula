import type { ProjectStatusKind } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import {
  closedAtFor,
  defaultStatusFor,
  DEFAULT_PROJECT_STATUSES,
  isArchiveKind,
  isClosedKind,
  type ProjectStatusOrder,
} from './status.ts';

/**
 * Status do projeto (contrato da fase 6, seção 2.3).
 *
 * O tipo é fixo e toda leitura pergunta ao tipo, nunca ao nome que a pessoa deu.
 */

function status(id: string, kind: ProjectStatusKind, position: number): ProjectStatusOrder {
  return { id, kind, position };
}

describe('lista inicial de status da cúpula', () => {
  it('nasce com os seis nomes, tipos e paletas da 2.3, nesta ordem', () => {
    expect(DEFAULT_PROJECT_STATUSES).toEqual([
      { name: 'Ideia', kind: 'not_started', palette: 'blue', position: 0 },
      { name: 'Planejado', kind: 'not_started', palette: 'violet', position: 1 },
      { name: 'Em andamento', kind: 'active', palette: 'amber', position: 2 },
      { name: 'Pausado', kind: 'paused', palette: 'orange', position: 3 },
      { name: 'Concluído', kind: 'done', palette: 'green', position: 4 },
      { name: 'Cancelado', kind: 'cancelled', palette: 'red', position: 5 },
    ]);
  });
});

describe('tipo do status', () => {
  it('cancelado é o arquivo, e só ele', () => {
    expect(isArchiveKind('cancelled')).toBe(true);
    expect(isArchiveKind('done')).toBe(false);
    expect(isArchiveKind('active')).toBe(false);
    expect(isArchiveKind('not_started')).toBe(false);
    expect(isArchiveKind('paused')).toBe(false);
  });

  it('concluído e cancelado fecham o projeto', () => {
    expect(isClosedKind('done')).toBe(true);
    expect(isClosedKind('cancelled')).toBe(true);
    expect(isClosedKind('not_started')).toBe(false);
    expect(isClosedKind('active')).toBe(false);
    expect(isClosedKind('paused')).toBe(false);
  });
});

describe('status padrão do projeto', () => {
  it('é o primeiro not_started pela posição, não pela ordem de chegada', () => {
    const statuses = [
      status('feito', 'done', 0),
      status('planejado', 'not_started', 2),
      status('ideia', 'not_started', 1),
    ];
    expect(defaultStatusFor(statuses)?.id).toBe('ideia');
  });

  it('sem not_started cai no primeiro status pela posição', () => {
    const statuses = [status('andamento', 'active', 5), status('pausado', 'paused', 3)];
    expect(defaultStatusFor(statuses)?.id).toBe('pausado');
  });

  it('lista vazia não tem padrão', () => {
    expect(defaultStatusFor([])).toBeNull();
  });
});

describe('closed_at derivado do tipo', () => {
  const now = 1_800_000_000_000;

  it('entrar em concluído ou cancelado grava agora', () => {
    expect(closedAtFor('done', now, null)).toBe(now);
    expect(closedAtFor('cancelled', now, null)).toBe(now);
  });

  it('já fechado mantém o instante original', () => {
    expect(closedAtFor('done', now, 1_700_000_000_000)).toBe(1_700_000_000_000);
    expect(closedAtFor('cancelled', now, 1_700_000_000_000)).toBe(1_700_000_000_000);
  });

  it('sair do fechado limpa o campo', () => {
    expect(closedAtFor('active', now, 1_700_000_000_000)).toBeNull();
    expect(closedAtFor('paused', now, null)).toBeNull();
  });
});
