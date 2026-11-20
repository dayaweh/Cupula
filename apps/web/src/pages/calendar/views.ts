export const CALENDAR_VIEW_IDS = ['month', 'week', 'day', 'agenda'] as const;
export type CalendarViewId = (typeof CALENDAR_VIEW_IDS)[number];
