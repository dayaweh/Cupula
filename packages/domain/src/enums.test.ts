import { describe, expect, it } from 'vitest';
import { ACTOR_TYPES, BACKUP_KINDS, JOB_STATUSES, REMINDER_STATUSES } from '@cupula/contracts';
import {
  ACTOR_TYPES as DB_ACTOR_TYPES,
  BACKUP_KINDS as DB_BACKUP_KINDS,
  JOB_STATUSES as DB_JOB_STATUSES,
  REMINDER_STATUSES as DB_REMINDER_STATUSES,
} from '@cupula/db';

/**
 * As listas existem nos dois pacotes (contrato para a API e schema para o `CHECK`).
 * Se uma mudar sem a outra, o banco recusa um valor que o contrato aceita (ou o
 * contrário); este teste trava a divergência (REV-0-26).
 */
describe('paridade das listas de enum', () => {
  it.each([
    ['actor_type', ACTOR_TYPES, DB_ACTOR_TYPES],
    ['reminder.status', REMINDER_STATUSES, DB_REMINDER_STATUSES],
    ['job.status', JOB_STATUSES, DB_JOB_STATUSES],
    ['backup.kind', BACKUP_KINDS, DB_BACKUP_KINDS],
  ] as const)('%s é igual nos contratos e no banco', (_name, contract, db) => {
    expect([...db]).toEqual([...contract]);
  });
});
