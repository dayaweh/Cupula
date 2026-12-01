# QA — Fase 1 (Anotações)

Data: 14/11/2026. Escopo: QA manual exploratório de **Anotações** com o app real (servidor de `apps/server` + build de `apps/web`) no Chrome instalado, dirigido por Playwright. Esta rodada usa uma build e uma pasta de dados fora do repositório, como uma pessoa usaria o app: cofre novo, notas criadas pela interface, capturas em claro/escuro e em 1280 px e 360 px. Nenhum arquivo de `apps/` ou `packages/` foi alterado; o único arquivo do repositório criado é este.

## Como rodar

Pré-requisitos: Node 26, Google Chrome 157.0.8103.79 em `C:\Program Files\Google\Chrome\Application\chrome.exe` e as dependências já instaladas. Nada é baixado (sem `npx playwright install`).

1. Build temporário, **nunca** em `apps/web/dist` (outro agente usa essa pasta):

   ```powershell
   cd apps/web
   npx vite build --outDir "$env:TEMP\opencode\qa1\web-dist" --emptyOutDir
   ```

2. Servidor real com a pasta do build temporário. O `main.ts` não lê variável de ambiente para a pasta do front (só `app.ts` aceita `webDist`), então a rodada usa um lançador de 30 linhas fora do repositório, `%TEMP%\opencode\qa1\scripts\servidor.mjs`, que importa `createCupula` e `createApp` do projeto e chama `serve` do `@hono/node-server`:

   ```powershell
   $env:CUPULA_PORT='4471'
   $env:CUPULA_DATA_DIR="$env:TEMP\opencode\qa1\data"
   $env:CUPULA_WEB_DIST="$env:TEMP\opencode\qa1\web-dist"
   node "$env:TEMP\opencode\qa1\scripts\servidor.mjs"
   ```

   O app abre em `http://cupula.localhost:4471`. A pasta é exclusiva da QA e foi apagada no início; nada de `data/` do repositório.

3. Chrome instalado via `@playwright/test` do workspace `e2e` (importado por caminho absoluto, para os scripts ficarem fora do repositório), em scripts temporários em `%TEMP%\opencode\qa1\scripts\`. Cada script abre o Chrome com `channel: 'chrome'`, `locale: 'pt-BR'` e `timezoneId: 'America/Sao_Paulo'`. O servidor é filho do script, então não depende de processo de outra chamada continuar vivo.

4. Capturas em `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa1\shots\`. A pasta inteira é descartável.

Observações de infraestrutura que valem para a próxima rodada:

- O servidor reiniciado volta com o cofre **fechado**; os scripts entram pela tela (`Entrar`/`Desbloquear`) antes de cada fluxo.
- A build usada nos primeiros passos era de 22:32 UTC. Outro agente commitou a correção dos marcadores de lista em `d4cfb5c` (20:12 -0300 = 23:12 UTC); a build foi refeita no fim e os pontos afetados foram reverificados (ver QA-1-04).
- A fixture `e2e/tests/fixtures/imagem-e2e.png` é um PNG de **1×1 px**; por isso a capa e o bloco de imagem aparecem como uma área vazia nas capturas. Não é defeito do app.

## O que foi coberto

|   # | Fluxo                                                                                                                                | Como terminou                                                                 |
| --: | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
|   1 | Primeiro acesso e criação do cofre como usuária nova                                                                                 | ok                                                                            |
|   2 | Visão geral vazia, captura rápida com Enter, nota pela árvore                                                                        | ok                                                                            |
|   3 | Aninhar pela árvore, arrastar para mover, “Mover para…”, renomear com F2                                                             | arrastar tem defeito (QA-1-02); o resto ok                                    |
|   4 | Nota longa: título, lista, checklist, citação, código, tabela (células e Tab), callout, toggle, colunas, imagem, PDF, banco de dados | toggle derruba a nota (QA-1-01); banco é um texto morto (QA-1-05); o resto ok |
|   5 | Markdown ao digitar (`#`, `##`, `###`, `1.`, `>`, `---`, cercas de código)                                                           | ok (depois da correção dos marcadores)                                        |
|   6 | Colar texto rico de uma página web                                                                                                   | ok (título, negrito, itálico, link e lista; `<script>` não executou)          |
|   7 | `[[ ]]` para nota existente e para título novo                                                                                       | nota existente ok; vínculo pendente não resolve depois (QA-1-08)              |
|   8 | Favoritar, fixar, ícone, capa, tags                                                                                                  | ok, exceto “fixar” sem efeito visível (QA-1-10)                               |
|   9 | Lembrete de bloco, notificação e realce                                                                                              | lembrete e navegação ok; realce deslocado (QA-1-06)                           |
|  10 | Versões: salvar agora, prévia, editar, restaurar                                                                                     | ok                                                                            |
|  11 | Backlinks na nota de destino                                                                                                         | ok                                                                            |
|  12 | Grafo com filtro por página e por tag                                                                                                | filtra ok; rótulo e escala ruins (QA-1-12)                                    |
|  13 | Lixeira: restaurar, excluir de vez, esvaziar                                                                                         | ok                                                                            |
|  14 | Modelos: usar embutido, duplicar, editar, salvar nota como modelo                                                                    | ok                                                                            |
|  15 | Duas abas na mesma nota e barra de conflito                                                                                          | ok (inclusive “Usar a do servidor”)                                           |
|  16 | Exportar `.md`                                                                                                                       | só pela rota; a interface não tem a ação (QA-1-11)                            |
|  17 | Buscar a nota na busca global                                                                                                        | resultado aparece, mas abrir leva ao Início (QA-1-03)                         |
|  18 | Recarregar no meio da digitação                                                                                                      | ok: o texto foi preservado                                                    |
|  19 | Teclado só: login, paleta, captura, nota, negrito, menu de bloco, menu `/`                                                           | ok; a paleta só chega às áreas com as setas por causa do QA-1-03              |
|  20 | Celular 360 px: gaveta, nota, menu `/` como folha, tabela, versões                                                                   | ok; sem transbordo horizontal                                                 |
|  21 | Tema escuro em 1280 px e 360 px                                                                                                      | ok; a escolha persiste                                                        |
|  22 | Console e rede                                                                                                                       | sem erros fora do QA-1-01; as requisições abortadas são navegações normais    |

Total: 67 passos distintos registrados (79 registros, contando os passos refeitos), além de scripts de reprodução e de medição. Vários passos falharam por seletor do próprio roteiro (por exemplo `getByRole('button', { name: 'Tags' })` quando o nome acessível é “Tags da nota”); esses não entram como achado — foram refeitos com o seletor certo. Só está registrado abaixo o que se reproduziu de forma determinística.

## Achados

Legenda de severidade: Bloqueante, Alta, Média, Baixa, Cosmética. Nada foi corrigido por esta tarefa. Nos achados sem menção a console ou rede, não houve erro de console nem requisição falha no momento da reprodução (os `net::ERR_ABORTED` de navegação entre telas não contam).

### QA-1-01 — Um bloco “Toggle” depois de outro bloco faz a nota não abrir e apaga o conteúdo (Bloqueante)

**Onde provavelmente está:** `packages/editor/src/nodes/toggle.ts` e a extensão `UniqueID`/`appendTransaction` do editor (`packages/editor/src/extensions.ts`). O erro nasce em `appendTransaction` → `nodesBetween` → `nodeAt` com uma posição além do parágrafo anterior. O documento salvo é aceito pelo servidor (`201`/`PATCH 200`), então o problema é do editor ao **carregar** um documento com `details` (Toggle) precedido por outro bloco, ou com o Toggle dentro de um callout.

**Reproduzir (só a interface):**

1. Crie uma nota.
2. Digite `# Título do documento` e `Enter` (vira título).
3. Digite `/toggle` e `Enter`; escreva `Resumo do toggle`, `Enter` e `Conteúdo escondido que será perdido.`.
4. Espere o indicador “Salvo” e recarregue a página.

**Esperado:** a nota abre com o título e o Toggle fechado, como foi salva.

**Obtido:** a tela “Algo saiu do lugar” com a mensagem técnica `Position 21 outside of fragment (<paragraph>)`; o editor não existe no DOM; no servidor o documento foi substituído por **um único parágrafo vazio** e a revisão subiu de 2 para 3 (a gravação do texto vazio aconteceu depois do erro). A versão automática anterior ainda guarda o documento com o Toggle (7,3 kB; `heading`, `details` e `paragraph`, com o texto “Conteúdo escondido…”), mas a nota não abre para que se possa restaurá-la pela interface.

Variações reproduzidas com o mesmo resultado: Toggle depois de um título largo, de uma tabela, de uma citação ou de um callout; Toggle **dentro** de um callout. Um Toggle sozinho, ou depois de um parágrafo, abre normalmente — por isso o defeito é da posição/adjacência, não do conteúdo do Toggle.

**Evidência:**

- `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa1\shots\evidencia-toggle-antes-do-reload.png`
- `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa1\shots\evidencia-toggle-crash-erro.png`
- `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa1\shots\copia-doc.png` (o mesmo documento, copiado pela API para uma nota nova, também derruba a tela — prova de que o problema está no documento que o editor recebe)
- Console: `RangeError: Position 21 outside of fragment (<paragraph>)` e `React Router caught the following error during render …`, nas duas ocorrências; URL da nota.
- Rede: `PATCH /api/v1/pages/<id>/content` posterior ao erro, gravando um documento vazio.

**Por que importa:** a nota fica inacessível e o texto é **apagado no servidor**. É o único defeito da rodada que causa perda de dados. O mesmo vale para uma nota longa real (aconteceu na primeira montagem da nota de QA: 22 blocos, incluindo um Toggle; a nota ficou vazia ao reabrir).

### QA-1-02 — Arrastar uma subpágina move a página mãe (Alta)

**Onde provavelmente está:** `apps/web/src/pages/notes/page-tree.tsx:671-715` (o `<li role="treeitem" draggable>` da página filha fica dentro do `<li>` do pai, que também é `draggable`; o `dragstart` sobe e o `onDragStart` do pai sobrescreve `draggingId` com a página mãe).

**Reproduzir:**

1. Crie a página “Diário” e, pelo menu do nó, “Nova página dentro” chamada “Segunda-feira”.
2. Expanda “Diário” e arraste **“Segunda-feira”** com o mouse até a página “Projeto Cúpula”.
3. Confira a árvore e os filhos na API.

**Esperado:** “Segunda-feira” passa a ser filha de “Projeto Cúpula”.

**Obtido:** aparece o aviso “Página movida”, mas quem se move é **“Diário”**, com a filha dentro; “Projeto Cúpula” ganha “Diário”. Enquanto o mouse arrasta a filha, a linha marcada como “sendo arrastada” (opacidade e borda) é a **mãe**. A reprodução da evidência usou os nomes “Mãe H”/“Filha H”/“Rival H”, para não depender do estado anterior.

**Evidência:**

- `…\shots\evidencia-arrastar-subpagina-estado.png` (a linha “Mãe H” fica marcada ao arrastar “Filha H”; log do DOM: `marcados como arrastando: [ 'Mãe H' ]`)
- `…\shots\evidencia-arrastar-subpagina-arvore.png` (depois: “Rival H” → “Mãe H”)
- API depois do drop: `Rival H parent=raiz children=1`; “Mãe H” deixa de ser raiz.
- Sem erro de console ou de rede.

**Por que importa:** reorganizar uma subpágina move uma pasta inteira sem a pessoa pedir; é fácil não perceber e depois não achar as notas. O caminho “Mover para…” funciona e é o contorno, mas o arrastar é anunciado como caminho alternativo na própria árvore.

### QA-1-03 — Escolher um resultado da busca global abre o Início, não a nota (Alta)

**Onde provavelmente está:** `apps/web/src/shell/command-menu.tsx:41` e `:102`: todo resultado de busca usa `HIT_PATH = '/'` como destino.

**Reproduzir:**

1. Em qualquer tela, `Ctrl+K`.
2. Digite o título de uma nota existente (por exemplo “Projeto Cúpula”).
3. O resultado aparece em “Resultados da busca”; pressione `Enter` (ou clique nele).

**Esperado:** a nota é aberta.

**Obtido:** a paleta fecha, a URL continua `http://cupula.localhost:4471/` e a pessoa fica na Tela Inicial. O mesmo caminho fixo vale para resultado de arquivo e de lembrete (o código é o mesmo para todo resultado).

**Evidência:**

- `…\shots\evidencia-busca-global-hit.png` (resultado “Projeto Cúpula · Item” selecionado)
- `…\shots\evidencia-busca-global-depois-enter.png` (continua no Início)
- Sem erro de console ou de rede.

**Por que importa:** a busca global é o caminho rápido para uma nota e não leva a lugar nenhum; na passagem só de teclado, é preciso passar pelas setas até a área “Anotações” e navegar pela árvore.

### QA-1-04 — Listas sem marcador na nota: encontrado e corrigido durante a rodada (Média)

**Onde estava:** `packages/editor/src/editor.css`: o reset do Tailwind zera `list-style` de `ul`/`ol` e a folha do editor só ajustava o recuo. Reproduzia-se com `- item` ou `/lista` e com `1. item`: o texto ficava recuado, **sem bolinha e sem número**, indistinguível de parágrafo (medido: `listStyleType: 'none'`).

**Estado atual:** corrigido por outro agente no commit `d4cfb5c` (“fix(editor): marcadores de lista e caixa de tarefa com token”), depois da build inicial desta QA. Com a build refeita, a medição passou a `disc`/`decimal` e os marcadores aparecem.

**Evidência:** `…\shots\qa1-72-listas-corrigidas-foco-claro-1280.png` (escuro, já corrigido) e `…\shots\qa1-73-nota-topo-claro-1280.png` (claro, já corrigido).

### QA-1-05 — O bloco “Banco de dados” é um texto de carregamento que nunca carrega (Média)

**Onde provavelmente está:** `packages/editor/src/nodes/database-block.tsx` (só o placeholder `DatabaseBlockPlaceholder` é renderizado) e a ausência de uma tela que consuma as rotas de `note_databases` em `apps/web` (não há nenhum `useNoteDatabase`/componente de campos e linhas no front).

**Reproduzir:**

1. Abra uma nota, digite `/banco` (ou `/banco de dados`) e `Enter`.
2. Olhe o bloco e recarregue.

**Esperado:** um banco com campos (por exemplo título, status, data) e linhas editáveis, ou pelo menos um caminho para configurá-los.

**Obtido:** “Banco de dados sem título · TABELA · As linhas aparecem quando a base carregar.”, **zero** botões, inputs ou selects dentro do bloco (medido), e o mesmo texto depois de recarregar. Não existe tela de banco em nenhuma rota; as rotas de API existem (`/pages/:id/databases/:blockId/fields|rows`), mas nada no front as usa.

**Evidência:** `…\shots\evidencia-banco-de-dados-sem-controles.png`.

**Por que importa:** o comando é oferecido no menu `/` e a mensagem promete dados que nunca chegam. Se a tela ficou para outra fase (o plano E4 do contrato não a lista), o certo é não oferecer o bloco ou dizer que ele ainda não é editável — hoje ele parece quebrado.

### QA-1-06 — O realce do lembrete de bloco aparece deslocado do trecho (Média)

**Onde provavelmente está:** `apps/web/src/pages/notes/page-view.tsx:649-661`: o realce é um `<div>` com `position: fixed` e `top/left` do `getBoundingClientRect`, mas renderizado dentro de um ancestral que cria bloco de contenção (transform/containing block). O `style` calculado está certo; o retângulo na tela não.

**Reproduzir:**

1. Crie um lembrete preso a um bloco (Lembrete → “Onde” = um parágrafo), com hora para o agendador disparar.
2. Abra a notificação no sino.

**Esperado:** o contorno destaca o parágrafo lembrado.

**Obtido:** a nota abre no `#b-<blockId>`, rola até o trecho (ok), mas o contorno aparece **~272 px à direita e ~113 px acima** do parágrafo. Medição no mesmo instante: alvo `x=616, y=422`; realce `x=888, y=309`; `style="top: 422.562px; left: 616px; …"`.

**Evidência:** `…\shots\evidencia-realce-lembrete-deslocado.png`.

**Por que importa:** o realce é a única indicação de qual trecho motivou o aviso; deslocado, ele aponta para o vazio e a pessoa tem que procurar o texto.

### QA-1-07 — A tabela do editor não tem `role="grid"` nem contagens de linha/coluna (Média)

**Onde provavelmente está:** `packages/editor/src/extensions.ts:293-296` (extensões `Table`/`TableRow`/`TableCell`/`TableHeader` do TipTap, sem `renderHTML` com papéis ARIA).

**Reproduzir:** insira `/tabela` e inspecione o DOM.

**Esperado (contrato 7.5):** `role="grid"`, `aria-rowcount`/`aria-colcount` e cabeçalhos reais.

**Obtido:** `<table>` sem `role`, sem `aria-rowcount` e sem `aria-colcount`; os `<th>` existem (3) e o `Tab` entre células funciona. **Evidência:** `…\shots\evidencia-tabela-sem-grid.png`; medição: `{ role: null, rowcount: null, colcount: null, cabecalhos: 3 }`.

**Por que importa:** leitores de tela não anunciam a tabela como grade nem o tamanho; a navegação por Tab funciona, mas a estrutura não é anunciada como o contrato pede.

### QA-1-08 — Vínculo `[[ ]]` pendente nunca vira link, mesmo depois de a nota existir (Média)

**Onde provavelmente está:** `packages/editor/src/nodes/wikilink.ts:267-290` (o estado `missing` depende só de `attrs.pageId`; o documento não é reescrito quando o servidor resolve o vínculo) e a falta de re-resolução ao abrir a nota.

**Reproduzir:**

1. Numa nota, digite `[[Alvo que nasce depois]]` (a nota ainda não existe).
2. Salve, crie a nota “Alvo que nasce depois” e volte à nota de origem (recarregue).

**Esperado:** o vínculo passa a abrir a nota criada (o servidor resolve os vínculos pendentes ao criar a página).

**Obtido:** o nó continua `note-wikilink--missing`, com `aria-label="Criar a nota \"Alvo que nasce depois\""`, sem `href`. Clicar cria **outra** nota com o mesmo título. O caminho em que a pessoa escolhe a nota já existente na lista de sugestões funciona.

**Evidência:** `…\shots\evidencia-vinculo-pendente.png` e o registro `estadoAntes/estadoDepois` da rodada (os dois iguais).

**Por que importa:** o vínculo fica permanentemente como “criar”, convidando a duplicar a nota; a nota criada e a de origem não se conectam pela interface.

### QA-1-09 — Caixa de tarefa é anunciada em inglês (Baixa)

**Onde provavelmente está:** `packages/editor/src/extensions.ts:290-291`: `TaskItem.configure({ nested: true })` sem `a11y.checkboxLabel`; o padrão do `@tiptap/extension-list` é `Task item checkbox for ${texto}`.

**Reproduzir:** digite `[] Revisar contrato` e inspecione a caixa.

**Esperado:** nome acessível em pt-BR, por exemplo “Concluir a tarefa: Revisar contrato”.

**Obtido:** `aria-label="Task item checkbox for Revisar contrato"` (e “empty task item” quando vazia). **Evidência:** medição do DOM; o texto não aparece na tela, só no anúncio do leitor de tela.

**Por que importa:** quebra a regra de pt-BR e é ouvido exatamente no controle que a pessoa precisa marcar.

### QA-1-10 — “Fixar no topo” não muda nenhuma ordem (Baixa)

**Onde provavelmente está:** só `apps/web/src/pages/notes/page-view.tsx` lê `isPinned` (para o estado do botão); nenhuma lista (`Recentes`, `Favoritos`, árvore) ordena por ele.

**Reproduzir:** fixe uma nota, recarregue e compare a ordem de “Recentes” e da árvore; não há seção “fixadas”.

**Esperado:** a nota fixada aparece no topo da lista correspondente (o rótulo diz “no topo”).

**Obtido:** nada muda além do ícone e de `aria-pressed`; “Recentes” antes e depois são idênticos (medido). **Evidência:** registro `iguais: true` da rodada.

**Por que importa:** a ação promete uma coisa e não faz nada; a pessoa pode achar que fixou.

### QA-1-11 — Exportação `.md` existe só na rota, sem ação na interface (Baixa)

**Onde provavelmente está:** não há item no menu “Mais ações da nota” (`apps/web/src/pages/notes/page-view.tsx:564-580`, só “Salvar como modelo”) nem em outro lugar; a rota `GET /api/v1/pages/:id/export.md` está implementada.

**Reproduzir:** abra a nota e o menu “⋯”. **Esperado:** “Exportar em Markdown” (o contrato 2.14 descreve a exportação por nota). **Obtido:** só “Salvar como modelo”. A rota responde certa quando chamada direto: `200`, `text/markdown; charset=utf-8`, `Content-Disposition: attachment`, YAML e a tabela Markdown. **Evidência:** `…\shots\evidencia-menu-da-nota-sem-exportar.png`.

**Por que importa:** a pessoa não consegue exportar a nota sem montar a URL; a funcionalidade está pronta no servidor e invisível.

### QA-1-12 — Grafo: “1 páginas e 0 links” e desenho minúsculo no painel (Cosmética)

**Onde provavelmente está:** `packages/i18n/src/pt-BR.ts` (`notes.graph.diagram` sem plural) e `apps/web/src/pages/notes/graph-view.tsx:350-359` (SVG com `viewBox` fixo esticado ao painel).

**Reproduzir:** abra o Grafo e filtre por página/tag.

**Esperado:** “Grafo com 1 página e 0 links”; nós legíveis mesmo com poucos.

**Obtido:** o rótulo acessível diz `Grafo com 2 páginas e 1 links` e, com o filtro de tag, `Grafo com 1 páginas e 0 links`. Com dois nós, o desenho ocupa 640×416 px e os círculos ficam minúsculos no meio, com rótulos truncados (“Referências de es…”).

**Evidência:** `…\shots\evidencia-grafo-filtro-pagina.png` e `…\shots\evidencia-grafo-filtro-tag.png`.

**Por que importa:** erro de concordância lido por leitor de tela e um grafo que não se lê; nada se perde.

### QA-1-13 — A tela de erro mostra a mensagem técnica crua (Cosmética)

**Onde provavelmente está:** `apps/web/src/pages/pages.tsx` (a tela “Algo saiu do lugar” exibe `error.message`).

**Reproduzir:** provoque o QA-1-01 e observe a tela.

**Esperado:** mensagem para a pessoa (“não foi possível abrir esta nota”) com o detalhe em log.

**Obtido:** `Position 21 outside of fragment (<paragraph>)` em um bloco de código no meio da tela. **Evidência:** `…\shots\evidencia-toggle-crash-erro.png`.

**Por que importa:** é um detalhe interno exposto; não vaza dado, mas não ajuda e assusta.

## O que funcionou bem

- **Primeiro acesso e cofre novo:** validação, aviso de senha sem recuperação e entrada na casca funcionaram; o cookie de sessão continuou válido durante toda a rodada (com desbloqueio após reiniciar o servidor).
- **Captura rápida:** Enter guardou, manteve o foco e a nota apareceu na Caixa de Entrada e em Recentes; Shift+Enter não foi testado além do hint.
- **Árvore:** criar raiz e filha, expandir/recolher, abrir, “Mover para…” com busca, renomear com F2 (só teclado) e `Delete`/menu funcionaram. O diálogo de mover mostra a raiz e a busca.
- **Editor:** título, listas (depois do QA-1-04), checklist, citação, código, tabela com Tab entre células, callout, colunas, imagem e PDF subiram e **persistiram** ao recarregar; o PDF abriu na moldura e com link de download. Não exercitei o limite de 50 MiB nem a recusa de tipo no upload.
- **Autosave e recarga:** o indicador “Salvando…/Salvo” apareceu; recarregar no meio da digitação **não** perdeu o texto (o texto pendente foi gravado antes de a página descarregar).
- **Versões:** “Salvar versão agora”, prévia do documento, edição posterior e “Restaurar” com confirmação devolveram o texto antigo; a versão “Antes de restaurar” foi criada.
- **Backlinks:** a nota de destino listou a nota que a menciona, com o rótulo certo.
- **Grafo:** os filtros por página e por tag realmente mudam o conjunto (2 nós/1 aresta → 1 nó/0 arestas) e a lista alternativa aparece.
- **Lixeira:** mover, restaurar, excluir de vez (com o aviso de backups) e esvaziar (com confirmação) funcionaram; depois do esvaziamento a lista ficou vazia e o aviso de conclusão apareceu.
- **Modelos:** usar o embutido “Reunião” criou a nota com a pauta e a checklist; duplicar, editar nome/descrição e salvar a nota como modelo funcionaram.
- **Conflito entre abas:** a barra “A nota mudou em outra aba” apareceu com as três saídas; “Usar a do servidor” aplicou o texto do servidor e removeu a barra.
- **Lembrete e notificação:** o agendador disparou dentro da espera (o contador era conferido a cada 5 s); o sino mostrou “1 não lida”; a linha da notificação levou a `/anotacoes/<id>#b-<blockId>` e a nota rolou até o bloco.
- **Tags, favorito, ícone e capa:** o estado persistiu depois de recarregar (a capa aparece vazia nas capturas porque a fixture é 1×1).
- **Celular 360 px:** a gaveta da árvore, o menu `/` como folha fixa no rodapé (50vh, com rolagem interna), a nota e a tabela (sem transbordo da página) funcionaram; `document.scrollWidth` ficou em 360.
- **Tema escuro:** alternou na hora pelo grupo “Tema” e persistiu no servidor entre contextos (desktop e celular).
- **Teclado:** login por Tab, paleta com setas (mesmo com o QA-1-03), captura, abertura da nota pela lista, digitação, `Ctrl+B` (negrito), menu do bloco (`Ctrl+Shift+B`) e menu `/` com setas funcionaram.
- **Console e rede:** fora do QA-1-01, nenhum erro de console ou `pageerror` nas telas visitadas.

Capturas de apoio dos fluxos que funcionaram, na mesma pasta `…\qa1\shots\`: `evidencia-versoes.png`, `evidencia-backlinks.png`, `evidencia-conflito.png`, `evidencia-notificacoes.png`, `evidencia-lixeira-vazia.png`, `evidencia-anotacoes-escuro.png`, `evidencia-nota-escuro.png`, `evidencia-grafo-escuro.png`, `evidencia-modelos-escuro.png`, `evidencia-lixeira-escuro.png`, `evidencia-anotacoes-mobile-360.png`, `evidencia-gaveta-mobile-360.png`, `evidencia-nota-mobile-360.png`, `qa1-74-nota-inteira-claro-1280.png` e `qa1-75-nota-mobile-360-claro.png`.

## Problemas visuais observados nas capturas

- As capturas com a capa e o bloco de imagem mostram uma área vazia: é a fixture de 1×1 px, não o app.
- O anel verde de foco envolve a superfície inteira do editor quando ele está focado; é o `:focus-visible` previsto, mas é visualmente pesado em uma nota longa. Não tratei como defeito.
- O grafo com poucos nós é quase todo vazio (QA-1-12); com 2 nós, os rótulos ficam truncados.
- No celular, a folha do menu `/` cobre a parte de baixo do editor com a lista rolável; o toast “Página criada” pode cobrir uma opção por alguns segundos (transitório).
- O PDF de fixture (609 B) aparece como um retângulo escuro no cartão; é o conteúdo do arquivo, não o editor.

## O que não foi possível testar

- **Banco de dados com campos e linhas:** não existe interface (QA-1-05); só o placeholder. Não dá para exercitar as rotas de campos/linhas pelo app.
- **Toggle depois de salvar:** o expandir/recolher funcionou na sessão aberta, mas reabrir a nota derruba a tela (QA-1-01), então o estado “recolhido” persistido não pôde ser verificado.
- **Leitor de tela real:** a acessibilidade foi conferida por DOM, teclado e foco; sem NVDA/VoiceOver.
- **Firefox, Edge e Safari:** só o Chrome instalado.
- **Grafo grande:** o limite de 500 nós e o aviso de truncamento não foram exercitados (a base tem poucas notas).
- **768–1024 px:** a rodada cobriu 1280 e 360; o intervalo intermediário não.
- **PDF com texto e imagens:** só o PDF mínimo de fixture; busca dentro de PDF está fora do escopo por contrato.
- **Importação/backup/restauração por CLI e MCP:** ficam fora do navegador.
- **Vários usuários:** o app é de um usuário só.
- **A build de `apps/web/dist`:** não foi usada; a rodada tem build própria em `%TEMP%`.

## Situação das verificações do repositório

Na hora de fechar esta rodada:

- `npm run typecheck`: **exit 0** (inclui `tsconfig.web.json` e `e2e/tsconfig.json`).
- `npx vitest run`: **88 arquivos, 1 417 testes passando**, exit 0 (43,8 s).
- `npx eslint` nos arquivos desta tarefa: **não se aplica** — o único arquivo criado é este `.md`; nenhum `.ts`/`.tsx` foi alterado.
- `npx prettier --write docs/qa/fase-1.md` e `npx prettier --check docs/qa/fase-1.md`: limpos.
- `npm run e2e` **não** foi rodado: ele compila em `apps/web/dist`, que outro agente estava usando, e a rodada inteira foi feita com build e scripts próprios. A suíte e2e existente (`e2e/tests/notes.spec.ts`) não cobre QA-1-01, QA-1-02, QA-1-03, QA-1-05–QA-1-11; vale acrescentar pelo menos o QA-1-01 e o QA-1-03.

## Arquivos criados ou alterados

- `docs/qa/fase-1.md` (este arquivo), único arquivo do repositório.
- Fora do repositório, em `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa1\`: `web-dist/` (build), `data/` (cofre de QA), `scripts/` (scripts de roteiro, reprodução e medição, incluindo `servidor.mjs` e `lib.mjs`), `shots/` (capturas), `passos.jsonl` e os logs.
- Nenhum `npm install`, nenhum `npx playwright install`, nenhum arquivo em `apps/` ou `packages/` tocado, `package-lock.json` intocado, nenhuma pasta `data/` do repositório usada.

## Sugestões para a próxima rodada

1. **QA-1-01 primeiro:** corrigir o `appendTransaction`/`UniqueID` para tolerar `details` precedido de qualquer bloco, adicionar um teste de ida e volta (JSON → editor → JSON) com Toggle após título/tabela/callout e um teste e2e que cria, salva e **recarrega** a nota. Enquanto não corrigir, não incluir Toggle na nota longa.
2. **QA-1-02:** parar a propagação do `dragstart` no `li` filho (`event.stopPropagation()` quando o alvo é a própria linha) ou usar um handle de arrasto só no ícone; cobrir com teste de arrastar filha.
3. **QA-1-03:** trocar `HIT_PATH` pelo caminho do resultado (página, arquivo, lembrete) e cobrir com teste da paleta que escolhe um resultado de nota.
4. **QA-1-05:** decidir entre esconder o bloco “Banco de dados” do menu `/` até a tela existir ou entregar a tela de campos/linhas; se ficar para depois, trocar o texto “As linhas aparecem quando a base carregar” por algo honesto.
5. **QA-1-06:** medir o realce com um ancestral sem transform (portal para o `body` ou `position: absolute` relativo ao documento) e cobrir com teste de posição.
6. **QA-1-08:** re-resolver os vínculos ao abrir a nota (usar os `linkTargets`/backlinks) ou gravar o `pageId` de volta no documento quando o servidor resolver; teste e2e de “criar a nota depois e voltar”.
7. **QA-1-07, QA-1-09:** papéis ARIA da tabela e `a11y.checkboxLabel` em pt-BR; são ajustes pequenos e fecham duas exigências do contrato.
8. **QA-1-10 e QA-1-11:** dar efeito ao “Fixar no topo” (ordenar Recentes/árvore) e colocar “Exportar em Markdown” no menu da nota, reusando a rota que já funciona.
9. **QA-1-12 e QA-1-13:** plural no rótulo do grafo, escala mínima dos nós e mensagem amigável na tela de erro.

## Reteste (14/11/2026)

Segunda rodada, depois das correções: `a373955` (QAFIX-W), `2251d33` (QAFIX-ED) e `ddba12f` (banco de dados, D8), com `d4cfb5c` (marcadores) já na base. Build temporária nova (`%TEMP%\opencode\qa1\web-dist`), cofre novo, Chrome 157.0.8103.79, mesmos passos da primeira rodada, em 1280 px e 360 px, mais o banco de dados completo e a exportação `.md` pelo menu. Foram 36 passos distintos (`RETESTE-00` a `RETESTE-35`; 39 registros, contando os refeitos), além do `npm run build` e do `npm run e2e` inteiros. Capturas em `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa1\shots\` (prefixo `reteste-`).

### Status de cada achado

| Achado                                     | Status                                     | Evidência do reteste                                                                           |
| ------------------------------------------ | ------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| QA-1-01 — Toggle derrubava a nota          | **Corrigido**                              | `reteste-10-toggle-antes.png`, `reteste-10-toggle-depois.png`, `reteste-11-toggle-callout.png` |
| QA-1-02 — arrastar movia a página mãe      | **Corrigido**                              | `reteste-28-arrastando-subpagina.png`, `reteste-28-arvore-depois.png`                          |
| QA-1-03 — busca global abria o Início      | **Corrigido**                              | `reteste-07` (URL `/anotacoes/<id>`)                                                           |
| QA-1-04 — listas sem marcador              | **Corrigido** (já em `d4cfb5c`)            | `reteste-12-listas-tabela-caixa.png`                                                           |
| QA-1-05 — banco de dados morto             | **Corrigido**                              | `reteste-36-tabela-sete-campos.png`, `reteste-37-campos-painel.png`, `reteste-23-*.png`        |
| QA-1-06 — realce do lembrete deslocado     | **Corrigido**                              | `reteste-29-realce.png`                                                                        |
| QA-1-07 — tabela sem `role="grid"`         | **Corrigido**                              | `reteste-12-listas-tabela-caixa.png`                                                           |
| QA-1-08 — vínculo pendente não resolvia    | **Corrigido**                              | `reteste-14-vinculo-resolvido.png`, `reteste-06-vinculo-resolvido.png`                         |
| QA-1-09 — caixa de tarefa em inglês        | **Corrigido**                              | `reteste-12-listas-tabela-caixa.png`                                                           |
| QA-1-10 — “Fixar no topo” sem efeito       | **Corrigido**                              | `reteste-05-fixada-no-topo.png`                                                                |
| QA-1-11 — exportação `.md` sem ação        | **Corrigido**                              | `reteste-13-menu-exportar.png`, `reteste-13-nota.md`                                           |
| QA-1-12 — grafo “1 páginas” e minúsculo    | **Corrigido** (com ressalva nova, QA-1-16) | `reteste-09-grafo.png`, `reteste-e2e-grafo-atual.png`                                          |
| QA-1-13 — mensagem técnica na tela de erro | **Corrigido** (verificação indireta)       | teste de unidade + código; ver abaixo                                                          |

Todos os achados foram reverificados em 1280 px. A 360 px, além do banco (QA-1-05), da exportação (QA-1-11) e do toggle/listas/tabela/caixa, conferi que a página não transborda; busca, arrastar, fixar, versões e backlinks não foram repetidos a 360 nesta rodada e ficam cobertos em 1280 (as correções não têm caminho específico de largura).

### O que foi verificado em cada um

- **QA-1-01:** criei uma nota com `# Título` seguido de Toggle e outra com callout seguido de Toggle, esperei “Salvo” e **recarreguei**. As duas abriram, o Toggle recolheu/expandiu e o texto “Conteúdo escondido…” continuou lá; nenhum erro de console. O documento no servidor conserva `heading` + `details` (o reteste não apagou nada).
- **QA-1-02:** a linha “R filha” é a única marcada como sendo arrastada (antes era a mãe); depois do drop, “R filha” aparece dentro de “R rival” e “R pai” ficou com 0 filhas. O caminho “Mover para…” continua funcionando.
- **QA-1-03:** `Ctrl+K`, título “R editor”, `Enter` → `/anotacoes/01a1dcf1-d7f8-75ca-bfb8-c6d555f2ca3a` e o editor aberto.
- **QA-1-04:** `listStyleType` voltou `disc` na `ul` e `decimal` na `ol`; os marcadores aparecem nas capturas.
- **QA-1-05:** banco novo ganhou o campo “Título” sozinho; criei os outros seis tipos pelo painel “Campos” e conferi na API: `Título:text, Número:number, Data:date, Caixa:checkbox, Seleção:select, Link:url, Arquivo:file`. Criei as linhas até chegar a 5 (a última pelo quadro), preenchi a linha 1 com número 42, data 2026-12-14, caixa marcada, seleção “Feito”, link `https://example.com` e o anexo PDF; a API devolveu todos os valores, e o nome `anexo-e2e.pdf` apareceu na célula. As quatro visões funcionaram: Tabela (`role="grid"`, `aria-rowcount=6`, `aria-colcount=8`), Lista (4 itens), Galeria (4 cartões) e Quadro agrupado por “Seleção” com as seções “A fazer”, “Feito” e “Sem valor”; “Adicionar linha em Feito” criou a 5ª linha já com a seleção “Feito”. “Ordenar por Número” + “Crescente/Decrescente” alternou a ordem. Ao recarregar, a visão Quadro e o agrupamento por “Seleção” continuaram (o documento guarda `view`/`groupField`). Teclado: foco no “Título, linha 1” → `Tab` para “Número, linha 1” → `Tab` para “Data, linha 1”; digitar e `Enter` gravou. Duas ressalvas viraram QA-1-14 e QA-1-15.
- **QA-1-06:** a notificação abriu `/anotacoes/<id>#b-<blockId>`; o retângulo do realce ficou `x=616, y=346, w=632`, exatamente igual ao bloco medido no mesmo instante (antes ficava 272 px à direita e 113 px acima). O `left/top` inline e o retângulo da tela agora coincidem.
- **QA-1-07:** a tabela do editor tem `role="grid"`, `aria-rowcount="3"`, `aria-colcount="3"` e os três `<th>`; `Tab` continua passando célula a célula. Efeito colateral na suíte: QA-1-17.
- **QA-1-08:** o vínculo nasceu `note-wikilink--missing` (“Criar a nota…”), a nota alvo foi criada, e ao reabrir a fonte o nó virou `Abrir a nota "R alvo dois"` com `href="/anotacoes/01a1dcf3-c0fd-…"`; clicar abriu a nota. A API confirma `backlinks` com `pending:false` e o grafo com a aresta correspondente.
- **QA-1-09:** o `aria-label` da caixa agora é “Concluir a tarefa: Tarefa do reteste”.
- **QA-1-10:** com “R antiga” (mais velha) fixada, ela passou a ser a primeira em “Recentes” e a primeira raiz da árvore; antes e depois mudaram como esperado.
- **QA-1-11:** o menu “⋯” mostra “Exportar em Markdown”; o clique baixou `R editor.md` (327 bytes) com cabeçalho YAML, `# R editor`, a lista (“Item com marcador”) e a tabela (`| Etapa`). Também funcionou a 360 px.
- **QA-1-12:** sem filtro, “Grafo com 8 páginas e 0 links”; com filtro de página, “Grafo com 1 página e 0 links” (plural certo). O SVG ficou 614×422 com `viewBox="240 159 320 220"` e nós de ~84 px, em vez dos círculos minúsculos. A mudança de escala trouxe o QA-1-16.
- **QA-1-13:** o gatilho original (QA-1-01) não existe mais, então não há como reproduzir a tela de erro pelo fluxo. A correção foi conferida no código (`RouteErrorPage` não passa mais `details`, registra o erro no console) e no teste de unidade `apps/web/src/pages/pages.test.tsx` (“… sem o detalhe técnico”), que passa e afirma que a tela não contém a mensagem crua.

### Problemas novos

#### QA-1-14 — A tabela do banco espreme as colunas e corta os valores (Média)

**Onde provavelmente está:** `packages/editor/src/nodes/database-block.tsx` (tabela sem largura mínima por coluna) e `packages/editor/src/editor.css` (`.note-database__table`/`.note-database__scroll`).

**Reproduzir:**

1. Numa nota, insira `/banco` e crie os 7 campos (Título, Número, Data, Caixa, Seleção, Link, Arquivo).
2. Adicione linhas e preencha a primeira.
3. Fique na visão “Tabela” em 1280 px.

**Esperado (contrato 7.6):** colunas legíveis e rolagem horizontal **dentro do bloco** quando não couber, como a tabela do editor.

**Obtido:** oito colunas de 72 px (Ações 96 px) dentro de 598 px; os cabeçalhos ficam com 65 px de altura e quebram no meio da palavra (“Númer/o”, “Seleçã/o”, “Arquiv/o”); os valores aparecem cortados (“Primei”, “Segun”, “14/12”, “https:”, “01a1dc…”). O contêiner tem `clientWidth=598` e `scrollWidth=598` — ele **não rola** em 1280; a tabela encolhe. Em 360 px o contêiner rola (294 → 512), mas as colunas continuam ~64 px. Medição em `reteste-25`.

**Evidência:** `reteste-36-tabela-sete-campos.png` (1280) e `reteste-27-tabela-360.png` (360).

**Por que importa:** a pessoa não lê o valor sem clicar e andar com o cursor dentro da célula; a tabela é a visão principal do banco.

#### QA-1-15 — O campo “Arquivo” do banco é um id em texto, sem seletor de arquivo (Média)

**Onde provavelmente está:** `packages/editor/src/nodes/database-block.tsx` (`DatabaseCell` cai no `<input type="text">` para `file`; não há upload/seleção).

**Reproduzir:** crie um campo “Arquivo”, adicione uma linha e clique na célula.

**Esperado:** um seletor/upload de arquivo (como o anexo da nota) ou um botão para vincular um arquivo já enviado.

**Obtido:** `<input type="text">` com `aria-label="Arquivo, linha 1"`, **zero** `input[type="file"]` no bloco. Só funciona colando o UUID de um arquivo existente: usei o id do PDF anexado à mesma nota e o nome `anexo-e2e.pdf` apareceu ao lado. Não há caminho pela interface para descobrir esse id.

**Evidência:** `reteste-36-tabela-sete-campos.png` (a célula com o UUID e o nome) e a medição de `reteste-24` (`{ tag: 'INPUT', tipo: 'text' }`, `uploads: 0`, `nomeArquivo: 1`).

**Por que importa:** o tipo existe na lista dos 7 e é inutilizável por quem usa a tela; o valor pode até ser gravado por quem souber o id.

#### QA-1-16 — Grafo com o novo `viewBox`: nós legíveis, mas rótulos se sobrepõem (Cosmética)

**Onde provavelmente está:** `apps/web/src/pages/notes/graph-view.tsx` (layout de força e rótulos; o QA-1-12 trocou o `viewBox` pelo conteúdo).

**Reproduzir:** abra `/anotacoes/grafo` com o cofre de exemplo (8 páginas e 3 links).

**Esperado:** nós e rótulos legíveis, sem colisão.

**Obtido:** os círculos ficaram grandes e legíveis, mas no conjunto da direita “Rotina da manhã” e “Projetos” se sobrepõem ao nó acima e entre si (“Cúpula” colada em “Projetos”); a lista alternativa continua correta. A captura da baseline nova (`1280×1238`, antes `1203`) mostra a colisão.

**Evidência:** `reteste-e2e-grafo-atual.png`, `reteste-e2e-grafo-360-atual.png` e `reteste-e2e-grafo-diff.png`.

**Por que importa:** o desenho é a leitura principal do grafo; com 3 links já não se lê. Cosmética porque a lista ao lado resolve.

#### QA-1-17 — O teste visual espera `role="table"` e a tabela virou `role="grid"` (Baixa, suíte e2e)

**Onde provavelmente está:** `e2e/tests/91-regressao-visual-anotacoes.spec.ts:509` (`openNote` faz `await expect(page.getByRole('table')).toBeVisible()`).

**Reproduzir:** `npm run e2e` (projetos `notas-desktop` e `notas-360`).

**Esperado:** o teste encontra a tabela e segue para a captura.

**Obtido:** `getByRole('table')` não acha mais o elemento (a tabela agora é `grid`), então **8 testes** (“nota aberta” e “painel de versões”, claro/escuro, 1280/360) falham antes de qualquer captura. Não é regressão visual: nenhuma imagem foi comparada nesses 8; o seletor é que precisa de `getByRole('grid')`. Não alterei o arquivo (fora do escopo desta tarefa, que só permite `docs/qa/fase-1.md`).

**Evidência:** `%TEMP%\opencode\qa1\e2e.log` (linhas 507–509 da spec e a lista das 14 falhas).

**Por que importa:** a suíte fica vermelha e a comparação visual da nota/versões não é feita nesta rodada; é uma correção de uma palavra, mas hoje esconde as baselines.

### Build e e2e

- `npm run build`: **exit 0** (1,3 s; só o aviso de tamanho de bloco).
- `npm run e2e`: **exit 1** — **81 passaram, 14 falharam, 19 puladas**, 8,2 min. Nenhuma baseline foi atualizada.
- As 14 falhas, por grupo:
  - **8** são o QA-1-17 (seletor `table` × `grid`), nos projetos `notas-desktop` e `notas-360`, temas claro e escuro: “nota aberta com conteúdo de exemplo” e “painel de versões”. Nenhuma imagem foi comparada.
  - **4** são o grafo (`anotacoes-grafo-{light,dark}-{desktop,360}.png`): mudança esperada do QA-1-12 (`viewBox` pelo conteúdo; 1280×1238 contra 1203, e 360×1476 contra 1665; 56 253 px e 74 305 px de diferença). **Não atualizei**; a decisão é de quem for aceitar o novo tamanho, e o QA-1-16 mostra que ainda falta ajustar os rótulos.
  - **2** são a árvore no computador (`anotacoes-arvore-{light,dark}-notas-desktop.png`): mudança esperada do QA-1-10 (a nota fixada “Rotina da manhã” sobe para o topo; 3 316 e 3 771 px de diferença). **Não atualizei**; é a melhoria pedida.
  - As outras 14 capturas da spec de Anotações passaram. As 19 puladas são 18 testes de `notes.spec.ts` no projeto `desktop` (o arquivo roda no `mobile`, por desenho) e `01-primeiro-acesso` no `mobile` (o cofre já existe).
- Observação: o e2e **não** cobre o banco de dados nem a exportação `.md`; por isso a QA-1-14/15 só aparece no reteste manual.

### Verificações

- `npm run typecheck`: **exit 0** (inclui `tsconfig.web.json` e `e2e/tsconfig.json`).
- `npx vitest run`: **94 arquivos, 1 488 testes passando**, exit 0. Rodei três vezes: a primeira teve **1 falha isolada** que não se repetiu (não identifiquei o arquivo na saída resumida); as duas seguintes passaram 1 488/1 488, sem `retry`.
- `npx prettier --write docs/qa/fase-1.md` e `--check`: limpos.
- `npx eslint` nos arquivos desta tarefa: **não se aplica** (só o `.md`).
- Banco de dados em unidade: os testes novos do bloco (`database-block.test.tsx`, `database-fields.test.ts`) entram nos 1 488 e passam.
- Nenhum `npm install`, nenhum `npx playwright install`, `package.json`/`package-lock.json` intocados. `apps/web/dist` foi gerado pelo `npm run build`/e2e (pasta ignorada); o único arquivo do repositório alterado é este `.md`. Os artefatos de `e2e/test-results` e `e2e/playwright-report` são ignorados e foram removidos no fim.

### O que ficou de fora e o que fazer agora

- **Corrigir QA-1-17** no arquivo da spec (`getByRole('grid')`) para a suíte voltar a comparar nota e versões; depois rodar o e2e de novo e avaliar as baselines de nota/versões (não foram comparadas nesta rodada).
- **Decidir as baselines** de grafo e árvore: as mudanças são esperadas (QA-1-10/12), mas os arquivos só devem ser regravados com o aceite da revisão visual; o QA-1-16 pede um ajuste de rótulos antes disso.
- **QA-1-14 e QA-1-15** no bloco de banco: largura mínima/rolagem por coluna e um seletor de arquivo de verdade. Sem isso, o “banco completo” funciona por API e teclado, mas a visão Tabela e o campo Arquivo não são usáveis por uma pessoa.
- **QA-1-13:** não há mais reprodução ao vivo; a garantia é o teste de unidade.
- O que já estava fora continua fora: leitor de tela real, Firefox/Edge/Safari, larguras intermediárias, importação/backup por CLI e o limite de 500 nós do grafo.
