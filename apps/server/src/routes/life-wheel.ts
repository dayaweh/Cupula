import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  lifeWheelListSchema,
  lifeWheelMonthSchema,
  lifeWheelRangeQuerySchema,
  lifeWheelSaveInputSchema,
  monthSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

/**
 * Rotas HTTP da Roda da Vida (contrato da fase 4, seções 4.4, 5.3 e 6).
 *
 * Duas rotas, como na tabela 5.3: leitura por intervalo e escrita de um mês inteiro. Não
 * há rota fixa disputando caminho com `{month}`, mas o parâmetro é validado pelo schema de
 * mês do contrato (`AAAA-MM` de 01 a 12).
 *
 * Nenhuma rota fala com o banco: leitura e escrita passam pelo `LifeWheelService`, que usa
 * as áreas do usuário, recusa mês futuro (400), limita a leitura a 24 meses (400) e
 * responde `404` para área de outro usuário (6.2). A escrita substitui o mês inteiro numa
 * transação e entra em atividade com desfazer (I8).
 */

const tags = ['life-wheel'];

/** `PUT /life-wheel/{month}`: o mês vem no caminho, nunca no corpo. */
const lifeWheelMonthParamsSchema = z.strictObject({ month: monthSchema });

const lifeWheelRange = createRoute({
  method: 'get',
  path: '/api/v1/life-wheel',
  tags,
  summary: 'Avaliações da Roda da Vida no intervalo, na ordem das áreas (até 24 meses)',
  request: { query: lifeWheelRangeQuerySchema },
  responses: { 200: jsonContent(lifeWheelListSchema, 'Meses da Roda.'), default: errorResponse },
});

const lifeWheelSave = createRoute({
  method: 'put',
  path: '/api/v1/life-wheel/{month}',
  tags,
  summary: 'Substitui a avaliação do mês (nota 0–10 por área e nota de texto opcional)',
  request: { params: lifeWheelMonthParamsSchema, body: jsonBody(lifeWheelSaveInputSchema) },
  responses: {
    200: jsonContent(lifeWheelMonthSchema, 'Avaliação do mês.'),
    default: errorResponse,
  },
});

/** Registro das rotas da Roda da Vida. */
export function registerLifeWheelRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(lifeWheelRange, (c) => {
    const { from, to } = c.req.valid('query');
    return c.json(vault.services.lifeWheel.range(ctxOf(c, vault), from, to), 200);
  });
  app.openapi(lifeWheelSave, (c) =>
    c.json(
      vault.services.lifeWheel.save(
        ctxOf(c, vault),
        c.req.valid('param').month,
        c.req.valid('json'),
      ),
      200,
    ),
  );
}
