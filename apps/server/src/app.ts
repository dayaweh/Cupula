import { OpenAPIHono } from '@hono/zod-openapi';
import type { Clock, Logger, Vault } from '@cupula/domain';
import { defaultWebDist } from './config.ts';
import { isApiPath } from './env.ts';
import type { App, AppEnv, RouteDeps } from './env.ts';
import { createErrorHandler, notFoundResponse, RequestValidationError } from './errors.ts';
import { registerAgendaRoutes } from './routes/agenda.ts';
import { registerAiRoutes } from './routes/ai.ts';
import { registerAuthRoutes } from './routes/auth.ts';
import { registerCalendarRoutes } from './routes/calendars.ts';
import { registerCoreRoutes } from './routes/core.ts';
import { registerCircleRoutes } from './routes/circles.ts';
import { registerCupolaRoutes } from './routes/cupolas.ts';
import { registerDreamRoutes } from './routes/dreams.ts';
import { registerDreamBoardRoutes } from './routes/dream-boards.ts';
import { registerDreamImageRoutes } from './routes/dream-images.ts';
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
import { registerPeopleImportRoutes } from './routes/people-import.ts';
import { registerPeopleRoutes } from './routes/people.ts';
import { registerProjectRoutes } from './routes/projects.ts';
import { registerRoutineRoutes } from './routes/routines.ts';
import { registerSystemRoutes } from './routes/system.ts';
import { registerFocusRoutes } from './routes/focus.ts';
import { registerHomeRoutes } from './routes/home.ts';
import { registerJournalRoutes } from './routes/journal.ts';
import { registerLifeAreaPanelRoutes } from './routes/life-area-panel.ts';
import { registerQuoteRoutes } from './routes/quotes.ts';
import { registerReviewRoutes } from './routes/reviews.ts';
import { registerSearchRoutes } from './routes/search.ts';
import { registerYearRoutes } from './routes/year.ts';
import { registerWeatherRoutes } from './routes/weather.ts';
import { registerTaskRoutes } from './routes/tasks.ts';
import { registerTemplateRoutes } from './routes/templates.ts';
import { registerTravelRoutes } from './routes/travel.ts';
import { registerTravelReservationRoutes } from './routes/travel-reservations.ts';
import { registerTravelMoneyRoutes } from './routes/travel-money.ts';
import { registerTravelPlaceRoutes } from './routes/travel-places.ts';
import { registerMapRoutes } from './routes/map.ts';
import { registerMcpRoutes } from './routes/mcp.ts';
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
  readonly port: number;
  readonly logger: Logger;
  readonly webDist?: string;
  readonly version?: string;
  readonly now?: Clock;
}

export function createApp(options: AppOptions): App {
  const { vault, port, logger } = options;
  const deps: RouteDeps = {
    vault,
    now: options.now ?? Date.now,
    version: options.version ?? '0.0.0',
    port,
    logger,
  };

  const app = new OpenAPIHono<AppEnv>({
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
  registerAiRoutes(app, deps);
  registerMcpRoutes(app, deps);
  registerSearchRoutes(app, deps);
  registerFileRoutes(app, deps);
  registerSystemRoutes(app, deps);
  registerPageLinkRoutes(app, deps);
  registerNoteDatabaseRoutes(app, deps);
  registerTemplateRoutes(app, deps);
  registerPageExportRoutes(app, deps);
  registerPageRoutes(app, deps);
  registerPageVersionRoutes(app, deps);
  registerFocusRoutes(app, deps);
  registerTaskRoutes(app, deps);
  registerJournalRoutes(app, deps);
  registerReviewRoutes(app, deps);
  registerYearRoutes(app, deps);
  registerLifeAreaPanelRoutes(app, deps);
  registerHomeRoutes(app, deps);
  registerQuoteRoutes(app, deps);
  registerWeatherRoutes(app, deps);
  registerRoutineRoutes(app, deps);
  registerCalendarRoutes(app, deps);
  registerEventRoutes(app, deps);
  registerAgendaRoutes(app, deps);
  registerGoogleRoutes(app, deps);
  registerHabitRoutes(app, deps);
  registerGoalRoutes(app, deps);
  registerLifeWheelRoutes(app, deps);
  registerFinanceRoutes(app, deps);
  registerFinanceTransactionRoutes(app, deps);
  registerFinancePlanningRoutes(app, deps);
  registerFinanceImportRoutes(app, deps);
  registerCupolaRoutes(app, deps);
  registerProjectRoutes(app, deps);
  registerCircleRoutes(app, deps);
  registerPeopleImportRoutes(app, deps);
  registerPeopleRoutes(app, deps);
  registerTravelRoutes(app, deps);
  registerTravelReservationRoutes(app, deps);
  registerTravelMoneyRoutes(app, deps);
  registerTravelPlaceRoutes(app, deps);
  registerMapRoutes(app, deps);
  registerDreamBoardRoutes(app, deps);
  registerDreamImageRoutes(app, deps);
  registerDreamRoutes(app, deps);

  app.use('/.well-known/*', async (c, next) => {
    if (c.req.path.startsWith('/.well-known/oauth-')) {
      return c.text('Não encontrado.\n', 404);
    }
    return next();
  });

  app.get('*', staticFiles(options.webDist ?? defaultWebDist()));
  return app;
}
