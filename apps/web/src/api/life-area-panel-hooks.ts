import { useQuery } from '@tanstack/react-query';
import * as panelApi from './life-area-panel.ts';

export const lifeAreaPanelKeys = {
  all: ['life-area-panel'] as const,
  panel: (areaId: string) => ['life-area-panel', areaId] as const,
} as const;

export function useLifeAreaPanel(areaId: string, enabled = true) {
  return useQuery({
    queryKey: lifeAreaPanelKeys.panel(areaId),
    queryFn: ({ signal }) => panelApi.getLifeAreaPanel(areaId, signal),
    enabled: enabled && areaId.length > 0,
  });
}
