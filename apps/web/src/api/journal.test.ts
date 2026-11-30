import { describe, expect, it } from 'vitest';
import { pageSummarySchema } from '@cupula/contracts';
import { FakeApi } from '../test/fake-api.ts';
import { apiRequest } from './client.ts';
import {
  getJournalDay,
  getJournalSummary,
  listJournalDays,
  openJournalDay,
  updateJournalDay,
} from './journal.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

describe('cliente do Diário: leitura', () => {
  it('dia sem registro devolve o vazio do contrato', async () => {
    setup();

    const day = await getJournalDay('2026-11-10');

    expect(day).toEqual({
      day: '2026-11-10',
      pageId: null,
      mood: null,
      starred: false,
      highlight: null,
    });
  });

  it('o mês lista as entradas em ordem de dia', async () => {
    setup();
    await updateJournalDay('2026-11-12', { mood: 4 });
    await updateJournalDay('2026-11-03', { starred: true });
    await updateJournalDay('2025-12-01', { mood: 2 });

    const month = await listJournalDays('2026-11');

    expect(month.items.map((item) => item.day)).toEqual(['2026-11-03', '2026-11-12']);
    expect(month.items[1]?.mood).toBe(4);
    expect(month.items[0]?.starred).toBe(true);
  });
});

describe('cliente do Diário: escrita', () => {
  it('abrir o dia cria a nota sob a coleção "Diário" com o título do dia', async () => {
    const api = setup();

    const opened = await openJournalDay('2026-11-10');

    expect(opened.day).toBe('2026-11-10');
    const page = api.pages.find((item) => item.id === opened.pageId);
    const collection = api.pages.find((item) => item.title === 'Diário');
    expect(page?.title).toBe('Diário: 10 de novembro de 2026');
    expect(page?.parentId).toBe(collection?.id);
    expect((await getJournalDay('2026-11-10')).pageId).toBe(opened.pageId);
  });

  it('abrir de novo é idempotente e não duplica a nota', async () => {
    const api = setup();

    const first = await openJournalDay('2026-11-10');
    const second = await openJournalDay('2026-11-10');

    expect(second.pageId).toBe(first.pageId);
    expect(api.pages.filter((item) => item.title.startsWith('Diário: '))).toHaveLength(1);
  });

  it('humor, estrela e destaque gravam na hora e voltam no dia', async () => {
    setup();

    const updated = await updateJournalDay('2026-11-10', {
      mood: 5,
      starred: true,
      highlight: 'O dia rendeu.',
    });

    expect(updated.mood).toBe(5);
    expect(updated.starred).toBe(true);
    expect(updated.highlight).toBe('O dia rendeu.');
    expect(updated.pageId).toBeNull();
    expect((await getJournalDay('2026-11-10')).mood).toBe(5);
  });

  it('dia futuro é recusado ao abrir', async () => {
    setup();

    await expect(openJournalDay('2026-11-14')).rejects.toMatchObject({
      status: 400,
      code: 'journal_future_day',
    });
  });

  it('humor fora de 1 a 5 é recusado antes da chamada', () => {
    const api = setup();

    expect(() => updateJournalDay('2026-11-10', { mood: 6 })).toThrow();
    expect(api.callsTo('PUT', '/journal/2026-11-10')).toHaveLength(0);
  });

  it('marcar humor sem nota não cria a página do dia', async () => {
    const api = setup();

    const day = await updateJournalDay('2026-11-10', { mood: 3 });

    expect(day.pageId).toBeNull();
    expect(api.pages.some((item) => item.title.startsWith('Diário: '))).toBe(false);
  });

  it('nota apagada: abrir cria outra e religa; restaurar a antiga não troca a ligação', async () => {
    const api = setup();
    const first = await openJournalDay('2026-11-10');
    const oldPage = api.pages.find((item) => item.id === first.pageId);
    if (oldPage !== undefined) oldPage.deletedAt = api.now;

    const second = await openJournalDay('2026-11-10');

    expect(second.pageId).not.toBe(first.pageId);
    expect((await getJournalDay('2026-11-10')).pageId).toBe(second.pageId);

    if (oldPage !== undefined) oldPage.deletedAt = null;
    const third = await openJournalDay('2026-11-10');
    expect(third.pageId).toBe(second.pageId);
  });

  it('o painel do dia ignora eventos de calendários escondidos', async () => {
    const api = setup();
    const visible = api.addCalendar('Pessoal', { isDefault: true });
    const hidden = api.addCalendar('Escondido', { isVisible: false });
    api.addEvent({
      title: 'Visível',
      calendarId: visible.id,
      allDay: true,
      startAt: Date.UTC(2026, 10, 10),
      endAt: Date.UTC(2026, 10, 11),
    });
    api.addEvent({
      title: 'Escondido',
      calendarId: hidden.id,
      allDay: true,
      startAt: Date.UTC(2026, 10, 10),
      endAt: Date.UTC(2026, 10, 11),
    });

    const summary = await getJournalSummary('2026-11-10');

    expect(summary.events.map((item) => item.title)).toEqual(['Visível']);
  });

  it('a nota do diário não pode ser movida para uma cúpula', async () => {
    setup();
    const opened = await openJournalDay('2026-11-10');

    await expect(
      apiRequest({
        method: 'PATCH',
        path: `/pages/${opened.pageId}`,
        body: { cupolaId: '00000000-0000-7000-8000-000000000999' },
        schema: pageSummarySchema,
      }),
    ).rejects.toMatchObject({ status: 400, code: 'special_page_personal' });
  });
});
