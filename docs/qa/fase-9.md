# QA — Fase 9 (Quadro dos Sonhos)

Data: 25–26/11/2026. Escopo: QA manual dirigido do **Quadro dos Sonhos** no app real
(`apps/server` + build do `apps/web`) no Chrome instalado, com Playwright, como uma pessoa usaria:
primeiro acesso, sonho completo, área livre por mouse e teclado, Ctrl+Z, mosaico, fundos e véu,
seletor de imagem nas três abas (Openverse pelo **fake**), menu do cartão, biblioteca em lote,
meta concluída → sugestão → realizado → mural → "Levar de volta", "Trazer de Viagens", menção
`@`, conexões, cartão da Início, Ctrl+K, roda da vida, Ajustes, exportação 9:16, cúpula, 1280/360
px, claro/escuro, console e CSP.

Base: HEAD `7d4a166` (fase 9, correções da revisão e da segurança) mais as correções desta rodada.
Regra respeitada: **sem Google, sem rede externa, sem `data/`, sem a porta 4317** — instâncias com
dados em `%TEMP%\cupula-verify-*`, portas 4460–4465 e o fake do Openverse.

## Como rodar

1. **Instância isolada com o fake do Openverse.** A skill sobe `apps/server/src/main.ts` sem
   clientes falsos; para esta rodada foi usado um harness em `%TEMP%\opencode\qa9\` (fora do
   repositório) que monta `createCupula` + `createApp` com
   `createFakeImageSearchClient` (`packages/domain/src/test-support/dreams-fake-openverse.ts`),
   `CUPULA_DATA_DIR` em `%TEMP%\cupula-verify-*`, porta livre em 4460–4479 e Google neutralizado:

   ```
   node %TEMP%\opencode\qa9\launch.mjs --run <run> --dist <dist> [--data <pasta>]
   node %TEMP%\opencode\qa9\flow-*.mjs --run <run> --flow <fluxo>
   ```

   O build servido foi um `vite build` para `%TEMP%\opencode\qa9\dist` (nunca `apps/web/dist` e
   nunca `npm run build`), regravado a cada correção. As rodadas finais: `qa9-06` (jornada
   funcional, porta 4463), `qa9-07` (exportação/temas, porta 4464, mesmos dados) e `qa9-08`
   (reteste do rodapé e do menu, porta 4465). Rodadas intermediárias: `qa9-03` (antes), `qa9-04`
   (centro do primeiro item) e `qa9-05` (sem alças).

2. **Fluxos.** Um fluxo por arquivo, na ordem do roteiro:
   `flow-quadro` (1–5), `flow-imagens-menu-realizado` (6–8), `flow-viagens-nota-inicio` (9–10),
   `flow-exportar-cupula-temas` (11–13) e o reteste `probe-export` (11). Cada `summary.json`
   terminou com `"passed": true`, **zero CSP, zero `pageerror`, zero erro de console e zero
   requisição fora do app** (o driver reprova se qualquer um aparecer). Os fluxos de defeito
   (`flow-defeito-arrastar` e `probe-primeiro-antes`) rodaram no build antigo para a prova "antes".

3. **Evidência.** As capturas citadas estão em `docs/qa/fase-9/` (34 telas + 5 de defeito,
   **3,5 MB** no total). Para caber no repositório, as telas de 1280 foram reduzidas a 800 px de
   largura e quantizadas em 64 cores (as de 360 px ficaram em 360; o PNG exportado ficou em
   2160 × 3840), sem perder o texto que prova cada passo. As árvores ARIA, os `summary.json` e os
   `server.log` ficaram em `.claude/skills/verify-cupula/evidence/<run>/` (gitignored, preservadas).

4. **Encerramento.** Os PIDs foram encerrados e as pastas `cupula-verify-*` apagadas; a evidência
   do repositório ficou.

## O que foi coberto

|   # | Roteiro                                            | Como terminou                                                                                                                                                                                                                                                                                                                                                                                                         |
| --: | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | Primeiro acesso                                    | ok: `/sonhos` abriu `/sonhos/quadros/:id`, "Meu quadro" principal e vazio, "Criar o primeiro sonho"; API confirmou um quadro principal (`01-primeiro-acesso.png`).                                                                                                                                                                                                                                                    |
|   2 | Sonho completo                                     | ok: título, frase, Lar, 2027 e tags; imagem do computador (6 MiB no e2e, arquivo do fixture no QA) reduzida e no detalhe, no mosaico e no quadro (`02-sonho-criado.png`, `03-detalhe-sonho.png`).                                                                                                                                                                                                                     |
|   3 | Área livre por teclado e mouse                     | ok depois de QA-9-01/02/03/04/05: arrastar move sem mudar tamanho, `]` gira 8°, `+` aumenta, Ctrl+Z (11 passos) volta a 240×180/0°/520,260, Ctrl+Shift+Z refaz 265×198/8°/590,300; recarga mantém; frase nova no centro (351,189 = 240×180 no centro de 942×558); espaço + arrastar panorâmica sem mexer no cartão (`04`–`06`, `34`).                                                                                 |
|   4 | Mosaico por teclado                                | ok: "Ações de 2027 é o ano da casa" → "Mover para…" → "Para o topo"; anúncio "Movido" e a frase no primeiro cartão; `mosaicPosition` reordenado na API (`07-mosaico-1280.png`).                                                                                                                                                                                                                                       |
|   5 | Fundo pronto e com imagem                          | ok: "Céu da noite" gravou `night`; "Sua imagem" gravou `image` com par de arquivos e o véu de contraste; fundo visível no quadro (`08-fundo-noite.png`, `09-fundo-imagem-veu.png`).                                                                                                                                                                                                                                   |
|   6 | Seletor nas três abas e Openverse                  | ok: abas Do computador / Fotos do app / Buscar online; "Fotos do app" avisa que a foto é copiada; o fake "lighthouse" devolveu "Farol na costa", Ana Fotógrafa e CC BY 4.0, sem os resultados _mature_ e _by-nc_; escolher gravou `source=openverse`, crédito e link "ver origem" (`_blank`, `noopener noreferrer`); com Recursos online desligado a busca sumiu, apareceu o aviso e a API respondeu 409 (`10`–`13`). |
|   7 | Menu do cartão e biblioteca                        | ok: o menu do cartão tem "Transformar em…", "Ligar a…", "Pôr no quadro…" e "Copiar para…" (os quatro diálogos abrem); a biblioteca seleciona 2 sonhos e mostra "2 selecionados" e "Pôr no quadro…" em lote (`14-menu-cartao.png`, `15-biblioteca-lote.png`).                                                                                                                                                          |
|   8 | Meta concluída, sugestão, realizado, mural e volta | ok: "Transformar em… meta" (financeira) deixou o sonho "a caminho" com "meta 0%"; a meta mostra "Do Quadro dos Sonhos" e "Casa de pedra"; o check-in de 100 000 deixou "meta 100%" e a sugestão "Você concluiu… Marcar como realizado?"; marcar com dia, foto e "como foi" tirou o sonho do quadro, pôs "1 sonho realizado" na linha do tempo de 2026 e "Levar de volta" o devolveu ao mesmo lugar (`16`–`18`).       |
|   9 | Trazer de Viagens, menção `@` e conexões           | ok: o diálogo listou a viagem sonho e "Sintra, Portugal" em "Quero conhecer"; trazer criou o sonho ligado ao lugar, "a caminho", e a visita ao lugar gerou a sugestão; a nota aceitou `@Casa de pedra…` no grupo "Sonhos" e o painel "Itens desta nota" mostrou o grupo "Sonhos" com o link (`19`–`21`).                                                                                                              |
|  10 | Início, Ctrl+K, roda da vida e Ajustes             | ok: o cartão "Do Quadro dos Sonhos" mostrou imagem, frase, horizonte e "Ver quadro"; Ctrl+K achou o sonho pela frase e abriu o detalhe; a roda da vida mostrou "Abrir os sonhos da área Lar: N sonhos" e o link filtrou a biblioteca; Ajustes gravou "Todo mês" (API `monthly`) (`22`–`25`).                                                                                                                          |
|  11 | Exportar papel de parede e conferir o PNG          | ok: a prévia mostrou "Imagens: Ana Fotógrafa (CC BY 4.0)"; o PNG 9:16 baixou com o nome `quadro-meu-quadro-<dia>.png`, 2160 × 3840, com o rodapé completo depois de QA-9-06 (`26-exportar-previa.png`, `27-papel-de-parede-9x16.png`).                                                                                                                                                                                |
|  12 | Cúpula                                             | ok: a cúpula "Casa" ganhou o quadro "Casa" e o sonho "Nossa casa de pedra"; a imagem decorativa entrou no escopo da cúpula, o papel lido foi `owner` e o quadro aparece com a cúpula (`28-quadro-cupula.png`). O papel `viewer` não é alcançável no navegador (sessão única até a 13.5); a matriz 404/403 foi coberta pelos testes de rota (ver abaixo).                                                              |
|  13 | 1280 e 360 px, claro e escuro                      | ok: mosaico, área livre, detalhe, biblioteca, realizados, Início, exportar e quadro de cúpula em 1280 claro/escuro; 360 claro/escuro com **0 px** de rolagem lateral nas telas medidas; o celular abre no mosaico e a área livre só lê ("Edite a área livre no computador"), sem barra de seleção (`29`–`33`).                                                                                                        |
|  14 | Console, CSP e requisições                         | ok: os quatro fluxos e o reteste terminaram com zero erro de console, zero violação de CSP e zero requisição fora do app (o driver registra cada `request` e reprova host diferente de `cupula.localhost`). O `dist` não cita `api.openverse.org`; a CSP não mudou.                                                                                                                                                   |

## Achados

Legenda: Alta, Média, Baixa, Cosmética. As capturas "antes" estão em `docs/qa/fase-9/defeitos/`.

### QA-9-01 — Arrastar um cartão na área livre encolhia o cartão para 40×40 (Alta) — corrigido e retestado

**Onde estava:** `apps/web/src/pages/dreams/canvas/canvas-item.tsx` (o `Group` do Konva não tinha
`width`/`height`) e `canvas-geometry.ts` (`nodeGeometry` lia `node.width() * scaleX`). Num `Group`
o `width()` é 0, e `clampGeometry` prendia o resultado no mínimo de 40 px.

**Reproduzir:**

1. Abra o quadro com um sonho e vá para a Área livre.
2. Pressione o mouse no centro do cartão e arraste 70 × 40 px; solte.
3. Selecione o cartão e olhe o tamanho (ou recarregue).

**Esperado (2.3 e 2.2):** arrastar só muda `x`/`y`; o cartão continua 240×180.

**Obtido antes:** o cartão ia para a posição nova, mas virava **40×40**; o título quebrava letra a
letra. A API confirmou `width: 40, height: 40`.

**Evidência antes:** `defeitos/01-arrastar-antes.png` e `defeitos/02-arrastar-depois.png`.

**Correção:** o `Group` recebeu `width` e `height` do item (e o `id`, ver QA-9-05); teste novo em
`canvas-item.test.tsx` ("o grupo do cartão carrega a largura e a altura, senão arrastar zera o
tamanho") falhava antes e passa.

**Evidência depois:** `04-area-livre-arrastar-girar.png` (265×198 depois de arrastar, girar e
aumentar) e o log do fluxo (`x: 590, y: 300, width: 265, height: 198`).

**Por que importa:** o gesto principal da tela destruía o layout do quadro e o texto ficava
ilegível; o `PUT` de layout gravava o tamanho errado.

### QA-9-02 — Arrastar o cartão também deslocava a vista inteira (Média) — corrigido e retestado

**Onde estava:** `board-canvas.tsx`, no `onDragEnd` do `Stage`: qualquer `dragend` (inclusive o do
cartão, que sobe por borbulhamento) chamava `setPan({ x: event.target.x(), y: event.target.y() })`.
O cartão andava 70×40 e a vista andava outros 70×40.

**Reproduzir:**

1. Selecione e arraste um cartão 70 × 40.
2. Observe a barra de zoom e a posição dos outros itens; crie uma frase nova.

**Esperado (2.3):** a panorâmica é do espaço ou de dois dedos; arrastar um item não move a vista.

**Obtido antes:** o palco ganhava `pan` igual à posição do cartão; o cartão parecia andar duas
vezes e a frase nova era centrada na vista deslocada.

**Evidência antes:** `defeitos/04-sem-alcas.png` (cartão e mini-barra deslocados da vista; ver
também QA-9-05) e o log do fluxo com o `pan` implícito.

**Correção:** `stagePanAfterDrag(target, stage)` só devolve a panorâmica quando o alvo é o próprio
palco; teste novo em `canvas-geometry.test.ts` ("arrastar um cartão não move a vista: só o palco
arrastado vira panorâmica") falhava antes e passa.

**Evidência depois:** `06-panoramica.png` e o log ("frase nova no centro da vista: 351,189" em
942×558) com a panorâmica feita por espaço.

**Por que importa:** a vista pulava a cada movimento e "novo item no centro" usava um centro
falso; a sensação era de perda de controle.

### QA-9-03 — O palco da área livre media 1280 px dentro de uma coluna de 944 e era cortado (Média) — corrigido e retestado

**Onde estava:** `board-canvas.tsx` (a `section` e o contêiner `relative` não tinham `min-w-0`). A
grade da página esticava a coluna até o `canvas` de 1280 px; sobravam 336 px cortados à direita e
o "Ajustar à tela" calculava com 1280, não com a largura visível.

**Reproduzir:** abra um quadro em 1280 px e meça o `canvas` e o `div[aria-hidden]`.

**Esperado (7.3):** o canvas ocupa a tela abaixo da barra; o zoom e o "Ajustar à tela" usam a
largura visível.

**Obtido antes:** `canvas` 1280×558 e contêiner 1282 dentro de uma seção de 944; parte do quadro
invisível até panorâmica.

**Evidência antes:** `defeitos/03-palco-maior.png` (palco vazio e cortado, medido no log do fluxo
`qa9-03`).

**Correção:** `min-w-0` na seção e no contêiner `relative`; teste novo em `canvas-board.test.tsx`
("prende a área livre na largura da coluna (o palco não estica a página)") falhava antes e passa.

**Evidência depois:** `04-area-livre-arrastar-girar.png` e a medição do reteste (canvas 942 numa
coluna de 944, 130/360 sem rolagem lateral).

**Por que importa:** o canto direito do quadro ficava inalcançável por clique e o enquadramento
inicial enganava; em 360 px o palco era maior que a tela.

### QA-9-04 — O primeiro sonho nascia no canto (0,0), não no centro da vista (Média) — corrigido e retestado

**Onde estava:** `dream-form.tsx`/`dream-boards-page.tsx`. O quadro vazio não tem canvas montado,
então o cliente "centralizava" o item novo depois da resposta, com um `PUT` adiado em 400 ms; sair
do quadro antes disso descartava o `PUT` e o item ficava em (0,0). O formulário não enviava o
`at` opcional do contrato (5.1/4.2).

**Reproduzir:**

1. Abra `/sonhos` sem sonhos e crie o primeiro sonho.
2. Vá para "Mosaico" (ou para o detalhe) em menos de 400 ms e volte para a área livre.

**Esperado (2.3 e 4.2):** o item novo entra no centro da vista atual, com `z` no topo.

**Obtido antes:** o cartão aparecia colado no canto superior esquerdo, meio para fora do quadro
(`x: 0, y: 0` na API); ao voltar, o cartão "pulava" para o canto.

**Evidência antes:** o log do fluxo `qa9-04` (`initial x=0, y=0`) e `defeitos/03-palco-maior.png`
(mesmo quadro com o cartão no canto).

**Correção:** o controlador expõe `nextGeometry` (centro da vista + `z` do topo); `DreamForm`
recebe `at` e o envia no `POST /dreams`; "Adicionar frase" e "Adicionar imagem" enviam a geometria
completa no `POST .../items`. Testes novos: "cria o primeiro sonho já no centro do quadro, não no
canto" e "põe a frase nova no centro da vista, com a camada do topo"; o teste existente do item
novo passou a conferir o `geometry` do `POST`, não o `PUT` de correção. Os três falhavam antes e
passam.

**Evidência depois:** `02-sonho-criado.png` (o cartão nasce inteiro no quadro, em 520,260 — o
centro do quadro padrão de 1280×700 usado antes de o canvas montar —, e não mais no canto) e
`04-area-livre-arrastar-girar.png` (origem 520,260 antes do gesto).

**Por que importa:** era a primeira impressão da tela principal; o cartão nascia cortado e o
quadro parecia quebrado.

### QA-9-05 — As alças do cartão não existiam: sem redimensionar nem girar com o mouse (Alta) — corrigido e retestado

**Onde estava:** `canvas-item.tsx` e `board-canvas.tsx`. O `Transformer` procura o nó por
`stage.findOne('#id')`, mas o `Group` do cartão não tinha `id`; `nodes` ficava vazio, as alças não
apareciam e o mouse não redimensionava nem girava. Só o teclado funcionava (e o e2e só usava
teclado).

**Reproduzir:** selecione um cartão na área livre e olhe as alças; tente arrastar o canto
inferior direito ou a alça de giro.

**Esperado (2.3):** oito alças e a alça de giro; arrastar a alça redimensiona e a de cima gira.

**Obtido antes:** só a borda roxa da seleção; arrastar o canto movia ou deselecionava o cartão.

**Evidência antes:** `defeitos/04-sem-alcas.png` (cartão selecionado, sem alças).

**Correção:** `id={item.id}` no `Group`; o teste do grupo passou a exigir o `id`. O reteste no
Chrome mostrou as alças, o giro por mouse (0° → 23°) e o redimensionamento (240×180 → 287×215).

**Evidência depois:** `34-alcas-visiveis.png` (alças no cartão selecionado) e
`04-area-livre-arrastar-girar.png` (cartão girado e aumentado).

**Por que importa:** metade da área livre (redimensionar e girar com o mouse) não existia; só
quem descobrisse os atalhos de teclado conseguia mexer no tamanho.

### QA-9-06 — O rodapé de crédito do PNG cortava a licença em recortes estreitos (Baixa) — corrigido e retestado

**Onde estava:** `export-run.ts` (`footerLayer`): o texto era desenhado em 16 px com
`ellipsis: true` e largura fixa; no recorte 9:16 padrão (uma faixa estreita), "Imagens: Ana
Fotógrafa (CC BY 4.0)" era cortado em "Imagens: Ana Fotógrafa…", sem a licença.

**Reproduzir:** exporte um quadro com imagem do Openverse como papel de parede 9:16 e abra o PNG.

**Esperado (2.15 e 6.8):** o rodapé discreto traz o autor **e** a licença ("Imagens: <autor>
(CC BY 4.0)").

**Obtido antes:** o PNG de 2160×3840 trazia só "Imagens: Ana Fotógrafa…" (a licença sumia no
recorte).

**Evidência antes:** `defeitos/05-rodape-cortado.png`.

**Correção:** `footerFontSize` reduz a fonte (de 16 até 9) até o texto inteiro caber na largura do
recorte, medindo com o `canvas` 2D; teste novo em `export-run.test.ts` ("diminui a fonte do rodapé
até o crédito inteiro caber no recorte") falhava antes e passa.

**Evidência depois:** `27-papel-de-parede-9x16.png` (2160×3840, "Imagens: Ana Fotógrafa
(CC BY 4.0)").

**Por que importa:** a licença CC BY exige atribuição; o PNG é o arquivo que sai do app.

## Índice das capturas

- `01-primeiro-acesso.png` — Meu quadro vazio e "Criar o primeiro sonho".
- `02-sonho-criado.png` — o primeiro sonho já inteiro no quadro (520,260).
- `03-detalhe-sonho.png` — detalhe com imagem, frase, horizonte, área e tags.
- `04-area-livre-arrastar-girar.png` — cartão arrastado, girado 8° e aumentado, com a mini-barra.
- `05-desfazer-refazer.png` — depois do Ctrl+Z, a geometria inicial de volta.
- `06-panoramica.png` — frase nova no centro e a vista movida com espaço.
- `07-mosaico-1280.png` — mosaico em 1280 com a frase movida para o topo.
- `08-fundo-noite.png` — fundo "Céu da noite".
- `09-fundo-imagem-veu.png` — fundo com imagem do usuário e véu de contraste.
- `10-seletor-tres-abas.png` — seletor com Do computador / Fotos do app / Buscar online.
- `11-openverse-resultados.png` — resultados do fake, com autor e licença.
- `12-openverse-credito.png` — crédito "Foto: Ana Fotógrafa · CC BY 4.0" e "ver origem".
- `13-openverse-desligado.png` — aviso "Busca de imagens desligada nos Ajustes".
- `14-menu-cartao.png` — menu do cartão com as quatro ações.
- `15-biblioteca-lote.png` — biblioteca com 2 sonhos selecionados e "Pôr no quadro…".
- `16-meta-sugestao.png` — "meta 100%" e "Marcar como realizado?" no detalhe.
- `17-mural-realizados.png` — mural "Realizados", linha do tempo do ano.
- `18-levado-de-volta.png` — sonho de volta ao mosaico no mesmo lugar.
- `19-trazer-de-viagens.png` — viagem sonho e "Sintra, Portugal" no diálogo.
- `20-sugestao-lugar.png` — sugestão "Você concluiu 'Sintra'".
- `21-nota-conexoes.png` — `@` no grupo "Sonhos" e o painel de conexões.
- `22-inicio-cartao.png` — cartão "Do Quadro dos Sonhos" na Início.
- `23-ctrl-k.png` — Ctrl+K com o sonho pela frase.
- `24-roda-da-vida.png` — "Sonhos por área" com o link de Lar.
- `25-ajustes-lembrete.png` — bloco "Quadro dos Sonhos" com "Todo mês".
- `26-exportar-previa.png` — diálogo Exportar com a prévia e o crédito.
- `27-papel-de-parede-9x16.png` — PNG exportado 2160 × 3840 com o rodapé completo.
- `28-quadro-cupula.png` — quadro "Casa" da cúpula com imagem decorativa.
- `29-1280-escuro-mosaico.png` — mosaico em 1280 escuro.
- `30-1280-escuro-area-livre.png` — área livre em 1280 escuro.
- `31-360-claro-mosaico.png` — mosaico em 360 claro.
- `32-360-escuro-detalhe.png` — detalhe em 360 escuro.
- `33-360-area-livre-leitura.png` — área livre em 360 só leitura, com o aviso.
- `34-alcas-visiveis.png` — alças e alça de giro no cartão selecionado.
- `defeitos/01-arrastar-antes.png` — cartão antes do arrastar (240×180).
- `defeitos/02-arrastar-depois.png` — cartão depois do arrastar, com 40×40.
- `defeitos/03-palco-maior.png` — palco medindo 1280 dentro da coluna de 944.
- `defeitos/04-sem-alcas.png` — cartão selecionado sem alças e a vista deslocada.
- `defeitos/05-rodape-cortado.png` — rodapé do PNG cortando a licença.

## Papéis numa cúpula de dois usuários — o que deu para testar

O app é de um usuário só nesta fase (ADR 0014: até a 13.5) e a sessão não oferece troca de
usuário. No navegador foi possível criar a cúpula "Casa", o quadro "Casa" e o sonho de cúpula
com imagem decorativa, com o papel `owner` na leitura (`28-quadro-cupula.png`). Os papéis
`editor`/`viewer` e a matriz 404/403 não são alcançáveis pela interface; rodei
`apps/server/src/routes/dreams-security.test.ts` + `dreams-integration.test.ts`: **2 arquivos,
26 testes verdes**, incluindo `viewer` escrevendo, `editor` apagando o quadro, membro removido
voltando a 404 e o repasse do Openverse fechado ao cache.

## O que funcionou bem

- **Quadro e área livre:** o cartão com imagem, selo e progresso; alças, giro e
  redimensionamento com o mouse; teclado (`setas`, `[`/`]`, `+`/`-`, `Delete`, `Esc`) com
  `aria-live`; Ctrl+Z/Ctrl+Shift+Z; panorâmica com espaço; recarga preservando a geometria;
  frase solta no centro; mosaico equivalente.
- **Mosaico:** 2 colunas em 360 e 4 em 1280; cartões focáveis com o rótulo completo; mover por
  teclado com "Movido" e o cartão novo no fim.
- **Imagens:** as três abas, a cópia sempre explícita, o fake do Openverse com crédito e link
  externo seguro, o aviso com "Recursos online" desligado e a API 409.
- **Do sonho ao realizado:** transformar em meta, progresso em texto ("meta 0%" → "meta 100%"),
  sugestão no cartão e no detalhe, realizado com foto e "como foi", mural por ano e "Levar de
  volta" no mesmo lugar.
- **Integração:** "Trazer de Viagens", `@` no grupo "Sonhos", painel de conexões, cartão da
  Início, Ctrl+K, roda da vida e Ajustes.
- **Exportação:** prévia com crédito, PNG 9:16 no tamanho certo e rodapé completo.
- **Temas e tamanhos:** claro/escuro coerentes em 1280/360; 0 px de rolagem lateral nas telas
  medidas; celular no mosaico e área livre só leitura com o aviso.

## Observações (não são achados abertos)

- **Sino:** a sugestão de realizado apareceu na hora no cartão e no detalhe; o aviso do sino é
  agendado para as 09:00 locais do dia seguinte ao cumprimento (2.13) e não foi entregue dentro da
  rodada. O bloco do sino e o texto são cobertos pelos testes de domínio (B5); no navegador fica a
  limitação de relógio, como nas fases anteriores.
- **Área livre em 360 px:** abre na transformação identidade, mostrando um trecho vazio do quadro
  quando os cartões foram criados na vista de 1280 (`33-360-area-livre-leitura.png`); o botão
  "Ajustar à tela" (e a pinça) resolve, mas o enquadramento inicial poderia ser automático. Não é
  violação do contrato (a visão é só leitura), ficou como sugestão.
- **Data do lugar visitado:** o rótulo do progresso mostra "visitado em 2026-11-26" em ISO; o
  restante do app usa "26 nov 2026". É cosmético e o contrato só pede "visitado em …".
- **Avisos empilhados:** dois toasts ("Imagem escolhida" e "Imagem de sonho alterada") aparecem
  juntos ao trocar a imagem; é o comportamento de cada escrita, não um defeito.
- **Menu do cartão:** a captura `14-menu-cartao.png` foi feita depois da animação (`pop-in`); a
  superfície computada é opaca (`bg-surface`, opacidade 1) e o menu fica legível.

## O que não foi possível testar

- **Leitor de tela real (NVDA/VoiceOver):** a conferência foi por árvore ARIA, papéis, nomes,
  ordem de foco e `aria-live`, uma árvore por captura de 1280.
- **Firefox, Edge e Safari:** só o Chrome instalado.
- **Editor/leitor numa cúpula de dois usuários no navegador:** ver a seção de papéis; a matriz é
  coberta pelos testes de rota (26 verdes).
- **Sino entregue e clicado:** ver observações; o horizonte roda de hora em hora e a ocorrência é
  do dia seguinte às 09:00.
- **Arrastar o recorte da exportação com o mouse:** a prévia e o recorte padrão foram conferidos;
  o arrastar/redimensionar do recorte é coberto pelos testes de `export-render`.
- **Openverse real:** proibido por teste; a rodada usou o fake e nenhuma requisição externa saiu.
- **Ctrl+Z para desfazer a criação de um item solto:** o roteiro exercita mover, girar,
  redimensionar e apagar; a criação entra no desfazer do app pelo aviso, mas a pilha local do
  Ctrl+Z não inclui "criar item" (2.3). Ficou registrado como lacuna de escopo desta rodada.

## Situação das verificações do repositório

- `npx vitest run apps/web/src/pages/dreams`: **35 arquivos, 265 testes verdes** (inclui os testes
  novos e os ajustados desta rodada).
- `npx vitest run apps/server/src/routes/dreams-security.test.ts apps/server/src/routes/dreams-integration.test.ts`:
  **2 arquivos, 26 testes verdes** (matriz 404/403, Openverse fechado, imagens).
- `npx tsc -p tsconfig.web.json --noEmit` e `npx tsc -p tsconfig.json --noEmit`: limpos.
- `npx prettier --write` e `npx eslint` nos arquivos tocados: limpos.
- `npm run e2e -- tests/sonhos.spec.ts tests/99-regressao-visual-sonhos.spec.ts`: **37 passed,
  37 skipped** (projeto mobile). Uma baseline (`fundo-veu-360-dark`) estava velha — sem a barra
  de zoom que o build atual mostra — e foi regravada depois de abrir a esperada, a recebida e o
  diff; o restante já passava. **Atenção para o fechamento:** esta rodada não regravou
  `apps/web/dist` (build servido foi o temporário). As correções mudam a largura do palco
  (QA-9-03) e o desenho do fundo em 360; depois do `npm run build`, as baselines de `area-livre` e
  `fundo-veu` (1280 e 360, claro e escuro) devem ser reconferidas/regravadas.
- A suíte inteira (`npm test`) não foi rodada; as áreas tocadas foram cobertas pelos comandos
  acima.

## Arquivos criados ou alterados

- `docs/qa/fase-9.md` (este arquivo) e `docs/qa/fase-9/**` (34 PNGs + 5 de defeito).
- `apps/web/src/pages/dreams/canvas/canvas-item.tsx` e `canvas-item.test.tsx` — QA-9-01 e QA-9-05.
- `apps/web/src/pages/dreams/canvas/canvas-geometry.ts` e `canvas-geometry.test.ts` — QA-9-02.
- `apps/web/src/pages/dreams/canvas/board-canvas.tsx` e `canvas-board.test.tsx` — QA-9-02, QA-9-03,
  QA-9-04.
- `apps/web/src/pages/dreams/canvas/canvas-controller.ts` — QA-9-04 (`nextGeometry`).
- `apps/web/src/pages/dreams/dream-form.tsx` e `dream-boards-page.tsx` — QA-9-04 (`at` e geometria
  dos itens novos).
- `apps/web/src/pages/dreams/canvas/export-run.ts`, `export-render.ts` e `export-run.test.ts` —
  QA-9-06.
- `apps/web/src/pages/dreams/canvas/canvas-lazy.test.tsx` e `canvas-lazy-fallback.test.tsx` —
  mocks do controlador (`nextGeometry`).
- `e2e/tests/99-regressao-visual-sonhos.spec.ts-snapshots/fundo-veu-360-dark-desktop-win32.png` —
  baseline regravada (barra de zoom do build atual).
- Fora do repositório: `%TEMP%\opencode\qa9\` (harness com o fake, driver, build temporário,
  sondas). As pastas `cupula-verify-*` foram apagadas no encerramento; a evidência completa ficou
  em `.claude/skills/verify-cupula/evidence/` (gitignored).

## Status depois das correções

| Achado  | Severidade | Estado    | Correção / evidência                                                                                                                      |
| ------- | ---------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| QA-9-01 | Alta       | Corrigido | `width`/`height` no `Group`; teste novo em `canvas-item`; reteste arrasta e mantém 265×198 (`04-…`).                                      |
| QA-9-02 | Média      | Corrigido | `stagePanAfterDrag` só move a vista quando o alvo é o palco; teste novo em `canvas-geometry`; reteste com panorâmica por espaço (`06-…`). |
| QA-9-03 | Média      | Corrigido | `min-w-0` na seção e no contêiner; teste novo em `canvas-board`; reteste mede canvas 942 em coluna de 944 (`04-…`, 0 px em 360).          |
| QA-9-04 | Média      | Corrigido | `nextGeometry` + `at` na criação; testes novos do primeiro sonho e da frase; reteste com o item no centro (351,189; z no topo).           |
| QA-9-05 | Alta       | Corrigido | `id` no `Group` do cartão; teste do grupo exige o `id`; reteste com alças, giro 23° e resize 287×215 (`34-…`).                            |
| QA-9-06 | Baixa      | Corrigido | `footerFontSize` mede e reduz a fonte do rodapé; teste novo em `export-run`; reteste com "Imagens: Ana Fotógrafa (CC BY 4.0)" (`27-…`).   |

**Veredito:** os seis achados estão corrigidos e cobertos por teste (seis testes novos ou
ajustados, cada um comprovado em vermelho por mutação), com reteste no Chrome; o e2e dos Sonhos e
as 37 baselines passam no build do repositório e a jornada funcional rodou no build temporário com
os fakes. Nenhum achado crítico, alto, médio ou baixo ficou aberto. Ficam as limitações de
sempre (leitor de tela real, outros navegadores, papéis editor/leitor no navegador até a 13.5,
sino no horário e o enquadramento inicial da área livre em 360).
