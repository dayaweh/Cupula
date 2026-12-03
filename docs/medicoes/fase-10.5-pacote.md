# Pacote do front: carregamento sob demanda e orçamento de tamanho (fase 10.5, pista D)

Data: 02/12/2026. Contrato: `docs/contratos/fase-10.5.md`, pista D.
Commit medido: `852063c` (main, antes desta pista). Máquina: Windows 11, Node v26.13.0, Vite 8.3.8
(Rolldown).

## 1. Como medir

- `npm run build -w @cupula/web` (ou `npm run build` na raiz) compila `apps/web`, grava o manifesto
  em `apps/web/dist/.vite/manifest.json` e roda `scripts/check-bundle-size.mjs` no fim.
- O script lê o manifesto, fecha a carga inicial (entrada `index.html` e tudo que ela importa
  estaticamente, com o CSS) e, para cada área, fecha as âncoras do orçamento (imports estáticos e
  dinâmicos) e **subtrai a carga inicial**: o que sobra é o que a área acrescenta ao abrir.
- Tamanho: kB de 1000 bytes, gzip do `zlib` no nível 9, medido sobre os arquivos do `dist`. O
  relatório do Vite mostra gzip ~1% maior em alguns blocos, por detalhe de implementação; os
  limites usam o número do próprio script, que é o número comparado em toda rodada.
- Também entram no cálculo os arquivos `.js`, `.mjs` e `.css` declarados em `assets` do manifesto
  (o worker do MapLibre é `.mjs`). Fontes, imagens e ícones fora do JS/CSS não entram.

Comando usado para o retrato por bloco (relatório do Vite, número de cima):

```sh
npx vite build --outDir <pasta temporária> --emptyOutDir --manifest
```

## 2. Antes

Blocos grandes do último build, como o relatório do Vite mostra (minificado / gzip, kB):

| Bloco          | Minificado |  Gzip | O que é                                                                |
| -------------- | ---------: | ----: | ---------------------------------------------------------------------- |
| globe-maplibre |    1248,14 | 361,7 | MapLibre + CSS do mapa, mais o worker `.mjs` (550,8 kB) à parte        |
| client         |     752,10 | 221,4 | fornecedores e base: zod, `@cupula/contracts`, i18n pt-BR, radix, cmdk |
| src            |     741,38 | 229,4 | editor TipTap/ProseMirror (`packages/editor`) e o CSS do editor        |
| index          |     404,06 | 116,6 | entrada: React DOM, roteador, `AppShell`, Início e o casco do app      |
| calendar-shell |     321,35 |  95,1 | FullCalendar, só na rota do calendário                                 |

Carga inicial medida (30 arquivos, fecho estático de `index.html`):

| Parte      | Minificado |      Gzip |
| ---------- | ---------: | --------: |
| JavaScript |     1342,8 |     394,7 |
| CSS        |      106,9 |      19,6 |
| **Total**  | **1449,7** | **414,3** |

Os maiores da carga inicial: `client` 752,1/219,7, `index` 404,1/115,3, `index.css` 106,9/19,6,
`hooks` (roteador) 74,2/24,2, `lib` (react-router DOM) 24,8/9,0, `goals-hooks` 22,1/5,6,
`travel-hooks` 15,4/3,4, `notes-hooks` 12,7/3,7, `finance-hooks` 11,2/2,8, `people` 5,5/1,9.

O `client` é o bloco compartilhado que a entrada importa: catálogo de mensagens pt-BR (282 kB de
fonte), zod, `@cupula/contracts`, `tailwind-merge`, radix e cmdk. O `src` é o editor, importado por
`_notes`, `pages/journal/index.ts` e `trip-page`, todos lazy. Nenhum dos dois é específico de uma
área que possa sair da primeira tela: o `client` é usado pelo casco e o `src` já estava fora.

## 3. O que já carregava sob demanda

As três áreas pesadas **já estavam fora da carga inicial** antes desta pista. Nada saiu da carga
inicial porque nada delas estava nela. A prova:

- `apps/web/index.html` pré-carrega 28 módulos além da entrada e liga o CSS; nenhum deles é o
  editor, o mapa ou o canvas.
- Nenhum dos 29 arquivos JS da carga inicial contém as marcas `ProseMirror-widget`, `tiptap error`,
  `maplibre`, `konva` ou `fullcalendar` (busca feita no `dist` real).
- Editor: `packages/editor` é importado por `pages/notes/*`, `pages/journal/*` e
  `pages/travel/trip-page.tsx`, que o roteador carrega com `lazy`/`defer`
  (`apps/web/src/router.tsx`). O bloco `src` (741,4 kB / 226,7 gzip) só é baixado ao abrir
  Anotações, o Diário ou uma viagem.
- Mapa: `pages/travel/globe/globe-adapter.ts` faz `await import('./globe-maplibre.ts')` e
  `globe-lazy.tsx` faz `lazy(() => import('./globe-view.tsx'))`; as rotas `viagens/quero-conhecer`
  e `viagens/por-onde-andei` são lazy. O bloco `globe-maplibre` é `isDynamicEntry` e não aparece na
  carga inicial.
- Quadro dos sonhos: `pages/dreams/canvas/canvas-lazy.tsx` faz
  `lazy(() => import('./board-canvas.tsx'))`, e as rotas de Sonhos são lazy. O `board-canvas` e o
  `konva` (`lib`, 192,6 kB) só entram ao abrir um quadro.
- Editor do diário na Início: a Início mostra só o humor do dia e um link para `/diario/:day`; o
  editor do dia fica em `journal-day-page.tsx` (rota lazy), que reusa `NotesPageView`. Nada do
  editor entra na primeira tela, então foco, atalhos e Ctrl+K não mudaram.
- Estado de carregamento: onde a área já era lazy, o padrão existente continua igual — `defer` no
  roteador usa `LoadingRows`, `globe-lazy.tsx` mostra o texto de carregamento do mapa e
  `canvas-lazy.tsx` mostra o do quadro.

## 4. Depois

O build desta pista mantém os mesmos blocos (os hashes são os mesmos do build anterior), então as
medidas são idênticas às de antes. A diferença é que agora existe orçamento e o build falha se
qualquer uma dessas áreas voltar para a primeira tela ou crescer além do limite.

| Grupo   | Antes (min/gzip) | Depois (min/gzip) | Diferença |
| ------- | ---------------: | ----------------: | --------- |
| inicial |   1449,7 / 414,3 |    1449,7 / 414,3 | 0         |
| editor  |    883,0 / 260,5 |     883,0 / 260,5 | 0         |
| mapa    |   1930,1 / 546,8 |    1930,1 / 546,8 | 0         |
| quadro  |    474,8 / 138,3 |     474,8 / 138,3 | 0         |

Composição dos grupos (gzip):

- **editor** (260,5): `src` TipTap/ProseMirror 226,7, `notes` 25,8, CSS do editor 4,9, ajudantes 3,1.
- **mapa** (546,8): MapLibre 357,0, worker do mapa 158,0, CSS do mapa 10,1, telas de Viagens 9,1,
  globo e lista de lugares 8,5, ajudantes 4,1.
- **quadro** (138,3): Konva 58,0, `board-canvas` 47,6, rotas dos Sonhos 28,5, exportação 2,1,
  ajudantes 2,1.

## 5. Limites

`apps/web/bundle-budget.json`. Cada limite é 5% acima do medido no build desta pista.

| Grupo   | O que entra                                                              | Medido (gzip) | Limite |
| ------- | ------------------------------------------------------------------------ | ------------: | -----: |
| inicial | entrada `index.html` e imports estáticos, com CSS                        |         414,3 |  435,1 |
| editor  | âncoras `notes` e `src`: área de Anotações e o editor TipTap/ProseMirror |         260,5 |  273,6 |
| mapa    | âncoras `wishlist-page`, `visited-page` e `globe-maplibre`, com o worker |         546,8 |  574,2 |
| quadro  | âncoras `dreams-routes` e `board-canvas`, com o Konva                    |         138,3 |  145,3 |

Regras que o script aplica:

- Estourou: falha dizendo o grupo, quanto mede, quanto podia e que aumentar o limite pede um PR com
  o motivo.
- Grupo não achado no manifesto (porque o bloco mudou de nome ou porque a área deixou de ser um
  bloco separado): falha dizendo o grupo e a âncora procurada.
- Grupo que não acrescenta nada à carga inicial (todo o fecho dele já entra na primeira página):
  falha, porque área pesada precisa carregar sob demanda.
- Arquivo citado no manifesto que não existe no `dist`: falha com o caminho.

Para atualizar: meça com um build limpo, ajuste `limiteGzipKb` no mesmo PR que explica o motivo
(dependência nova, funcionalidade nova), e nunca suba o limite só para o build passar. Se um bloco
for renomeado, atualize `ancoras`. Se a área ficar mais leve, baixe o limite no mesmo PR para o
orçamento não folgar. Saída normal do build:

```
inicial: 414,3 kB de 435,1 kB (gzip).
editor: 260,5 kB de 273,6 kB (gzip).
mapa: 546,8 kB de 574,2 kB (gzip).
quadro: 138,3 kB de 145,3 kB (gzip).
Orçamento do pacote conferido.
```

## 6. Manifesto, service worker, CSP e servidor

- `apps/web/vite.config.ts` liga `build.manifest`, e o manifesto sai em `dist/.vite/manifest.json`
  (41 kB). Ele não é importado pelo app: é só leitura do script no fim do build.
- Service worker: não existe. O `apps/web/index.html` registra o motivo (dados sensíveis não vão
  para cache do navegador), então não há lista de arquivos para atualizar.
- CSP: não muda. O manifesto é JSON, não é script nem estilo, e a política
  (`script-src 'self'`, `style-src 'self'` com o hash do FullCalendar) continua a mesma.
- Servidor: `apps/server/src/static.ts` recusa qualquer segmento de caminho que comece com ponto,
  então `/.vite/manifest.json` responde 404. Conferido chamando o handler com o `dist` real:
  `/.vite/manifest.json` 404, `/assets/index-*.js` 200 e `/` 200. Nenhuma mudança em `apps/server`.
- O teste S28 do e2e varre `apps/web/dist` procurando domínio do Google; o manifesto só tem
  caminhos de arquivo e não cita domínio nenhum.

## 7. Testes

- `npx vitest run scripts/check-bundle-size.test.ts` — 9 casos: passa; import dinâmico de bloco compartilhado é seguido e o da entrada não; estoura com grupo, medida,
  limite e PR na mensagem; grupo ausente; import compartilhado contado uma vez só; ciclo de imports
  termina e conta uma vez; grupo que já está na carga inicial; orçamento sem grupo inicial; formato
  de kB com vírgula.
- Prova com build real: `limiteGzipKb` do grupo `inicial` baixado de 435,1 para 400, `npm run build`
  falhou com `O grupo "inicial" mede 414,3 kB em gzip e o limite é 400,0 kB. ...` e código 1; o
  limite foi restaurado e o build voltou a passar. A âncora `globe-maplibre` trocada por um nome
  inexistente também falhou com a mensagem de grupo não achado, e foi restaurada.

## 8. O que não foi verificado

- No navegador, só um teste novo em `e2e/tests/12-telas.spec.ts` (1280 e 360 px): a Início não baixa os blocos do editor, do mapa e do quadro, e Anotações baixa o do editor. O orçamento sozinho não veria um `import()` disparado na abertura. Não houve captura de tela nem conferência visual.
- O worker do MapLibre é baixado pelo navegador quando o mapa monta; o teste aqui só mede o arquivo
  no `dist`, não o carregamento em rede.
- Os números vêm de um build nesta máquina (Node 26). Outra versão de Node/zlib pode variar ~1%; a
  folga de 5% cobre isso, mas o número exato de outra máquina pode ficar um pouco acima do medido.
- Stryker, a suíte completa e `npm run e2e` não rodaram nesta pista.
- O tempo de primeira pintura e o número de requisições não foram medidos (Lighthouse fica para a
  pista E).
