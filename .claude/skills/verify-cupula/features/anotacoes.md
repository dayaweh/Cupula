# Anotações

Anotações permite criar uma nota pela área, dar um título, escrever no editor, esperar o autosave e
reencontrar a mesma nota depois de recarregar e pela lista de Recentes.

## Sub-features

- `notas-criar` cria uma nota pelo botão “Criar nota” da área e batiza o título no topo do editor.
- `notas-editar` digita no corpo e o texto aparece no editor.
- `notas-autosave` grava o documento sem botão de salvar, com indicador `Não salvo`/`Salvando…`/
  `Salvo`.
- `notas-persistir` reabre a nota pelo endereço e mostra título e corpo gravados.
- `notas-recentes` encontra a nota na região “Recentes” da área.
- `notas-api` confirma o documento gravado por `GET /api/v1/pages/:id`.

## How to get to it (user POV)

- Escolha “Anotações” na barra lateral; a área abre em `/anotacoes`.
- Escolha “Criar nota” no cabeçalho para abrir uma nota nova e digite o título; `Enter` confirma.
- Escolha “Nova página” na árvore para criar uma nota “Sem título” e renomeie pelo menu do nó.
- Use a caixa “Captura rápida” da área e `Enter` para guardar na Caixa de Entrada.
- Abra uma nota pela árvore, pela Caixa de Entrada, por Recentes ou pelo endereço
  `/anotacoes/<pageId>`.

## Driving it with verify-cupula

Preconditions:

- A instância está `PRONTO` no doctor e aceita a senha descartável (o fluxo garante a sessão).
- O cofre pode estar vazio: o fluxo cria o cofre pela API quando a instância está virgem, para
  provar a área e não o primeiro acesso.
- Use o mesmo `--run`.

```sh
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow notas
```

- **Abrir a área.** O comando vai a `/anotacoes`; a tela mostra o título `Anotações` e o botão
  `Criar nota`. Artefato `01-area-de-anotacoes.*`.
- **Criar e titular.** O comando escolhe `Criar nota`, preenche `Título da nota` com
  `Nota de verificação <run>` e confirma com `Enter`; o editor aparece como caixa de texto com o
  nome do título.
- **Editar o corpo.** O comando clica no editor e digita
  `Conteúdo escrito pela skill verify-cupula no run <run>.`; o texto aparece no editor. Artefato
  `02-nota-preenchida.*`.
- **Esperar o autosave real.** O comando consulta `GET /api/v1/pages/recent`, acha a nota pelo
  título, lê `GET /api/v1/pages/<pageId>` e espera o `doc` conter o texto digitado (até 20 s), sem
  pausa fixa. Evidência `02-api-pages-recent.json` e `02-api-page-detail.json`.
- **Recarregar.** O comando recarrega a página; `Título da nota` tem o título e o editor contém o
  texto. Artefato `03-depois-de-recarregar.*`.
- **Segunda visão.** O comando volta a `/anotacoes`; a região `Recentes` contém o título. Artefato
  `04-recentes.*`.
- **Prova.** `<run>/notas/summary.json` com `"passed": true`, o `pageId` no resultado e as capturas
  acima.

## Gotchas

- O autosave tem debounce (≈800 ms). Não recarregue por tempo fixo nem olhe só o indicador: o
  `Salvo` da abertura da nota engana. A prova é o `doc` lido pela API conter o texto e o editor
  continuar com ele depois do reload.
- `Enter` no campo de título confirma o nome; sem isso o editor ainda não está “batizado” e a caixa
  de texto pelo nome do título não resolve.
- A região `Recentes` é a segunda visão; ela some atrás da gaveta no celular. O fluxo roda em
  1280×800 de propósito.
- A árvore vazia não tem `role="tree"`; “Nova página” continua no cabeçalho. Não use o nó da árvore
  como se a nota nova já estivesse lá.
- Digitar `# `, `- ` ou `[] ` transforma o bloco em título, lista ou checklist enquanto a pessoa
  digita; por isso o fluxo usa texto simples.
- Ainda sem fluxo próprio: captura rápida e Caixa de Entrada, renomear pela árvore, lixeira
  (restaurar/excluir de vez), versões e restauração, modelos, anexos de imagem/arquivo/PDF,
  wikilinks/backlinks, grafo, banco de dados do bloco e conflito entre duas abas. O e2e
  `notes.spec.ts` cobre esses caminhos; não os declare verificados por este fluxo.
- A nota criada fica no cofre temporário do run; não tente limpá-la pela lixeira para “deixar como
  estava”. O encerramento apaga o cofre inteiro e preserva a evidência.
