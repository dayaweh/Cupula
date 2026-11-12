/** Sobrescreve o conteúdo com zeros. Use ao terminar de usar uma chave. */
export function zeroize(buffer: Buffer): void {
  buffer.fill(0);
}
