import { cn } from '@cupula/ui';

const MIN_ALPHA = 0.35;
const MAX_ALPHA = 0.7;
const TARGET_CONTRAST = 4.5;

export const FALLBACK_MEAN_LUMINANCE = 0.5;
export const LIGHT_TEXT_LUMINANCE = 0.05;
export const DARK_TEXT_LUMINANCE = 0.95;

function requiredAlpha(meanLuminance: number, textLuminance: number): number {
  if (textLuminance > 0.5) {
    const target = (textLuminance + 0.05) / TARGET_CONTRAST - 0.05;
    if (meanLuminance <= 0) return 0;
    return 1 - target / meanLuminance;
  }
  const target = TARGET_CONTRAST * (textLuminance + 0.05) - 0.05;
  if (meanLuminance >= 1) return 0;
  return (target - meanLuminance) / (1 - meanLuminance);
}

export function veilAlpha(meanLuminance: number, textLuminance: number): number {
  const required = requiredAlpha(meanLuminance, textLuminance);
  const clamped = Math.min(MAX_ALPHA, Math.max(MIN_ALPHA, required));
  return Math.ceil(clamped * 100 - 1e-9) / 100;
}

function luminanceOf(red: number, green: number, blue: number): number {
  const channel = (value: number): number => {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

export function meanLuminanceOf(pixels: ArrayLike<number>): number {
  let total = 0;
  let count = 0;
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    const alpha = pixels[index + 3] ?? 255;
    if (alpha === 0) continue;
    total += luminanceOf(pixels[index] ?? 0, pixels[index + 1] ?? 0, pixels[index + 2] ?? 0);
    count += 1;
  }
  return count === 0 ? FALLBACK_MEAN_LUMINANCE : total / count;
}

async function loadSource(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      resolve(image);
    };
    image.onerror = () => {
      reject(new Error('image_unreadable'));
    };
    image.src = src;
  });
}

export async function measureMeanLuminance(src: string): Promise<number> {
  try {
    const image = await loadSource(src);
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context === null) return FALLBACK_MEAN_LUMINANCE;
    context.drawImage(image, 0, 0, 32, 32);
    const data = context.getImageData(0, 0, 32, 32).data;
    return meanLuminanceOf(data);
  } catch {
    return FALLBACK_MEAN_LUMINANCE;
  }
}

export interface VeilProps {
  readonly meanLuminance: number;
  readonly textLuminance?: number;
  readonly className?: string;
}

export function Veil({
  meanLuminance,
  textLuminance = LIGHT_TEXT_LUMINANCE,
  className,
}: VeilProps) {
  const alpha = veilAlpha(meanLuminance, textLuminance);
  return (
    <span
      aria-hidden="true"
      data-testid="dream-veil"
      data-veil-alpha={alpha}
      style={{ opacity: alpha }}
      className={cn('pointer-events-none absolute inset-0 bg-area-wash', className)}
    />
  );
}
