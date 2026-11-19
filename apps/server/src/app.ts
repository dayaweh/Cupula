import { OpenAPIHono } from '@hono/zod-openapi';
import type { Clock, Logger, Vault } from '@cupula/domain';
import { defaultWebDist } from './config.ts';
import { isApiPath } from './env.ts';
import type { App, AppEnv, RouteDeps } from './env.ts';
import { createErrorHandler, notFoundResponse, RequestValidationError } from './errors.ts';
import { registerAgendaRoutes } from './routes/agenda.ts';
import { registerAuthRoutes } from './routes/auth.ts';
import { registerCalendarRoutes } from './routes/calendars.ts';
import { registerCoreRoutes } from './routes/core.ts';
import { registerCupolaRoutes } from './routes/cupolas.ts';
import { registerEventRoutes } from './routes/events.ts';
import { registerFileRoutes } from './routes/files.ts';
import { registerFinanceImportRoutes } from './routes/finance-import.ts';
import { registerFinancePlanningRoutes } from './routes/finance-planning.ts';
import { registerFinanceRoutes } from './routes/finance.ts';
import { registerFinanceTransactionRoutes } from './routes/finance-transactions.ts';
import { registerGoalRoutes } from './routes/goals.ts';
import { registerGoogleRoutes } from './routes/google.ts';
import { registerHabitRoutes } from './routes/habits.ts';
import { registerLifeWheelRoutes } from './routes/life-wheel.ts';
import { registerNoteDatabaseRoutes } from './routes/note-databases.ts';
import { registerPageExportRoutes } from './routes/page-export.ts';
import { registerPageLinkRoutes } from './routes/page-links.ts';
import { registerPageVersionRoutes } from './routes/page-versions.ts';
import { registerPageRoutes } from './routes/pages.ts';
import { registerProjectRoutes } from './routes/projects.ts';
import { registerRoutineRoutes } from './routes/routines.ts';
import { registerSystemRoutes } from './routes/system.ts';
import { registerTaskRoutes } from './routes/tasks.ts';
import { registerTemplateRoutes } from './routes/templates.ts';
import {
  bodyLimits,
  contentTypeGuard,
  csrfGuard,
  hostAllowlist,
  originCheck,
  requestLog,
  securityHeaders,
} from './security.ts';
import { sessionGuard } from './session.ts';
import { staticFiles } from './static.ts';

export interface AppOptions {
  readonly vault: Vault;
  /** Porta em que o servidor atende: entra na lista fechada de `Host` e de `Origin`. */
  readonly port: number;
  readonly logger: Logger;
  /** Pasta do front compilado. Padrão: `apps/web/dist`. */
  readonly webDist?: string;
  /** Versão informada em `GET /status` e no OpenAPI. */
  readonly version?: string;
  /** Relógio usado no `Max-Age` do cookie; deve ser o mesmo do cofre. Padrão: `Date.now`. */
  readonly now?: Clock;
}

/** Monta a aplicação sem abrir porta: os testes chamam `app.request(...)`. */
export function createApp(options: AppOptions): App {
  const { vault, port, logger } = options;
  const deps: RouteDeps = {
    vault,
    now: options.now ?? Date.now,
    version: options.version ?? '0.0.0',
  };

  const app = new OpenAPIHono<AppEnv>({
    // Falha de validação vira erro e segue para o tratador único.
    defaultHook: (result) => {
      if (!result.success) {
        throw new RequestValidationError(result.target, result.error.issues);
      }
    },
  });

  app.onError(createErrorHandler(logger));
  app.notFound((c) =>
    isApiPath(c.req.path)
      ? notFoundResponse()
      : new Response('Não encontrado.\n', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
  );

  // A ordem é a do contrato ("Segurança HTTP"). Os cabeçalhos são postos na volta, por
  // isso o middleware deles envolve as conferências e cobre também as recusas.
  app.use('*', requestLog(logger));
  app.use('*', securityHeaders());
  app.use('*', hostAllowlist(port));
  app.use('*', originCheck(port));
  app.use('*', csrfGuard());
  app.use('*', bodyLimits());
  app.use('*', contentTypeGuard());
  app.use('*', sessionGuard(vault));

  registerAuthRoutes(app, deps);
  registerCoreRoutes(app, deps);
  registerFileRoutes(app, deps);
  registerSystemRoutes(app, deps);
  // Rotas estáticas sob /pages (ex.: /pages/graph) antes de /pages/{id}.
  registerPageLinkRoutes(app, deps);
  registerNoteDatabaseRoutes(app, deps);
  registerTemplateRoutes(app, deps);
  registerPageExportRoutes(app, deps);
  registerPageRoutes(app, deps);
  registerPageVersionRoutes(app, deps);
  // Fase 2 (9.3 C2): cada registro põe as rotas estáticas (`/tasks/today`,
  // `/routines/today` e `/tasks/from-checklist`) antes de `{id}`.
  registerTaskRoutes(app, deps);
  registerRoutineRoutes(app, deps);
  // Fase 2 (9.3 C1): calendários, eventos e o feed da agenda. O feed é o único caminho
  // para "o que tem neste intervalo" (4.6).
  registerCalendarRoutes(app, deps);
  registerEventRoutes(app, deps);
  registerAgendaRoutes(app, deps);
  // Fase 3 (9.3 C1): a integração com o Google. O callback é da C2; "sincronizar agora" e
  // conflitos só entram quando o motor (B3/B4) expuser a interface no serviço.
  registerGoogleRoutes(app, deps);
  // Fase 4 (9.3 C1): hábitos, metas e Roda da Vida. Cada registro põe as rotas fixas
  // (`/habits/today`, `/habits/order`, `/goals/order` e `/goals/{id}/milestones/order`)
  // antes das que recebem parâmetro.
  registerHabitRoutes(app, deps);
  registerGoalRoutes(app, deps);
  registerLifeWheelRoutes(app, deps);
  // Fase 5 (9.3 C1): contas, categorias, lançamentos e cartão. As rotas fixas
  // (`/finance/accounts/order`, `/finance/categories/order` e
  // `/finance/transactions/export.csv`) vêm antes das que recebem parâmetro.
  registerFinanceRoutes(app, deps);
  registerFinanceTransactionRoutes(app, deps);
  // Fase 5 (2.5, 2.6, 2.8 e 5): recorrências e assinaturas, orçamento, os seis painéis e a
  // visão geral. `PUT /finance/budgets/default/{categoryId}` vem antes de
  // `/finance/budgets/{month}/{categoryId}`: `default` não é um mês.
  registerFinancePlanningRoutes(app, deps);
  // Fase 5 (2.9 e 5): importação de extrato CSV/OFX. A prévia é multipart; o commit e o
  // desfazer são JSON. Nenhuma rota fala com o banco direto.
  registerFinanceImportRoutes(app, deps);
  // Fase 6 (9.3 C1): cúpulas, status, projetos e marcos. Em `projects.ts`, as rotas
  // estáticas (`/projects/statuses`, `/projects/statuses/order` e `/projects/overview`) vêm
  // antes de `/projects/{id}`.
  registerCupolaRoutes(app, deps);
  registerProjectRoutes(app, deps);

  app.get('*', staticFiles(options.webDist ?? defaultWebDist()));
  return app;
}
