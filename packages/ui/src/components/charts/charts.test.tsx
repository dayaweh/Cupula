import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { BarChart } from './bar-chart.tsx';
import { Heatmap, type HeatmapCell } from './heatmap.tsx';
import { LineChart } from './line-chart.tsx';
import { RadarChart } from './radar-chart.tsx';

/*
 * Os gráficos não conhecem domínio: dado entra por props, texto sai por props.
 * O que se testa aqui é o contrato do componente: resumo acessível, tabela
 * equivalente com os mesmos dados, teclado no calor, limites numéricos e o
 * estado vazio.
 */

const TABLE_LABEL = 'Ver como tabela';
const CHART_LABEL = 'Ver como gráfico';

function cell(level: number, week: number, day: number): HeatmapCell {
  return { id: `c-${week}-${day}`, level, label: `Dia ${week}-${day}` };
}

function heatmapWeeks(count: number, levelOf: (week: number, day: number) => number) {
  return Array.from({ length: count }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => cell(levelOf(week, day), week, day)),
  );
}

/** Semanas com `id` de dia (`AAAA-MM-DD`), como o app monta o calor (REV-4-14). */
function datedWeeks(count: number, first: string): HeatmapCell[][] {
  const start = Date.parse(`${first}T00:00:00Z`);
  const dayKey = (offset: number): string =>
    new Date(start + offset * 86_400_000).toISOString().slice(0, 10);
  return Array.from({ length: count }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => {
      const key = dayKey(week * 7 + day);
      return { id: key, level: 1, label: `Dia ${key}` };
    }),
  );
}

const DAY_LABELS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** Linha da tabela por índice, sem deixar `undefined` escapar para a asserção. */
function rowAt(rows: readonly HTMLElement[], index: number): HTMLElement {
  const row = rows[index];
  if (row === undefined) throw new Error(`a linha ${index} da tabela não existe`);
  return row;
}

describe('Heatmap', () => {
  const weeks = heatmapWeeks(3, (week) => week);

  it('desenha a grade com o resumo acessível e os rótulos por prop', () => {
    render(
      <Heatmap
        weeks={weeks}
        dayLabels={DAY_LABELS}
        monthLabels={[{ column: 0, label: 'jan' }]}
        summary="Calor de leitura, 3 semanas"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Leitura das últimas semanas"
        weekHeader="Semana"
        levelHeader="Nível"
        emptyLabel="Ainda sem registros."
      />,
    );
    expect(screen.getByRole('img', { name: 'Calor de leitura, 3 semanas' })).toBeInTheDocument();
    expect(screen.getByText('jan')).toBeInTheDocument();
    expect(screen.getByText('dom')).toBeInTheDocument();
    // Roving tabindex: só a célula ativa entra na ordem de tabulação.
    expect(screen.getByLabelText('Dia 0-0')).toHaveAttribute('tabindex', '0');
    expect(screen.getByLabelText('Dia 1-0')).toHaveAttribute('tabindex', '-1');
  });

  it('as setas movem o foco entre as células e anunciam o rótulo', () => {
    render(
      <Heatmap
        weeks={weeks}
        dayLabels={DAY_LABELS}
        summary="Calor"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Calor"
        weekHeader="Semana"
        levelHeader="Nível"
        emptyLabel="Vazio."
      />,
    );
    const first = screen.getByLabelText('Dia 0-0');
    first.focus();
    expect(first).toHaveFocus();

    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(screen.getByLabelText('Dia 1-0')).toHaveFocus();

    fireEvent.keyDown(screen.getByLabelText('Dia 1-0'), { key: 'ArrowDown' });
    expect(screen.getByLabelText('Dia 1-1')).toHaveFocus();

    fireEvent.keyDown(screen.getByLabelText('Dia 1-1'), { key: 'ArrowLeft' });
    expect(screen.getByLabelText('Dia 0-1')).toHaveFocus();

    fireEvent.keyDown(screen.getByLabelText('Dia 0-1'), { key: 'ArrowUp' });
    expect(screen.getByLabelText('Dia 0-0')).toHaveFocus();
  });

  it('com weekStartsOn 1 as linhas começam na segunda e as setas respeitam a ordem', () => {
    render(
      <Heatmap
        weeks={weeks}
        dayLabels={DAY_LABELS}
        weekStartsOn={1}
        summary="Calor"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Calor"
        weekHeader="Semana"
        levelHeader="Nível"
        emptyLabel="Vazio."
      />,
    );
    expect(screen.getByLabelText('Dia 0-1')).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(screen.getByLabelText('Dia 0-1'), { key: 'ArrowDown' });
    expect(screen.getByLabelText('Dia 0-2')).toHaveFocus();
  });

  it('identifica cada semana na tabela pelo mês e pela data do primeiro dia (REV-4-14)', async () => {
    const user = userEvent.setup();
    render(
      <Heatmap
        weeks={datedWeeks(3, '2026-11-01')}
        dayLabels={DAY_LABELS}
        monthLabels={[{ column: 0, label: 'nov' }]}
        summary="Calor de novembro"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Calor de novembro"
        weekHeader="Semana"
        levelHeader="Nível"
        emptyLabel="Vazio."
      />,
    );

    await user.click(screen.getByRole('button', { name: TABLE_LABEL }));
    const table = screen.getByRole('table', { name: 'Calor de novembro' });
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((node) => node.textContent),
    ).toEqual(['nov · 01/11', 'nov · 08/11', 'nov · 15/11']);
    // O cabeçalho da coluna continua "Semana": agora o conteúdo é uma semana de verdade.
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((node) => node.textContent),
    ).toEqual(['Semana', ...DAY_LABELS]);
  });

  it('limita o nível a 0-4 e mostra a tabela com os mesmos dados', async () => {
    const user = userEvent.setup();
    const levels: Record<string, number> = { '0-0': 9, '0-1': -3, '0-2': Number.NaN, '0-3': 2 };
    render(
      <Heatmap
        weeks={heatmapWeeks(1, (week, day) => levels[`${week}-${day}`] ?? 1)}
        dayLabels={DAY_LABELS}
        summary="Calor"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Calor limitado"
        weekHeader="Semana"
        levelHeader="Nível"
        emptyLabel="Vazio."
      />,
    );
    expect(screen.getByLabelText('Dia 0-0')).toHaveAttribute('data-level', '4');
    expect(screen.getByLabelText('Dia 0-1')).toHaveAttribute('data-level', '0');
    expect(screen.getByLabelText('Dia 0-2')).toHaveAttribute('data-level', '0');

    await user.click(screen.getByRole('button', { name: TABLE_LABEL }));
    const table = screen.getByRole('table', { name: 'Calor limitado' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((node) => node.textContent),
    ).toEqual(['Semana', ...DAY_LABELS]);
    expect(rowAt(within(table).getAllByRole('row'), 1)).toHaveTextContent('4');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: CHART_LABEL }));
    expect(screen.getByRole('img', { name: 'Calor' })).toBeInTheDocument();
  });

  it('sem semanas mostra o estado vazio e não quebra', () => {
    render(
      <Heatmap
        weeks={[]}
        dayLabels={DAY_LABELS}
        summary="Calor"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Calor"
        weekHeader="Semana"
        levelHeader="Nível"
        emptyLabel="Ainda sem registros."
      />,
    );
    expect(screen.getByText('Ainda sem registros.')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

describe('LineChart', () => {
  const series = [
    {
      id: 'real',
      label: 'Real',
      points: [
        { x: 0, y: 10 },
        { x: 1, y: 20 },
        { x: 2, y: 30 },
      ],
    },
    {
      id: 'ideal',
      label: 'Ideal',
      dashed: true,
      points: [
        { x: 0, y: 0 },
        { x: 2, y: 40 },
      ],
    },
  ];

  it('desenha as séries com resumo e legenda, e a tabela traz os mesmos valores', async () => {
    const user = userEvent.setup();
    render(
      <LineChart
        series={series}
        formatX={(value) => `m${value}`}
        formatY={(value) => `${value} p`}
        xHeader="Mês"
        summary="Páginas por mês"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Páginas por mês"
        emptyLabel="Sem dados."
      />,
    );
    expect(screen.getByRole('img', { name: 'Páginas por mês' })).toBeInTheDocument();
    expect(screen.getByText('Real')).toBeInTheDocument();
    expect(screen.getByText('Ideal')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: TABLE_LABEL }));
    const table = screen.getByRole('table', { name: 'Páginas por mês' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((node) => node.textContent),
    ).toEqual(['Mês', 'Real', 'Ideal']);
    const rows = within(table).getAllByRole('row');
    expect(rowAt(rows, 1)).toHaveTextContent('m0');
    expect(rowAt(rows, 1)).toHaveTextContent('10 p');
    // A reta ideal só tem os extremos: o meio aparece sem valor.
    expect(rowAt(rows, 2)).toHaveTextContent('—');
  });

  /*
   * QA-4-04: o rótulo do eixo Y com unidade ("200 páginas") era desenhado em `x` negativo e
   * o `viewBox` cortava o começo do número. A folga tem de caber o texto inteiro.
   */
  it('dá folga ao eixo Y para o rótulo formatado não ser cortado', () => {
    render(
      <LineChart
        series={[
          {
            id: 'real',
            label: 'Real',
            points: [
              { x: 0, y: 0 },
              { x: 3, y: 600 },
            ],
          },
        ]}
        formatX={(value) => `m${value}`}
        formatY={(value) => `${Math.round(value)} páginas`}
        yMin={0}
        yMax={600}
        xHeader="Mês"
        summary="Páginas"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Páginas"
        emptyLabel="Sem dados."
      />,
    );

    for (const text of ['0 páginas', '200 páginas', '400 páginas', '600 páginas']) {
      const node = screen.getByText(text);
      const x = Number(node.getAttribute('x'));
      // 5,5 px por caractere é piso folgado para 10 px: o texto inteiro precisa começar em x ≥ 0.
      expect(x - text.length * 5.5).toBeGreaterThanOrEqual(0);
    }
  });

  it('sem séries mostra o estado vazio', () => {
    render(
      <LineChart
        series={[]}
        formatX={(value) => `${value}`}
        formatY={(value) => `${value}`}
        xHeader="Mês"
        summary="Vazio"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Vazio"
        emptyLabel="Sem dados."
      />,
    );
    expect(screen.getByText('Sem dados.')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('com valores de contagem, o eixo Y usa números inteiros', () => {
    render(
      <LineChart
        series={[
          {
            id: 'real',
            label: 'Real',
            points: [
              { x: 0, y: 3 },
              { x: 1, y: 10 },
            ],
          },
        ]}
        formatX={(value) => `d${value}`}
        formatY={(value) => `${value} tarefas`}
        integerY
        xHeader="Dia"
        summary="Tarefas"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Tarefas"
        emptyLabel="Sem dados."
      />,
    );

    const chart = screen.getByRole('img', { name: 'Tarefas' });
    const labels = within(chart)
      .getAllByText(/tarefas$/u)
      .map((node) => node.textContent);
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      expect(label).toMatch(/^\d+ tarefas$/u);
    }
  });

  it('não repete o mesmo rótulo quando o eixo X tem poucos dias', () => {
    render(
      <LineChart
        series={[
          {
            id: 'real',
            label: 'Real',
            points: [
              { x: 0, y: 1 },
              { x: 1, y: 2 },
            ],
          },
        ]}
        formatX={(value) => `${Math.round(value)}/11`}
        formatY={(value) => `${value} tarefas`}
        xHeader="Dia"
        summary="Dias"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Dias"
        emptyLabel="Sem dados."
      />,
    );

    const chart = screen.getByRole('img', { name: 'Dias' });
    const labels = within(chart)
      .getAllByText(/\/11$/u)
      .map((node) => node.textContent);
    expect(labels.length).toBeGreaterThanOrEqual(2);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe('BarChart', () => {
  const bars = [
    { id: 'jan', label: 'janeiro', value: 5 },
    { id: 'fev', label: 'fevereiro', value: -2 },
    { id: 'mar', label: 'março', value: 50 },
  ];

  it('respeita o teto, ignora negativo e desenha a linha de meta', async () => {
    const user = userEvent.setup();
    render(
      <BarChart
        bars={bars}
        target={10}
        targetLabel="Meta"
        max={20}
        formatValue={(value) => `${value} L`}
        bucketHeader="Mês"
        valueHeader="Litros"
        summary="Água por mês"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Água por mês"
        emptyLabel="Sem dados."
      />,
    );
    expect(screen.getByRole('img', { name: 'Água por mês' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: TABLE_LABEL }));
    const table = screen.getByRole('table', { name: 'Água por mês' });
    const rows = within(table).getAllByRole('row');
    expect(rowAt(rows, 1)).toHaveTextContent('5 L');
    expect(rowAt(rows, 2)).toHaveTextContent('0 L');
    expect(rowAt(rows, 3)).toHaveTextContent('20 L');
    expect(rowAt(rows, 4)).toHaveTextContent('Meta');
    expect(rowAt(rows, 4)).toHaveTextContent('10 L');
  });

  /*
   * QA-4-05: 53 semanas viravam 53 rótulos no rodapé, todos sobrepostos. O eixo mostra um
   * subconjunto legível, ancorado no período mais recente.
   */
  it('mostra só um subconjunto de rótulos quando há muitas barras', () => {
    const many = Array.from({ length: 53 }, (_, index) => ({
      id: `s${index}`,
      label: `${String((index % 28) + 1).padStart(2, '0')}/11`,
      value: index,
    }));
    const { container } = render(
      <BarChart
        bars={many}
        formatValue={(value) => `${value} L`}
        bucketHeader="Semana"
        valueHeader="Litros"
        summary="Água por semana"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Água por semana"
        emptyLabel="Sem dados."
      />,
    );

    const labels = Array.from(container.querySelectorAll('svg text')).filter((node) =>
      /^\d{2}\/11$/.test(node.textContent),
    );
    expect(labels.length).toBeGreaterThan(1);
    expect(labels.length).toBeLessThan(many.length);
    // O último período continua rotulado.
    expect(labels.at(-1)?.textContent).toBe(many.at(-1)?.label);
    // E dois rótulos vizinhos não se tocam: a distância cobre o texto (5 × 5,5 px) e a folga.
    for (let index = 1; index < labels.length; index += 1) {
      const before = Number(labels[index - 1]?.getAttribute('x'));
      const after = Number(labels[index]?.getAttribute('x'));
      expect(after - before).toBeGreaterThanOrEqual(5 * 5.5 + 8);
    }
  });

  it('desenha barras horizontais com o rótulo da categoria e o valor em coluna', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <BarChart
        orientation="horizontal"
        bars={[
          { id: 'moradia', label: 'Moradia', value: 1200 },
          { id: 'mercado', label: 'Alimentação › Mercado', value: 450 },
        ]}
        formatValue={(value) => `${String(Math.round(value))} L`}
        bucketHeader="Categoria"
        valueHeader="Gasto"
        summary="Gastos por categoria"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Gastos por categoria"
        emptyLabel="Sem dados."
      />,
    );

    const bars = container.querySelectorAll('svg rect');
    expect(bars).toHaveLength(2);
    // A barra é larga e baixa no horizontal: o contrário da vertical.
    expect(Number(bars[0]?.getAttribute('width'))).toBeGreaterThan(
      Number(bars[0]?.getAttribute('height')),
    );
    // O valor de cada barra fica na coluna da direita, alinhado.
    expect(container.querySelector('svg')?.textContent).toContain('1200 L');

    await user.click(screen.getByRole('button', { name: TABLE_LABEL }));
    const table = screen.getByRole('table', { name: 'Gastos por categoria' });
    const rows = within(table).getAllByRole('row');
    expect(rowAt(rows, 1)).toHaveTextContent('Moradia');
    expect(rowAt(rows, 1)).toHaveTextContent('1200 L');
    expect(rowAt(rows, 2)).toHaveTextContent('Alimentação › Mercado');
    expect(rowAt(rows, 2)).toHaveTextContent('450 L');
  });

  it('sem barras mostra o estado vazio', () => {
    render(
      <BarChart
        bars={[]}
        formatValue={(value) => `${value}`}
        bucketHeader="Mês"
        valueHeader="Valor"
        summary="Vazio"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Vazio"
        emptyLabel="Sem dados."
      />,
    );
    expect(screen.getByText('Sem dados.')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  /*
   * SEG-5-07: o nome da categoria é texto do usuário e vai para dentro do SVG. Sem isolar a
   * direção, um RLO/PDF no nome inverte o rótulo ao lado do valor, como as tabelas já evitam
   * com `<bdi>` (SEG-4-04).
   */
  it('isola a direção do rótulo do usuário dentro do SVG (SEG-5-07)', () => {
    const labelled = `\u202EAlim\u202C`;
    for (const orientation of ['vertical', 'horizontal'] as const) {
      const { container, unmount } = render(
        <BarChart
          bars={[{ id: 'alim', label: labelled, value: 1200 }]}
          orientation={orientation}
          formatValue={(value) => `${String(Math.round(value))} L`}
          bucketHeader="Categoria"
          valueHeader="Gasto"
          summary="Gastos"
          tableLabel={TABLE_LABEL}
          chartLabel={CHART_LABEL}
          tableCaption="Gastos"
          emptyLabel="Sem dados."
        />,
      );
      const label = Array.from(container.querySelectorAll('svg text')).find(
        (node) => node.textContent === labelled,
      );
      if (label === undefined) {
        throw new Error(`o rótulo não foi desenhado no SVG (${orientation})`);
      }
      expect(label.getAttribute('class')).toContain('[unicode-bidi:isolate]');
      unmount();
    }
  });
});

describe('RadarChart', () => {
  const axes = [
    { id: 'saude', label: 'Saúde' },
    { id: 'financas', label: 'Finanças' },
    { id: 'estudos', label: 'Estudos' },
  ];

  it('desenha uma ou duas camadas e a tabela limitada ao teto de cada eixo', async () => {
    const user = userEvent.setup();
    render(
      <RadarChart
        axes={axes}
        layers={[
          { id: 'atual', label: 'Novembro', values: [8, 12, -1] },
          { id: 'anterior', label: 'Outubro', values: [5, 5, 5] },
        ]}
        max={10}
        formatValue={(value) => `${value}`}
        axisHeader="Área"
        summary="Roda da Vida de novembro"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Roda da Vida"
        emptyLabel="Sem avaliação."
      />,
    );
    expect(screen.getByRole('img', { name: 'Roda da Vida de novembro' })).toBeInTheDocument();
    // No SVG o rótulo do eixo isola a direção (SEG-4-04): marca de dado não inverte o resto.
    expect(screen.getByText('Saúde').getAttribute('class')).toContain('[unicode-bidi:isolate]');

    await user.click(screen.getByRole('button', { name: TABLE_LABEL }));
    const table = screen.getByRole('table', { name: 'Roda da Vida' });
    const rows = within(table).getAllByRole('row');
    expect(rowAt(rows, 0)).toHaveTextContent('Área');
    expect(rowAt(rows, 0)).toHaveTextContent('Novembro');
    expect(rowAt(rows, 1)).toHaveTextContent('Saúde');
    expect(rowAt(rows, 1)).toHaveTextContent('8');
    expect(rowAt(rows, 2)).toHaveTextContent('10');
    expect(rowAt(rows, 3)).toHaveTextContent('0');
    // A área sai isolada na tabela também.
    expect(rowAt(rows, 1).querySelector('bdi')?.textContent).toBe('Saúde');
  });

  it('com menos de três eixos mostra o estado vazio sem quebrar', () => {
    render(
      <RadarChart
        axes={axes.slice(0, 2)}
        layers={[{ id: 'atual', label: 'Novembro', values: [1, 2] }]}
        max={10}
        formatValue={(value) => `${value}`}
        axisHeader="Área"
        summary="Roda"
        tableLabel={TABLE_LABEL}
        chartLabel={CHART_LABEL}
        tableCaption="Roda"
        emptyLabel="Precisa de ao menos três áreas."
      />,
    );
    expect(screen.getByText('Precisa de ao menos três áreas.')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
