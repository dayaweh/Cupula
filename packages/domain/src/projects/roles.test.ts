import type { CupolaRole } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { ForbiddenError } from '../errors.ts';
import { assertRole, canEdit, canOwn, canRead, ROLE_RANK } from './roles.ts';

/**
 * Papéis da cúpula (contrato da fase 6, seções 2.1 e 6.2).
 *
 * O papel vale para a cúpula inteira. `viewer` lê; `editor` cria e edita conteúdo;
 * `owner` apaga projeto/status e mexe em membros. A matriz vem da tabela da 6.2.
 */

describe('matriz de papéis da cúpula', () => {
  it('ordena do menor para o maior privilégio', () => {
    expect(ROLE_RANK.viewer).toBeLessThan(ROLE_RANK.editor);
    expect(ROLE_RANK.editor).toBeLessThan(ROLE_RANK.owner);
  });

  it('todo papel lê a cúpula', () => {
    expect(canRead('viewer')).toBe(true);
    expect(canRead('editor')).toBe(true);
    expect(canRead('owner')).toBe(true);
  });

  it('editor e owner editam; viewer não', () => {
    expect(canEdit('viewer')).toBe(false);
    expect(canEdit('editor')).toBe(true);
    expect(canEdit('owner')).toBe(true);
  });

  it('só o owner apaga projeto/status e mexe em membros', () => {
    expect(canOwn('viewer')).toBe(false);
    expect(canOwn('editor')).toBe(false);
    expect(canOwn('owner')).toBe(true);
  });
});

describe('assertRole', () => {
  it('aceita o papel que alcança o mínimo', () => {
    const accepted: readonly [CupolaRole, CupolaRole][] = [
      ['viewer', 'viewer'],
      ['editor', 'viewer'],
      ['editor', 'editor'],
      ['owner', 'owner'],
    ];
    for (const [role, minimum] of accepted) {
      expect(() => {
        assertRole(role, minimum);
      }).not.toThrow();
    }
  });

  it('recusa viewer escrevendo e editor apagando projeto', () => {
    expect(() => {
      assertRole('viewer', 'editor');
    }).toThrow(ForbiddenError);
    expect(() => {
      assertRole('viewer', 'owner');
    }).toThrow(ForbiddenError);
    expect(() => {
      assertRole('editor', 'owner');
    }).toThrow(ForbiddenError);
  });

  it('a mensagem não cita o papel nem o recurso', () => {
    try {
      assertRole('viewer', 'editor');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenError);
      expect((error as ForbiddenError).message).toBe('Ação não permitida.');
    }
  });
});

describe('papéis fora da lista', () => {
  it('papel desconhecido não lê nem escreve', () => {
    const unknown = 'admin' as CupolaRole;
    expect(canRead(unknown)).toBe(false);
    expect(canEdit(unknown)).toBe(false);
    expect(canOwn(unknown)).toBe(false);
    expect(() => {
      assertRole(unknown, 'viewer');
    }).toThrow(ForbiddenError);
  });
});
