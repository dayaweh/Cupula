import { createRoute } from '@hono/zod-openapi';
import { idParamsSchema, lifeAreaPanelSchema } from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonContent } from '../http.ts';

const tags = ['life-areas'];

const lifeAreaPanel = createRoute({
  method: 'get',
  path: '/api/v1/life-areas/{id}/panel',
  tags,
  summary:
    'Painel por área: projetos, tarefas, metas, hábitos, sonhos, viagens, pessoas, notas e a roda',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(lifeAreaPanelSchema, 'Painel da área.'), default: errorResponse },
});

export function registerLifeAreaPanelRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(lifeAreaPanel, (c) =>
    c.json(vault.services.lifeAreaPanel.read(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
}
