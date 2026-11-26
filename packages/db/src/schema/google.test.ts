import { describe, expect, it } from 'vitest';
import { openMemoryDatabase } from '../test-helpers.ts';
import { CALENDAR_ACCESS_ROLES } from './google.ts';

function tableSql(handle: ReturnType<typeof openMemoryDatabase>): string {
  const row = handle.sqlite
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
    .pluck()
    .get('calendar_account_calendars');
  if (typeof row !== 'string') {
    throw new Error('A tabela calendar_account_calendars não existe.');
  }
  return row;
}

describe('esquema da Agenda do Google', () => {
  it('calendar_account_calendars: o CHECK de access_role tem exatamente CALENDAR_ACCESS_ROLES', () => {
    const handle = openMemoryDatabase();
    try {
      const check = /CHECK\("access_role" in \(([^)]*)\)\)/.exec(tableSql(handle));
      if (check?.[1] === undefined) {
        throw new Error('O CHECK de access_role não existe.');
      }
      const values = [...check[1].matchAll(/'([^']*)'/g)].map((match) => match[1]);
      expect(values).toEqual([...CALENDAR_ACCESS_ROLES]);
    } finally {
      handle.close();
    }
  });
});
