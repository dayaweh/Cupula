# QA — Fase 10 (Início, busca, diário e revisão)

Data: 30/11/2026. Escopo: QA dirigido no app real (`apps/server` + build do `apps/web`) no Chrome
instalado, com Playwright, na pista **Q** da seção 9.6 do contrato: Início com cofre novo,
"Editar Início" por teclado e mouse, diário, revisão semanal, "Meu ano" e exportação, painel por
área, busca e recentes, sino, Ajustes das seções novas, clima pelo **fake**, frases próprias,
1280/360 px, claro/escuro, console/CSP e zero rede externa.

Base: HEAD `063cb69` (fase 10 com FX1–FX5 e M). Regra respeitada: **sem Google, sem rede externa,
sem `data/`, sem a porta 4317** — dados em `%TEMP%\cupula-verify-qa10-*`, portas 4460–4465 e o
fake do Open-Meteo.

## Como rodar

1. **Instância isolada com o fake do clima.** A skill sobe `apps/server/src/main.ts` sem clientes
   falsos. Para esta rodada foi usado um harness em `node_modules/.cache/qa10/` (fora do
   versionamento) que monta `createCupula` + `createApp` como o `e2e/server.ts` faz com
   `CUPULA_E2E=1`: `createFakeWeatherClient`, `createFakeImageSearchClient`, fake de mapas, lugares
   e câmbio, `CUPULA_DATA_DIR` em `%TEMP%\cupula-verify-*`, porta livre em 4460–4479, Google
   neutralizado e o build servido de `%TEMP%\opencode\qa10\dist` (um `vite build` para fora do
   repositório, nunca `apps/web/dist` e nunca `npm run build`).
   ```
   node node_modules/.cache/qa10/launch.mjs
   node node_modules/.cache/qa10/drive.mjs --flow <fluxo>
   node node_modules/.cache/qa10/cleanup.mjs --run <run>
   ```
2. **Fluxos.** Um fluxo por arquivo: `inicio-vazio` (1), `seed` (dados pela API), `inicio` (2),
   `diario` (3), `revisao` (4), `ano` (5), `area` (6), `busca` (7), `sino` (8), `ajustes` (8–9),
   `tema` (10), `probe-revisao-console` (reteste do QA-10-04). Cada `summary.json` registra
   capturas, chamadas de API de confirmação e console; o driver reprova com erro de console, CSP,
   `pageerror` ou requisição a host diferente de `cupula.localhost:<porta>`.
3. **Rodadas finais.** `qa10-203953` (porta 4463, jornada funcional), `qa10-204336` (4464, cofre
   novo), `qa10-204818` (4465, reteste do console da revisão pendente) e `qa10-205318` (4460,
   reteste do fluxo completo de concluir, reabrir e desfazer depois do QA-10-04). Rodadas
   intermediárias: 4460, 4461, 4462 e 4465 (antes das correções).
4. **Evidência.** As 20 capturas citadas estão em `docs/qa/fase-10/` (4,54 MB no total): as de
   1280 foram reduzidas a 640 px de largura; as de 360 ficaram em 360; os PNGs exportados foram
   reduzidos (420 e 540) para caber no teto. As árvores ARIA, os `summary.json` e o `server.log`
   ficaram em `.claude/skills/verify-cupula/evidence/<run>/` (gitignored, preservados).
5. **Encerramento.** Os PIDs foram encerrados e as pastas `cupula-verify-*` apagadas; nenhuma
   porta da skill ficou aberta.

## O que foi coberto

|   # | Roteiro                             | Como terminou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --: | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | Início com cofre novo               | ok: grade de **3 colunas** em 1280 e 1 em 360, 0 px de rolagem lateral; Diário de hoje com os 5 humores, frase do dia com autor; cartões vazios (foco, finanças, metas, projetos, pessoas, viagem, sonho, clima) somem e **não deixam célula** (`01-inicio-vazio-1280.png`).                                                                                                                                                                                                                                                                                                                                                                                                                      |
|   2 | "Editar Início" por teclado e mouse | ok depois do QA-10-02: o editor abriu por teclado (foco + Enter), escondeu Lembretes (anúncio "14 cartões visíveis"), moveu Tarefas para a 3ª posição sem perder o foco, gravou a ordem na API e sobreviveu à recarga; Cancelar descartou; Restaurar padrão voltou os 15; arrastar com o mouse moveu "Metas em andamento" para a 1ª posição com anúncio `aria-live` (`02-inicio-1280.png`, `03-editar-mouse.png`); o atalho de Ajustes `/?editar=inicio` abriu o editor e limpou o parâmetro; 360 em 1 coluna (`04-inicio-360.png`).                                                                                                                                                              |
|   3 | Diário                              | ok: `/diario` com calendário de novembro, 18/11 marcado "tem diário, humor bom, com estrela", navegação de mês (outubro/novembro/Hoje) e seta direita levando o foco de 18 para 19; `/diario/30` abriu a nota `Diário: 30 de novembro de 2026`; humor por teclado (3 → 5), estrela e destaque, contador `32 de 280`; painel "O dia" com agenda, tarefas feitas, hábitos e gastos; "Inserir resumo" + Ctrl+Z + recarga sem o resumo e com a linha digitada; futuro `2026-12-05` recusado na tela e na API (`400 journal_future_day`); ligar a nota a projeto de cúpula recusado (`400 special_page_personal`); em 360 o painel abre recolhido e não há rolagem lateral (`05`–`07-diario-360.png`). |
|   4 | Revisão semanal                     | ok depois do QA-10-01: o aviso apontou a semana 48 (23–29/11, a pendente de segunda), os 5 passos navegaram por teclado, passo 1 com números/humor, 2 dinheiro, 3 metas/sonhos/viagens, 4 perguntas (contador `28 de 10.000`), 5 com foco que sobrou, "Soltar"/"Manter todos", busca "Comprar" e `3 de 50`; concluir gravou `done`, criou `Revisão: semana 48 (23 a 29 de nov. de 2026)` em Revisões e aplicou o foco na semana seguinte; reabrir trouxe as respostas e concluir de novo manteve a mesma nota; desfazer as duas conclusões apagou a linha, devolveu a pendência e o foco, e o aviso da Início voltou; pular/desfazer pelo aviso funcionou; 360 sem rolagem (`08`–`10`).           |
|   5 | Meu ano                             | ok: 2026 parcial "1 de janeiro a 30 de novembro de 2026", frase de abertura gravada e persistida, destaques de revisão e diário; 2025 com os dois destaques; 2027 recusado ("Este ano ainda não chegou", API 400); exportar história **1080×1920** (`meu-ano-2026-historia.png`) e quadrada **2160×2160** (`meu-ano-2026-quadrada.png`), nomes e dimensões conferidos; 360 sem rolagem (`11`–`13`).                                                                                                                                                                                                                                                                                               |
|   6 | Painel da área                      | ok: "Ver área de Lar" na Roda da Vida abriu `/areas/:id`; Projetos, Tarefas, Metas, Hábitos, Sonhos, Viagens, Pessoas, Notas ligadas e Roda da Vida (12 meses); "Avaliar este mês" apontou para `/metas/roda-da-vida?area=…`; painel da API com 1 sonho, 1 viagem, 1 meta, 1 hábito e 1 nota; área apagada respondeu 404; 360 sem rolagem (`16-area-1280.png`).                                                                                                                                                                                                                                                                                                                                   |
|   7 | Busca                               | ok: Ctrl+K mostrou "Diário de hoje", "Meu ano" e "Fazer revisão"; com "café", **"Buscar em tudo" foi a última opção** e abriu `/busca?q=café`; grupos Notas/Tarefas/Hábitos; filtro Tipo, Área (Lar manteve o hábito e sumiu com os tipos sem área), De/Até (data futura zerou), Escopo (cúpula sem resultado pessoal); resultado de diário com a marca `special`; recentes gravaram "Diário: 18", "revisão" e "Alongar", apagar uma deixou as outras e Limpar zerou no servidor (`14-busca-recentes.png`); em 360 os filtros abriram na gaveta e a rolagem lateral foi **0 px** depois do QA-10-03 (`15-busca-360.png`).                                                                         |
|   8 | Sino e Ajustes das seções novas     | ok: o horizonte gerou 33 lembretes — "Como foi o dia?" às 21h por dia e "Revisão da semana" nos domingos às 18h; o de hoje sumiu depois de abrir o diário (a lista começa em 1º/12); o popover do sino abriu com o estado vazio antes do tick; Ajustes de Início (atalho), Diário (lembrete 21:00), Revisão (domingo 18:00, pergunta cortada em **120**), Clima e Frases (embutidas ligadas/desligadas) (`17-ajustes-frases-clima.png`, `18-inicio-1280-escuro.png`).                                                                                                                                                                                                                             |
|   9 | Clima pelo fake e frases próprias   | ok: busca de cidade devolveu São Paulo e Lisboa do fake; Lisboa gravou nome/admin/país/coordenadas/fuso; o cartão mostrou **23°, Chuva, 18°/27°** e os 3 dias seguintes, sem "atualizado há"; nenhuma requisição externa. Frases: criar duas, subir a 2ª, excluir, desligar embutidas e o cartão passou a mostrar a frase própria com autor.                                                                                                                                                                                                                                                                                                                                                      |
|  10 | 1280 e 360, claro e escuro          | ok: Início, Diário, Revisão, Meu ano e Busca em 1280 escuro e 360 escuro/claro, com contraste e **0 px** de rolagem lateral em todas as medidas; o painel "O dia" em 360 abre recolhido; "Meu ano" em coluna única (`18`, `19` e as capturas de 360).                                                                                                                                                                                                                                                                                                                                                                                                                                             |
|  11 | Console, CSP e requisições          | ok: os fluxos finais terminaram com **zero CSP, zero `pageerror`, zero erro de console e zero requisição fora de `cupula.localhost`**. Os `400` de futuro/recusa de cúpula e o `404` de área apagada são sondas deliberadas de API, registradas como permitidas no fluxo; o `404` da revisão pendente foi eliminado no QA-10-04.                                                                                                                                                                                                                                                                                                                                                                  |
|  12 | Reteste do que foi corrigido        | ok: QA-10-01 no navegador (duas conclusões desfeitas, 404 e foco de volta), QA-10-02 (células vazias com altura 0), QA-10-03 (`/busca` e Ajustes em 360 com 0 px) e QA-10-04 (`26-revisao-pendente-sem-404.png`, sem erro de console).                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

## Achados

Legenda: Alta, Média, Baixa, Cosmética.

### QA-10-01 — Desfazer a conclusão original da revisão falhava depois de reabrir e concluir de novo (Média) — corrigido e retestado

**Onde estava:** `packages/domain/src/registry.ts` (`sameJson` chamava `sameSnapshot` com um
conjunto de campos ignorados **vazio**, então `updatedAt` aninhado era comparado). O retrato da
revisão tem `review`, `note.page`, `note.content` e `focus.rows`; ao desfazer a reabertura, o
restauro regrava essas linhas com `updatedAt` novo e o desfazer da conclusão original passava a
responder `409` ("Este item foi alterado depois").

**Reproduzir:**

1. Numa semana pendente, conclua a revisão; reabra e conclua de novo.
2. Desfaça a segunda conclusão pela API de atividade (a revisão volta a `done`).
3. Desfaça a primeira conclusão.

**Esperado (2.6):** o segundo desfazer apaga a linha, manda a nota para a lixeira, reverte o foco e
devolve a pendência.

**Obtido antes:** o primeiro desfazer voltava `200`; o segundo voltava **409** e a revisão continuava
`done`; o aviso "Revisão da semana pendente" não voltava. No fluxo final, os dois desfazer
devolveram `200`, a revisão passou a `404`, o foco da semana seguinte voltou a "Fechar o mês" e o
aviso reapareceu.

**Correção:** `sameJson` passou a propagar o mesmo conjunto de campos ignorados (o `updatedAt`, em
qualquer profundidade). Teste novo em `weekly-reviews.test.ts`, com o relógio avançando entre as
duas conclusões: _"desfaz a conclusão original depois de desfazer a reabertura"_. O vermelho foi
provado antes do código e de novo por mutação (voltar `new Set()` no `sameJson`).

**Evidência:** `09-revisao-concluida.png` e o `summary.json` do fluxo `revisao` (`qa10-203953`).

### QA-10-02 — Cartões que se escondem deixavam buracos na grade da Início (Média) — corrigido e retestado

**Onde estava:** `apps/web/src/pages/pages.tsx`. A célula (`div` de cada cartão) era sempre
renderizada; quando o cartão devolvia `null` por falta de dado (foco, finanças, metas, projetos,
pessoas, viagem, sonho, clima), a célula continuava ocupando a grade com altura 215/0 px. Em 1280 a
Início ficava com colunas desalinhadas e áreas vazias.

**Reproduzir:** abra `/` com um cofre sem foco, finanças, metas, projetos, pessoas, viagem, sonho e
clima e olhe a grade de três colunas.

**Esperado (2.1):** "cartão vazio continua escondido"; "Mostrar" é permissão, não garantia de
aparecer — o cartão escondido não deve reservar célula.

**Obtido antes:** havia 6–8 células vazias de 215 px (ou 0 px) entre cartões visíveis; "Hábitos"
caía na coluna 2 e "Metas"/"Frase" pulavam linhas.

**Correção:** a célula recebeu `empty:hidden` (o cartão que devolve `null` deixa a célula vazia e o
CSS a colapsa). Teste novo em `home-page.test.tsx`: _"célula de cartão que se esconde não deixa
buraco na grade"_. Provado em vermelho removendo a classe. No reteste, as 8 células vazias mediram
**altura 0** e a grade fechou em linhas cheias (`01-inicio-vazio-1280.png`, `02-inicio-1280.png`).

### QA-10-03 — Rolagem lateral de 5–7 px em 360 na busca e em Ajustes › Frases (Baixa) — corrigido e retestado

**Onde estava:** `apps/web/src/pages/search/search-page.tsx` e
`apps/web/src/pages/settings/quotes-section.tsx`. O título do resultado e o texto da frase eram
itens flexíveis com `min-w-0 flex-1 truncate`, mas sem largura base zero; o `min-content` do texto
inteiro esticava a trilha da grade, o cartão/seção passava alguns pixels da viewport e o documento
ganhava rolagem horizontal.

**Reproduzir:** em 360 px abra `/busca?q=revisão` e `/configuracoes/frases` e meça
`scrollWidth - innerWidth`.

**Esperado (7.3 e critério de pronto):** 0 px de rolagem lateral em 360.

**Obtido antes:** `/busca` com **5 px** e Ajustes › Frases com **7 px** (a seção chegava a 367 px
numa viewport de 360).

**Correção:** `w-0` nos dois textos flexíveis (título do resultado e texto da frase), mantendo
`min-w-0 flex-1 truncate`. Testes novos: _"prende o título do resultado na largura da coluna"_
(`search-page.test.tsx`) e _"prende o texto da frase na largura do cartão"_
(`quotes-section.test.tsx`), ambos provados em vermelho por mutação. No Chrome, as duas telas em 360
passaram a medir **0 px** (`15-busca-360.png`, `17-ajustes-frases-clima.png`).

### QA-10-04 — Abrir uma revisão pendente registrava um 404 no console (Baixa) — corrigido e retestado

**Onde estava:** `apps/web/src/pages/review/review-page.tsx`. A página pedia `GET
/reviews/:weekStart` mesmo quando a semana ainda não tinha linha; a API responde 404 (previsto em
5.2), mas o navegador registra "Failed to load resource: 404" no console em toda revisão pendente,
que é o caminho principal do aviso da Início.

**Reproduzir:** abra a revisão pendente pela faixa da Início com o console aberto.

**Esperado (critério de pronto):** console sem erro; a revisão pendente mostra o estado "Pendente"
sem pedir um registro que não existe.

**Obtido antes:** um `GET /reviews/2026-11-23` 404 por abertura, com o erro de rede no console.

**Correção:** a página primeiro lê `GET /reviews?year=` e só pede o detalhe quando a semana existe;
semana pendente usa o estado vazio. Teste novo em `review-page.test.tsx`: _"semana pendente não pede
a revisão que ainda não existe"_, provado em vermelho ao voltar a chamada direta. No reteste,
pendente e concluída abriram com **zero erro de console** (`20-revisao-pendente-sem-404.png`).

## Observações (não são achados abertos)

- **Totais do "Meu ano" seguem as áreas:** o cabeçalho e o PNG somam `areas[].tasksDone`; uma
  tarefa concluída sem área (pessoal, sem projeto) não entra em nenhuma linha e o total fica 0. O
  contrato 2.8 só define números **por área**, então não tratei como defeito; fica registrado para o
  fechamento decidir se o total deve incluir as tarefas sem área.
- **Mural de lembretes do horizonte:** com o lembrete do diário ligado, o cartão "Lembretes" mostra
  uma ocorrência por dia (21h) e uma por domingo (18h) — 33 lembretes na janela, com "20+" e "Ver
  mais". É o comportamento da 2.12 ("mesma janela das outras fontes"), mas o cartão fica muito alto
  e os títulos aparecem truncados ("Como fo…"); sugestão de desenho para uma fase futura.
- **Busca repete o título no trecho:** quando o item não tem trecho próprio, o `snippet` devolvido é
  o próprio título e a linha mostra o texto duas vezes (à esquerda e à direita). É cosmético e vem
  do contrato de resultado; não mexi.
- **"sonhando" no painel da área:** o status do sonho aparece como "sonhando" (gerúndio) no cartão
  de Sonhos; o restante do app usa rótulos como "a caminho". Cosmético.
- **Sino entregue pelo horizonte:** o popover do sino abriu vazio antes de o job horário rodar; depois
  do tick, a API tinha 33 lembretes e o de hoje já havia sido limpo ao abrir o diário. O job em si é
  coberto pelos testes de domínio; no navegador a prova foi o estado depois do tick, não o horário
  exato de entrega.
- **Revisão de semana corrente:** `/revisao/:semana` da semana corrente abre normalmente (sem
  pendência) e é onde o "Fazer agora" da faixa aponta quando o dia é domingo; na segunda, a faixa
  aponta a semana anterior, como o contrato manda.

## O que não foi possível testar

- **Leitor de tela real (NVDA/VoiceOver):** a conferência foi por árvore ARIA, papéis, nomes, foco e
  `aria-live`, uma árvore por captura.
- **Firefox, Edge e Safari:** só o Chrome instalado.
- **Cúpula com dois usuários no navegador:** a sessão é única até a 13.5; a recusa de ligar diário a
  projeto de cúpula foi provada pela rota (`400 special_page_personal`) e a busca por escopo de
  cúpula escondeu o pessoal; a matriz 404/403 de área e página é coberta pelos testes de rota.
- **Sino no horário exato:** ver observações; a prova foi o horizonte depois do tick e a limpeza ao
  abrir o diário.
- **Regressões visuais (90 a 100):** não rodei o spec porque ele serve `apps/web/dist`, que está
  anterior às correções desta rodada, e `npm run build` é proibido pela tarefa. **Atenção para o
  fechamento:** depois do build, as baselines `inicio-1280/360` (claro e escuro) mudam por causa do
  QA-10-02 (a grade deixa de ter buracos) e `busca-360` pode mudar por causa do QA-10-03; as demais
  telas não tiveram mudança visual intencional. Abra os PNGs e regrave só as que mudarem.

## Situação das verificações do repositório

- `npx vitest run packages/domain/src/services/weekly-reviews.test.ts apps/web/src/pages/home/home-page.test.tsx apps/web/src/pages/search/search-page.test.tsx apps/web/src/pages/settings/quotes-section.test.tsx apps/web/src/pages/review/review-page.test.tsx`: **5 arquivos, 80 testes verdes**.
- `npx tsc -p tsconfig.json --noEmit` e `npx tsc -p tsconfig.web.json --noEmit`: limpos.
- `npx prettier --write` e `npx eslint` nos arquivos tocados: limpos.
- A suíte inteira (`npm test`) e o `npm run e2e` não foram rodados, como manda a tarefa.

## Arquivos criados ou alterados

- `docs/qa/fase-10.md` (este arquivo) e `docs/qa/fase-10/**` (20 PNGs, 4,54 MB).
- `packages/domain/src/registry.ts` e `packages/domain/src/services/weekly-reviews.test.ts` — QA-10-01.
- `apps/web/src/pages/pages.tsx` e `apps/web/src/pages/home/home-page.test.tsx` — QA-10-02.
- `apps/web/src/pages/search/search-page.tsx` e `search-page.test.tsx`,
  `apps/web/src/pages/settings/quotes-section.tsx` e `quotes-section.test.tsx` — QA-10-03.
- `apps/web/src/pages/review/review-page.tsx` e `review-page.test.tsx` — QA-10-04.
- Fora do versionamento: `node_modules/.cache/qa10/` (harness, fluxos e estado) e
  `.claude/skills/verify-cupula/evidence/qa10-*` (prova completa). As pastas
  `%TEMP%\cupula-verify-qa10-*` foram apagadas no encerramento.

## Índice das capturas

- `01-inicio-vazio-1280.png` — cofre novo: 3 colunas, Diário de hoje, frase do dia; cartões vazios sem célula.
- `02-inicio-1280.png` — Início com dados, grade fechada sem buracos.
- `03-editar-mouse.png` — "Editar Início" com "Metas em andamento movida para a posição 1 de 15".
- `04-inicio-360.png` — Início em 360, uma coluna.
- `05-diario-mes.png` — calendário de novembro com 18/11 marcado.
- `06-diario-dia.png` — nota do dia, humor, estrela/destaque e painel "O dia".
- `07-diario-360.png` — diário em 360 com o painel recolhido.
- `08-revisao-perguntas.png` — passo 4 com o contador de caracteres.
- `09-revisao-concluida.png` — semana antiga concluída e reaberta.
- `10-revisao-360.png` — revisão em 360.
- `11-meu-ano-2026.png` — Meu ano parcial de 2026, destaques e números.
- `12-meu-ano-historia.png` — PNG exportado 1080×1920 (reduzido para o relatório).
- `13-meu-ano-quadrada.png` — PNG exportado 2160×2160 (reduzido para o relatório).
- `14-busca-recentes.png` — busca com grupos e recentes, antes de apagar uma.
- `15-busca-360.png` — busca em 360 com a gaveta de filtros, 0 px de rolagem.
- `16-area-1280.png` — painel da área Lar.
- `17-ajustes-frases-clima.png` — frases próprias reordenadas e o cartão de clima de Lisboa.
- `18-inicio-1280-escuro.png` — Início escuro com clima, frase e os lembretes do horizonte.
- `19-diario-360-escuro.png` — diário em 360 escuro.
- `20-revisao-pendente-sem-404.png` — revisão pendente aberta sem erro de console.
