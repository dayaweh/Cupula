import type { DreamCredit, DreamLicense } from '@cupula/contracts';

const LICENSE_NAMES: Record<DreamLicense, string> = {
  cc0: 'CC0',
  by: 'CC BY',
  'by-sa': 'CC BY-SA',
};

function creatorOf(credit: DreamCredit): string | null {
  const creator = credit.creator?.trim() ?? '';
  return creator === '' ? null : creator;
}

export function licenseLabel(credit: DreamCredit): string {
  const name = LICENSE_NAMES[credit.license];
  const version = credit.licenseVersion?.trim() ?? '';
  return version === '' ? name : `${name} ${version}`;
}

export function creditText(credit: DreamCredit): string {
  const creator = creatorOf(credit);
  if (creator !== null) {
    return `${creator} (${licenseLabel(credit)})`;
  }
  if (credit.license === 'cc0') {
    return 'Domínio público (CC0)';
  }
  return licenseLabel(credit);
}

export function footerCredits(
  items: readonly { readonly credit: DreamCredit | null }[],
  max = 3,
): string | null {
  const unique: string[] = [];
  for (const item of items) {
    if (item.credit === null) {
      continue;
    }
    if (item.credit.license === 'cc0' && creatorOf(item.credit) === null) {
      continue;
    }
    const text = creditText(item.credit);
    if (!unique.includes(text)) {
      unique.push(text);
    }
  }
  if (unique.length === 0) {
    return null;
  }
  const shown = unique.slice(0, max);
  const extra = unique.length - shown.length;
  const suffix = extra > 0 ? ` +${String(extra)}` : '';
  return `Imagens: ${shown.join(', ')}${suffix}`;
}
