export const RELOGIO_FIXO_PADRAO = '2026-12-02T15:00:00.000Z';

export function instanteFixo(): number {
  const doAmbiente = process.env.CUPULA_E2E_RELOGIO_FIXO?.trim() ?? '';
  const texto = doAmbiente === '' ? RELOGIO_FIXO_PADRAO : doAmbiente;
  const instante = Date.parse(texto);
  if (!Number.isFinite(instante)) {
    throw new Error(`CUPULA_E2E_RELOGIO_FIXO não é um instante válido: ${texto}`);
  }
  return instante;
}
