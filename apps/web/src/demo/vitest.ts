export const vi = {
  stubGlobal(name: string, value: unknown): void {
    Reflect.set(globalThis, name, value);
  },
};
