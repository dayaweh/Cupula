# Cúpula · direção "Ateliê"

## Conceito
Papel, cerâmica, caderno bem cuidado. Fundo creme com grão de papel quase imperceptível, cartões em branco quente, títulos em Fraunces (terminais suaves, eixo SOFT no máximo) e texto em Figtree. Os dois momentos de "uau" são o grão de papel e as capas em aquarela (manchas SVG com turbulência e desfoque, sem imagem externa). O resto é calmo de propósito.

## Paleta
- **Claro:** papel `oklch(96.6% .013 85)`, cartão `oklch(99.2% .006 88)`, ação sálvia profunda `oklch(46% .065 152)`, apoio pêssego.
- **Escuro:** grafite quente `oklch(21.5% .008 62)` (nunca preto), cartões mais claros que o fundo, sálvia clara dessaturada `oklch(80% .06 152)`. Desenhado à parte: o escuro eleva superfícies em vez de escurecê-las, pastéis ficam mais escuros e fosfóricos nas tintas de texto.
- **Áreas:** cada uma tem três tons (suave para selo/fundo, meio para barra e anel, tinta para texto/ícone). Calendário azul-névoa, Notas creme-âmbar, Finanças sálvia, Metas e Hábitos pêssego, Pessoas rosa-chá, Viagens água-marinha, Sonhos lavanda. Início e Projetos usam pedra neutra.
- Tudo em `tokens.css` com `light-dark()`; `data-tema` força o modo, sem atributo segue o sistema. Não há cor fora desse arquivo.

## Contraste medido
Script: `contraste.mjs` (scratchpad, fora do projeto). Converte OKLCH para sRGB (matriz Oklab, gama sRGB) e calcula a razão WCAG 2.x. Nenhum token fora do gamut sRGB. 64 pares com exigência, 0 falhas. Menor texto normal: 5,36:1 (claro) e 5,29:1 (escuro). Ajustes feitos por causa da medição: tons "meio" das áreas escurecidos no claro para chegar a 3:1 contra o cartão. Observação: "meio" sobre o trilho da própria área fica em ~2,5:1 no claro; o trilho é decorativo e o valor sempre aparece em número ou aria-valuenow.

| Uso | Par (texto / fundo) | Mín. | Claro | Escuro |
|---|---|---|---|---|
| texto principal no papel | `--tinta` / `--papel` | 4.5 | 14.12 ok | 14.27 ok |
| texto principal em cartão | `--tinta` / `--superficie` | 4.5 | 15.23 ok | 12.85 ok |
| texto na barra lateral | `--tinta` / `--papel-fundo` | 4.5 | 13.30 ok | 15.04 ok |
| texto secundário no papel | `--tinta-2` / `--papel` | 4.5 | 7.69 ok | 9.38 ok |
| texto secundário em cartão | `--tinta-2` / `--superficie` | 4.5 | 8.30 ok | 8.45 ok |
| texto secundário na lateral | `--tinta-2` / `--papel-fundo` | 4.5 | 7.25 ok | 9.89 ok |
| texto secundário em realce | `--tinta-2` / `--superficie-2` | 4.5 | 7.60 ok | 7.56 ok |
| texto de apoio no papel | `--tinta-3` / `--papel` | 4.5 | 5.69 ok | 6.56 ok |
| texto de apoio em cartão | `--tinta-3` / `--superficie` | 4.5 | 6.14 ok | 5.91 ok |
| texto de apoio na lateral | `--tinta-3` / `--papel-fundo` | 4.5 | 5.36 ok | 6.91 ok |
| texto de apoio em realce | `--tinta-3` / `--superficie-2` | 4.5 | 5.62 ok | 5.29 ok |
| comentário em bloco de código | `--tinta-3` / `--codigo-fundo` | 4.5 | 5.46 ok | 6.84 ok |
| código | `--tinta` / `--codigo-fundo` | 4.5 | 13.54 ok | 14.89 ok |
| texto em item pressionado | `--tinta` / `--superficie-3` | 4.5 | 12.75 ok | 9.96 ok |
| tecla (kbd) | `--tinta-2` / `--superficie-3` | 4.5 | 6.95 ok | 6.55 ok |
| rótulo de botão primário | `--sobre-acao` / `--acao` | 4.5 | 6.62 ok | 9.42 ok |
| botão primário (hover) | `--sobre-acao` / `--acao-forte` | 4.5 | 8.56 ok | 11.47 ok |
| link no papel | `--acao-tinta` / `--papel` | 4.5 | 8.07 ok | 10.65 ok |
| link em cartão | `--acao-tinta` / `--superficie` | 4.5 | 8.71 ok | 9.59 ok |
| link/menção sobre sálvia suave | `--acao-tinta` / `--acao-suave` | 4.5 | 7.32 ok | 7.89 ok |
| link em realce | `--acao-tinta` / `--superficie-2` | 4.5 | 7.98 ok | 8.58 ok |
| valor negativo em cartão | `--negativo` / `--superficie` | 4.5 | 7.33 ok | 7.95 ok |
| ícone/título do callout | `--aviso-tinta` / `--aviso-suave` | 4.5 | 7.18 ok | 8.30 ok |
| texto do callout | `--tinta` / `--aviso-suave` | 4.5 | 13.07 ok | 10.33 ok |
| número em código | `--metas-tinta` / `--codigo-fundo` | 4.5 | 7.28 ok | 11.83 ok |
| palavra-chave em código | `--acao-tinta` / `--codigo-fundo` | 4.5 | 7.74 ok | 11.11 ok |
| caixa marcada / interruptor (UI) | `--acao` / `--superficie` | 3 | 6.75 ok | 8.65 ok |
| elemento de ação no papel (UI) | `--acao` / `--papel` | 3 | 6.25 ok | 9.61 ok |
| borda de controle em cartão (UI) | `--controle` / `--superficie` | 3 | 4.20 ok | 4.33 ok |
| borda de controle no papel (UI) | `--controle` / `--papel` | 3 | 3.89 ok | 4.80 ok |
| anel de foco no papel (UI) | `--foco` / `--papel` | 3 | 5.21 ok | 10.36 ok |
| anel de foco em cartão (UI) | `--foco` / `--superficie` | 3 | 5.62 ok | 9.33 ok |
| anel de foco na lateral (UI) | `--foco` / `--papel-fundo` | 3 | 4.90 ok | 10.92 ok |
| calendario: tinta sobre suave (selo, etiqueta) | `--calendario-tinta` / `--calendario-suave` | 4.5 | 7.26 ok | 8.04 ok |
| calendario: tinta em cartão | `--calendario-tinta` / `--superficie` | 4.5 | 8.57 ok | 10.04 ok |
| calendario: tinta na lateral | `--calendario-tinta` / `--papel-fundo` | 4.5 | 7.49 ok | 11.75 ok |
| notas: tinta sobre suave (selo, etiqueta) | `--notas-tinta` / `--notas-suave` | 4.5 | 7.18 ok | 8.30 ok |
| notas: tinta em cartão | `--notas-tinta` / `--superficie` | 4.5 | 8.37 ok | 10.32 ok |
| notas: tinta na lateral | `--notas-tinta` / `--papel-fundo` | 4.5 | 7.31 ok | 12.08 ok |
| financas: tinta sobre suave (selo, etiqueta) | `--financas-tinta` / `--financas-suave` | 4.5 | 7.45 ok | 8.09 ok |
| financas: tinta em cartão | `--financas-tinta` / `--superficie` | 4.5 | 8.73 ok | 10.20 ok |
| financas: tinta na lateral | `--financas-tinta` / `--papel-fundo` | 4.5 | 7.62 ok | 11.94 ok |
| metas: tinta sobre suave (selo, etiqueta) | `--metas-tinta` / `--metas-suave` | 4.5 | 6.87 ok | 8.26 ok |
| metas: tinta em cartão | `--metas-tinta` / `--superficie` | 4.5 | 8.19 ok | 10.20 ok |
| metas: tinta na lateral | `--metas-tinta` / `--papel-fundo` | 4.5 | 7.15 ok | 11.94 ok |
| pessoas: tinta sobre suave (selo, etiqueta) | `--pessoas-tinta` / `--pessoas-suave` | 4.5 | 7.20 ok | 8.25 ok |
| pessoas: tinta em cartão | `--pessoas-tinta` / `--superficie` | 4.5 | 8.61 ok | 10.14 ok |
| pessoas: tinta na lateral | `--pessoas-tinta` / `--papel-fundo` | 4.5 | 7.52 ok | 11.86 ok |
| viagens: tinta sobre suave (selo, etiqueta) | `--viagens-tinta` / `--viagens-suave` | 4.5 | 7.50 ok | 8.06 ok |
| viagens: tinta em cartão | `--viagens-tinta` / `--superficie` | 4.5 | 8.80 ok | 10.13 ok |
| viagens: tinta na lateral | `--viagens-tinta` / `--papel-fundo` | 4.5 | 7.69 ok | 11.86 ok |
| sonhos: tinta sobre suave (selo, etiqueta) | `--sonhos-tinta` / `--sonhos-suave` | 4.5 | 7.15 ok | 8.27 ok |
| sonhos: tinta em cartão | `--sonhos-tinta` / `--superficie` | 4.5 | 8.52 ok | 10.20 ok |
| sonhos: tinta na lateral | `--sonhos-tinta` / `--papel-fundo` | 4.5 | 7.44 ok | 11.94 ok |
| neutro: tinta sobre suave (selo, etiqueta) | `--neutro-tinta` / `--neutro-suave` | 4.5 | 7.40 ok | 7.78 ok |
| neutro: tinta em cartão | `--neutro-tinta` / `--superficie` | 4.5 | 9.03 ok | 9.66 ok |
| neutro: tinta na lateral | `--neutro-tinta` / `--papel-fundo` | 4.5 | 7.89 ok | 11.31 ok |
| calendario: preenchimento de barra/anel (UI) | `--calendario-meio` / `--superficie` | 3 | 3.02 ok | 5.95 ok |
| notas: preenchimento de barra/anel (UI) | `--notas-meio` / `--superficie` | 3 | 3.13 ok | 6.83 ok |
| financas: preenchimento de barra/anel (UI) | `--financas-meio` / `--superficie` | 3 | 3.07 ok | 6.07 ok |
| metas: preenchimento de barra/anel (UI) | `--metas-meio` / `--superficie` | 3 | 3.13 ok | 6.48 ok |
| pessoas: preenchimento de barra/anel (UI) | `--pessoas-meio` / `--superficie` | 3 | 3.14 ok | 6.19 ok |
| viagens: preenchimento de barra/anel (UI) | `--viagens-meio` / `--superficie` | 3 | 3.09 ok | 6.25 ok |
| sonhos: preenchimento de barra/anel (UI) | `--sonhos-meio` / `--superficie` | 3 | 3.11 ok | 6.25 ok |

## O que eu mudaria com mais tempo
- Testar o grão e as aquarelas em telas de baixa qualidade e em impressão; hoje o grão é um filtro SVG fixo (custo de pintura a medir).
- Capa de nota com seletor de aquarelas (hoje uma só, estática).
- Estados vazios, carregando e erro; arrastar para reordenar tarefas.
- Fraunces variável completa pesa ~120 KB por estilo: gerar subset só com os eixos usados.
- Testar em leitor de tela de verdade e ajustar a paleta de comandos (hoje links filtrados, não combobox completo).
- Ícones de cada área com um traço mais autoral.
