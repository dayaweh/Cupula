import {
  type LifeWheelList,
  type LifeWheelMonth,
  type LifeWheelSaveInput,
  lifeWheelListSchema,
  lifeWheelMonthSchema,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

/**
 * Cliente da Roda da Vida (contrato da fase 4, seções 2.7, 4.4, 5.3 e 5.5).
 *
 * A Roda usa as áreas da vida do usuário, na ordem delas, com **uma avaliação por mês**
 * (`AAAA-MM`). `PUT` substitui o mês inteiro numa transação (4.4): lista vazia apaga a
 * avaliação do mês. O mês futuro é recusado pelo servidor (2.7), e não há revisão otimista
 * aqui — a escrita é o mês inteiro, não um campo.
 */

const encode = encodeURIComponent;

/**
 * `GET /life-wheel?from=&to=`: as avaliações do intervalo, no máximo 24 meses (6.3).
 * **Todos** os meses do intervalo voltam, inclusive os que ainda não têm nota — o mês sem
 * avaliação vem com `scores: []` (4.4 e REV-4-13).
 */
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

/** `PUT /life-wheel/:month`: a avaliação inteira do mês, substituindo a anterior (4.4). */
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
