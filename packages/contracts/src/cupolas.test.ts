import { describe, expect, it } from 'vitest';
import {
  CUPOLA_ROLES,
  cupolaCreateInputSchema,
  cupolaListSchema,
  cupolaMemberListSchema,
  cupolaMemberRoleInputSchema,
  cupolaRoleSchema,
  cupolaSummarySchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';

describe('cúpula — papéis (2.1)', () => {
  it('owner, editor e viewer são a lista fechada, do maior para o menor', () => {
    expect(CUPOLA_ROLES).toEqual(['owner', 'editor', 'viewer']);
    expect(cupolaRoleSchema.safeParse('owner').success).toBe(true);
    expect(cupolaRoleSchema.safeParse('editor').success).toBe(true);
    expect(cupolaRoleSchema.safeParse('viewer').success).toBe(true);
    expect(cupolaRoleSchema.safeParse('admin').success).toBe(false);
    expect(cupolaRoleSchema.safeParse('Owner').success).toBe(false);
  });

  it('mudar papel exige baseRevision e papel da lista', () => {
    expect(cupolaMemberRoleInputSchema.safeParse({ baseRevision: 1, role: 'editor' }).success).toBe(
      true,
    );
    expect(cupolaMemberRoleInputSchema.safeParse({ role: 'editor' }).success).toBe(false);
    expect(cupolaMemberRoleInputSchema.safeParse({ baseRevision: 1, role: 'guest' }).success).toBe(
      false,
    );
  });
});

describe('cúpula — saída (5.1)', () => {
  const cupola = {
    id: ID,
    name: 'Casa',
    isPersonal: false,
    role: 'owner',
    memberCount: 1,
    projectCount: 2,
    revision: 1,
  };

  it('resumo traz papel, membros e projetos', () => {
    expect(cupolaSummarySchema.safeParse(cupola).success).toBe(true);
    expect(cupolaSummarySchema.safeParse({ ...cupola, role: 'admin' }).success).toBe(false);
    expect(cupolaSummarySchema.safeParse({ ...cupola, isPersonal: 'não' }).success).toBe(false);
    expect(cupolaListSchema.safeParse({ items: [cupola] }).success).toBe(true);
  });

  it('membro traz nome de exibição e papel', () => {
    const member = { userId: ID, displayName: 'Dona', role: 'owner', revision: 1 };
    expect(cupolaMemberListSchema.safeParse({ items: [member] }).success).toBe(true);
    expect(
      cupolaMemberListSchema.safeParse({ items: [{ ...member, role: 'admin' }] }).success,
    ).toBe(false);
  });
});

describe('cúpula — entrada', () => {
  it('nome de 1 a 80, sem caractere de controle', () => {
    expect(cupolaCreateInputSchema.safeParse({ name: 'Casa' }).success).toBe(true);
    expect(cupolaCreateInputSchema.safeParse({ name: '  Casa  ' }).success).toBe(true);
    expect(cupolaCreateInputSchema.safeParse({ name: '' }).success).toBe(false);
    expect(cupolaCreateInputSchema.safeParse({ name: 'a'.repeat(81) }).success).toBe(false);
    expect(cupolaCreateInputSchema.safeParse({ name: 'Casa\nFamília' }).success).toBe(false);
    expect(cupolaCreateInputSchema.safeParse({ name: 'Casa', isPersonal: true }).success).toBe(
      false,
    );
  });
});
