import type {
  BulletListNode,
  CalloutNode,
  DetailsNode,
  EditorBlock,
  EditorCalloutTone,
  EditorDoc,
  EditorInlineNode,
  HeadingNode,
  ListItemNode,
  OrderedListNode,
  ParagraphNode,
  TableCellNode,
  TableHeaderNode,
  TableNode,
  TableRowNode,
  TaskItemNode,
  TaskListNode,
  TextNode,
} from '@cupula/contracts';
import { newId } from '@cupula/db';
import { registerBuiltinNoteTemplates } from './services/pages.ts';

/**
 * Os sete modelos embutidos de Anotações (contrato da fase 1, seção 2.12).
 *
 * Eles são constantes de código, não linhas de `note_templates`: assim uma correção de texto
 * chega a todos os usuários sem migração, e ninguém consegue quebrar o modelo de fábrica. Para
 * editar um embutido, a pessoa duplica e passa a ter um modelo próprio.
 *
 * Todo documento é válido pelo `editorDocSchema` (seção 6.1): `blockId` único por nó de bloco,
 * nós dentro da lista fechada e profundidade bem abaixo do teto. Os `ref` são estáveis
 * (`b.<slug>`) e combinam com `noteTemplateRefSchema`.
 *
 * O texto é em português do Brasil. Importar este módulo instala o catálogo no
 * `PagesService` (`registerBuiltinNoteTemplates`), que é o ponto previsto pela B1.
 */

export interface BuiltinNoteTemplate {
  /** `b.<slug>`: referência estável do modelo embutido. */
  readonly ref: string;
  readonly name: string;
  readonly description: string;
  readonly icon: string;
  readonly doc: EditorDoc;
}

/* ------------------------------------------------------------------------------------------------
 * Construtores do documento (mantêm o arquivo legível e garantem `blockId` novo em cada nó)
 * ---------------------------------------------------------------------------------------------- */

function text(value: string): TextNode {
  return { type: 'text', text: value };
}

function paragraph(content: readonly EditorInlineNode[] = []): ParagraphNode {
  return { type: 'paragraph', attrs: { blockId: newId() }, content };
}

function phrase(value: string): ParagraphNode {
  // Célula vazia de tabela é um parágrafo sem texto: o schema recusa nó `text` vazio.
  return value.length > 0 ? paragraph([text(value)]) : paragraph();
}

function heading(level: 1 | 2 | 3, value: string): HeadingNode {
  return { type: 'heading', attrs: { blockId: newId(), level }, content: [text(value)] };
}

function listItem(value: string): ListItemNode {
  return { type: 'listItem', content: [phrase(value)] };
}

function bulletList(items: readonly string[]): BulletListNode {
  return {
    type: 'bulletList',
    attrs: { blockId: newId() },
    content: items.map(listItem),
  };
}

function orderedList(items: readonly string[]): OrderedListNode {
  return {
    type: 'orderedList',
    attrs: { blockId: newId(), start: 1 },
    content: items.map(listItem),
  };
}

interface TaskSeed {
  readonly text: string;
  readonly checked?: boolean | undefined;
}

function taskList(items: readonly TaskSeed[]): TaskListNode {
  return {
    type: 'taskList',
    attrs: { blockId: newId() },
    content: items.map((item): TaskItemNode => ({
      type: 'taskItem',
      attrs: { checked: item.checked ?? false },
      content: [phrase(item.text)],
    })),
  };
}

function callout(tone: EditorCalloutTone, emoji: string, ...content: EditorBlock[]): CalloutNode {
  return {
    type: 'callout',
    attrs: { blockId: newId(), tone, emoji },
    content,
  };
}

function table(headers: readonly string[], rows: readonly (readonly string[])[]): TableNode {
  const headerRow: TableRowNode = {
    type: 'tableRow',
    content: headers.map((header): TableHeaderNode => ({
      type: 'tableHeader',
      content: [phrase(header)],
    })),
  };
  const bodyRows = rows.map((row): TableRowNode => ({
    type: 'tableRow',
    content: row.map((cell): TableCellNode => ({ type: 'tableCell', content: [phrase(cell)] })),
  }));
  return {
    type: 'table',
    attrs: { blockId: newId() },
    content: [headerRow, ...bodyRows],
  };
}

function details(summary: string, ...content: EditorBlock[]): DetailsNode {
  return {
    type: 'details',
    attrs: { blockId: newId(), open: false },
    content: [
      { type: 'detailsSummary', content: [text(summary)] },
      { type: 'detailsContent', content },
    ],
  };
}

function doc(...content: EditorBlock[]): EditorDoc {
  return { type: 'doc', attrs: { version: 1 }, content };
}

/* ------------------------------------------------------------------------------------------------
 * Catálogo
 * ---------------------------------------------------------------------------------------------- */

export const BUILTIN_NOTE_TEMPLATES: readonly BuiltinNoteTemplate[] = [
  {
    ref: 'b.meeting',
    name: 'Reunião',
    description: 'Pauta, decisões e próximos passos de uma conversa.',
    icon: '🗓️',
    doc: doc(
      callout('info', '🗓️', phrase('Data, horário e quem participou.')),
      heading(1, 'Pauta'),
      bulletList(['Andamento das tarefas', 'Bloqueios', 'Assuntos em aberto']),
      heading(1, 'Anotações'),
      phrase('Registre as falas e os pontos importantes.'),
      heading(1, 'Decisões'),
      phrase('O que ficou decidido, e por quê.'),
      heading(1, 'Próximos passos'),
      taskList([
        { text: 'Enviar a ata' },
        { text: 'Agendar a próxima reunião' },
        { text: 'Acompanhar as pendências' },
      ]),
    ),
  },
  {
    ref: 'b.project',
    name: 'Projeto',
    description: 'Objetivo, escopo, entregas e riscos de um projeto.',
    icon: '🎯',
    doc: doc(
      callout('success', '🎯', phrase('O objetivo deste projeto em uma frase.')),
      heading(1, 'Objetivo'),
      phrase('O que este projeto precisa entregar e até quando.'),
      heading(1, 'Escopo'),
      bulletList(['O que entra', 'O que fica de fora']),
      heading(1, 'Próximos passos'),
      taskList([
        { text: 'Definir o escopo' },
        { text: 'Listar os riscos' },
        { text: 'Marcar a primeira entrega' },
      ]),
      heading(1, 'Riscos'),
      bulletList(['O que pode atrasar', 'O que depende de outra pessoa']),
      heading(1, 'Acompanhamento'),
      table(
        ['Entrega', 'Responsável', 'Data'],
        [
          ['Primeira entrega', '', ''],
          ['Segunda entrega', '', ''],
        ],
      ),
    ),
  },
  {
    ref: 'b.trip',
    name: 'Viagem',
    description: 'Roteiro, bagagem e lembretes para uma viagem.',
    icon: '✈️',
    doc: doc(
      heading(1, 'Destino e datas'),
      phrase('Para onde, quando e com quem.'),
      heading(1, 'Roteiro'),
      orderedList(['Ida', 'Passeios', 'Volta']),
      heading(1, 'Bagagem'),
      taskList([{ text: 'Documentos' }, { text: 'Remédios' }, { text: 'Carregadores' }]),
      callout('warning', '⚠️', phrase('Confira documentos, reservas e remédios antes de sair.')),
    ),
  },
  {
    ref: 'b.month',
    name: 'Planejamento do mês',
    description: 'Prioridades, metas e revisão de um mês.',
    icon: '📅',
    doc: doc(
      heading(1, 'Prioridades do mês'),
      taskList([{ text: 'Prioridade 1' }, { text: 'Prioridade 2' }, { text: 'Prioridade 3' }]),
      heading(1, 'Metas'),
      bulletList(['Meta do mês', 'O que precisa estar pronto no fim dele']),
      heading(1, 'Revisão do mês'),
      phrase('O que funcionou, o que travou e o que muda no mês que vem.'),
    ),
  },
  {
    ref: 'b.weekly',
    name: 'Revisão semanal',
    description: 'O que foi bem, o que travou e a próxima semana.',
    icon: '🔁',
    doc: doc(
      heading(1, 'O que foi bem'),
      bulletList(['Conquistas da semana', 'Algo que deu certo']),
      heading(1, 'O que travou'),
      callout('warning', '⚠️', phrase('Descreva o bloqueio e o próximo passo.')),
      heading(1, 'Aprendizados'),
      phrase('O que você faria diferente?'),
      heading(1, 'Próxima semana'),
      taskList([{ text: 'Três prioridades' }, { text: 'Um compromisso já marcado' }]),
    ),
  },
  {
    ref: 'b.journal',
    name: 'Diário',
    description: 'Registro do dia, gratidão e o que fica para amanhã.',
    icon: '📔',
    doc: doc(
      phrase('Como foi o dia?'),
      heading(1, 'Gratidão'),
      bulletList(['Algo bom de hoje', 'Alguém que ajudou']),
      heading(1, 'Destaques'),
      phrase('O que merece ser lembrado.'),
      heading(1, 'Amanhã'),
      taskList([{ text: 'Primeira tarefa do dia' }]),
      details('Notas soltas', phrase('Ideias, citações e o que mais couber.')),
    ),
  },
  {
    ref: 'b.reading',
    name: 'Leitura',
    description: 'Referência, ideias e aplicação de uma leitura.',
    icon: '📚',
    doc: doc(
      heading(1, 'Referência'),
      phrase('Título, autor e por que esta leitura importa.'),
      heading(1, 'Ideias'),
      bulletList(['Primeira ideia', 'Segunda ideia']),
      callout('info', '📚', phrase('Citação ou trecho favorito.')),
      heading(1, 'Aplicação'),
      taskList([{ text: 'O que vou colocar em prática' }]),
    ),
  },
];

const templatesByRef = new Map<string, BuiltinNoteTemplate>(
  BUILTIN_NOTE_TEMPLATES.map((template): [string, BuiltinNoteTemplate] => [template.ref, template]),
);

/** Modelo embutido pelo `ref`; nulo para `b.<slug>` desconhecido. */
export function findBuiltinNoteTemplate(ref: string): BuiltinNoteTemplate | null {
  return templatesByRef.get(ref) ?? null;
}

/**
 * Documento do modelo embutido — a forma que `registerBuiltinNoteTemplates` espera (B1).
 * Devolve `null` (e não lança) para referência desconhecida, que vira `404` no serviço de páginas.
 */
export function builtinNoteTemplateDoc(ref: string): EditorDoc | null {
  return templatesByRef.get(ref)?.doc ?? null;
}

// Instala o catálogo ao carregar. A B1 deixou este ponto de propósito para a B5 (seção 2.12).
registerBuiltinNoteTemplates(builtinNoteTemplateDoc);
