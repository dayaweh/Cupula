import type { CupolaRole, EditorDoc } from '@cupula/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

/*
 * Nota de projeto (contrato da fase 6, seções 2.2, 4.5 e 7.5 — pista D7).
 *
 * A nota de cúpula é a mesma página da fase 1, mas compartilhada: o papel na cúpula decide
 * leitura e escrita, a árvore pessoal fica de fora e o `[[ ]]` só sugere notas da mesma
 * cúpula. Tudo contra a fake-api, pelo caminho do app.
 */

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

const LAZY_TIMEOUT = 10_000;

interface CupolaNote {
  readonly api: FakeApi;
  readonly pageId: string;
  readonly projectId: string;
  readonly cupolaId: string;
}

/** Página ligada a um projeto da cúpula "Casa", com o papel de quem vê. */
function addCupolaNote(role: CupolaRole = 'owner'): CupolaNote {
  const api = new FakeApi();
  const cupola = api.addCupola('Casa');
  const page = api.addPage('Reforma da cozinha');
  const project = api.addProject('Reforma da cozinha', {
    cupolaId: cupola.id,
    pageId: page.id,
  });
  const record = api.pages.find((item) => item.id === page.id);
  if (record === undefined) throw new Error('Página do teste não encontrada no fake.');
  record.cupolaId = cupola.id;
  const member = api.cupolaMembers.find((item) => item.cupolaId === cupola.id);
  if (member === undefined) throw new Error('Membro do teste não encontrado no fake.');
  member.role = role;
  return { api, pageId: page.id, projectId: project.id, cupolaId: cupola.id };
}

async function openNote(api: FakeApi, pageId: string): Promise<void> {
  renderApp(`/anotacoes/${pageId}`, { api });
  await screen.findByRole('textbox', { name: 'Título da nota' }, { timeout: LAZY_TIMEOUT });
}

/** Documento com uma lista de tarefas de um item só, como o checklist da nota. */
function docWithChecklist(api: FakeApi, text: string): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'taskList',
        attrs: { blockId: api.id() },
        content: [
          {
            type: 'taskItem',
            attrs: { checked: false },
            content: [
              {
                type: 'paragraph',
                attrs: { blockId: api.id() },
                content: [{ type: 'text', text }],
              },
            ],
          },
        ],
      },
    ],
  };
}

describe('nota de projeto', () => {
  it('viewer lê sem editar e sem salvar (2.2, 7.5)', async () => {
    const user = userEvent.setup();
    const { api, pageId } = addCupolaNote('viewer');
    await openNote(api, pageId);

    expect(screen.getByRole('textbox', { name: 'Título da nota' })).toHaveAttribute('readonly');
    const editor = screen.getByRole('textbox', { name: 'Reforma da cozinha' });
    expect(editor).toHaveAttribute('contenteditable', 'false');

    await user.click(editor);
    await user.keyboard('tentativa');
    expect(api.callsTo('PATCH', `/pages/${pageId}/content`)).toHaveLength(0);

    expect(screen.getByRole('region', { name: 'Versões da nota' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar versão agora' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Capa' })).toBeNull();
  });

  it('não mostra a árvore pessoal, favorito nem mover na nota de cúpula (7.5)', async () => {
    const { api, pageId } = addCupolaNote('owner');
    await openNote(api, pageId);

    expect(screen.queryByRole('tree', { name: 'Árvore de páginas' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nova página' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Favoritar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fixar no topo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mover para.' })).toBeNull();
  });

  it('mostra o selo da cúpula e o aviso de que a nota acompanha o projeto (7.5)', async () => {
    const { api, pageId, projectId } = addCupolaNote('editor');
    await openNote(api, pageId);

    expect(await screen.findByText('Nota do projeto · Reforma da cozinha')).toBeInTheDocument();
    expect(screen.getByText('Seu papel: Editor')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Abrir o projeto' })).toHaveAttribute(
      'href',
      `/projetos/${projectId}`,
    );
    expect(
      screen.getByText(
        'Esta nota acompanha o projeto; sair do projeto devolve a nota ao dono dos dados.',
      ),
    ).toBeInTheDocument();
  });

  it('o [[ ]] sugere só notas da mesma cúpula (4.5, 7.5)', async () => {
    const user = userEvent.setup();
    const { api, pageId, cupolaId } = addCupolaNote('editor');
    const sameCupola = api.addPage('Etapa da cúpula');
    api.addPage('Etapa pessoal');
    const sameCupolaRecord = api.pages.find((item) => item.id === sameCupola.id);
    if (sameCupolaRecord === undefined) throw new Error('Página da cúpula sumiu do fake.');
    sameCupolaRecord.cupolaId = cupolaId;

    await openNote(api, pageId);
    const editor = screen.getByRole('textbox', { name: 'Reforma da cozinha' });
    await user.click(editor);
    // No user-event, cada `[` literal é escrito `[[`: `[[[[` produz `[[`.
    await user.type(editor, '[[[[');
    await user.type(editor, 'Etapa');

    expect(
      await screen.findByRole('option', { name: /Etapa da cúpula/ }, { timeout: LAZY_TIMEOUT }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Etapa pessoal/ })).toBeNull();
    expect(api.callsTo('GET', '/pages/link-targets').at(-1)?.query.get('cupolaId')).toBe(cupolaId);
  });

  it('só o dono manda a nota para a lixeira (2.2, 7.5)', async () => {
    const user = userEvent.setup();
    const owner = addCupolaNote('owner');
    await openNote(owner.api, owner.pageId);

    await user.click(screen.getByRole('button', { name: 'Mais ações da nota' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mover para a lixeira' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Mover para a lixeira',
      }),
    );

    await waitFor(() => {
      expect(owner.api.callsTo('DELETE', `/pages/${owner.pageId}`)).toHaveLength(1);
    });
    expect(await screen.findByText('Nota movida para a lixeira')).toBeInTheDocument();
  });

  it('editor não vê a lixeira da nota (2.2, 7.5)', async () => {
    const user = userEvent.setup();
    const { api, pageId } = addCupolaNote('editor');
    await openNote(api, pageId);

    await user.click(screen.getByRole('button', { name: 'Mais ações da nota' }));
    expect(
      await screen.findByRole('menuitem', { name: 'Exportar em Markdown' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Mover para a lixeira' })).toBeNull();
  });

  it('viewer não converte item de checklist em tarefa (7.5)', async () => {
    const user = userEvent.setup();
    const { api, pageId } = addCupolaNote('viewer');
    const record = api.pages.find((item) => item.id === pageId);
    if (record === undefined) throw new Error('Página do teste não encontrada no fake.');
    record.doc = docWithChecklist(api, 'Comprar cimento');

    await openNote(api, pageId);
    await user.click(screen.getByRole('tab', { name: 'Itens da nota' }));
    const panel = await screen.findByRole('region', { name: 'Itens desta nota' });

    expect(await within(panel).findByText('Comprar cimento')).toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: 'Virar tarefa: Comprar cimento' }),
    ).toBeNull();
  });

  it('editor edita o conteúdo com o autosave de sempre (2.2, 7.5)', async () => {
    const user = userEvent.setup();
    const { api, pageId } = addCupolaNote('editor');
    await openNote(api, pageId);

    const editor = screen.getByRole('textbox', { name: 'Reforma da cozinha' });
    expect(editor).toHaveAttribute('contenteditable', 'true');
    await user.click(editor);
    await user.keyboard('parede');

    await waitFor(
      () => {
        expect(api.callsTo('PATCH', `/pages/${pageId}/content`).length).toBeGreaterThan(0);
      },
      { timeout: 4_000 },
    );
  });

  it('página pessoal continua igual à fase 1 (7.5)', async () => {
    const api = new FakeApi();
    const page = api.addPage('Minha nota');
    await openNote(api, page.id);

    expect(await screen.findByRole('tree', { name: 'Árvore de páginas' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Favoritar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fixar no topo' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Título da nota' })).not.toHaveAttribute('readonly');
    expect(screen.getByRole('textbox', { name: 'Minha nota' })).toHaveAttribute(
      'contenteditable',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Salvar versão agora' })).toBeInTheDocument();
    expect(screen.queryByText(/Nota do projeto/)).toBeNull();
  });
});
