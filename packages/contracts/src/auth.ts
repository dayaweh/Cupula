import { z } from 'zod';
import { timestampSchema } from './common.ts';

export const MAX_PASSWORD_INPUT_LENGTH = 4_096;

export const passwordInputSchema = z
  .string()
  .min(1, 'Informe a senha.')
  .max(MAX_PASSWORD_INPUT_LENGTH, 'Senha longa demais.');

export const setupInputSchema = z.strictObject({ password: passwordInputSchema });
export type SetupInput = z.infer<typeof setupInputSchema>;

export const loginInputSchema = z.strictObject({ password: passwordInputSchema });
export type LoginInput = z.infer<typeof loginInputSchema>;

export const unlockInputSchema = z.strictObject({ password: passwordInputSchema });
export type UnlockInput = z.infer<typeof unlockInputSchema>;

export const changePasswordInputSchema = z.strictObject({
  currentPassword: passwordInputSchema,
  newPassword: passwordInputSchema,
});
export type ChangePasswordInput = z.infer<typeof changePasswordInputSchema>;

export const sessionInfoSchema = z.object({
  expiresAt: timestampSchema,
  locked: z.boolean(),
});
export type SessionInfo = z.infer<typeof sessionInfoSchema>;
