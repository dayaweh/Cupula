const MIN_ALPHA = 0.35;
const MAX_ALPHA = 0.7;
const TARGET_CONTRAST = 4.5;

function requiredAlpha(meanLuminance: number, textLuminance: number): number {
  if (textLuminance > 0.5) {
    const target = (textLuminance + 0.05) / TARGET_CONTRAST - 0.05;
    if (meanLuminance <= 0) {
      return 0;
    }
    return 1 - target / meanLuminance;
  }
  const target = TARGET_CONTRAST * (textLuminance + 0.05) - 0.05;
  if (meanLuminance >= 1) {
    return 0;
  }
  return (target - meanLuminance) / (1 - meanLuminance);
}

export function veilAlpha(meanLuminance: number, textLuminance: number): number {
  const required = requiredAlpha(meanLuminance, textLuminance);
  const clamped = Math.min(MAX_ALPHA, Math.max(MIN_ALPHA, required));
  return Math.ceil(clamped * 100 - 1e-9) / 100;
}
