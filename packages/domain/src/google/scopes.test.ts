import { describe, expect, it } from 'vitest';
import { GOOGLE_SCOPES, googleScopeSchema } from './scopes.ts';

describe('google — escopos (2.1)', () => {
  it('pede exatamente dois escopos, nesta ordem', () => {
    expect(GOOGLE_SCOPES).toEqual([
      'https://www.googleapis.com/auth/calendar.events.owned',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    ]);
    expect(GOOGLE_SCOPES).toHaveLength(2);
    for (const scope of GOOGLE_SCOPES) {
      expect(googleScopeSchema.safeParse(scope).success).toBe(true);
    }
  });

  it('um terceiro escopo falha', () => {
    expect(googleScopeSchema.safeParse('https://www.googleapis.com/auth/calendar').success).toBe(
      false,
    );
    expect(
      googleScopeSchema.safeParse('https://www.googleapis.com/auth/calendar.events').success,
    ).toBe(false);
    expect(googleScopeSchema.safeParse('openid').success).toBe(false);
    expect(googleScopeSchema.safeParse('email').success).toBe(false);
    expect(googleScopeSchema.safeParse('profile').success).toBe(false);
    expect(googleScopeSchema.safeParse('').success).toBe(false);
  });
});
