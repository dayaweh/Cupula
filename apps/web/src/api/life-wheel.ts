import {
  type LifeWheelList,
  type LifeWheelMonth,
  type LifeWheelSaveInput,
  lifeWheelListSchema,
  lifeWheelMonthSchema,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

const encode = encodeURIComponent;

export const listLifeWheel = (
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<LifeWheelList> =>
  apiRequest({
    path: '/life-wheel',
    query: { from, to },
    schema: lifeWheelListSchema,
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
