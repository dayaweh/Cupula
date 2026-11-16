import { z } from 'zod';

/**
 * Os **dois únicos** escopos pedidos ao Google, nesta ordem (contrato da fase 3, 2.1).
 * Pedir um terceiro é erro: o `calendar` autoriza apagar calendário, o `calendar.events`
 * alcança calendário de terceiros e `openid`/`email`/`profile` não são necessários (o
 * e-mail sai do calendário `primary`).
 *
 * Mora no domínio, não em `@cupula/contracts`, porque o front importa o contrato e nenhum
 * endereço do Google pode entrar no bundle (S28). Só o servidor monta a URL de autorização.
 */
export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
] as const;
export type GoogleScope = (typeof GOOGLE_SCOPES)[number];

/** Um escopo concedido ou pedido. Qualquer outro valor está fora do contrato. */
export const googleScopeSchema = z.enum(GOOGLE_SCOPES);
