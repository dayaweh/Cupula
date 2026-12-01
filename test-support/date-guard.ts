export const DATE_GUARD_MESSAGE =
  'Use o relógio fixo do setup (FIXED_NOW de test-support/clock.ts) ou vi.setSystemTime; não leia a data real do sistema em teste.';

export const dateGuardRules = [
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: DATE_GUARD_MESSAGE,
  },
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: DATE_GUARD_MESSAGE,
  },
] as const;
