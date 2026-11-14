/**
 * Metadados de anexo usados pelos blocos de imagem e de arquivo (contrato da fase 1, seções
 * 2.10, 6.1 e 6.3).
 *
 * O documento guarda só `fileId`; nome, tipo e tamanho vêm de `GET /api/v1/files/:id/meta` e
 * quem renderiza o editor injeta a função `resolveFile` (a tela de D4/E possui o cache). Sem
 * resolvedor, o bloco mostra um cartão — nunca inventa `src` nem tenta adivinhar o tipo.
 */

/** Metadados mínimos de um anexo, já validados pela rota de arquivos. */
export interface NoteFileInfo {
  readonly name: string;
  readonly mime: string;
  readonly size: number;
}

/** Busca os metadados de um anexo; `null` quando ainda não estão disponíveis. */
export type NoteFileResolver = (fileId: string) => NoteFileInfo | null;

/**
 * Tipos que podem virar `<img>` (seção 2.10). SVG fica de fora de propósito: mesmo servido como
 * `attachment`, ele nunca entra como imagem no editor (S7).
 */
export const NOTE_RASTER_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
] as const;

export const NOTE_PDF_MIME_TYPE = 'application/pdf';

/** Tipo MIME normalizado em minúsculas, sem parâmetros (`image/png; charset=x` vira `image/png`). */
function normalizeMime(mime: string): string {
  const [essence] = mime.split(';');
  return (essence ?? '').trim().toLowerCase();
}

/** O anexo é uma imagem raster que pode ser exibida em `<img>`? */
export function isRasterImageMime(mime: string): boolean {
  const normalized = normalizeMime(mime);
  return NOTE_RASTER_IMAGE_MIME_TYPES.some((allowed) => allowed === normalized);
}

/** O anexo é SVG (vira cartão de download, nunca `<img>`). */
export function isSvgMime(mime: string): boolean {
  return normalizeMime(mime) === 'image/svg+xml';
}

/** O anexo é PDF (prévia depende do spike P1; por padrão, cartão). */
export function isPdfMime(mime: string): boolean {
  return normalizeMime(mime) === NOTE_PDF_MIME_TYPE;
}

/**
 * URL de conteúdo do anexo, montada no front a partir de `fileId` (seção 2.10). É a rota real de
 * `apps/server/src/routes/files.ts`: `GET /api/v1/files/:id`, mesma origem, `nosniff`.
 */
export function fileContentUrl(fileId: string): string {
  return `/api/v1/files/${encodeURIComponent(fileId)}`;
}
