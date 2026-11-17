import { TIME_ZONE } from '@cupula/i18n';
import { useSettings } from '../../api/hooks.ts';

/**
 * Fuso do usuário (fase 2, 3.6) para as telas de Metas e Hábitos.
 *
 * Local à área pelo mesmo motivo de `habit-date.ts`: importar a `today-agenda` da Início
 * arrastaria a agenda inteira para o bloco lazy de `/metas`. Sem preferência gravada, vale o
 * fuso do produto, que é o mesmo padrão do servidor.
 */
export function useUserTimeZone(): string {
  const settings = useSettings();
  return settings.data?.calendar.timeZone ?? TIME_ZONE;
}
