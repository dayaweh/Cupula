import type { DreamCredit } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { creditText, footerCredits, licenseLabel } from './credit.ts';

const CC0: DreamCredit = {
  creator: 'Museu',
  creatorUrl: null,
  license: 'cc0',
  licenseVersion: '1.0',
  licenseUrl: null,
  landingUrl: null,
  sourceId: 'image_1',
};

const BY: DreamCredit = {
  creator: 'Ana',
  creatorUrl: 'https://openverse.org/u/ana',
  license: 'by',
  licenseVersion: '4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  landingUrl: 'https://www.flickr.com/photos/ana/1',
  sourceId: 'image_2',
};

const BY_SA: DreamCredit = {
  creator: 'João',
  creatorUrl: null,
  license: 'by-sa',
  licenseVersion: '3.0',
  licenseUrl: null,
  landingUrl: null,
  sourceId: 'image_3',
};

describe('crédito: licenseLabel', () => {
  it('nomeia as três licenças com a versão', () => {
    expect(licenseLabel(BY)).toBe('CC BY 4.0');
    expect(licenseLabel(BY_SA)).toBe('CC BY-SA 3.0');
    expect(licenseLabel(CC0)).toBe('CC0 1.0');
  });

  it('sem versão, fica só o nome', () => {
    expect(licenseLabel({ ...BY, licenseVersion: null })).toBe('CC BY');
    expect(licenseLabel({ ...BY_SA, licenseVersion: null })).toBe('CC BY-SA');
    expect(licenseLabel({ ...CC0, licenseVersion: null })).toBe('CC0');
  });
});

describe('crédito: creditText', () => {
  it('junta o autor e a licença', () => {
    expect(creditText(BY)).toBe('Ana (CC BY 4.0)');
    expect(creditText(BY_SA)).toBe('João (CC BY-SA 3.0)');
  });

  it('aparar o nome do autor', () => {
    expect(creditText({ ...CC0, creator: '  Museu  ' })).toBe('Museu (CC0 1.0)');
  });

  it('CC0 sem autor vira domínio público', () => {
    expect(creditText({ ...CC0, creator: null })).toBe('Domínio público (CC0)');
    expect(creditText({ ...CC0, creator: '   ' })).toBe('Domínio público (CC0)');
  });

  it('sem autor, mostra só a licença', () => {
    expect(creditText({ ...BY, creator: null })).toBe('CC BY 4.0');
  });
});

describe('crédito: footerCredits', () => {
  const items = (...credits: readonly (DreamCredit | null)[]) =>
    credits.map((credit) => ({ credit }));

  it('sem crédito não há rodapé', () => {
    expect(footerCredits([])).toBeNull();
    expect(footerCredits(items(null, null))).toBeNull();
  });

  it('monta a linha dos créditos', () => {
    expect(footerCredits(items(BY, CC0))).toBe('Imagens: Ana (CC BY 4.0), Museu (CC0 1.0)');
  });

  it('corta em três e conta o resto', () => {
    const fourth = { ...BY, sourceId: 'image_4', creator: 'Lia' };
    expect(footerCredits(items(BY, CC0, BY_SA, fourth))).toBe(
      'Imagens: Ana (CC BY 4.0), Museu (CC0 1.0), João (CC BY-SA 3.0) +1',
    );
  });

  it('respeita o limite pedido', () => {
    expect(footerCredits(items(BY, CC0, BY_SA), 1)).toBe('Imagens: Ana (CC BY 4.0) +2');
  });

  it('não repete o mesmo crédito', () => {
    const copy = { ...BY, sourceId: 'image_9' };
    expect(footerCredits(items(BY, copy, CC0))).toBe('Imagens: Ana (CC BY 4.0), Museu (CC0 1.0)');
  });

  it('CC0 sem autor não entra no rodapé', () => {
    expect(footerCredits(items({ ...CC0, creator: null }))).toBeNull();
    expect(footerCredits(items({ ...CC0, creator: null }, BY))).toBe('Imagens: Ana (CC BY 4.0)');
  });
});
