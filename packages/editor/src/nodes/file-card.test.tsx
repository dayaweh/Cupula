import { afterEach, describe, expect, it } from 'vitest';

import { createFileCard } from './file-card.ts';

afterEach(() => {
  document.body.replaceChildren();
});

describe('cartão de arquivo', () => {
  it('isola o nome original em <bdi>, mesmo com marca de direção', () => {
    const hostile = 'fatura\u202Egnp.exe';
    const card = createFileCard(document, {
      fileId: '0f8fad5b-d9cb-469f-a165-70867728950e',
      info: { name: hostile, mime: 'application/octet-stream', size: 12 },
      caption: 'Comprovante',
    });

    const link = card.querySelector('a.note-file__name');
    expect(link).not.toBeNull();
    const isolated = link?.querySelector('bdi');
    expect(isolated).not.toBeNull();
    expect(isolated?.textContent).toBe(hostile);
    expect(link?.textContent).toBe(hostile);
    expect(link?.children).toHaveLength(1);
  });

  it('sem metadados usa a legenda no <bdi>, não um nó cru', () => {
    const card = createFileCard(document, {
      fileId: '0f8fad5b-d9cb-469f-a165-70867728950e',
      info: null,
      caption: 'Contrato assinado',
    });

    const isolated = card.querySelector('a.note-file__name > bdi');
    expect(isolated?.textContent).toBe('Contrato assinado');
  });
});
