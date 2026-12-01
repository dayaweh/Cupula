export const DATE_GUARD_MESSAGE =
  'Use o relógio fixo do setup (FIXED_NOW de test-support/clock.ts) ou vi.setSystemTime; não leia a data real do sistema em teste.';

const GLOBAL_OBJECT = '/^(globalThis|window)$/';

export const dateGuardRules = [
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: DATE_GUARD_MESSAGE,
  },
  {
    selector: `CallExpression[callee.property.name='now'][callee.object.property.name='Date'][callee.object.object.name=${GLOBAL_OBJECT}]`,
    message: DATE_GUARD_MESSAGE,
  },
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: DATE_GUARD_MESSAGE,
  },
  {
    selector: `NewExpression[arguments.length=0][callee.property.name='Date'][callee.object.name=${GLOBAL_OBJECT}]`,
    message: DATE_GUARD_MESSAGE,
  },
  {
    selector: "CallExpression[callee.name='Date']",
    message: DATE_GUARD_MESSAGE,
  },
  {
    selector: `CallExpression[callee.property.name='Date'][callee.object.name=${GLOBAL_OBJECT}]`,
    message: DATE_GUARD_MESSAGE,
  },
  {
    selector:
      "CallExpression[arguments.length=0][callee.property.name=/^(format|formatToParts)$/][callee.object.type='NewExpression'][callee.object.callee.object.name='Intl']",
    message: DATE_GUARD_MESSAGE,
  },
  {
    selector: "MemberExpression[object.name='Temporal'][property.name='Now']",
    message: DATE_GUARD_MESSAGE,
  },
  {
    selector: "MemberExpression[object.name='performance'][property.name='timeOrigin']",
    message: DATE_GUARD_MESSAGE,
  },
] as const;
