import type { YearSummary } from '@cupula/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { yearExportPlan } from './year-export-plan.ts';
import { YearPage } from './year-page.tsx';

function summary(highlights: number): YearSummary {
  return {
    year: 2026,
    from: '2026-01-01',
    to: '2026-11-13',
    areas: [
      {
        lifeAreaId: 'a1',
        lifeAreaName: 'Saúde',
        tasksDone: 214,
        goalsDone: 4,
        habitDays: 1284,
        dreamsRealized: 5,
        tripsDone: 2,
        projectsClosed: 3,
        wheelAverage: 7.8,
      },
    ],
    dreams: [{ id: 'd1', title: 'Horta', day: '2026-05-04', imageFileId: null }],
    trips: [
      {
        id: 't1',
        name: 'Lisboa',
        startDay: '2026-03-12',
        endDay: '2026-03-19',
        coverFileId: null,
      },
    ],
    goals: [{ id: 'g1', title: 'Ler', day: '2026-06-30' }],
    habitStreaks: [],
    finance: { incomeCents: 0, expenseCents: 0, balanceCents: 0, topCategories: [] },
    mood: {
      monthly: [1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, null],
      distribution: [
        { mood: 1, count: 1 },
        { mood: 2, count: 2 },
        { mood: 3, count: 3 },
        { mood: 4, count: 4 },
        { mood: 5, count: 5 },
      ],
    },
    notes: { written: 63, journalDays: 188, reviews: 41 },
    highlights: Array.from({ length: highlights }, (_, index) => ({
      day: `2026-0${(index % 9) + 1}-1${String(index % 9)}`,
      text: `Destaque ${String(index + 1)}`,
    })),
  };
}

function stubCanvas() {
  const context = {
    fillStyle: '',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: vi.fn(),
    restore: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    measureText: (text: string) => ({ width: text.length * 10 }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback: BlobCallback) => {
    callback(new Blob(['png'], { type: 'image/png' }));
  });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:meu-ano');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  let downloaded = '';
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloaded = this.download;
  });
  return {
    context,
    downloaded: () => downloaded,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Meu ano: plano da imagem exportada (2.8 e 11.28)', () => {
  it('prepara a história em 1080 × 1920 e a quadrada em 2160 × 2160', () => {
    expect(yearExportPlan(summary(3), '', 'story')).toMatchObject({
      width: 1080,
      height: 1920,
    });
    expect(yearExportPlan(summary(3), '', 'square')).toMatchObject({
      width: 2160,
      height: 2160,
    });
  });

  it('leva os oito números do ano e a frase de abertura', () => {
    const plan = yearExportPlan(summary(2), 'Um ano de casa.', 'story');
    expect(plan.opening).toBe('Um ano de casa.');
    expect(plan.numbers.map((item) => item.key)).toEqual([
      'tasks',
      'journalDays',
      'reviews',
      'notes',
      'dreams',
      'trips',
      'goals',
      'habits',
    ]);
    expect(plan.numbers.map((item) => item.value)).toEqual([214, 188, 41, 63, 1, 1, 1, 1284]);
  });

  it('usa no máximo seis destaques', () => {
    expect(yearExportPlan(summary(9), '', 'story').highlights).toHaveLength(6);
    expect(yearExportPlan(summary(9), '', 'square').highlights).toHaveLength(6);
    expect(yearExportPlan(summary(2), '', 'story').highlights.map((item) => item.text)).toEqual([
      'Destaque 1',
      'Destaque 2',
    ]);
  });
});

describe('Meu ano: exportar imagem pela tela (2.8)', () => {
  function renderWith(api: FakeApi) {
    const router = createMemoryRouter([{ path: '/meu-ano/:ano', element: <YearPage /> }], {
      initialEntries: ['/meu-ano/2026'],
    });
    return render(
      <AppProviders initialStatus={api.status()}>
        <RouterProvider router={router} />
      </AppProviders>,
    );
  }

  function seed(api: FakeApi) {
    const area = api.addLifeArea('Saúde');
    const task = api.addTask('Correr', { status: 'done' });
    const record = api.tasks.find((item) => item.id === task.id);
    if (record !== undefined) record.lifeAreaId = area.id;
  }

  it('mostra as duas opções ao abrir Exportar imagem', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seed(api);
    api.install();
    renderWith(api);

    await screen.findByRole('heading', { level: 1, name: 'Meu ano' });
    await user.click(screen.getByRole('button', { name: 'Exportar imagem' }));

    const group = screen.getByRole('group', { name: 'Exportar o Meu ano' });
    expect(within(group).getByRole('button', { name: 'História 1080 × 1920' })).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Quadrada 2160 × 2160' })).toBeInTheDocument();
  });

  it('baixa a história em PNG 1080 × 1920, sem link e sem envio', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seed(api);
    api.install();
    const canvas = stubCanvas();
    const open = vi.spyOn(window, 'open');
    renderWith(api);

    await screen.findByRole('heading', { level: 1, name: 'Meu ano' });
    await user.click(screen.getByRole('button', { name: 'Exportar imagem' }));
    await user.click(screen.getByRole('button', { name: 'História 1080 × 1920' }));

    await waitFor(() => {
      expect(canvas.downloaded()).toBe('meu-ano-2026-historia.png');
    });
    expect(canvas.context.fillText).toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(await screen.findByText('Imagem exportada')).toBeInTheDocument();
  });

  it('baixa a quadrada em PNG 2160 × 2160', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seed(api);
    api.install();
    const canvas = stubCanvas();
    renderWith(api);

    await screen.findByRole('heading', { level: 1, name: 'Meu ano' });
    await user.click(screen.getByRole('button', { name: 'Exportar imagem' }));
    await user.click(screen.getByRole('button', { name: 'Quadrada 2160 × 2160' }));

    await waitFor(() => {
      expect(canvas.downloaded()).toBe('meu-ano-2026-quadrada.png');
    });
  });
});
