import {
  type LifeWheelMonth,
  type LifeWheelSaveInput,
  type LifeWheelWithDreams,
  lifeWheelMonthSchema,
  lifeWheelWithDreamsSchema,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

const encode = encodeURIComponent;

export const listLifeWheel = (
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<LifeWheelWithDreams> =>
  apiRequest({
    path: '/life-wheel',
    query: { from, to },
    schema: lifeWheelWithDreamsSchema,
    ...(signal ? { signal } : {}),
  });

export const saveLifeWheelMonth = (
  month: string,
  input: LifeWheelSaveInput,
): Promise<LifeWheelMonth> =>
  apiRequest({
    method: 'PUT',
    path: `/life-wheel/${encode(month)}`,
    body: input,
    schema: lifeWheelMonthSchema,
  });
