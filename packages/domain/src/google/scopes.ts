import { z } from 'zod';

export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
] as const;
export type GoogleScope = (typeof GOOGLE_SCOPES)[number];

export const googleScopeSchema = z.enum(GOOGLE_SCOPES);
