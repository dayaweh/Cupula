# Fase 10.5, pista B: layout e acessibilidade verificados por teste em todas as telas

Documento de QA da entrega B1 da fase 10.5. A verificação automatiza o que antes dependia de olho humano: cada tela aberta no e2e passa por um verificador de layout e pelo axe, no tema claro e no escuro, em 1280x800 e em 360x800.

## O que foi entregue

- `e2e/tests/12-telas.spec.ts`: um teste por tela. Semeia os próprios dados pela API (tarefa, projeto, pessoa, nota, meta, lançamento, hábito, viagem, quadro e sonho com 80 caracteres sem espaço, além de evento, conta e dia de diário) e não depende de outro spec nem da ordem. Cobre todas as rotas declaradas em `apps/web/src/router.tsx`, as telas de detalhe, Configurações, a tela de login e a página não encontrada. Um teste lê o roteador e falha se uma rota nova ficar sem tela.
- `e2e/tests/layout-check.ts`: falha quando a página rola na horizontal (tolerância de 1 px) ou quando um elemento visível passa da borda esquerda ou direita do contêiner mais próximo (tolerância de 1 px), informando seletor e pixels. Um elemento que ele mesmo rola na horizontal (`overflow-x` auto ou scroll) pode passar do pai, mas não pode sair da largura da janela (tolerância de 1 px). Não conta conteúdo cortado de propósito (`overflow` hidden ou clip), contêiner que rola de propósito (`overflow-x` auto ou scroll), elemento fixo, conteúdo só para leitor de tela e o interior de `svg`/`canvas`. Texto também é medido, para pegar palavra longa vazando de um bloco de largura correta.
- `e2e/tests/axe-check.ts`: roda `@axe-core/playwright` com `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` e `best-practice`, sem lista de exceções. Qualquer achado de qualquer gravidade falha e a mensagem traz regra, gravidade, seletor, resumo e o HTML do nó.
- `e2e/playwright.config.ts`: projetos `telas-desktop` (1280x800) e `telas-360` (360x800, `isMobile`, `hasTouch`, `deviceScaleFactor: 1`), com servidor e cofre próprios (`visualServer` nas portas 4466 e 4467, `reducedMotion: reduce` para não medir transição de tema). O spec 12 fica fora dos projetos `desktop` e `mobile`.
- Nenhuma requisição para fora de `cupula.localhost`: a fixture `pageHealth` confere erros de JavaScript, erros de console, violações de CSP e requisições externas em todos os testes.

## Como rodar

```sh
cd e2e
node run-e2e.ts --project=telas-desktop --project=telas-360
node run-e2e.ts 11-acessibilidade 12-telas
```

O verificador tem testes próprios no fim do spec 12: uma página que vaza (falha, com pixels), uma página que rola de propósito (passa), uma faixa rolável com sangria dentro da janela (passa), uma faixa rolável que sai da janela (falha), um bloco comum com a mesma sangria (falha), um cartão dentro de contêiner rolável (falha), texto truncado (passa), palavra sem espaço em bloco fixo (falha) e uma página com botão sem nome (falha).

## Baseline: primeira execução completa, sem correções

Execução em 02/12/2026, Chrome do Playwright, 1280x800, antes de qualquer correção no app: 59 testes, 31 verdes, 28 vermelhos. Cada tela foi aberta no claro e no escuro. A tabela por tela abaixo lista as ocorrências dos dois temas juntas; a coluna de tema aparece nos vazamentos de layout.

### Totais por regra (baseline, 1280)

| Regra                       | Gravidade        | Nós  |
| --------------------------- | ---------------- | ---- |
| aria-prohibited-attr        | serious          | 1480 |
| label-content-name-mismatch | serious          | 82   |
| heading-order               | moderate         | 14   |
| landmark-unique             | moderate         | 12   |
| dlitem                      | serious          | 12   |
| color-contrast              | serious          | 7    |
| target-size                 | serious          | 4    |
| page-has-heading-one        | moderate         | 2    |
| vazamento de layout         | sério (bloqueia) | 79   |

### Por tela

#### Início: layout e acessibilidade no claro e no escuro

- label-content-name-mismatch (serious): 2 nós; exemplos: `.hover\:border-line-strong`, `.hover\:border-line-strong`
- layout (null): `- passa da borda direita do contêiner em 2px: div.grid.grid-flow-col > label.grid.cursor-pointer > span`

#### Calendário: layout e acessibilidade no claro e no escuro

- label-content-name-mismatch (serious): 66 nós; exemplos: `button[data-kind="trip"]`, `button[data-kind="event"]`, `li:nth-child(2) > button[data-kind="habit"][data-icon="list-checks"][data-palette="orange"]`
- landmark-unique (moderate): 2 nós; exemplos: `#barra-lateral`, `#barra-lateral`

#### Anotações: layout e acessibilidade no claro e no escuro

- heading-order (moderate): 2 nós; exemplos: `div[aria-label="Caixa de Entrada"] > .mb-4.gap-3 > h3`, `div[aria-label="Caixa de Entrada"] > .mb-4.gap-3 > h3`
- landmark-unique (moderate): 2 nós; exemplos: `#barra-lateral`, `#barra-lateral`

#### Lixeira: layout e acessibilidade no claro e no escuro

- landmark-unique (moderate): 2 nós; exemplos: `#barra-lateral`, `#barra-lateral`

#### Modelos de nota: layout e acessibilidade no claro e no escuro

- landmark-unique (moderate): 2 nós; exemplos: `#barra-lateral`, `#barra-lateral`

#### Grafo de links: layout e acessibilidade no claro e no escuro

- heading-order (moderate): 2 nós; exemplos: `h3`, `h3`
- landmark-unique (moderate): 2 nós; exemplos: `#barra-lateral`, `#barra-lateral`

#### Nota: layout e acessibilidade no claro e no escuro

- heading-order (moderate): 4 nós; exemplos: `h3`, `#_r_26_`, `h3`
- landmark-unique (moderate): 2 nós; exemplos: `#barra-lateral`, `#barra-lateral`

#### Diário: layout e acessibilidade no claro e no escuro

- dlitem (serious): 12 nós; exemplos: `.p-4.grid:nth-child(1) > dt`, `.p-4.grid:nth-child(1) > dd`, `.p-4.grid:nth-child(2) > dt`

#### Dia do diário: layout e acessibilidade no claro e no escuro

- heading-order (moderate): 2 nós; exemplos: `#_r_q_`, `#_r_q_`
- target-size (serious): 4 nós; exemplos: `input[type="checkbox"]`, `button[aria-label="Expandir bloco"]`, `input[type="checkbox"]`

#### Meu ano: layout e acessibilidade no claro e no escuro

- layout (null): `- passa da borda direita do contêiner em 375px: section.min-w-0.rounded-xl > ul.mt-3.grid > li.flex.items-center`
- layout (dark): `- passa da borda direita do contêiner em 375px: section.min-w-0.rounded-xl > ul.mt-3.grid > li.flex.items-center`

#### Área da vida: layout e acessibilidade no claro e no escuro

- layout (null): `- a página rola na horizontal em 243px: html`
- layout (null): `- passa da borda direita do contêiner em 289px: div.mt-3 > ul.grid.gap-2 > li.flex.items-center`
- layout (dark): `- a página rola na horizontal em 243px: html`
- layout (dark): `- passa da borda direita do contêiner em 289px: div.mt-3 > ul.grid.gap-2 > li.flex.items-center`

#### Detalhe do hábito: layout e acessibilidade no claro e no escuro

- aria-prohibited-attr (serious): 736 nós; exemplos: `rect[data-week="0"][x="32"][data-day="0"]`, `rect[data-week="0"][x="32"][data-day="1"]`, `rect[data-week="0"][x="32"][data-day="2"]`

#### Detalhe da meta: layout e acessibilidade no claro e no escuro

- layout (null): `- a página rola na horizontal em 699px: html`
- layout (null): `- passa da borda direita do contêiner em 731px: div.relative.isolate > div.grid.min-w-0 > div`
- layout (null): `- passa da borda direita do contêiner em 731px: div.relative.isolate > div.grid.min-w-0 > header.flex.flex-wrap`
- layout (null): `- passa da borda direita do contêiner em 349px: div.flex.min-w-0 > div.grid.min-w-0 > h1.font-display.text-3xl`
- layout (null): `- passa da borda direita do contêiner em 349px: div.flex.min-w-0 > div.grid.min-w-0 > div.flex.flex-wrap`
- layout (null): `- passa da borda direita do contêiner em 731px: div.relative.isolate > div.grid.min-w-0 > div.rounded-xl.border`
- layout (null): `- passa da borda direita do contêiner em 731px: div.relative.isolate > div.grid.min-w-0 > div.min-w-0.rounded-xl`
- layout (dark): `- a página rola na horizontal em 699px: html`
- layout (dark): `- passa da borda direita do contêiner em 731px: div.relative.isolate > div.grid.min-w-0 > div`
- layout (dark): `- passa da borda direita do contêiner em 731px: div.relative.isolate > div.grid.min-w-0 > header.flex.flex-wrap`
- layout (dark): `- passa da borda direita do contêiner em 349px: div.flex.min-w-0 > div.grid.min-w-0 > h1.font-display.text-3xl`
- layout (dark): `- passa da borda direita do contêiner em 349px: div.flex.min-w-0 > div.grid.min-w-0 > div.flex.flex-wrap`
- layout (dark): `- passa da borda direita do contêiner em 731px: div.relative.isolate > div.grid.min-w-0 > div.rounded-xl.border`
- layout (dark): `- passa da borda direita do contêiner em 731px: div.relative.isolate > div.grid.min-w-0 > div.min-w-0.rounded-xl`

#### Roda da Vida: layout e acessibilidade no claro e no escuro

- label-content-name-mismatch (serious): 12 nós; exemplos: `li:nth-child(1) > .min-h-11.px-2\.5.hover\:border-line-strong`, `li:nth-child(2) > .min-h-11.px-2\.5.hover\:border-line-strong`, `li:nth-child(3) > .min-h-11.px-2\.5.hover\:border-line-strong`

#### Finanças: layout e acessibilidade no claro e no escuro

#### Lançamentos: layout e acessibilidade no claro e no escuro

- color-contrast (serious): 4 nós; exemplos: `.gap-2\.5 > .truncate.flex-1`, `#lancamentos-totais`, `section > .text-sm`

#### Importar extrato: layout e acessibilidade no claro e no escuro

#### Projetos em lista: layout e acessibilidade no claro e no escuro

- layout (null): `- passa da borda direita do contêiner em 121px: div.flex.min-w-0 > div.grid.min-w-0 > a.font-display.text-lg`
- layout (null): `- passa da borda direita do contêiner em 121px: div.flex.min-w-0 > div.grid.min-w-0 > p.text-sm.text-ink-3`
- layout (dark): `- passa da borda direita do contêiner em 121px: div.flex.min-w-0 > div.grid.min-w-0 > a.font-display.text-lg`
- layout (dark): `- passa da borda direita do contêiner em 121px: div.flex.min-w-0 > div.grid.min-w-0 > p.text-sm.text-ink-3`

#### Detalhe do projeto: layout e acessibilidade no claro e no escuro

- layout (null): `- a página rola na horizontal em 887px: html`
- layout (null): `- passa da borda direita do contêiner em 919px: div.grid.min-w-0 > header.grid.min-w-0 > div`
- layout (null): `- passa da borda direita do contêiner em 919px: div.grid.min-w-0 > header.grid.min-w-0 > div.flex.flex-wrap`
- layout (null): `- passa da borda direita do contêiner em 408px: div.flex.min-w-0 > div.grid.min-w-0 > h1.font-display.text-3xl`
- layout (null): `- passa da borda direita do contêiner em 408px: div.flex.min-w-0 > div.grid.min-w-0 > div.flex.flex-wrap`
- layout (null): `- passa da borda direita do contêiner em 919px: div.grid.min-w-0 > header.grid.min-w-0 > dl.grid.min-w-0`
- layout (null): `- passa da borda direita do contêiner em 919px: div.grid.min-w-0 > header.grid.min-w-0 > div.flex.justify-end`
- layout (dark): `- a página rola na horizontal em 887px: html`
- layout (dark): `- passa da borda direita do contêiner em 919px: div.grid.min-w-0 > header.grid.min-w-0 > div`
- layout (dark): `- passa da borda direita do contêiner em 919px: div.grid.min-w-0 > header.grid.min-w-0 > div.flex.flex-wrap`
- layout (dark): `- passa da borda direita do contêiner em 408px: div.flex.min-w-0 > div.grid.min-w-0 > h1.font-display.text-3xl`
- layout (dark): `- passa da borda direita do contêiner em 408px: div.flex.min-w-0 > div.grid.min-w-0 > div.flex.flex-wrap`
- layout (dark): `- passa da borda direita do contêiner em 919px: div.grid.min-w-0 > header.grid.min-w-0 > dl.grid.min-w-0`
- layout (dark): `- passa da borda direita do contêiner em 919px: div.grid.min-w-0 > header.grid.min-w-0 > div.flex.justify-end`

#### Detalhe da pessoa: layout e acessibilidade no claro e no escuro

- label-content-name-mismatch (serious): 2 nós; exemplos: `.hover\:bg-action-strong`, `.hover\:bg-action-strong`
- layout (null): `- a página rola na horizontal em 671px: html`
- layout (null): `- passa da borda direita do contêiner em 703px: div.grid.min-w-0 > header.grid.min-w-0 > div.flex.flex-wrap`
- layout (null): `- passa da borda direita do contêiner em 474px: div.flex.min-w-0 > div.grid.min-w-0 > h1.font-display.text-3xl`
- layout (null): `- passa da borda direita do contêiner em 474px: div.flex.min-w-0 > div.grid.min-w-0 > p.text-sm.text-ink-2`
- layout (null): `- passa da borda direita do contêiner em 703px: div.grid.min-w-0 > header.grid.min-w-0 > dl.grid.min-w-0`
- layout (null): `- passa da borda direita do contêiner em 703px: div.grid.min-w-0 > header.grid.min-w-0 > p`
- layout (dark): `- a página rola na horizontal em 671px: html`
- layout (dark): `- passa da borda direita do contêiner em 703px: div.grid.min-w-0 > header.grid.min-w-0 > div.flex.flex-wrap`
- layout (dark): `- passa da borda direita do contêiner em 474px: div.flex.min-w-0 > div.grid.min-w-0 > h1.font-display.text-3xl`
- layout (dark): `- passa da borda direita do contêiner em 474px: div.flex.min-w-0 > div.grid.min-w-0 > p.text-sm.text-ink-2`
- layout (dark): `- passa da borda direita do contêiner em 703px: div.grid.min-w-0 > header.grid.min-w-0 > dl.grid.min-w-0`
- layout (dark): `- passa da borda direita do contêiner em 703px: div.grid.min-w-0 > header.grid.min-w-0 > p`

#### Viagens: layout e acessibilidade no claro e no escuro

- layout (null): `- passa da borda direita do contêiner em 660px: div.flex.min-w-0 > h3.min-w-0.font-display > a#_r_r_.underline-offset-4.hover:underline`
- layout (dark): `- passa da borda direita do contêiner em 660px: div.flex.min-w-0 > h3.min-w-0.font-display > a#_r_12_.underline-offset-4.hover:underline`

#### Detalhe da viagem: layout e acessibilidade no claro e no escuro

- layout (null): `- a página rola na horizontal em 930px: html`
- layout (null): `- passa da borda direita do contêiner em 962px: div.grid.min-w-0 > header.grid.min-w-0 > div.overflow-hidden.rounded-xl`
- layout (null): `- passa da borda direita do contêiner em 962px: div.grid.min-w-0 > header.grid.min-w-0 > div.flex.flex-wrap`
- layout (null): `- passa da borda direita do contêiner em 373px: div.flex.flex-wrap > div.grid.min-w-0 > h1.font-display.text-3xl`
- layout (null): `- passa da borda direita do contêiner em 373px: div.flex.flex-wrap > div.grid.min-w-0 > p.text-md.text-ink-2`
- layout (null): `- passa da borda direita do contêiner em 373px: div.flex.flex-wrap > div.grid.min-w-0 > div.flex.flex-wrap`
- layout (null): `- passa da borda direita do contêiner em 962px: div.grid.min-w-0 > header.grid.min-w-0 > p`
- layout (dark): `- a página rola na horizontal em 930px: html`
- layout (dark): `- passa da borda direita do contêiner em 962px: div.grid.min-w-0 > header.grid.min-w-0 > div.overflow-hidden.rounded-xl`
- layout (dark): `- passa da borda direita do contêiner em 962px: div.grid.min-w-0 > header.grid.min-w-0 > div.flex.flex-wrap`
- layout (dark): `- passa da borda direita do contêiner em 373px: div.flex.flex-wrap > div.grid.min-w-0 > h1.font-display.text-3xl`
- layout (dark): `- passa da borda direita do contêiner em 373px: div.flex.flex-wrap > div.grid.min-w-0 > p.text-md.text-ink-2`
- layout (dark): `- passa da borda direita do contêiner em 373px: div.flex.flex-wrap > div.grid.min-w-0 > div.flex.flex-wrap`
- layout (dark): `- passa da borda direita do contêiner em 962px: div.grid.min-w-0 > header.grid.min-w-0 > p`

#### Quadros dos Sonhos: layout e acessibilidade no claro e no escuro

- layout (null): `- passa da borda direita do contêiner em 176px: div.flex.min-w-0 > h2.min-w-0.font-display > a.underline-offset-4.hover:underline`
- layout (dark): `- passa da borda direita do contêiner em 176px: div.flex.min-w-0 > h2.min-w-0.font-display > a.underline-offset-4.hover:underline`

#### Quadro dos Sonhos: layout e acessibilidade no claro e no escuro

- heading-order (moderate): 2 nós; exemplos: `h3`, `h3`

#### Todos os sonhos: layout e acessibilidade no claro e no escuro

- heading-order (moderate): 2 nós; exemplos: `h3`, `h3`
- layout (null): `- passa da borda direita do contêiner em 277px: div.flex.min-w-0 > h3.min-w-0.font-display > a.underline-offset-4.hover:underline`
- layout (dark): `- passa da borda direita do contêiner em 277px: div.flex.min-w-0 > h3.min-w-0.font-display > a.underline-offset-4.hover:underline`

#### Detalhe do sonho: layout e acessibilidade no claro e no escuro

- layout (null): `- a página rola na horizontal em 211px: html`
- layout (null): `- passa da borda direita do contêiner em 243px: div.mx-auto.w-full > div.grid.gap-6 > div.flex.flex-wrap`
- layout (null): `- passa da borda direita do contêiner em 243px: div.mx-auto.w-full > div.grid.gap-6 > article.grid.gap-6`
- layout (null): `- passa da borda direita do contêiner em 243px: div.mx-auto.w-full > div.grid.gap-6 > div.grid.gap-6`
- layout (dark): `- a página rola na horizontal em 211px: html`
- layout (dark): `- passa da borda direita do contêiner em 243px: div.mx-auto.w-full > div.grid.gap-6 > div.flex.flex-wrap`
- layout (dark): `- passa da borda direita do contêiner em 243px: div.mx-auto.w-full > div.grid.gap-6 > article.grid.gap-6`
- layout (dark): `- passa da borda direita do contêiner em 243px: div.mx-auto.w-full > div.grid.gap-6 > div.grid.gap-6`

#### Guia de estilo: layout e acessibilidade no claro e no escuro

- aria-prohibited-attr (serious): 744 nós; exemplos: `rect[aria-label="Semana 1, dom`, `rect[aria-label="Semana 1, seg`, `rect[aria-label="Semana 1, ter`
- color-contrast (serious): 2 nós; exemplos: `.size-14[aria-label="Leitura do ano"][role="progressbar"] > .font-semibold.tabular-nums.relative`, `.size-14[aria-label="Leitura do ano"][role="progressbar"] > .font-semibold.tabular-nums.relative`

#### Página não encontrada: layout e acessibilidade no claro e no escuro

- page-has-heading-one (moderate): 2 nós; exemplos: `html`, `html`
- color-contrast (serious): 1 nós; exemplos: `.gap-2\.5 > .truncate.min-w-0.flex-1`

Observação de método: a primeira execução completa do projeto `telas-360` foi feita depois das correções do desktop. Ela encontrou mais 10 telas com problema e esses achados estão registrados na seção "360 px" abaixo. Todas as correções foram feitas sem afrouxar regra, sem lista de exceção e sem regravar imagem de comparação.

## 360 px: achados exclusivos da largura de 360

Primeira execução do `telas-360` depois das correções do desktop: 49 verdes, 10 vermelhos.

| Tela               | Achado                                                                                      | Causa                                                                         | Correção                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Anotações          | o botão "Nova página" não existe nessa largura (o conteúdo esperado do teste estava errado) | asserção do teste                                                             | espera a caixa "Captura rápida", que existe nas duas larguras                                    |
| Nota               | `note-toolbar-shell` passa 8 px para cada lado                                              | margem negativa proposital do toolbar móvel                                   | removida a margem negativa e o `max-inline-size` compensatório; o toolbar fica dentro do padding |
| Dia do diário      | o mesmo toolbar                                                                             | o mesmo                                                                       | o mesmo                                                                                          |
| Meu ano            | `scrollable-region-focusable` no contêiner da tabela por área                               | contêiner rolável sem foco                                                    | `role="region"`, rótulo do caption e `tabIndex={0}`                                              |
| Lista de metas     | página rola 425 px; link da meta vaza 462 px                                                | trilha de grid implícita dimensionada por max-content de um título sem espaço | `grid-cols-1` no bloco e `overflow-wrap:anywhere` no título                                      |
| Detalhe da conta   | página rola 130 px; descrição do lançamento vaza 180 px                                     | grid implícito no extrato                                                     | `grid-cols-1` no bloco do lançamento e `overflow-wrap:anywhere`                                  |
| Detalhe do projeto | página rola 269 px; título da tarefa vaza 354 px                                            | grid implícito na linha da tarefa                                             | `grid-cols-1` e `overflow-wrap:anywhere`                                                         |
| Pessoas            | página rola 416 px; nome vaza 453 px                                                        | grid implícito e título sem quebra                                            | `grid-cols-1` e `overflow-wrap:anywhere`                                                         |
| Detalhe da viagem  | página rola 325 px; seção vaza 341 px                                                       | grid implícito na visão geral e título da nota de diário                      | `grid-cols-1` na seção e no contêiner e `overflow-wrap:anywhere`                                 |
| Quadro dos Sonhos  | página rola 173 px; cabeçalho e área do quadro vazam 189 px                                 | trilha implícita do grid do quadro e do cabeçalho                             | `grid-cols-1` no quadro, no cabeçalho e no `BoardHeader`                                         |

## Correções por causa

Todas as correções foram feitas na causa, no componente de `packages/ui`, `packages/editor` ou na tela. Nenhum token de cor foi alterado.

| Achado (nós no baseline)                                 | Causa                                                                                                                                                                                                                                                                                                                                                                                                         | Correção                                                                                                                                                                                                                                                                                      | Arquivos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Status    |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `aria-prohibited-attr` (1480)                            | `rect` do mapa de calor com `aria-label` sem papel ARIA; cartão de carregamento do guia com `aria-label` sem papel                                                                                                                                                                                                                                                                                            | `role="img"` nas células; `role="status"` no cartão                                                                                                                                                                                                                                           | `packages/ui/src/components/charts/heatmap.tsx`, `apps/web/src/pages/styleguide/components.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                      | corrigido |
| `landmark-unique` (12)                                   | `aside` da casca, das notas e do calendário sem rótulo, complementares duplicados                                                                                                                                                                                                                                                                                                                             | rótulos próprios em cada `aside`                                                                                                                                                                                                                                                              | `apps/web/src/shell/app-shell.tsx`, `apps/web/src/pages/notes/notes-shell.tsx`, `apps/web/src/pages/calendar/calendar-shell.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                     | corrigido |
| `heading-order` (14)                                     | títulos de cartão como `h3` logo abaixo do `h1`; prévia de versão como `h4`                                                                                                                                                                                                                                                                                                                                   | `CardTitle` ganhou `as`; os cartões de notas, grafo, painéis da nota e painel do dia usam `h2`; mosaico e cartão de sonho usam `h2`; prévia de versão usa `h3`                                                                                                                                | `packages/ui/src/components/display.tsx`, `apps/web/src/pages/notes/{notes-home,graph-view,backlinks-panel,version-panel,attached-panel}.tsx`, `apps/web/src/pages/journal/day-panel.tsx`, `apps/web/src/pages/dreams/{board-mosaic,dream-card}.tsx`                                                                                                                                                                                                                                                                                                 | corrigido |
| `dlitem` (12)                                            | `dl` com `role="group"` perde o papel de lista de definição                                                                                                                                                                                                                                                                                                                                                   | `div` com `role="group"` em volta do `dl`                                                                                                                                                                                                                                                     | `apps/web/src/pages/journal/journal-page.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | corrigido |
| `target-size` (4)                                        | checkbox de tarefa do editor com 13 px; botão de bloco recolhível com 19,2 px                                                                                                                                                                                                                                                                                                                                 | alvos com área clicável de 24 px e desenho de 18 px centralizado; seta do bloco recolhível centrada em 24 px                                                                                                                                                                                  | `packages/editor/src/editor.css`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | corrigido |
| `label-content-name-mismatch` (82)                       | texto visível sem separador entre spans de um flex (o nome acessível não contém o texto visível); "Falei com ela" com nome acessível "Falei com {nome}"                                                                                                                                                                                                                                                       | espaço textual entre os spans; nome acessível passa a incluir "Falei com ela"                                                                                                                                                                                                                 | `apps/web/src/pages/calendar/agenda-item.tsx`, `apps/web/src/pages/goals/life-wheel-dreams.tsx`, `packages/i18n/src/locales/pt-BR.ts`, testes de nome em `apps/web/src/pages/{home/today-people,people/person-page,people/to-contact-page}.test.tsx` e `e2e/tests/pessoas.spec.ts`                                                                                                                                                                                                                                                                   | corrigido |
| `color-contrast` (7)                                     | 6 achados eram medição no meio da transição de tema (fundo e texto de temas diferentes ao mesmo tempo); 2 no rótulo do anel de progresso: o `circle` do arco herdava `bg-*` do tone e o axe usava essa cor de fundo (o arco não pinta a área do rótulo)                                                                                                                                                       | `reducedMotion: reduce` nos projetos de telas; o anel passou a usar só classes `stroke-*` no arco, sem `bg-*`, e o rótulo do anel `md` caiu para `text-xs` para caber dentro do arco                                                                                                          | `e2e/playwright.config.ts`, `packages/ui/src/components/progress.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | corrigido |
| `page-has-heading-one` (2)                               | página 404 só tinha `h2`                                                                                                                                                                                                                                                                                                                                                                                      | `EmptyState` ganhou `titleAs`; a 404 usa `h1`                                                                                                                                                                                                                                                 | `packages/ui/src/components/states.tsx`, `apps/web/src/pages/pages.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | corrigido |
| vazamento de layout (79)                                 | trilhas de grid implícitas dimensionadas por max-content de título com 80 caracteres; cabeçalhos e listas sem `minmax(0,1fr)`; margem negativa do toolbar móvel                                                                                                                                                                                                                                               | `grid-cols-1`/minmax onde a trilha implícita crescia, `overflow-wrap:anywhere` nos títulos longos, toolbar móvel sem sangria, tabela do Meu ano focável                                                                                                                                       | `apps/web/src/pages/{goals/goal-detail-page,goals/goals-list-page,goals/life-wheel-dreams,projects/detail-header,projects/project-card,projects/project-row,projects/detail-tasks,people/person-detail-header,people/people-list,travel/trip-header,travel/travel-list,travel/trip-overview,dreams/dream-detail,dreams/dream-card,dreams/dream-boards-page,dreams/board-header,dreams/board-mosaic,year/year-page,areas/life-area-page,finance/account-detail-page,finance/statement-list,home/today-journal}.tsx`, `packages/editor/src/editor.css` | corrigido |
| vazamentos novos do verificador estrito                  | a versão anterior isentava o elemento quando qualquer ancestral rolava/cortava. Com a regra nova (só o pai), apareceram: agenda lateral do calendário (painel de tarefas) vazando 466 px; árvore de notas vazando 485 px em Anotações, Lixeira, Modelos, Grafo e Nota; quadro de Projetos vazando 180 px; faixas de abas com sangria em Calendário, Metas, Finanças, Pessoas, Viagens, Sonhos e Configurações | `grid-cols-1` no painel de tarefas e na árvore de notas; o quadro de Projetos passou a ser o próprio contêiner rolável (as colunas não vazam do pai); as faixas de abas mantêm a sangria e o verificador passou a permitir um elemento que rola na horizontal e fica inteiro dentro da janela | `apps/web/src/pages/calendar/task-schedule.tsx`, `apps/web/src/pages/notes/page-tree.tsx`, `apps/web/src/pages/projects/board.tsx`, `apps/web/src/pages/{calendar/calendar-shell,dreams/dreams-nav,finance/finance-area,goals/goals-area,people/people-page,settings/settings-page,travel/travel-page}.tsx`                                                                                                                                                                                                                                          | corrigido |
| Finanças e Importar extrato: título esperado não existia | asserção do teste usava títulos que não são `h1` nessas telas                                                                                                                                                                                                                                                                                                                                                 | espera a navegação "Seções de Finanças" e o `h2` "Envio"                                                                                                                                                                                                                                      | `e2e/tests/12-telas.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | corrigido |

## Depois das correções

Zero achados de axe e zero vazamentos de layout nas duas larguras e nos dois temas: `telas-desktop` e `telas-360` fecham com 65 testes verdes cada (55 telas, 1 teste do roteador e 9 testes do próprio verificador); a execução da B2 está registrada no fim do documento. O baseline de 1280 tinha 1.480 + 82 + 14 + 12 + 12 + 7 + 4 + 2 achados de acessibilidade e 79 vazamentos de layout; o recorte de 360 tinha mais 10 telas com problema, e o verificador mais estrito da revisão do coordenador acrescentou os vazamentos listados na tabela acima. A tabela por regra permanece como registro do antes.

### Ajustes no próprio verificador, com justificativa

- A isenção por rolagem/corte passou a valer só para o contêiner contra o qual se compara (o pai do elemento; o próprio pai para texto). Antes, qualquer ancestral com `overflow` diferente de `visible` isentava tudo, e um cartão que vazava dentro de um quadro rolável ou de um diálogo nunca era acusado. Nada foi isentado por nome de tela, classe ou seletor.
- O texto continua isento quando o pai é o próprio truncador (`overflow` hidden, clip, auto ou scroll), que é o caso de `truncate`.
- Três testes novos do verificador cobrem: vazamento dentro de cartão comum que está dentro de contêiner rolável (falha), texto truncado de propósito (passa) e palavra sem espaço em bloco de largura fixa (falha).
- `e2e/tests/11-acessibilidade.spec.ts`: o teste da tela de login limpa cookies antes de abrir `/`, para não depender de o cofre ter sido inicializado por outra spec (o setup da fixture deixa a sessão criada). O teste continua verificando Tab e foco visível, só deixou de depender da ordem.
- Nenhuma regra do axe foi desligada e nenhum achado foi escondido.

## Revisão do coordenador (segunda rodada)

| Pedido                                       | O que foi feito                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Verificador isentava demais               | `foraDoEscopo` não olha mais a cadeia de ancestrais para `overflow`; a isenção de rolagem/corte é só do pai. Testes (a), (b) e (c) acrescentados. Achados novos: painel de tarefas da agenda lateral (466 px), árvore de notas (485 px em cinco telas) e quadro de Projetos (180 px); corrigidos na causa. Faixas de abas com sangria também foram regularizadas.                                                                          |
| 2. `texto(dados.areaNome)` avaliado na carga | `texto` aceita valor ou função, resolve na hora da execução e lança erro se a string vier vazia; as duas telas dinâmicas usam `texto(() => dados.…)`.                                                                                                                                                                                                                                                                                      |
| 3. Medição no esqueleto                      | Antes de medir, o spec espera `toHaveCount(0)` para `.animate-shimmer` e `[aria-busy="true"]` dentro de `main`, com `expect` e sem espera fixa. O Guia de estilo fica fora. Todas as telas que não tinham `conteudo` ganharam uma verificação real (aba, cabeçalho de seção, estado vazio ou navegação).                                                                                                                                   |
| 4. Travessão da média de humor               | Restaurado para `—` em `journal-page.tsx`.                                                                                                                                                                                                                                                                                                                                                                                                 |
| 5. Anel com fundo opaco                      | Fundo e padding removidos. A causa do contraste era o `circle` do arco receber `bg-*` do tone: o axe lia a cor do arco como fundo do rótulo. O arco agora usa só `stroke-*`, e o rótulo do anel `md` usa `text-xs`, cabendo dentro do arco. Capturas antes/depois em uma pasta temporária não versionada (`cupula-revisao-b1`) (`antes-guia-leitura.png`, `depois-guia-leitura.png`, `antes-inicio-metas.png`, `depois-inicio-metas.png`). |
| 6. Dependência da data real                  | Resolvida depois: ver a seção "Telas medidas sempre no mesmo instante".                                                                                                                                                                                                                                                                                                                                                                    |
| 7. Heatmap com `svg` `role="img"`            | O `svg` passou a `role="group"` mantendo o `aria-label`; as células focáveis seguem `role="img"` com nome. O e2e que buscava o `svg` por `img` passou a buscar por `group`, e um teste de unidade novo acha a célula ativa por papel e nome (`getByRole('img', { name: 'Dia 0-0' })` com `tabindex="0"`).                                                                                                                                  |

## Revisão B2: sangria das faixas e caixa de tarefa

Duas correções de aparência depois da B1.

### Faixas de abas e de seções: sangria restaurada

As sete faixas com `overflow-x-auto` voltaram a ter exatamente as classes de `HEAD`, com `-mx-4 ... px-4 sm:-mx-page sm:px-page` (Configurações mantém também o `lg:mx-0 lg:grid ...`). Arquivos: `calendar/calendar-shell.tsx`, `dreams/dreams-nav.tsx`, `finance/finance-area.tsx`, `goals/goals-area.tsx`, `people/people-page.tsx`, `settings/settings-page.tsx` e `travel/travel-page.tsx`. O `diff` contra `HEAD` não tem mais nenhuma linha `-mx-` removida; nenhuma outra correção da B1 foi tocada e a barra `.note-toolbar-shell` continua como a B1 deixou.

Regra nova do verificador (`e2e/tests/layout-check.ts`): quando o próprio elemento rola na horizontal (`overflow-x: auto` ou `scroll`), ele pode passar do pai, desde que fique inteiro dentro da largura da janela (tolerância de 1 px). Fora da janela, falha com "passa da borda direita da janela" ou "passa da borda esquerda da janela". Elementos com `hidden`/`clip` não ganham a isenção, e os filhos seguem a regra anterior: o filho direto de um contêiner rolável é isento, mas um cartão dentro da faixa continua verificado. Três testes novos no fim do spec 12 cobrem a faixa rolável com sangria dentro da janela (passa), a faixa rolável que sai da janela (falha) e o bloco comum com a mesma sangria (falha); os seis testes anteriores continuam.

### Caixa de tarefa: alvo de 24 px, desenho de 18 px

Em `packages/editor/src/editor.css`, o `input[type='checkbox']` da lista de tarefas passou a `appearance: none`, com área de 24x24 e uma caixa de 18x18 desenhada em `::before`, centralizada (3 px de folga em cada lado). O desenho usa `--line-strong` e `--surface` quando vazio, `--action` e `--on-action` quando marcado; o foco visível é um contorno de 2 px em `--focus` na própria caixa; desabilitado fica com `--surface-2`, `--line` e opacidade 0,55. Em `forced-colors`, a caixa usa `ButtonText`/`Canvas`, o marcado usa `Highlight`/`HighlightText` e o foco usa `Highlight`. O espaço entre linhas não mudou (a linha continua com 26,4 px), e o recuo do texto ficou em 28 px contra 21,3 px antes, mantendo o vão entre a caixa desenhada e o texto próximo dos 8 px anteriores.

O botão do bloco recolhível também tem área de 24x24, com a seta centralizada por `place-items: center`; a seta ficou a menos de 1 px do centro da primeira linha de "Notas soltas".

Capturas conferidas pelo olho em uma pasta temporária não versionada (`cupula-revisao-b2`):

- `nota-checklist-1280-claro.png` e `nota-checklist-1280-escuro.png` (marcada e não marcada, foco e alinhamento com a primeira linha).
- `nota-checklist-360-claro.png` (quebra de linha da tarefa longa no mesmo recuo).
- `dia-diario-360-claro.png` (modelo do dia do diário, com tarefa e "Notas soltas").
- `abas-viagens-360-claro.png` e `abas-configuracoes-360-claro.png` (faixas full-bleed, rolando na horizontal dentro da janela).

## Telas medidas sempre no mesmo instante

Até 03/12/2026, só o diário fixava o relógio do navegador, e o servidor usava a data real: Início, Calendário, Metas, Roda da Vida, Finanças, Projetos, Pessoas, Viagens e Atividades mudavam conforme o dia da execução.

Agora, nos projetos `telas-desktop` e `telas-360`:

- o navegador fica parado em `2026-12-02T15:00:00.000Z` em todos os testes;
- o servidor parte do mesmo instante e anda (`e2e/relogio-do-servidor.ts`, carregado só pelo `e2e/server.ts` e ligado só nesses dois servidores). Nada em `apps/` ou `packages/` mudou;
- a semeadura e as rotas derivam do mesmo dia;
- um teste do spec falha se o dia do servidor ou o do navegador não for esse.

Medição em 03/12/2026, na máquina local: 69 verdes em `telas-desktop`, 69 em `telas-360`, sem repetição. Para provar que o resultado não vence com o tempo, `telas-desktop` também rodou inteiro com `CUPULA_E2E_RELOGIO_FIXO=2025-12-02T15:00:00.000Z`, um ano antes da data real: 69 verdes. `telas-360` não rodou com esse instante.

Limites: `Date.now` é o relógio trocado. Três usos de `new Date()` sem argumento no servidor continuam com a hora real (criação do cofre, validação do ano nos ajustes e cotação de moeda, que o e2e substitui por um falso) e não mudam as telas medidas. O navegador parado e o servidor andando diferem em alguns minutos no fim da rodada; nenhuma tela medida mudou por isso.

O job `telas` do CI deixou de ter `continue-on-error` junto com esta mudança.

## Prova de que o verificador pega problema

Foi introduzido de propósito, na tela Início, um `div` com 2000 px e um `button` sem nome. O spec falhou nos dois, no claro e no escuro:

```
Error: Vazamento de layout em Início, tema light (2 achados):
- a página rola na horizontal em 1024px: html
- passa da borda direita do contêiner em 1024px: main#conteudo.min-w-0.flex-1 > div.mx-auto.w-full > div

Problemas de acessibilidade em Início, tema light (1 achados):
- [critical] button-name em .max-w-6xl > button[type="button"]: Fix any of the following:   Element does not have inner text that is visible to screen readers   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Element has no title attribute   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   Element's default semantics were not overridden with role="none" or role="presentation"
  html: <button type="button"></button>
```

As duas alterações foram desfeitas em seguida.

## Achados pendentes

Nenhum. Todos os achados do baseline e do 360 foram corrigidos.

## Imagens de comparação afetadas (não regravadas)

A execução dos specs visuais afetados (90, 91, 92, 94, 95, 96, 97, 98, 99 e 100) terminou com 278 verdes, 116 pulados e 18 comparações acima do limiar; depois de o quadro de Projetos voltar a ser o próprio contêiner rolável, sobraram 16. Com a sangria restaurada na B2, a expectativa é que as imagens afetadas só pela faixa de Configurações voltem ao baseline, e que continuem diferentes as que mostram a caixa de tarefa com desenho menor. Nenhum spec visual foi rodado na B2 (o e2e completo continua proibido nesta máquina); o coordenador confere e regrava:

- Continuam afetadas (caixa de tarefa com desenho de 18 px): `e2e/tests/91-regressao-visual-anotacoes.spec.ts-snapshots/anotacoes-nota-{light,dark}-{notas-desktop,notas-360}-win32.png`, `e2e/tests/96-regressao-visual-projetos.spec.ts-snapshots/nota-projeto-{1280,360}-{light,dark}-desktop-win32.png` e `e2e/tests/100-regressao-visual-hoje.spec.ts-snapshots/diario-dia-{1280,360}-{light,dark}-desktop-win32.png` (no 360 da 91, o toolbar segue sem sangria, como a B1 deixou).
- Voltam ao baseline esperado (faixa de seções de Configurações de novo com sangria): `e2e/tests/90-regressao-visual.spec.ts-snapshots/configuracoes-{light,dark}-desktop-win32.png` e `e2e/tests/98-regressao-visual-viagens.spec.ts-snapshots/ajustes-online-1280-{light,dark}-viagens-visual-win32.png`.

Também mudam pixels, mas ficaram abaixo do limiar de 1% e passaram: `styleguide-{light,dark}-{desktop,mobile}-win32.png` (rótulo do anel `md` menor), `tela-inicial-{light,dark}-{desktop,mobile}-win32.png` e `inicio-{1280,360}-{light,dark}-desktop-win32.png` (espaço entre os botões de humor), e `configuracoes-{light,dark}-mobile-win32.png` (que volta ao baseline esperado junto com a faixa).

Nenhuma imagem foi regravada com `--update-snapshots`.

## Verificação

- `node run-e2e.ts --project=telas-desktop --project=telas-360`: 130 verdes (65 por projeto; 0 achados de axe, 0 vazamentos de layout, incluindo os 9 testes do verificador).
- `node run-e2e.ts 10-seguranca 11-acessibilidade`: 8 verdes nos projetos `desktop` e `mobile` (segurança no navegador, redirecionamento canônico, Tab e foco visível no login e na casca).
- `npx vitest run packages/editor`: 293 testes verdes em 32 arquivos.
- `npm run typecheck`: verde.
- ESLint e Prettier nos arquivos alterados: verdes.

## Fechamento pelo coordenador

Depois da B2, a linha de tarefa do editor recebeu `min-block-size: 1.875rem` para voltar à altura de antes (a B2 tinha encolhido 4 px por linha).

- Verificação das telas na máquina local, antes da revisão do PR: 65 verdes em 1280 px e 65 em 360 px, em duas execuções separadas. As correções da revisão acrescentaram 2 testes: são 67 por largura (55 telas, 2 do inventário de rotas e 10 dos verificadores), 134 no total, verdes no CI (run 47006482720).
- **Correção: o tema escuro não era garantido até o commit `a39aceb`.** O teste gravava o tema só no `localStorage`, e depois do login o app aplica o tema do servidor (padrão `system`), que voltava a tela para o claro. Nas quatro telas com login em que isso foi medido (Rotinas, Metas e hábitos, Lista de metas, Pessoas), a rodada escura terminou no claro. Por isso as contagens anteriores deste documento não provam o escuro nas telas com login. A falha apareceu como intermitente no CI (run 47008759749, Rotinas). Agora o teste emula a preferência do sistema e falha se o tema do fim da medição não for o pedido. Com isso, na máquina local: 67 verdes em 1280 px e 67 em 360 px, sem problema novo no escuro.
- Fluxos: projeto `desktop` com 47 verdes e projeto `mobile` em dois blocos sem falha. Os blocos foram executados em momentos diferentes por falta de memória na máquina; não houve uma execução única do e2e completo com a árvore final.
- As 12 imagens de nota e de diário (specs 91, 96 e 100) foram regravadas com a aprovação do dono. Configurações e Viagens voltaram a bater com o original. As demais imagens foram comparadas antes do ajuste de altura da linha de tarefa.
- A comparação de imagem aceitava 1% de pixels diferentes e escondia telas desatualizadas. O limite passou a 20 pixels por imagem, e 142 imagens foram regravadas. Finanças, Projetos, Pessoas e Hoje ganharam servidor próprio, porque a imagem dependia dos testes anteriores. Nada disso roda no CI: as imagens são comparadas na máquina local.
- Instável em aberto: em uma de quatro execuções de `npx vitest run --project web`, 1 de 3.175 testes falhou; as outras três passaram. O nome do teste não foi guardado e a causa não é conhecida.

## Teste de mutação

`npm run test:mutation` roda o Stryker nos módulos puros do domínio listados em `stryker.config.json`, com os testes vizinhos deles. Os módulos que abrem o cofre ficam de fora: com eles, a rodada inicial passa do limite de 5 minutos. `data/` não entra na área temporária do Stryker.

Medição em 02/12/2026, por área, com 2 processos: 4.187 alterações em 27 arquivos, das quais 26 deram erro de execução e não contam. Das 4.161 válidas, 3.149 foram detectadas por teste e 32 por estouro de tempo; 819 sobreviveram e 161 não têm teste que passe pela linha. **Nota geral: 76,45%.** A nota é registrada, não imposta nesta fase.

| Arquivo                      | Nota   | Alterações | Detectadas | Sobreviveram | Sem cobertura |
| ---------------------------- | ------ | ---------- | ---------- | ------------ | ------------- |
| `finance/categories.ts`      | 63.0%  | 108        | 68         | 26           | 14            |
| `recurrence.ts`              | 63.8%  | 625        | 399        | 179          | 47            |
| `people/dates.ts`            | 66.8%  | 187        | 125        | 57           | 5             |
| `finance/account-balance.ts` | 67.6%  | 34         | 23         | 11           | 0             |
| `finance/recurrences.ts`     | 68.3%  | 388        | 265        | 106          | 17            |
| `people/cadence.ts`          | 72.6%  | 62         | 45         | 17           | 0             |
| `finance/reports.ts`         | 73.5%  | 340        | 250        | 73           | 17            |
| `finance/balances.ts`        | 75.0%  | 316        | 237        | 72           | 7             |
| `habits/schedule.ts`         | 75.9%  | 83         | 63         | 17           | 3             |
| `travel/budget.ts`           | 76.3%  | 76         | 58         | 14           | 4             |
| `calendar-time.ts`           | 78.9%  | 223        | 176        | 33           | 14            |
| `finance/budgets.ts`         | 80.5%  | 164        | 132        | 25           | 7             |
| `dreams/horizon.ts`          | 80.9%  | 110        | 89         | 14           | 7             |
| `finance/months.ts`          | 81.2%  | 96         | 78         | 16           | 2             |
| `travel/rates.ts`            | 81.7%  | 60         | 49         | 11           | 0             |
| `people/contact.ts`          | 81.7%  | 93         | 76         | 16           | 1             |
| `habits/stats.ts`            | 83.7%  | 375        | 314        | 57           | 4             |
| `goals/progress.ts`          | 83.8%  | 266        | 223        | 33           | 10            |
| `travel/dates.ts`            | 84.7%  | 72         | 61         | 10           | 1             |
| `finance/card.ts`            | 88.1%  | 126        | 111        | 15           | 0             |
| `finance/money.ts`           | 89.3%  | 112        | 100        | 11           | 1             |
| `projects/progress.ts`       | 95.5%  | 110        | 105        | 5            | 0             |
| `travel/status.ts`           | 97.1%  | 34         | 33         | 1            | 0             |
| `dreams/revisit.ts`          | 100.0% | 11         | 11         | 0            | 0             |
| `dreams/status.ts`           | 100.0% | 32         | 32         | 0            | 0             |
| `projects/roles.ts`          | 100.0% | 25         | 25         | 0            | 0             |
| `projects/status.ts`         | 100.0% | 33         | 33         | 0            | 0             |

Os arquivos abaixo de 70% são os primeiros candidatos a testes melhores: `finance/categories.ts`, `recurrence.ts`, `people/dates.ts`, `finance/account-balance.ts` e `finance/recurrences.ts`. Uma alteração sobrevivente pode ser equivalente ao código original; cada uma precisa ser lida antes de virar teste.

Depois dos testes novos e da correção do `nextAfter` (PR #16), os quatro arquivos atacados foram medidos de novo, na mesma configuração:

| Arquivo                      | Antes | Depois | Sobreviveram | Sem cobertura |
| ---------------------------- | ----- | ------ | ------------ | ------------- |
| `recurrence.ts`              | 63.8% | 75.4%  | 131          | 23            |
| `finance/categories.ts`      | 63.0% | 83.3%  | 11           | 7             |
| `finance/account-balance.ts` | 67.6% | 100.0% | 0            | 0             |
| `finance/recurrences.ts`     | 68.3% | 76.5%  | 78           | 13            |

`people/dates.ts` (66.8%) não foi atacado. A nota geral não foi recalculada.

Se o Stryker for interrompido, `.stryker-tmp` fica com junções para o `node_modules` real. Remova as junções antes de apagar a pasta.
