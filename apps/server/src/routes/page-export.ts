import { createRoute } from '@hono/zod-openapi';
import { idParamsSchema } from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse } from '../http.ts';
import { contentDisposition, USER_CONTENT_CSP } from './files.ts';

/**
 * Exportação Markdown de uma nota (contrato da fase 1, seções 2.14 e 9.3 C2).
 *
 * O Markdown é gerado no servidor por `docToMarkdown` (sem HTML cru, sem `dangerouslySet`), e o
 * nome do arquivo já chega saneado do domínio (`sanitizeFileName`). A resposta é um download:
 * `text/markdown; charset=utf-8`, `Content-Disposition: attachment` com `filename*` (RFC 5987),
 * `X-Content-Type-Options: nosniff` e CSP `sandbox; default-src 'none'` — a mesma das respostas
 * com conteúdo do usuário (S9).
 *
 * O `Content-Disposition` reusa o montador da rota de arquivos: um só jeito de escrever
 * `filename*` no projeto, sem duas implementações que possam divergir.
 */

const tags = ['pages'];

const exportRoute = createRoute({
  method: 'get',
  path: '/api/v1/pages/{id}/export.md',
  tags,
  summary: 'Exporta uma nota em Markdown (download)',
  description:
    'Cabeçalho YAML com título, ícone, datas e tags; blocos de banco de dados viram tabela ' +
    'Markdown e os anexos viram links `anexos/<nome seguro>` (seção 2.14).',
  request: { params: idParamsSchema },
  responses: {
    200: {
      description: 'Markdown da nota, como download.',
      content: { 'text/markdown': { schema: { type: 'string' } } },
    },
    default: errorResponse,
  },
});

export function registerPageExportRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(exportRoute, (c) => {
    const exported = vault.services.pages.exportMarkdown(ctxOf(c, vault), c.req.valid('param').id);
    return new Response(exported.markdown, {
      status: 200,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': contentDisposition({
          disposition: 'attachment',
          safeName: exported.fileName,
        }),
        'Content-Security-Policy': USER_CONTENT_CSP,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  });
}
