import type { ActorType } from '@cupula/db';

export interface Actor {
  readonly type: ActorType;
  readonly id?: string;
}

export interface Ctx {
  readonly userId: string;
  readonly actor: Actor;
  readonly requestId: string;
  now(): number;
}

export interface Logger {
  info(message: string, fields?: Readonly<Record<string, string | number | boolean>>): void;
  warn(message: string, fields?: Readonly<Record<string, string | number | boolean>>): void;
  error(message: string, fields?: Readonly<Record<string, string | number | boolean>>): void;
}

export const silentLogger: Logger = Object.freeze({
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
});

export type Clock = () => number;

export function systemCtx(userId: string, requestId: string, now: Clock): Ctx {
  return { userId, actor: { type: 'system', id: 'scheduler' }, requestId, now };
}

export function userCtx(userId: string, requestId: string, now: Clock): Ctx {
  return { userId, actor: { type: 'user', id: userId }, requestId, now };
}
