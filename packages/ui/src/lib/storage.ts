// O localStorage pode lançar (modo privado, cota, política do navegador):
// preferência de interface nunca deve derrubar o app por isso.

export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Sem armazenamento: a preferência vale só para esta sessão.
  }
}
