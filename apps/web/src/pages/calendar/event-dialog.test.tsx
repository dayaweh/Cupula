import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CalendarSummary } from '@cupula/contracts';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import {
  EventDialog,
  type EventDialogProps,
  type EventFormValues,
  type EventSaveInput,
} from './event-dialog.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

const TIME_ZONE = 'America/Sao_Paulo';

const BASE_VALUES: EventFormValues = {
  calendarId: null,
  title: '',
  allDay: false,
  startAt: Date.UTC(2026, 10, 18, 12, 0),
  endAt: Date.UTC(2026, 10, 18, 13, 0),
  startDate: null,
  endDate: null,
  timeZone: TIME_ZONE,
  description: null,
  location: null,
  linkUrl: null,
  travelMinutes: null,
  reminderMinutes: [],
  rrule: null,
  page: null,
  people: [],
};

const SERIES_VALUES: EventFormValues = {
  ...BASE_VALUES,
  title: 'Reunião semanal',
  rrule: 'FREQ=WEEKLY;BYDAY=WE',
};

function renderDialog(overrides: Partial<EventDialogProps> = {}, api = new FakeApi()) {
  api.now = FIXED_NOW;
  api.install();
  const onSubmit = vi.fn<(input: EventSaveInput) => void>();
  const onDelete = vi.fn();
  const onKeepMine = vi.fn();
  const onUseServer = vi.fn();
  const onPickPage = vi.fn();
  const props: EventDialogProps = {
    open: true,
    mode: 'create',
    initial: BASE_VALUES,
    occurrence: null,
    systemTimeZone: TIME_ZONE,
    onOpenChange: () => undefined,
    onSubmit,
    onDelete,
    onKeepMine,
    onUseServer,
    onPickPage,
    ...overrides,
  };
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <EventDialog {...props} />
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, onSubmit, onDelete, onKeepMine, onUseServer, onPickPage };
}

describe('diálogo de evento', () => {
  it('mostra o link do evento como âncora segura (6.3 e SEG-2-07)', async () => {
    const user = userEvent.setup();
    renderDialog();

    const link = screen.getByLabelText('Link');
    await user.type(link, 'javascript:alert(1)');
    expect(screen.queryByRole('link', { name: 'Abrir link' })).not.toBeInTheDocument();
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();

    await user.clear(link);
    await user.type(link, 'https://exemplo.test/reuniao');
    const anchor = await screen.findByRole('link', { name: 'Abrir link' });
    expect(anchor).toHaveAttribute('href', 'https://exemplo.test/reuniao');
    expect(anchor).toHaveAttribute('rel', 'noopener noreferrer');
    expect(anchor).toHaveAttribute('target', '_blank');
  });

  it('preenche todos os campos de um evento de dia inteiro', async () => {
    const user = userEvent.setup();
    const { onSubmit, onPickPage } = renderDialog();

    expect(screen.getByRole('dialog', { name: 'Novo evento' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Título'), 'Viagem a Lisboa');
    await user.click(screen.getByRole('checkbox', { name: 'Dia inteiro' }));

    const startDate = screen.getByLabelText('Data de início');
    const endDate = screen.getByLabelText('Data de fim');
    expect(startDate).toHaveValue('2026-11-18');
    fireEvent.change(endDate, { target: { value: '2026-11-19' } });

    await user.selectOptions(screen.getByLabelText('Fuso do evento'), 'Europe/Lisbon');
    await user.type(screen.getByLabelText('Local'), 'Lisboa');
    await user.type(screen.getByLabelText('Descrição'), 'Encontro com a equipe.');
    await user.type(screen.getByLabelText('Link'), 'https://meet.example.com/abc');
    await user.type(screen.getByLabelText('Deslocamento'), '30');

    await user.click(screen.getByRole('checkbox', { name: 'Na hora' }));
    await user.click(screen.getByRole('checkbox', { name: '10 minutos antes' }));
    await user.click(screen.getByRole('checkbox', { name: '1 hora antes' }));
    expect(screen.getByText('3 de 3')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '5 minutos antes' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Ligar a uma nota' }));
    expect(onPickPage).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    const saved = onSubmit.mock.calls.at(-1)?.[0];
    expect(saved?.scope).toBeNull();
    expect(saved?.occurrence).toBeNull();
    expect(saved?.values).toMatchObject({
      title: 'Viagem a Lisboa',
      allDay: true,
      startAt: null,
      endAt: null,
      startDate: '2026-11-18',
      endDate: '2026-11-19',
      timeZone: 'Europe/Lisbon',
      location: 'Lisboa',
      description: 'Encontro com a equipe.',
      linkUrl: 'https://meet.example.com/abc',
      travelMinutes: 30,
      reminderMinutes: [0, 10, 60],
    });
  });

  it('converte a hora do fuso do evento para instante UTC', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog();

    await user.type(screen.getByLabelText('Título'), 'Dentista');
    fireEvent.change(screen.getByLabelText('Início'), {
      target: { value: '2026-11-18T14:30' },
    });
    fireEvent.change(screen.getByLabelText('Fim'), {
      target: { value: '2026-11-18T15:00' },
    });
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    const saved = onSubmit.mock.calls.at(-1)?.[0];
    expect(saved?.values).toMatchObject({
      allDay: false,
      startAt: Date.UTC(2026, 10, 18, 17, 30),
      endAt: Date.UTC(2026, 10, 18, 18, 0),
      startDate: null,
      endDate: null,
    });
  });

  it('recusa link fora de http/https e fim antes do início', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog();

    await user.type(screen.getByLabelText('Link'), 'javascript:alert(1)');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.getByText('Link inválido: use http ou https.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Link'));
    fireEvent.change(screen.getByLabelText('Fim'), {
      target: { value: '2026-11-18T08:00' },
    });
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.getByText('O fim precisa ser depois do início.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('pergunta o escopo ao salvar uma série e devolve a ocorrência', async () => {
    const user = userEvent.setup();
    const occurrence = Date.UTC(2026, 10, 18, 12, 0);
    const { onSubmit } = renderDialog({
      mode: 'edit',
      initial: SERIES_VALUES,
      occurrence,
    });

    expect(
      screen.getByText('Esta é uma ocorrência de uma série que se repete.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    const scope = await screen.findByRole('alertdialog', { name: 'Alterar a repetição' });
    await user.click(within(scope).getByRole('radio', { name: 'Este e os próximos' }));
    await user.click(within(scope).getByRole('button', { name: 'Alterar' }));

    const saved = onSubmit.mock.calls.at(-1)?.[0];
    expect(saved?.scope).toBe('following');
    expect(saved?.occurrence).toBe(occurrence);
  });

  it('usa a série inteira quando a ocorrência não está em foco', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog({ mode: 'edit', initial: SERIES_VALUES, occurrence: null });

    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    const saved = onSubmit.mock.calls.at(-1)?.[0];
    expect(saved?.scope).toBe('all');
    expect(saved?.occurrence).toBeNull();
  });

  it('apaga a série inteira pelo diálogo de escopo', async () => {
    const user = userEvent.setup();
    const { onDelete } = renderDialog({
      mode: 'edit',
      initial: SERIES_VALUES,
      occurrence: Date.UTC(2026, 10, 18, 12, 0),
    });

    await user.click(screen.getByRole('button', { name: 'Excluir evento' }));
    const scope = await screen.findByRole('alertdialog', { name: 'Apagar da repetição' });
    await user.click(within(scope).getByRole('radio', { name: 'Todos' }));
    await user.click(within(scope).getByRole('button', { name: 'Apagar' }));

    expect(onDelete).toHaveBeenCalledWith('all');
  });

  it('confirma antes de apagar um evento único', async () => {
    const user = userEvent.setup();
    const { onDelete } = renderDialog({ mode: 'edit', initial: BASE_VALUES });

    await user.click(screen.getByRole('button', { name: 'Excluir evento' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Excluir este evento?' });
    await user.click(within(confirm).getByRole('button', { name: 'Excluir' }));

    expect(onDelete).toHaveBeenCalledWith('all');
  });

  it('mostra a barra de conflito e as duas saídas', async () => {
    const user = userEvent.setup();
    const { onKeepMine, onUseServer } = renderDialog({
      mode: 'edit',
      initial: BASE_VALUES,
      conflict: { currentRevision: 4, updatedAt: Date.UTC(2026, 10, 15, 12, 0), busy: null },
    });

    expect(screen.getByRole('alert', { name: 'O evento mudou em outra aba' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Manter a minha' }));
    expect(onKeepMine).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Usar a do servidor' }));
    expect(onUseServer).toHaveBeenCalledTimes(1);
  });

  it('mostra a nota ligada, desvincula e devolve a nota no envio', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog({
      initial: { ...BASE_VALUES, page: { id: 'page-1', title: 'Plano de viagem' } },
    });

    expect(screen.getByText('Ligada à nota “Plano de viagem”.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Desvincular' }));
    expect(screen.getByText('Nenhuma nota ligada.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    const saved = onSubmit.mock.calls.at(-1)?.[0];
    expect(saved?.values.page).toBeNull();
  });

  it('aplica a nota escolhida no seletor sem fechar nem perder o que foi digitado', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog({
      onPickPage: () => Promise.resolve({ id: 'page-2', title: 'Rotina da manhã' }),
    });

    await user.type(screen.getByLabelText('Título'), 'Alongamento');
    await user.click(screen.getByRole('button', { name: 'Ligar a uma nota' }));

    expect(await screen.findByText('Ligada à nota “Rotina da manhã”.')).toBeInTheDocument();
    expect(screen.getByLabelText('Título')).toHaveValue('Alongamento');

    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    const saved = onSubmit.mock.calls.at(-1)?.[0];
    expect(saved?.values.page).toEqual({ id: 'page-2', title: 'Rotina da manhã' });
    expect(saved?.values.title).toBe('Alongamento');
  });

  it('recusa fim antes do início no dia inteiro e deslocamento fora da faixa', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog({
      initial: {
        ...BASE_VALUES,
        allDay: true,
        startAt: null,
        endAt: null,
        startDate: '2026-11-18',
        endDate: '2026-11-18',
      },
    });

    fireEvent.change(screen.getByLabelText('Data de início'), {
      target: { value: '2026-11-20' },
    });
    await user.type(screen.getByLabelText('Deslocamento'), '1600');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(
      screen.getByText('O fim precisa ser no mesmo dia do início ou depois.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Use um número de minutos entre 0 e 1.440.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('fecha com Esc sem salvar', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    renderDialog({ onOpenChange });

    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('recarrega o formulário quando o servidor vence o conflito', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(input: EventSaveInput) => void>();
    const wrap = (node: React.ReactNode) => (
      <AppProviders>
        <MemoryRouter>{node}</MemoryRouter>
      </AppProviders>
    );
    const { rerender } = render(
      wrap(
        <EventDialog
          open
          mode="edit"
          initial={BASE_VALUES}
          occurrence={null}
          revision={1}
          systemTimeZone={TIME_ZONE}
          onOpenChange={() => undefined}
          onSubmit={onSubmit}
        />,
      ),
    );

    const title = screen.getByLabelText('Título');
    await user.type(title, 'Minha versão');
    expect(title).toHaveValue('Minha versão');

    rerender(
      wrap(
        <EventDialog
          open
          mode="edit"
          initial={{ ...BASE_VALUES, title: 'Versão do servidor' }}
          occurrence={null}
          revision={2}
          systemTimeZone={TIME_ZONE}
          onOpenChange={() => undefined}
          onSubmit={onSubmit}
        />,
      ),
    );

    expect(screen.getByLabelText('Título')).toHaveValue('Versão do servidor');
  });

  it('bloqueia o salvamento quando a regra de repetição está inválida', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog();

    await user.selectOptions(screen.getByLabelText('Repetição'), 'custom');
    await user.click(screen.getByRole('radio', { name: 'Depois de' }));
    const count = screen.getByLabelText('Número de ocorrências');
    await user.clear(count);
    await user.type(count, '0');

    expect(screen.getByText('Use um número de 1 a 500.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('escolhe pessoas para o evento e devolve os ids (9.5 E5)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const helena = api.addPerson('Helena Prado');
    const { onSubmit } = renderDialog({}, api);

    await user.type(screen.getByLabelText('Título'), 'Jantar com a Helena');
    await user.type(screen.getByLabelText('Buscar pessoas para adicionar'), 'hel');
    await user.click(await screen.findByRole('button', { name: /Helena Prado/ }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    const saved = onSubmit.mock.calls.at(-1)?.[0];
    expect(saved?.values.people.map((person) => person.id)).toEqual([helena.id]);
  });

  it('mostra o chip com remover, o link da pessoa e o limite de 50', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const helena = api.addPerson('Helena Prado');
    renderDialog(
      {
        mode: 'edit',
        initial: {
          ...BASE_VALUES,
          title: 'Jantar com a Helena',
          people: [{ id: helena.id, name: helena.name, nickname: null, photoFileId: null }],
        },
      },
      api,
    );

    const selected = screen.getByRole('list', { name: 'Pessoas escolhidas' });
    expect(within(selected).getByText('Helena Prado')).toBeVisible();
    expect(screen.getByText('Máximo de 50 pessoas.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Helena Prado' })).toHaveAttribute(
      'href',
      `/pessoas/${helena.id}`,
    );

    await user.click(screen.getByRole('button', { name: 'Remover Helena Prado' }));
    expect(screen.queryByText('Helena Prado')).not.toBeInTheDocument();
  });

  it('avisa num evento do Google que as pessoas não viram convidados', () => {
    renderDialog({ mirror: { kind: 'event', updatedAt: 1 } });

    expect(
      screen.getByText('As pessoas ficam só na Cúpula: elas não viram convidados no Google.'),
    ).toBeVisible();
  });

  it('não mostra o aviso do Google num evento local', () => {
    renderDialog();

    expect(
      screen.queryByText('As pessoas ficam só na Cúpula: elas não viram convidados no Google.'),
    ).not.toBeInTheDocument();
  });
});

describe('diálogo de evento: espelhado do Google (fase 3, 7.4)', () => {
  it('evento local não ganha a linha de espelhado', () => {
    renderDialog({ mode: 'edit', initial: BASE_VALUES });

    expect(screen.queryByRole('img', { name: 'Espelhado do Google' })).toBeNull();
  });

  it('mostra a marca e a data da última alteração', () => {
    renderDialog({
      mode: 'edit',
      initial: { ...BASE_VALUES, title: 'Reunião com a equipe' },
      mirror: { kind: 'event', updatedAt: Date.UTC(2026, 10, 15, 12, 0) },
    });

    expect(screen.getByRole('img', { name: 'Espelhado do Google' })).toBeInTheDocument();
    expect(screen.getByText(/Última alteração: 15\/11\/2026/)).toBeInTheDocument();
  });

  it('série espelho: explica a regra do Google e desabilita a repetição (2.8)', () => {
    renderDialog({
      mode: 'edit',
      initial: { ...BASE_VALUES, title: 'Aula de inglês' },
      occurrence: Date.UTC(2026, 10, 18, 12, 0),
      mirror: { kind: 'instance', updatedAt: 0 },
    });

    expect(
      screen.getByText('Série com regra fora do formato da Cúpula — edite no Google.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Aqui dá para mudar ou apagar só esta ocorrência; “este e os próximos” fica no Google.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Repetição')).toBeDisabled();
    expect(
      screen.getByText('A repetição desta série é do Google e não muda por aqui.'),
    ).toBeInTheDocument();
  });

  it('série espelho: salva só esta ocorrência, sem perguntar escopo', async () => {
    const user = userEvent.setup();
    const occurrence = Date.UTC(2026, 10, 18, 12, 0);
    const { onSubmit } = renderDialog({
      mode: 'edit',
      initial: { ...BASE_VALUES, title: 'Aula de inglês' },
      occurrence,
      mirror: { kind: 'instance', updatedAt: 0 },
    });

    await user.clear(screen.getByLabelText('Título'));
    await user.type(screen.getByLabelText('Título'), 'Aula de conversação');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    const saved = onSubmit.mock.calls.at(-1)?.[0];
    expect(saved?.scope).toBe('this');
    expect(saved?.occurrence).toBe(occurrence);
    expect(saved?.values.title).toBe('Aula de conversação');
    expect(screen.queryByRole('alertdialog', { name: 'Alterar a repetição' })).toBeNull();
  });

  it('série espelho: apagar é só a ocorrência, sem pergunta de escopo', async () => {
    const user = userEvent.setup();
    const { onDelete } = renderDialog({
      mode: 'edit',
      initial: { ...BASE_VALUES, title: 'Aula de inglês' },
      occurrence: Date.UTC(2026, 10, 18, 12, 0),
      mirror: { kind: 'instance', updatedAt: 0 },
    });

    await user.click(screen.getByRole('button', { name: 'Excluir evento' }));

    expect(screen.queryByRole('alertdialog', { name: 'Apagar da repetição' })).toBeNull();
    const confirm = await screen.findByRole('alertdialog', { name: 'Excluir este evento?' });
    expect(
      within(confirm).getByText(
        'Esta ocorrência sai da Cúpula e do Google. As outras ocorrências da série ficam.',
      ),
    ).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Excluir' }));

    expect(onDelete).toHaveBeenCalledWith('all');
  });
});

function calendar(overrides: Partial<CalendarSummary> = {}): CalendarSummary {
  return {
    id: '0199c0de-0000-7000-8000-0000000000a1',
    name: 'Pessoal',
    palette: 'blue',
    position: 0,
    isVisible: true,
    isDefault: true,
    origin: 'local',
    googleCalendarId: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

const PERSONAL = calendar();
const WORK = calendar({
  id: '0199c0de-0000-7000-8000-0000000000a2',
  name: 'Trabalho',
  palette: 'teal',
  isDefault: false,
  origin: 'google',
  googleCalendarId: 'trabalho@example.com',
});
const HIDDEN = calendar({
  id: '0199c0de-0000-7000-8000-0000000000a3',
  name: 'Escondido',
  palette: 'amber',
  isDefault: false,
  isVisible: false,
});

describe('diálogo de evento: calendário de destino (fase 3, QA-3-05)', () => {
  it('escolhe entre locais e espelhos visíveis, com a marca do Google', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog({
      initial: { ...BASE_VALUES, title: 'Planejamento', calendarId: PERSONAL.id },
      calendars: [PERSONAL, WORK, HIDDEN],
    });

    expect(screen.getByRole('radio', { name: 'Pessoal' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Escondido' })).toBeNull();
    expect(screen.getAllByRole('img', { name: 'do Google' }).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('radio', { name: 'Trabalho' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(onSubmit.mock.calls.at(-1)?.[0]?.values.calendarId).toBe(WORK.id);
  });

  it('o campo de calendário funciona por teclado', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog({
      initial: { ...BASE_VALUES, title: 'Teclado', calendarId: PERSONAL.id },
      calendars: [PERSONAL, WORK],
    });

    const personal = screen.getByRole('radio', { name: 'Pessoal' });
    personal.focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'Trabalho' })).toHaveFocus();
    await user.keyboard(' ');
    expect(screen.getByRole('radio', { name: 'Trabalho' })).toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(onSubmit.mock.calls.at(-1)?.[0]?.values.calendarId).toBe(WORK.id);
  });

  it('mantém o calendário atual na lista mesmo escondido, em edição', () => {
    renderDialog({
      mode: 'edit',
      initial: { ...BASE_VALUES, title: 'Consulta', calendarId: HIDDEN.id },
      calendars: [PERSONAL, HIDDEN],
    });

    expect(screen.getByRole('radio', { name: 'Escondido' })).toBeChecked();
  });

  it('evento espelhado mostra o calendário em leitura, sem radios', () => {
    renderDialog({
      mode: 'edit',
      initial: { ...BASE_VALUES, title: 'Standup', calendarId: WORK.id },
      calendars: [PERSONAL, WORK],
      mirror: { kind: 'event', updatedAt: 0 },
    });

    expect(screen.getByText('O calendário não muda nesta edição.')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Trabalho' })).toBeNull();
  });

  it('série local também não muda de calendário (o escopo "só este" não carrega calendário)', () => {
    renderDialog({
      mode: 'edit',
      initial: { ...SERIES_VALUES, calendarId: PERSONAL.id },
      occurrence: Date.UTC(2026, 10, 18, 12, 0),
      calendars: [PERSONAL, WORK],
    });

    expect(screen.getByText('O calendário não muda nesta edição.')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Pessoal' })).toBeNull();
  });
});

describe('diálogo de evento: link do Google é somente leitura (REV-3-15)', () => {
  it('não oferece campo de link em evento importado e devolve o link do servidor', async () => {
    const user = userEvent.setup();
    const linkUrl = 'https://meet.google.com/abc-defg-hij';
    const { onSubmit } = renderDialog({
      mode: 'edit',
      initial: { ...BASE_VALUES, title: 'Reunião', linkUrl },
      mirror: { kind: 'event', updatedAt: 0 },
    });

    expect(screen.queryByLabelText('Link')).toBeNull();
    expect(screen.getByText('Link recebido do Google, somente leitura.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir link' })).toHaveAttribute('href', linkUrl);

    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(onSubmit.mock.calls.at(-1)?.[0]?.values.linkUrl).toBe(linkUrl);
  });

  it('evento importado sem link diz que o Google não mandou nenhum', () => {
    renderDialog({
      mode: 'edit',
      initial: { ...BASE_VALUES, title: 'Reunião' },
      mirror: { kind: 'event', updatedAt: 0 },
    });

    expect(screen.getByText('O Google não manda link para este evento.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Abrir link' })).toBeNull();
  });
});
