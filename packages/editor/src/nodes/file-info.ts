export interface NoteFileInfo {
  readonly name: string;
  readonly mime: string;
  readonly size: number;
}

export type NoteFileResolver = (fileId: string) => NoteFileInfo | null;

export const NOTE_RASTER_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
] as const;

export const NOTE_PDF_MIME_TYPE = 'application/pdf';

function normalizeMime(mime: string): string {
  const [essence] = mime.split(';');
  return (essence ?? '').trim().toLowerCase();
}

export function isRasterImageMime(mime: string): boolean {
  const normalized = normalizeMime(mime);
  return NOTE_RASTER_IMAGE_MIME_TYPES.some((allowed) => allowed === normalized);
}

export function isSvgMime(mime: string): boolean {
  return normalizeMime(mime) === 'image/svg+xml';
}

export function isPdfMime(mime: string): boolean {
  return normalizeMime(mime) === NOTE_PDF_MIME_TYPE;
}

export function fileContentUrl(fileId: string): string {
  return `/api/v1/files/${encodeURIComponent(fileId)}`;
}
