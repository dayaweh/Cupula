import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { getDreamBoard } from './dream-boards.ts';
import { getGoal } from './goals.ts';
import { getProject } from './projects.ts';
import { getTravelTrip, listTravelPlaces } from './travel.ts';
import {
  copyDream,
  createDream,
  createDreamFromTravel,
  deleteDream,
  dismissDreamSuggestion,
  getDream,
  getDreamImpact,
  getDreamToday,
  getDreamTravelCandidates,
  linkDream,
  listDreamLinks,
  listDreams,
  listRealizedDreams,
  realizeDream,
  reorderDreams,
  setDreamImage,
  transformDream,
  unlinkDream,
  unrealizeDream,
  updateDream,
  visitDreams,
} from './dreams.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

describe('cliente de Sonhos: leitura', () => {
  it('cria o sonho com os padrões do contrato', async () => {
    const api = setup();
    const area = api.addLifeArea('Lar');

    const dream = await createDream({
      title: 'Casa de pedra com vista para o mar',
      phrase: 'Acordar com o mar ao fundo e a manhã inteira pela frente.',
      lifeAreaId: area.id,
      horizon: { kind: 'year', year: 2027 },
    });

    expect(dream.title).toBe('Casa de pedra com vista para o mar');
    expect(dream.status).toBe('dreaming');
    expect(dream.cupolaId).toBeNull();
    expect(dream.myRole).toBeNull();
    expect(dream.horizon).toEqual({ kind: 'year', year: 2027, day: null });
    expect(dream.image).toBeNull();
    expect(dream.credit).toBeNull();
    expect(dream.page).toBeNull();
    expect(dream.boardIds).toEqual([]);
    expect(dream.progress).toEqual([]);
    expect(dream.realized).toBeNull();
    expect(dream.realizedSuggestion).toBeNull();
    expect(dream.revision).toBe(1);
    expect(dream.position).toBe(0);
  });

  it('lê o detalhe com os quadros onde aparece', async () => {
    const api = setup();
    const dream = api.addDream('Morar perto de um farol');
    const board = api.addDreamBoard('Família');
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });

    const detail = await getDream(dream.id);

    expect(detail.id).toBe(dream.id);
    expect(detail.boards.map((item) => item.id)).toEqual([board.id]);
    expect(detail.boards[0]?.name).toBe('Família');
  });

  it('id desconhecido responde 404', async () => {
    setup();
    await expect(getDream('00000000-0000-7000-8000-999999999999')).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
    });
  });

  it('lista por status, área, tag, horizonte e busca, com ordem', async () => {
    const api = setup();
    const area = api.addLifeArea('Lar');
    const tag = { id: api.id(), name: 'mar', color: null, createdAt: api.now, updatedAt: api.now };
    api.tags.push(tag);
    const primeiro = api.addDream('Casa de pedra', {
      lifeAreaId: area.id,
      tagIds: [tag.id],
      horizon: { kind: 'year', year: 2027 },
    });
    const segundo = api.addDream('Fazer mergulho', {
      horizon: { kind: 'someday', year: null, day: null },
    });
    api.addDream('Viagem ao Japão', {
      horizon: { kind: 'date', year: null, day: '2028-04-10' },
      status: 'realized',
    });

    expect((await listDreams({ status: 'dreaming' })).items.map((item) => item.id)).toEqual([
      primeiro.id,
      segundo.id,
    ]);
    expect((await listDreams({ areaId: area.id })).items.map((item) => item.id)).toEqual([
      primeiro.id,
    ]);
    expect((await listDreams({ tagId: tag.id })).items.map((item) => item.id)).toEqual([
      primeiro.id,
    ]);
    expect((await listDreams({ horizon: 'someday' })).items.map((item) => item.id)).toEqual([
      segundo.id,
    ]);
    expect((await listDreams({ q: 'mergulho' })).items.map((item) => item.id)).toEqual([
      segundo.id,
    ]);
    expect((await listDreams({ sort: 'name' })).items.map((item) => item.title)).toEqual([
      'Casa de pedra',
      'Fazer mergulho',
      'Viagem ao Japão',
    ]);
  });

  it('sonho do dia sai do quadro principal pessoal e exige imagem ou frase', async () => {
    const api = setup();
    expect(await getDreamToday()).toBeNull();

    api.addDream('Sem imagem nem frase');
    const candidato = api.addDream('Casa de pedra', { phrase: 'Acordar com o mar' });
    const board = api.ensureMainDreamBoard();
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: candidato.id });

    const today = await getDreamToday();

    expect(today?.boardId).toBe(board.id);
    expect(today?.dream.id).toBe(candidato.id);
  });

  it('linha do tempo de realizados agrupa por ano', async () => {
    const api = setup();
    const primeiro = api.addDream('Casa de pedra', {
      status: 'realized',
      realized: { day: '2027-03-10', note: 'Mudamos em março.' },
    });
    const segundo = api.addDream('Ver o mar', {
      status: 'realized',
      realized: { day: '2026-12-01', note: null },
    });
    api.addDream('Ainda sonhando');

    const timeline = await listRealizedDreams();

    expect(timeline.total).toBe(2);
    expect(timeline.years.map((year) => year.year)).toEqual([2027, 2026]);
    expect(timeline.years[0]?.dreams.map((item) => item.id)).toEqual([primeiro.id]);
    expect(timeline.years[1]?.dreams.map((item) => item.id)).toEqual([segundo.id]);
  });
});

describe('cliente de Sonhos: escrita', () => {
  it('edita com revisão e recusa revisão vencida', async () => {
    const api = setup();
    const area = api.addLifeArea('Lar');
    const tag = { id: api.id(), name: 'mar', color: null, createdAt: api.now, updatedAt: api.now };
    api.tags.push(tag);
    const dream = api.addDream('Casa de pedra');

    const editado = await updateDream(dream.id, {
      baseRevision: dream.revision,
      title: 'Casa de pedra com vista',
      phrase: 'Acordar com o mar',
      lifeAreaId: area.id,
      horizon: { kind: 'year', year: 2027 },
      tagIds: [tag.id],
    });

    expect(editado.title).toBe('Casa de pedra com vista');
    expect(editado.horizon.year).toBe(2027);
    expect(editado.tagIds).toEqual([tag.id]);
    expect(editado.lifeAreaId).toBe(area.id);
    expect(editado.revision).toBe(2);

    await expect(
      updateDream(dream.id, { baseRevision: dream.revision, title: 'Outra' }),
    ).rejects.toMatchObject({ status: 409, code: 'conflict' });
  });

  it('id desconhecido na escrita responde 404', async () => {
    setup();
    await expect(
      updateDream('00000000-0000-7000-8000-999999999999', { baseRevision: 1, title: 'Nada' }),
    ).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });

  it('realiza com data, nota e foto, e some do quadro ativo', async () => {
    const api = setup();
    const dream = api.addDream('Casa de pedra');
    const board = api.addDreamBoard('Meu quadro');
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });

    const realizado = await realizeDream(dream.id, {
      day: '2026-11-10',
      note: 'Mudamos em novembro.',
      photo: { fileId: api.id(), thumbFileId: api.id(), source: 'upload' },
    });

    expect(realizado.status).toBe('realized');
    expect(realizado.realized?.day).toBe('2026-11-10');
    expect(realizado.realized?.note).toBe('Mudamos em novembro.');
    expect(typeof realizado.realized?.photo?.fileId).toBe('string');
    expect(typeof realizado.realized?.photo?.thumbFileId).toBe('string');

    const boardDetail = await getDreamBoard(board.id);
    expect(boardDetail.items).toEqual([]);
    expect(boardDetail.dreams).toEqual([]);
  });

  it('recusa realizado no futuro', async () => {
    const api = setup();
    const dream = api.addDream('Casa de pedra');
    await expect(realizeDream(dream.id, { day: '2027-01-01' })).rejects.toMatchObject({
      status: 400,
      code: 'validation_error',
    });
  });

  it('leva de volta para a caminho com ligação e limpa o realizado', async () => {
    const api = setup();
    const goal = api.addGoal('Juntar a entrada');
    const dream = api.addDream('Casa de pedra', { status: 'realized' });
    api.dreamLinks.push({
      id: api.id(),
      dreamId: dream.id,
      targetType: 'goal',
      targetId: goal.id,
      suggestionDismissedAt: null,
      revision: 1,
      deletedAt: null,
    });

    const voltou = await unrealizeDream(dream.id);

    expect(voltou.status).toBe('on_the_way');
    expect(voltou.realized).toBeNull();
  });

  it('reordena a biblioteca', async () => {
    const api = setup();
    const primeiro = api.addDream('Um');
    const segundo = api.addDream('Dois');

    await reorderDreams([segundo.id, primeiro.id]);

    expect((await listDreams()).items.map((item) => item.id)).toEqual([segundo.id, primeiro.id]);
  });

  it('marca a visita', async () => {
    const api = setup();
    await visitDreams();
    expect(api.dreamsLastVisitAt).toBe(api.now);
    expect(api.callsTo('POST', '/dreams/visit')).toHaveLength(1);
  });

  it('copia para outro escopo recifrando a imagem e sem ligações', async () => {
    const api = setup();
    const cupola = api.addCupola('Casa');
    const tag = { id: api.id(), name: 'mar', color: null, createdAt: api.now, updatedAt: api.now };
    api.tags.push(tag);
    const goal = api.addGoal('Juntar a entrada');
    const original = api.addDream('Casa de pedra', {
      phrase: 'Acordar com o mar',
      horizon: { kind: 'year', year: 2027 },
      tagIds: [tag.id],
      image: { fileId: api.id(), thumbFileId: api.id(), source: 'upload' },
    });
    api.dreamLinks.push({
      id: api.id(),
      dreamId: original.id,
      targetType: 'goal',
      targetId: goal.id,
      suggestionDismissedAt: null,
      revision: 1,
      deletedAt: null,
    });

    const copia = await copyDream(original.id, { cupolaId: cupola.id });

    expect(copia.id).not.toBe(original.id);
    expect(copia.cupolaId).toBe(cupola.id);
    expect(copia.myRole).toBe('owner');
    expect(copia.status).toBe('dreaming');
    expect(copia.title).toBe(original.title);
    expect(copia.phrase).toBe(original.phrase);
    expect(copia.horizon.year).toBe(2027);
    expect(copia.tagIds).toEqual([tag.id]);
    expect(copia.progress).toEqual([]);
    expect(copia.image?.fileId).not.toBe(original.image?.fileId);
    expect(copia.image?.thumbFileId).not.toBe(original.image?.thumbFileId);
  });

  it('troca e limpa a imagem do sonho', async () => {
    const api = setup();
    const dream = api.addDream('Casa de pedra');
    const fileId = api.id();
    const thumbFileId = api.id();

    const comImagem = await setDreamImage(dream.id, {
      upload: { fileId, thumbFileId, source: 'app' },
    });
    expect(comImagem.image).toEqual({ fileId, thumbFileId, source: 'app' });

    const semImagem = await setDreamImage(dream.id, { upload: null });
    expect(semImagem.image).toBeNull();
  });

  it('apaga o sonho e tira ele dos quadros', async () => {
    const api = setup();
    const dream = api.addDream('Casa de pedra');
    const board = api.addDreamBoard('Meu quadro');
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });

    await deleteDream(dream.id);

    await expect(getDream(dream.id)).rejects.toMatchObject({ status: 404 });
    expect((await getDreamBoard(board.id)).items).toEqual([]);
  });

  it('conta quadros, ligações e menções no impacto', async () => {
    const api = setup();
    const dream = api.addDream('Casa de pedra');
    const goal = api.addGoal('Juntar a entrada');
    const board = api.addDreamBoard('Meu quadro');
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
    api.dreamLinks.push({
      id: api.id(),
      dreamId: dream.id,
      targetType: 'goal',
      targetId: goal.id,
      suggestionDismissedAt: null,
      revision: 1,
      deletedAt: null,
    });
    const nota = api.addPage('Nota');
    api.addDreamMention(nota.id, dream.id);

    expect(await getDreamImpact(dream.id)).toEqual({ boards: 1, links: 1, mentions: 1 });
  });

  it('aceita a frequência de revisitar nos ajustes', async () => {
    const api = setup();
    const response = await fetch('/api/v1/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Cupula-Request': '1' },
      body: JSON.stringify({ dreams: { revisit: 'monthly' } }),
    });

    expect(response.status).toBe(200);
    expect(api.settings.dreams.revisit).toBe('monthly');
  });

  it('a nota lista os sonhos mencionados e o sonho ligado', async () => {
    const api = setup();
    const mencionado = api.addDream('Casa de pedra');
    const ligado = api.addDream('Morar perto do mar');
    const pagina = api.addPage('Nota de sonhos');
    api.addDreamMention(pagina.id, mencionado.id);
    const ligadoRecord = api.dreams.find((item) => item.id === ligado.id);
    if (ligadoRecord === undefined) throw new Error('Sonho ligado inexistente no fake.');
    ligadoRecord.pageId = pagina.id;

    const response = await fetch(`/api/v1/pages/${pagina.id}/attached`);
    const body = (await response.json()) as { dreams: { id: string; title: string }[] };

    expect(response.status).toBe(200);
    expect(body.dreams).toEqual([
      { id: mencionado.id, title: 'Casa de pedra' },
      { id: ligado.id, title: 'Morar perto do mar' },
    ]);
  });
});

describe('cliente de Sonhos: ligações e transformar', () => {
  it('transforma em meta, põe a caminho e mostra o progresso', async () => {
    const api = setup();
    const area = api.addLifeArea('Lar');
    const dream = api.addDream('Casa de pedra', { lifeAreaId: area.id });

    const transformado = await transformDream(dream.id, {
      target: 'goal',
      fields: { kind: 'numeric', unit: 'BRL', startValue: 0, targetValue: 1_000 },
    });

    expect(transformado.status).toBe('on_the_way');
    expect(transformado.progress).toHaveLength(1);
    expect(transformado.progress[0]?.label).toBe('meta 0%');
    expect(transformado.progress[0]?.percent).toBe(0);
    expect(transformado.progress[0]?.fulfilled).toBe(false);
    expect(transformado.realizedSuggestion).toBeNull();

    const alvo = api.goals.find((item) => item.title === 'Casa de pedra');
    expect(alvo?.lifeAreaId).toBe(area.id);
    expect((await getGoal(alvo?.id ?? '')).dream).toEqual({ id: dream.id, title: 'Casa de pedra' });
  });

  it('sugere realizado quando a meta cumpre e dispensa não volta', async () => {
    const api = setup();
    const dream = api.addDream('Casa de pedra');
    await transformDream(dream.id, {
      target: 'goal',
      fields: { kind: 'boolean' },
    });
    const goal = api.goals[0];
    if (goal !== undefined) goal.completedAt = api.now;

    const comSugestao = await getDream(dream.id);
    expect(comSugestao.progress[0]?.fulfilled).toBe(true);
    expect(comSugestao.realizedSuggestion).toEqual({
      targetType: 'goal',
      targetId: goal?.id ?? '',
      title: 'Casa de pedra',
    });

    const link = comSugestao.progress[0];
    const dispensado = await dismissDreamSuggestion(dream.id, link?.linkId ?? '');
    expect(dispensado.realizedSuggestion).toBeNull();

    expect((await getDream(dream.id)).realizedSuggestion).toBeNull();
  });

  it('ligar não duplica e desligar não volta o status', async () => {
    const api = setup();
    const goal = api.addGoal('Juntar a entrada');
    const dream = api.addDream('Casa de pedra');

    await linkDream(dream.id, { targetType: 'goal', targetId: goal.id });
    await expect(
      linkDream(dream.id, { targetType: 'goal', targetId: goal.id }),
    ).rejects.toMatchObject({ status: 409, code: 'conflict' });

    const links = await listDreamLinks(dream.id);
    const desligado = await unlinkDream(dream.id, links.items[0]?.id ?? '');

    expect(desligado.status).toBe('on_the_way');
    expect(desligado.progress).toEqual([]);
  });

  it('transforma nos quatro alvos com a ligação nos dois sentidos', async () => {
    const api = setup();
    const cupola = api.addCupola('Casa');
    const sonho = api.addDream('Japão', { cupolaId: cupola.id });

    const projeto = await transformDream(sonho.id, { target: 'project', fields: {} });
    const projetoAlvo = api.projects.find((item) => item.name === 'Japão');
    expect(projetoAlvo?.cupolaId).toBe(cupola.id);
    expect((await getProject(projetoAlvo?.id ?? '')).dream).toEqual({
      id: sonho.id,
      title: 'Japão',
    });
    expect(projeto.progress[0]?.targetType).toBe('project');

    const viagem = await transformDream(sonho.id, {
      target: 'travel_trip',
      fields: { startDay: '2028-04-10', endDay: '2028-04-20', timeZone: 'Asia/Tokyo' },
    });
    const viagemAlvo = api.travelTrips.find((item) => item.name === 'Japão');
    expect(viagemAlvo?.status).toBe('dream');
    expect(viagemAlvo?.cupolaId).toBe(cupola.id);
    expect((await getTravelTrip(viagemAlvo?.id ?? '')).dream).toEqual({
      id: sonho.id,
      title: 'Japão',
    });
    expect(viagem.progress).toHaveLength(2);

    const lugar = await transformDream(sonho.id, {
      target: 'travel_place',
      fields: { city: 'Quioto', country: 'Japão' },
    });
    expect(lugar.progress).toHaveLength(3);
    expect(lugar.progress[2]?.label).toBe('quero conhecer');
    expect(lugar.status).toBe('on_the_way');
  });

  it('alvo desconhecido responde 404', async () => {
    const api = setup();
    const dream = api.addDream('Casa de pedra');
    await expect(
      linkDream(dream.id, {
        targetType: 'goal',
        targetId: '00000000-0000-7000-8000-999999999999',
      }),
    ).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });
});

describe('cliente de Sonhos: Trazer de Viagens', () => {
  it('lista viagens sonho e lugares desejados sem sonho', async () => {
    const api = setup();
    const board = api.ensureMainDreamBoard();
    const viagem = api.addTravelTrip('Japão', { status: 'dream' });
    api.addTravelTrip('Lisboa', { startDay: '2027-03-03', endDay: '2027-03-06' });
    const lugar = api.addTravelPlace('Sintra', { kind: 'wish' });
    api.addTravelPlace('Porto', { kind: 'visited' });

    const candidatos = await getDreamTravelCandidates(board.id);

    expect(candidatos.trips.map((item) => item.id)).toEqual([viagem.id]);
    expect(candidatos.places.map((item) => item.id)).toEqual([lugar.id]);
  });

  it('traz a viagem como sonho já ligado e ela some dos candidatos', async () => {
    const api = setup();
    const board = api.ensureMainDreamBoard();
    const viagem = api.addTravelTrip('Japão', { status: 'dream' });

    const dream = await createDreamFromTravel(board.id, { tripId: viagem.id });

    expect(dream.title).toBe('Japão');
    expect(dream.status).toBe('dreaming');
    expect(dream.progress).toHaveLength(1);
    expect(dream.boardIds).toEqual([board.id]);
    expect((await getTravelTrip(viagem.id)).dream).toEqual({ id: dream.id, title: 'Japão' });
    expect((await getDreamTravelCandidates(board.id)).trips).toEqual([]);
  });

  it('traz o lugar desejado com nome e país', async () => {
    const api = setup();
    const board = api.ensureMainDreamBoard();
    const lugar = api.addTravelPlace('Sintra', { kind: 'wish' });

    const dream = await createDreamFromTravel(board.id, { placeId: lugar.id });

    expect(dream.title).toBe('Sintra, Portugal');
    const lugares = await listTravelPlaces();
    expect(lugares.items.find((item) => item.id === lugar.id)?.dream).toEqual({
      id: dream.id,
      title: 'Sintra, Portugal',
    });
  });

  it('viagem pessoal não entra em quadro de cúpula', async () => {
    const api = setup();
    const cupola = api.addCupola('Casa');
    const board = api.addDreamBoard('Casa', { cupolaId: cupola.id });
    const viagem = api.addTravelTrip('Japão', { status: 'dream' });

    await expect(createDreamFromTravel(board.id, { tripId: viagem.id })).rejects.toMatchObject({
      status: 400,
      code: 'validation_error',
    });
  });
});
