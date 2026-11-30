import { lifeAreaPanelSchema, type LifeAreaPanel } from '@cupula/contracts';
import { apiRequest } from './client.ts';

const encode = encodeURIComponent;

export const getLifeAreaPanel = (areaId: string, signal?: AbortSignal): Promise<LifeAreaPanel> =>
  apiRequest({
    path: `/life-areas/${encode(areaId)}/panel`,
    schema: lifeAreaPanelSchema,
    ...(signal ? { signal } : {}),
  });

export type { LifeAreaPanel };
