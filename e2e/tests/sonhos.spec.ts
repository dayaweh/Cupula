import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import {
  apiCreate,
  apiGet,
  apiPatch,
  apiPut,
  callApi,
  escapeRegExp,
  idFrom,
  isList,
  isRecord,
  localDayInput,
  signIn,
} from './helpers.ts';

const FIXTURES = path.join(import.meta.dirname, 'fixtures');
const IMAGE_UPLOAD = path.join(FIXTURES, 'imagem-viagem.png');
const IMAGE_BACKGROUND = path.join(FIXTURES, 'paisagem-sonho.png');

const BOARD = 'Meu quadro';
const DREAM = 'Casa de pedra com vista para o mar';
const DREAM_PHRASE = 'Acordar com o mar ao fundo e a manhã inteira pela frente.';
const LOOSE_TEXT = '2027 é o ano da casa';
const OPENVERSE_DREAM = 'Morar perto de um farol';
const OPENVERSE_TITLE = 'Farol na costa';
const OPENVERSE_CREATOR = 'Ana Fotógrafa';
const TRIP = 'Sintra ao mar';
const PLACE = 'Sintra';
const NOTE = 'Sonhos no papel';
const AREA = 'Lar';
const TAG_A = 'Casa';
const TAG_B = 'Mar';

const REALIZED_NOTE = 'A chave na mão e o mar na janela.';

const CANVAS_REGION = 'Área livre do quadro';
const MOSAIC_REGION = 'Mosaico do quadro';

interface BoardItemGeometry {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotation: number;
}

function itemsOf(body: unknown): readonly unknown[] {
  return isRecord(body) && isList(body['items']) ? body['items'] : [];
}

function boardItems(body: Record<string, unknown>): readonly Record<string, unknown>[] {
  const items = body['items'];
  return isList(items)
    ? items.filter((item): item is Record<string, unknown> => isRecord(item))
    : [];
}

async function ensureNamed(page: Page, target: string, name: string): Promise<string> {
  const body = await apiGet(page, target);
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === name && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiCreate(page, target, { name });
  return idFrom(created, `POST ${target}`);
}

async function removeAll(page: Page, listUrl: string, basePath: string): Promise<void> {
  const body = await apiGet(page, listUrl);
  for (const item of itemsOf(body)) {
    if (!isRecord(item) || typeof item['id'] !== 'string') continue;
    const { status } = await callApi(page, 'DELETE', `${basePath}/${item['id']}`, undefined);
    expect(status, `DELETE ${basePath}/${item['id']}`).toBe(200);
  }
}

async function resetDreamData(page: Page): Promise<void> {
  await removeAll(page, '/api/v1/dreams?limit=100', '/api/v1/dreams');
  await removeAll(page, '/api/v1/dreams?limit=100&status=realized', '/api/v1/dreams');
  await removeAll(page, '/api/v1/dreams/boards', '/api/v1/dreams/boards');
}

async function findDream(page: Page, title: string): Promise<Record<string, unknown>> {
  const body = await apiGet(page, `/api/v1/dreams?limit=100&q=${encodeURIComponent(title)}`);
  const found = itemsOf(body).find((item) => isRecord(item) && item['title'] === title);
  if (!isRecord(found)) throw new Error(`O sonho "${title}" não voltou na biblioteca.`);
  return found;
}

async function findRealizedDream(page: Page, title: string): Promise<Record<string, unknown>> {
  const body = await apiGet(page, '/api/v1/dreams?status=realized&limit=100');
  const found = itemsOf(body).find((item) => isRecord(item) && item['title'] === title);
  if (!isRecord(found)) throw new Error(`O sonho realizado "${title}" não voltou.`);
  return found;
}

async function boardOf(page: Page, boardId: string): Promise<Record<string, unknown>> {
  return apiGet(page, `/api/v1/dreams/boards/${boardId}`);
}

function geometryOf(
  board: Record<string, unknown>,
  predicate: (item: Record<string, unknown>) => boolean,
): BoardItemGeometry {
  const found = boardItems(board).find(predicate);
  if (found === undefined) throw new Error('O item esperado não está no quadro.');
  return {
    id: String(found['id']),
    x: Number(found['x']),
    y: Number(found['y']),
    width: Number(found['width']),
    height: Number(found['height']),
    rotation: Number(found['rotation']),
  };
}

async function saveGeometry(
  page: Page,
  boardId: string,
  entries: readonly (BoardItemGeometry & { readonly z: number })[],
): Promise<void> {
  const board = await boardOf(page, boardId);
  const all = boardItems(board).map((item) => {
    const replaced = entries.find((entry) => entry.id === item['id']);
    return replaced === undefined
      ? {
          id: item['id'],
          x: item['x'],
          y: item['y'],
          width: item['width'],
          height: item['height'],
          rotation: item['rotation'],
          z: item['z'],
        }
      : {
          id: replaced.id,
          x: replaced.x,
          y: replaced.y,
          width: replaced.width,
          height: replaced.height,
          rotation: replaced.rotation,
          z: replaced.z,
        };
  });
  await apiPut(page, `/api/v1/dreams/boards/${boardId}/layout`, {
    layoutRevision: board['layoutRevision'],
    items: all,
  });
}

function boardFromUrl(page: Page): string {
  const pathname = new URL(page.url()).pathname;
  const id = pathname.split('/').at(-1) ?? '';
  expect(id.length).toBeGreaterThan(10);
  return id;
}

function canvas(page: Page): Locator {
  return page.getByRole('region', { name: CANVAS_REGION });
}

function mosaic(page: Page): Locator {
  return page.getByRole('region', { name: MOSAIC_REGION });
}

async function waitCanvas(page: Page): Promise<Locator> {
  const region = canvas(page);
  await expect(region.locator('canvas').first()).toBeVisible();
  return region;
}

async function openBoard(page: Page, boardId: string, view: 'livre' | 'mosaico'): Promise<void> {
  await page.goto(`/sonhos/quadros/${boardId}?visao=${view}`);
  if (view === 'livre') await waitCanvas(page);
  else await expect(mosaic(page)).toBeVisible();
}

async function openMosaicCard(page: Page, label: RegExp): Promise<void> {
  const card = mosaic(page).getByRole('article', { name: label });
  await expect(card).toBeVisible();
  await card.getByRole('button').first().click();
  await page.getByRole('menuitem', { name: 'Abrir' }).click();
}

async function chooseComputerImage(page: Page, file: string): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Escolher imagem' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'Do computador' })).toBeVisible();
  await dialog.locator('#dream-image-upload').setInputFiles(file);
  await expect(page.getByText('Imagem escolhida').first()).toBeVisible();
  await expect(dialog).toBeHidden();
}

function toast(page: Page, text: string): Locator {
  return page.getByText(text).first();
}

test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop',
    'a jornada roda uma vez, no projeto de computador, e muda o viewport por dentro.',
  );
});

test.describe('Quadro dos Sonhos', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test('vive o Quadro dos Sonhos inteiro, do primeiro acesso ao PNG', async ({
    page,
    pageHealth,
  }) => {
    test.setTimeout(600_000);
    await resetDreamData(page);
    await apiPatch(page, '/api/v1/settings', {
      dreams: { revisit: 'off' },
      online: { enabled: true },
    });
    const areaId = await ensureNamed(page, '/api/v1/life-areas', AREA);
    const tagA = await ensureNamed(page, '/api/v1/tags', TAG_A);
    const tagB = await ensureNamed(page, '/api/v1/tags', TAG_B);

    let boardId = '';
    let dreamId = '';
    let goalId = '';
    let tripId = '';
    let placeId = '';
    let looseTextId = '';

    await test.step('abre /sonhos pela primeira vez e vê "Meu quadro" vazio', async () => {
      await page.goto('/sonhos');
      await expect(page).toHaveURL(/\/sonhos\/quadros\/[0-9a-f-]{36}$/u);
      boardId = boardFromUrl(page);
      await expect(page.getByRole('heading', { level: 1, name: BOARD })).toBeVisible();
      await expect(
        page.getByRole('heading', { level: 2, name: 'Seu quadro está vazio' }),
      ).toBeVisible();
      await expect(page.getByText('Crie um sonho ou traga de Viagens.').first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Criar o primeiro sonho' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Novo sonho' }).first()).toBeVisible();

      const boards = await apiGet(page, '/api/v1/dreams/boards');
      const main = itemsOf(boards).find((item) => isRecord(item) && item['id'] === boardId);
      expect(isRecord(main) ? main['isMain'] : null).toBe(true);
      expect(isRecord(main) ? main['name'] : null).toBe(BOARD);
      expect(itemsOf(boards).length).toBe(1);
    });

    await test.step('cria o sonho com frase, horizonte 2027, área e tags', async () => {
      await page.getByRole('button', { name: 'Criar o primeiro sonho' }).click();
      const dialog = page.getByRole('dialog', { name: 'Novo sonho' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Título', { exact: true }).fill(DREAM);
      await dialog.getByLabel('Por que eu quero isso').fill(DREAM_PHRASE);
      await dialog.getByLabel('Horizonte').selectOption('year');
      await dialog.getByLabel('Ano', { exact: true }).fill('2027');
      await dialog.getByLabel('Área da vida').selectOption(areaId);
      await dialog.getByRole('checkbox', { name: TAG_A }).check();
      await dialog.getByRole('checkbox', { name: TAG_B }).check();
      await dialog.getByRole('button', { name: 'Criar sonho' }).click();
      await expect(toast(page, 'Sonho criado')).toBeVisible();
      await expect(dialog).toBeHidden();

      const created = await findDream(page, DREAM);
      dreamId = idFrom(created, 'GET /dreams');
      expect(created['phrase']).toBe(DREAM_PHRASE);
      expect(created['lifeAreaId']).toBe(areaId);
      expect(created['tagIds']).toEqual(expect.arrayContaining([tagA, tagB]));
      const horizon = created['horizon'];
      expect(isRecord(horizon) ? horizon['year'] : null).toBe(2027);
      expect(created['status']).toBe('dreaming');
      expect(created['boardIds']).toEqual([boardId]);

      const board = await boardOf(page, boardId);
      expect(boardItems(board).length).toBe(1);
      expect(boardItems(board)[0]?.['kind']).toBe('dream');
    });

    await test.step('envia a imagem do computador pelo seletor e a vê no detalhe', async () => {
      await page.getByRole('button', { name: 'Mosaico', exact: true }).click();
      await openMosaicCard(page, new RegExp(escapeRegExp(DREAM), 'u'));
      await expect(page).toHaveURL(new RegExp(`/sonhos/sonho/${dreamId}$`, 'u'));
      await expect(page.getByRole('heading', { level: 1, name: DREAM })).toBeVisible();
      await expect(page.getByText(DREAM_PHRASE)).toBeVisible();
      await expect(page.getByText('2027', { exact: true })).toBeVisible();
      await expect(page.getByText(AREA, { exact: true })).toBeVisible();

      await page.getByRole('button', { name: 'Escolher imagem' }).click();
      await chooseComputerImage(page, IMAGE_UPLOAD);
      await expect(page.getByRole('button', { name: 'Trocar imagem' })).toBeVisible();
      await expect(page.getByRole('img', { name: `Imagem do sonho ${DREAM}` })).toBeVisible();

      const updated = await findDream(page, DREAM);
      const image = updated['image'];
      expect(isRecord(image) ? image['source'] : null).toBe('upload');
      expect(isRecord(image) ? image['fileId'] : null).not.toBe(
        isRecord(image) ? image['thumbFileId'] : null,
      );
    });

    await test.step('move, gira 8° e redimensiona pelo teclado com Ctrl+Z e refaz', async () => {
      await openBoard(page, boardId, 'livre');
      const region = await waitCanvas(page);
      const initial = geometryOf(await boardOf(page, boardId), (item) =>
        item['kind'] === 'dream' ? item['dreamId'] === dreamId : false,
      );
      expect(initial).toMatchObject({ width: 240, height: 180, rotation: 0 });

      const surface = region.locator('div[aria-hidden="true"]').first();
      await surface.click({
        position: { x: initial.x + initial.width / 2, y: initial.y + initial.height / 2 },
      });
      const toolbar = page.getByRole('toolbar', { name: 'Ações do item selecionado' });
      await expect(toolbar).toBeVisible();
      await expect(toolbar.getByRole('button', { name: 'Abrir' })).toBeVisible();

      const live = region.locator('p[aria-live="polite"]');
      await page.keyboard.press('Shift+ArrowRight');
      await expect(live).toHaveText('Cartão movido');
      for (let step = 0; step < 8; step += 1) await page.keyboard.press(']');
      await expect(live).toHaveText('Girado 1°');
      await page.keyboard.press('+');
      await page.keyboard.press('+');
      await expect(live).toHaveText('Tamanho alterado');

      await expect
        .poll(async () =>
          geometryOf(await boardOf(page, boardId), (item) =>
            item['kind'] === 'dream' ? item['dreamId'] === dreamId : false,
          ),
        )
        .toMatchObject({ x: initial.x + 10, y: initial.y, width: 265, height: 198, rotation: 8 });

      for (let step = 0; step < 11; step += 1) await page.keyboard.press('Control+z');
      await expect(live).toHaveText('Desfeito');
      await expect
        .poll(async () =>
          geometryOf(await boardOf(page, boardId), (item) =>
            item['kind'] === 'dream' ? item['dreamId'] === dreamId : false,
          ),
        )
        .toMatchObject({ x: initial.x, y: initial.y, width: 240, height: 180, rotation: 0 });

      for (let step = 0; step < 11; step += 1) await page.keyboard.press('Control+Shift+z');
      await expect(live).toHaveText('Refeito');
      await expect
        .poll(async () =>
          geometryOf(await boardOf(page, boardId), (item) =>
            item['kind'] === 'dream' ? item['dreamId'] === dreamId : false,
          ),
        )
        .toMatchObject({ x: initial.x + 10, y: initial.y, width: 265, height: 198, rotation: 8 });

      await page.reload();
      await waitCanvas(page);
      const afterReload = geometryOf(await boardOf(page, boardId), (item) =>
        item['kind'] === 'dream' ? item['dreamId'] === dreamId : false,
      );
      expect(afterReload).toMatchObject({
        x: initial.x + 10,
        y: initial.y,
        width: 265,
        height: 198,
        rotation: 8,
      });
    });

    await test.step('acrescenta a frase solta e a vê no mosaico', async () => {
      const region = await waitCanvas(page);
      await page.getByRole('button', { name: 'Adicionar frase' }).click();
      const dialog = page.getByRole('dialog', { name: 'Adicionar frase' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Frase', { exact: true }).fill(LOOSE_TEXT);
      await dialog.getByLabel('Estilo').selectOption('phrase');
      await dialog.getByRole('button', { name: 'Adicionar', exact: true }).click();
      await expect(toast(page, 'Frase adicionada ao quadro')).toBeVisible();

      const surface = region.locator('div[aria-hidden="true"]').first();
      const viewport = await surface.evaluate((element) => ({
        width: element.clientWidth,
        height: element.clientHeight,
      }));
      await expect
        .poll(async () => {
          const current = geometryOf(
            await boardOf(page, boardId),
            (item) => item['kind'] === 'text',
          );
          return { x: current.x + current.width / 2, y: current.y + current.height / 2 };
        })
        .toEqual({
          x: Math.round(viewport.width / 2),
          y: Math.round(viewport.height / 2),
        });

      const board = await boardOf(page, boardId);
      const text = geometryOf(board, (item) => item['kind'] === 'text');
      const textRecord = boardItems(board).find((item) => item['kind'] === 'text');
      if (textRecord === undefined) throw new Error('A frase não entrou no quadro.');
      const topZ = Math.max(...boardItems(board).map((item) => Number(item['z'])));
      expect(Number(textRecord['z'])).toBe(topZ);
      looseTextId = text.id;
      await saveGeometry(page, boardId, [
        {
          ...text,
          x: 520,
          y: 20,
          width: 280,
          height: 120,
          z: 9,
        },
      ]);

      await page.getByRole('button', { name: 'Mosaico', exact: true }).click();
      await expect(
        mosaic(page).getByRole('article', { name: new RegExp(escapeRegExp(LOOSE_TEXT), 'u') }),
      ).toBeVisible();
      expect(looseTextId.length).toBeGreaterThan(10);
    });

    await test.step('reordena o mosaico pelo teclado e põe a frase no topo', async () => {
      await page.goto(`/sonhos/quadros/${boardId}?visao=mosaico`);
      const list = page.getByRole('list', { name: 'Itens do mosaico' });
      await expect(list.getByRole('listitem').first()).toBeVisible();

      await mosaic(page)
        .getByRole('button', { name: `Ações de ${LOOSE_TEXT}` })
        .click();
      await page.getByRole('menuitem', { name: 'Mover para…' }).click();
      const move = page.getByRole('dialog', { name: `Mover ${LOOSE_TEXT}` });
      await expect(move).toBeVisible();
      await move.getByRole('button', { name: 'Para o topo' }).click();
      await expect(toast(page, 'Movido')).toBeVisible();
      await expect(move).toBeHidden();

      const firstCard = list.getByRole('listitem').first().getByRole('article');
      await expect(firstCard).toHaveAccessibleName(new RegExp(`^${escapeRegExp(LOOSE_TEXT)}`, 'u'));

      const board = await boardOf(page, boardId);
      const text = geometryOf(board, (item) => item['kind'] === 'text');
      const dream = geometryOf(board, (item) =>
        item['kind'] === 'dream' ? item['dreamId'] === dreamId : false,
      );
      const positions = boardItems(board)
        .filter((item) => item['id'] === text.id || item['id'] === dream.id)
        .map((item) => ({ id: item['id'], position: Number(item['mosaicPosition']) }));
      expect(positions.find((entry) => entry.id === text.id)?.position ?? 99).toBeLessThan(
        positions.find((entry) => entry.id === dream.id)?.position ?? 0,
      );
    });

    await test.step('troca o fundo para céu da noite e depois para uma imagem com véu', async () => {
      await openBoard(page, boardId, 'livre');
      await page.getByRole('button', { name: 'Fundo' }).click();
      let dialog = page.getByRole('dialog', { name: 'Fundo do quadro' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('radio', { name: 'Céu da noite' }).click();
      await expect(toast(page, 'Fundo alterado')).toBeVisible();
      await expect(dialog).toBeHidden();
      expect((await boardOf(page, boardId))['background']).toBe('night');

      await page.getByRole('button', { name: 'Fundo' }).click();
      dialog = page.getByRole('dialog', { name: 'Fundo do quadro' });
      await dialog.getByRole('radio', { name: 'Sua imagem' }).click();
      await chooseComputerImage(page, IMAGE_BACKGROUND);
      await expect(toast(page, 'Fundo alterado').first()).toBeVisible();
      await expect.poll(async () => (await boardOf(page, boardId))['background']).toBe('image');
      const board = await boardOf(page, boardId);
      const backgroundImage = board['backgroundImage'];
      expect(isRecord(backgroundImage) ? backgroundImage['fileId'] : null).not.toBeNull();
      await expect(page.getByRole('img', { name: 'Fundo do quadro' })).toBeVisible();
    });

    await test.step('busca "lighthouse" no Openverse pelo fake e vê o crédito CC BY', async () => {
      await openBoard(page, boardId, 'livre');
      await page.getByRole('button', { name: 'Novo sonho' }).first().click();
      let dialog = page.getByRole('dialog', { name: 'Novo sonho' });
      await dialog.getByLabel('Título', { exact: true }).fill(OPENVERSE_DREAM);
      await dialog.getByLabel('Por que eu quero isso').fill('Ouvir o mar e acender a luz.');
      await dialog.getByLabel('Horizonte').selectOption('someday');
      await dialog.getByLabel('Área da vida').selectOption(areaId);
      await dialog.getByRole('button', { name: 'Criar sonho' }).click();
      await expect(toast(page, 'Sonho criado')).toBeVisible();
      const openverseDream = await findDream(page, OPENVERSE_DREAM);
      const openverseId = idFrom(openverseDream, 'GET /dreams');

      await openBoard(page, boardId, 'mosaico');
      await openMosaicCard(page, new RegExp(escapeRegExp(OPENVERSE_DREAM), 'u'));
      await page.getByRole('button', { name: 'Escolher imagem' }).click();
      dialog = page.getByRole('dialog', { name: 'Escolher imagem' });
      await expect(dialog).toBeVisible();
      const tabs = dialog.getByRole('tablist', { name: 'Fontes de imagem' });
      await expect(tabs.getByRole('tab')).toHaveText([
        'Do computador',
        'Fotos do app',
        'Buscar online',
      ]);
      await tabs.getByRole('tab', { name: 'Fotos do app' }).click();
      await expect(dialog.getByText('A foto é sempre copiada.')).toBeVisible();

      await tabs.getByRole('tab', { name: 'Buscar online' }).click();
      await dialog.getByLabel('Buscar imagens').fill('lighthouse');
      await dialog.getByRole('button', { name: 'Buscar', exact: true }).click();
      const results = dialog.getByRole('list', { name: 'Resultados da busca' });
      await expect(results).toBeVisible();
      const result = results.getByRole('listitem').filter({ hasText: OPENVERSE_TITLE });
      await expect(result).toContainText(OPENVERSE_CREATOR);
      await expect(result).toContainText('CC BY 4.0');
      await result.getByRole('button', { name: `Usar ${OPENVERSE_TITLE}` }).click();
      await expect(toast(page, 'Imagem escolhida')).toBeVisible();
      await expect(dialog).toBeHidden();

      await expect(page.getByText(`Foto: ${OPENVERSE_CREATOR} · CC BY 4.0`)).toBeVisible();
      const origin = page.getByRole('link', { name: /ver origem/u });
      await expect(origin).toHaveAttribute('href', 'https://exemplo.org/farol');
      await expect(origin).toHaveAttribute('target', '_blank');
      await expect(origin).toHaveAttribute('rel', 'noopener noreferrer');

      const updated = await findDream(page, OPENVERSE_DREAM);
      const image = updated['image'];
      expect(isRecord(image) ? image['source'] : null).toBe('openverse');
      const credit = updated['credit'];
      expect(isRecord(credit) ? credit['creator'] : null).toBe(OPENVERSE_CREATOR);
      expect(isRecord(credit) ? credit['license'] : null).toBe('by');
      expect(isRecord(credit) ? credit['licenseVersion'] : null).toBe('4.0');
      expect(isRecord(credit) ? credit['landingUrl'] : null).toBe('https://exemplo.org/farol');
      expect(openverseId.length).toBeGreaterThan(10);
    });

    await test.step('desliga os recursos online e vê o aviso no seletor', async () => {
      await page.goto('/configuracoes/online');
      const online = page.getByRole('switch', { name: 'Recursos online' });
      await expect(online).toBeChecked();
      await online.click();
      await expect(page.getByText('Recursos online: desligado')).toBeVisible();

      await page.goto(`/sonhos/sonho/${dreamId}`);
      await page.getByRole('button', { name: 'Trocar imagem' }).click();
      const dialog = page.getByRole('dialog', { name: 'Escolher imagem' });
      await dialog.getByRole('tab', { name: 'Buscar online' }).click();
      await expect(dialog.getByText('Busca de imagens desligada nos Ajustes')).toBeVisible();
      await expect(dialog.getByLabel('Buscar imagens')).toHaveCount(0);
      const offline = await page.request.get('/api/v1/dreams/openverse?q=lighthouse');
      expect(offline.status()).toBe(409);
      await dialog.getByRole('button', { name: 'Fechar' }).click();

      await page.goto('/configuracoes/online');
      await page.getByRole('switch', { name: 'Recursos online' }).click();
      await expect(page.getByText('Recursos online: ligado')).toBeVisible();
    });

    await test.step('transforma em meta, conclui e vê a sugestão de realizado', async () => {
      await page.goto(`/sonhos/sonho/${dreamId}`);
      await page.getByRole('button', { name: 'Transformar em…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Transformar em…' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Transformar em').selectOption('goal');
      await dialog.getByLabel('Tipo de meta').selectOption('numeric');
      await dialog.getByLabel('Unidade').fill('R$');
      await dialog.getByLabel('Valor inicial').fill('0');
      await dialog.getByLabel('Valor alvo').fill('100000');
      await dialog.getByRole('button', { name: 'Transformar', exact: true }).click();
      await expect(toast(page, 'Sonho transformado')).toBeVisible();
      await expect(dialog).toBeHidden();

      const transformed = await findDream(page, DREAM);
      expect(transformed['status']).toBe('on_the_way');
      const progress = transformed['progress'];
      expect(isList(progress) ? progress.length : 0).toBe(1);
      const first = isList(progress) ? progress[0] : null;
      expect(isRecord(first) ? first['targetType'] : null).toBe('goal');
      expect(isRecord(first) ? first['label'] : null).toBe('meta 0%');
      goalId = isRecord(first) ? String(first['targetId']) : '';

      const path = page.getByRole('region', { name: 'Caminho' });
      await expect(path).toContainText('1 ligação');
      await expect(path).toContainText('Meta');
      await expect(path).toContainText(DREAM);
      await expect(path.getByText('meta 0%')).toBeVisible();

      await page.goto(`/metas/metas/${goalId}`);
      await expect(page.getByText('Do Quadro dos Sonhos:')).toBeVisible();
      await expect(page.getByRole('link', { name: DREAM })).toBeVisible();

      await page.goto(`/sonhos/quadros/${boardId}?visao=mosaico`);
      await expect(
        mosaic(page).getByRole('article', { name: /a caminho, meta 0%/u }),
      ).toBeVisible();

      const checkin = await callApi(page, 'POST', `/api/v1/goals/${goalId}/checkins`, {
        day: localDayInput(),
        value: 100_000,
      });
      expect(checkin.status).toBe(200);
      const goal = await apiGet(page, `/api/v1/goals/${goalId}`);
      expect(goal['completedAt']).not.toBeNull();

      await page.goto(`/sonhos/sonho/${dreamId}`);
      const suggestion = page.getByRole('region', { name: 'Sugestão de realizado' });
      await expect(suggestion).toBeVisible();
      await expect(suggestion).toContainText(`Você concluiu "${DREAM}". Marcar como realizado?`);
      await expect(suggestion.getByRole('button', { name: 'Marcar' })).toBeVisible();
      await expect(page.getByText('meta 100%')).toBeVisible();
    });

    await test.step('marca como realizado com foto e "como foi", e leva de volta', async () => {
      const day = localDayInput();
      const beforeRealize = geometryOf(await boardOf(page, boardId), (item) =>
        item['kind'] === 'dream' ? item['dreamId'] === dreamId : false,
      );
      await page
        .getByRole('region', { name: 'Sugestão de realizado' })
        .getByRole('button', { name: 'Marcar' })
        .click();
      const dialog = page.getByRole('dialog', { name: 'Marcar como realizado' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Dia').fill(day);
      await dialog.getByLabel('Como foi').fill(REALIZED_NOTE);
      await dialog.getByRole('button', { name: 'Escolher foto' }).click();
      await chooseComputerImage(page, IMAGE_UPLOAD);
      await expect(dialog.getByRole('button', { name: 'Trocar foto' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Marcar como realizado' }).click();
      await expect(toast(page, 'Sonho realizado')).toBeVisible();

      const realized = await findRealizedDream(page, DREAM);
      expect(realized['status']).toBe('realized');
      const realizedData = realized['realized'];
      expect(isRecord(realizedData) ? realizedData['day'] : null).toBe(day);
      expect(isRecord(realizedData) ? realizedData['note'] : null).toBe(REALIZED_NOTE);
      expect(isRecord(realizedData) ? realizedData['photo'] : null).not.toBeNull();

      const activeBoard = await boardOf(page, boardId);
      expect(
        boardItems(activeBoard).some((item) =>
          item['kind'] === 'dream' ? item['dreamId'] === dreamId : false,
        ),
      ).toBe(false);

      await page.goto('/sonhos/realizados');
      await expect(page.getByText('1 sonho realizado')).toBeVisible();
      await expect(page.getByRole('heading', { level: 2, name: day.slice(0, 4) })).toBeVisible();
      await expect(page.getByRole('link', { name: DREAM })).toBeVisible();
      await expect(page.getByText(REALIZED_NOTE)).toBeVisible();
      await page.getByRole('button', { name: 'Levar de volta' }).click();
      await expect(toast(page, 'Sonho levado de volta')).toBeVisible();

      await expect.poll(async () => (await findDream(page, DREAM))['status']).toBe('on_the_way');
      const carriedBack = await findDream(page, DREAM);
      expect(carriedBack['realized']).toBeNull();

      await openBoard(page, boardId, 'mosaico');
      await expect(
        mosaic(page).getByRole('article', { name: new RegExp(escapeRegExp(DREAM), 'u') }),
      ).toBeVisible();
      const restored = geometryOf(await boardOf(page, boardId), (item) =>
        item['kind'] === 'dream' ? item['dreamId'] === dreamId : false,
      );
      expect(restored).toMatchObject({
        x: beforeRealize.x,
        y: beforeRealize.y,
        width: 265,
        height: 198,
        rotation: 8,
      });
    });

    await test.step('traz Sintra de Viagens e vê a sugestão ao visitar o lugar', async () => {
      const trip = await apiCreate(page, '/api/v1/travel/trips', {
        name: TRIP,
        status: 'dream',
        lifeAreaId: areaId,
      });
      tripId = idFrom(trip, 'POST /travel/trips');
      const place = await apiCreate(page, '/api/v1/travel/places', {
        name: PLACE,
        city: PLACE,
        country: 'Portugal',
        countryCode: 'PT',
        lat: 38.8029,
        lon: -9.3817,
        kind: 'wish',
      });
      placeId = idFrom(place, 'POST /travel/places');

      await openBoard(page, boardId, 'livre');
      await page.getByRole('button', { name: 'Trazer de Viagens' }).click();
      const dialog = page.getByRole('dialog', { name: 'Trazer de Viagens' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('region', { name: 'Viagens sonho' })).toContainText(TRIP);
      await expect(dialog.getByRole('region', { name: 'Quero conhecer' })).toContainText(PLACE);
      await dialog.getByRole('button', { name: `Trazer o lugar ${PLACE}` }).click();
      await expect(toast(page, 'Sonho criado de Viagens')).toBeVisible();
      await expect(dialog).toBeHidden();

      const brought = await findDream(page, `${PLACE}, Portugal`);
      const progress = brought['progress'];
      const link = isList(progress) ? progress[0] : null;
      expect(isRecord(link) ? link['targetType'] : null).toBe('travel_place');
      expect(isRecord(link) ? link['targetId'] : null).toBe(placeId);
      expect(brought['status']).toBe('on_the_way');
      expect(tripId.length).toBeGreaterThan(10);

      const visit = await callApi(page, 'POST', `/api/v1/travel/places/${placeId}/visit`, {
        day: localDayInput(),
      });
      expect(visit.status).toBe(200);
      await page.goto(`/sonhos/sonho/${idFrom(brought, 'GET /dreams')}`);
      const suggestion = page.getByRole('region', { name: 'Sugestão de realizado' });
      await expect(suggestion).toBeVisible();
      await expect(suggestion).toContainText(`Você concluiu "${PLACE}". Marcar como realizado?`);
    });

    await test.step('menciona o sonho numa nota e o vê no painel de conexões', async () => {
      await page.goto('/anotacoes');
      await expect(page.getByRole('heading', { level: 1, name: 'Anotações' })).toBeVisible();
      await page.getByRole('button', { name: 'Criar nota' }).first().click();
      const title = page.getByLabel('Título da nota');
      await expect(title).toBeVisible();
      await title.fill(NOTE);
      await title.press('Enter');
      const editor = page.getByRole('textbox', { name: NOTE });
      await expect(editor).toBeVisible();
      await editor.click();
      await page.keyboard.type(`@${DREAM}`);
      const menu = page.getByRole('listbox', { name: /^Sugestões/u });
      await expect(menu).toBeVisible();
      await expect(menu.getByRole('group', { name: 'Sonhos' })).toBeVisible();
      const option = menu.getByRole('option', {
        name: new RegExp(`^${escapeRegExp(DREAM)}`, 'u'),
      });
      await expect(option).toBeVisible();
      await option.click();
      await expect(page.getByRole('link', { name: `Abrir o sonho ${DREAM}` })).toBeVisible();
      await expect(page.getByRole('status').filter({ hasText: /^(Salvo|Salvando…)$/u })).toHaveText(
        'Salvo',
        { timeout: 20_000 },
      );

      await page.getByRole('tab', { name: 'Itens da nota' }).click();
      const attached = page.getByRole('region', { name: 'Itens desta nota' });
      await expect(attached).toBeVisible();
      await expect(attached.getByText('Sonhos', { exact: true })).toBeVisible();
      await expect(attached.getByRole('link', { name: `Abrir o sonho ${DREAM}` })).toBeVisible();
    });

    await test.step('vê o cartão da Início, acha no Ctrl+K e conta na roda da vida', async () => {
      await page.goto('/');
      const today = await apiGet(page, '/api/v1/dreams/today');
      const todayDream = isRecord(today) && isRecord(today['dream']) ? today['dream'] : null;
      if (todayDream === null) throw new Error('O sonho do dia não voltou.');
      const card = page.getByRole('region', { name: 'Do Quadro dos Sonhos' });
      await expect(card).toBeVisible();
      const expectedText =
        typeof todayDream['phrase'] === 'string' && todayDream['phrase'].trim() !== ''
          ? todayDream['phrase']
          : String(todayDream['title']);
      await expect(card).toContainText(expectedText);
      await expect(card.getByRole('link', { name: 'Ver quadro' })).toHaveAttribute(
        'href',
        `/sonhos/quadros/${boardId}`,
      );

      await page.keyboard.press('Control+k');
      const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
      await expect(palette).toBeVisible();
      await palette.getByPlaceholder('Para onde vamos?').fill('Acordar com o mar');
      const hit = page.getByRole('option', { name: new RegExp(escapeRegExp(DREAM), 'u') }).first();
      await expect(hit).toBeVisible();
      await hit.click();
      await expect(page).toHaveURL(new RegExp(`/sonhos/sonho/${dreamId}$`, 'u'));

      await page.goto('/metas/roda-da-vida');
      const wheel = page.getByRole('region', { name: 'Sonhos por área' });
      await expect(wheel).toBeVisible();
      const areaLink = wheel.getByRole('link', {
        name: `Abrir os sonhos da área ${AREA}: 2 sonhos`,
      });
      await expect(areaLink).toBeVisible();
      await areaLink.click();
      await expect(page).toHaveURL(new RegExp(`/sonhos/todos\\?area=${areaId}$`, 'u'));
      await expect(page.getByText('2 sonhos', { exact: true })).toBeVisible();
    });

    await test.step('liga o lembrete mensal nos Ajustes', async () => {
      await page.goto('/configuracoes/sonhos');
      await expect(page.getByRole('heading', { level: 1, name: 'Configurações' })).toBeVisible();
      await expect(
        page.getByRole('heading', { level: 3, name: 'Quadro dos Sonhos' }),
      ).toBeVisible();
      await expect(page.getByText('Lembrar de revisitar')).toBeVisible();
      await page.getByRole('radio', { name: 'Todo mês' }).click();
      await expect(toast(page, 'Preferências salvas')).toBeVisible();
      const settings = await apiGet(page, '/api/v1/settings');
      const dreams = settings['dreams'];
      expect(isRecord(dreams) ? dreams['revisit'] : null).toBe('monthly');
      await apiPatch(page, '/api/v1/settings', { dreams: { revisit: 'off' } });
    });

    await test.step('exporta com o crédito no rodapé e baixa o papel de parede 9:16', async () => {
      await openBoard(page, boardId, 'livre');
      await page.getByRole('button', { name: 'Exportar' }).click();
      const dialog = page.getByRole('dialog', { name: 'Exportar o quadro' });
      await expect(dialog).toBeVisible();
      const preview = dialog.getByLabel('Prévia', { exact: true });
      await expect(preview).toContainText(`Imagens: ${OPENVERSE_CREATOR} (CC BY 4.0)`);
      await dialog.getByRole('radio', { name: 'Papel de parede', exact: true }).check();
      await dialog.getByRole('radio', { name: '9:16' }).check();
      await expect(dialog).toContainText('2160 × 3840');

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        dialog.getByRole('button', { name: 'Baixar PNG' }).click(),
      ]);
      const day = new Date().toISOString().slice(0, 10);
      expect(download.suggestedFilename()).toBe(`quadro-meu-quadro-${day}.png`);
      const filePath = await download.path();
      const bytes = readFileSync(filePath);
      expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
      const width = bytes.readUInt32BE(16);
      const height = bytes.readUInt32BE(20);
      expect({ width, height }).toEqual({ width: 2_160, height: 3_840 });
      await expect(toast(page, 'PNG gerado')).toBeVisible();
    });

    await test.step('em 360 px, o mosaico abre e a área livre é só leitura', async () => {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(`/sonhos/quadros/${boardId}`);
      await expect(mosaic(page)).toBeVisible();
      await expect(
        mosaic(page).getByRole('article', { name: new RegExp(escapeRegExp(DREAM), 'u') }),
      ).toBeVisible();

      await page.goto(`/sonhos/quadros/${boardId}?visao=livre`);
      await waitCanvas(page);
      await expect(page.getByText('Edite a área livre no computador.')).toBeVisible();
      await expect(page.getByRole('toolbar', { name: 'Ações do item selecionado' })).toHaveCount(0);
    });

    expect(pageHealth.consoleErrors, 'erros no console na jornada').toEqual([]);
    expect(pageHealth.cspViolations, 'violações de CSP na jornada').toEqual([]);
    expect(pageHealth.foreignRequests, 'requisições para fora do app').toEqual([]);
  });
});
