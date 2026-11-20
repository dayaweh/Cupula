import { TIME_ZONE } from '@cupula/i18n';
import { useSettings } from '../../api/hooks.ts';

export function useUserTimeZone(): string {
  const settings = useSettings();
  return settings.data?.calendar.timeZone ?? TIME_ZONE;
}
