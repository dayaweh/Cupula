# Quadro dos Sonhos · prancha da pista P (fase 9)

Protótipo estático da pista P (contrato `docs/contratos/fase-9.md`, seção 9.1). É a prancha de
aprovação das oito telas do Quadro dos Sonhos: quatro delas também no escuro, o mosaico e o cartão
da Início em 360 px, e o seletor com "Recursos online" desligado ao lado do ligado. Abra
`index.html` direto no navegador; não há build, servidor nem rede.

A direção é o Ateliê. Os tokens e as fontes vêm de `../atelie/tokens.css` (importado, não copiado), e
a cor da área é a lavanda `--sonhos-*`. O que este protótipo acrescenta são as **cenas fictícias**
(SVG local) e as **três lavagens do Jardim** para o fundo lavanda. Nenhuma cor de interface é fixa.

## O que a página mostra

| #   | Amostra            | Tema   | Medida  | O que aprova                                                                  |
| --- | ------------------ | ------ | ------- | ----------------------------------------------------------------------------- |
| 01  | Área livre         | claro  | 1280 px | barra em duas faixas, 6 cartões girados, frase-título, frase, imagem, seleção |
| 02  | Área livre         | escuro | 1280 px | o mesmo desenho com a luz trocada pelos tokens                                |
| 03  | Fundos do quadro   | claro  | 1280 px | papel, lavanda, céu da noite, névoa e a imagem da pessoa com o véu            |
| 04  | Mosaico            | claro  | 1280 px | 4 colunas, 9 itens e o menu de um cartão aberto                               |
| 05  | Mosaico            | escuro | 1280 px | o mesmo mosaico no escuro                                                     |
| 06  | Mosaico            | claro  | 360 px  | 2 colunas, os mesmos 9 itens                                                  |
| 07  | Detalhe do sonho   | claro  | 1280 px | imagem e crédito, ficha, sete ações, Caminho e sugestão                       |
| 08  | Detalhe do sonho   | escuro | 1280 px | o mesmo detalhe no escuro                                                     |
| 09  | Mural "Realizados" | claro  | 1280 px | linha do tempo por ano, "como foi" e "Levar de volta"                         |
| 10  | Seletor de imagem  | claro  | 1280 px | as três abas, a busca com autor e licença, e o aviso de desligado             |
| 11  | Cartão da Início   | claro  | 380 px  | "Do Quadro dos Sonhos" com véu lavanda                                        |
| 12  | Cartão da Início   | escuro | 380 px  | o mesmo cartão no escuro                                                      |
| 13  | Cartão da Início   | claro  | 360 px  | o cartão a 328 px com o contexto da Início                                    |
| 14  | Exportar           | claro  | 1280 px | papel de parede 9:16, recorte, prévia e rodapé de crédito                     |

Não há uma tela separada para os diálogos "Novo sonho", "Novo quadro", "Fundo", "Transformar em…",
"Ligar a…", "Trazer de Viagens", "Copiar para…" e "Marcar como realizado": eles foram pedidos em
outras pistas ou em telas próprias do contrato, e aqui só o seletor e o exportar eram prancha.

## Conceito

Um mural de papel, não um dashboard. Os cartões são fotos coladas com um respiro de papel em volta,
giro pequeno e sombra em duas camadas. O vazio também é material: o fundo de papel com grão e a
lavanda guardam a sensação de caderno. O momento de cor forte é a área (lavanda), e o momento de
imagem é o cartão. O resto é tinta, linha e serifa.

As frases soltas e os títulos são texto de verdade, não adesivo decorativo: a frase-título usa a
serifa grande do Ateliê e a frase curta usa o itálico. Nenhum texto vira imagem.

## Tokens e cores

Nada de interface fora de `../atelie/tokens.css`.

| Uso                       | Tokens                                                                                                                      |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| página e superfícies      | `--papel`, `--papel-fundo`, `--superficie`, `--superficie-2`, `--superficie-3`                                              |
| linhas e texto            | `--linha`, `--linha-forte`, `--controle`, `--tinta`, `--tinta-2`, `--tinta-3`                                               |
| área Sonhos               | `--sonhos-suave` (selo, trilho, véu), `--sonhos-meio` (alças, barra, borda ativa), `--sonhos-tinta` (texto e ícone)         |
| ação                      | `--acao`, `--acao-forte`, `--sobre-acao`, `--acao-tinta`                                                                    |
| sombra, grão e foco       | `--sombra-1`, `--sombra-2`, `--sombra-3`, `--relevo`, `--grao`, `--foco`                                                    |
| cenas (só ilustração)     | `--c-*`, definidos em `estilos.css` em `light-dark()`; pedra, mar, serra, noite, aurora, madeira, lavanda, foto da pessoa   |
| fundo lavanda (do Jardim) | `--lavanda-fundo-1/2/3`, as três lavagens do Jardim reproduzidas como tokens locais (lavanda `oklch(92,5% 0,035 295)` etc.) |

Os `--c-*` são deliberadamente separados: servem às ilustrações e **não** devem vazar para
componentes de interface. O fundo lavanda não usa `--c-*`; usa as lavagens, em claro e escuro.

O contraste dos pares de interface é o já medido no Ateliê (`NOTAS.md` de lá): tinta no cartão
15,2:1 no claro e 12,9:1 no escuro, tinta-3 6,1/5,9, `--sonhos-tinta` sobre `--sonhos-suave`
7,15/8,27, ação 6,62/9,42, foco acima de 3:1. O protótipo não introduz par de texto novo.

## Tipografia

- **Título da página**: Fraunces 52 px, peso 560, `--fraunces-eixos` (SOFT 100, WONK 0),
  `letter-spacing: -0,025em`.
- **Frase-título do mural**: Fraunces 38 px, peso 600, linha 1,04, `-0,025em`. O trecho "da casa"
  ganha um marca-texto de `--sonhos-suave` (gradiente de 54% a 92% da altura), não uma pílula.
- **Frase curta**: Fraunces itálico 21 px, peso 420, linha 1,35, em `--tinta-2`.
- **Título do cartão**: Fraunces 15,5 px, peso 540, linha 1,22. No mosaico de 360, 13 px.
- **Título do item-frase no mosaico**: 26 px; na coluna de 360, 18 px.
- **Título do detalhe**: Fraunces 38 px, peso 600, linha 1,04; a frase do sonho a 20 px itálico.
- **Cartão da Início**: frase em Fraunces itálico 20 px (17,5 px em 360), linha 1,32–1,34.
- **Rótulos e meta**: Figtree 11–13 px, 420–560. O "Principal" e o "a caminho" são 10,5 px, peso
  forte; não são caixa alta, para não virar _eyebrow_.
- **Números**: `.num` com `tabular-nums lining-nums` em horizontes, percentuais, datas, medidas e
  nomes de arquivo.

## A área livre

### Barra

Duas faixas dentro da tela, não duas barras de app:

- **Faixa 1 (56 px)**: seletor do quadro (38 px de altura, com selo lavanda, nome em Fraunces 15 px,
  selo "Principal" e chevron), alternância "Área livre / Mosaico" (30 px de pílula por item, fundo
  `--superficie-2`, ativo em `--superficie`), "Novo sonho" (botão de ação, 32 px), "Fundo",
  "Exportar", "Desfazer" e "Refazer" (34 px, texto 13 px).
- **Faixa 2 (42 px, `--superficie-2`)**: "Adicionar frase", "Adicionar imagem", "Trazer de Viagens"
  à esquerda; "Ver como mosaico" (link sublinhado, sempre visível), o zoom "− 100% +" e "Ajustar à
  tela" à direita.
- No mosaico, a faixa 1 perde "Desfazer/Refazer", como manda 7.3. A faixa 2 vira a contagem
  "9 itens · 6 sonhos", a dica de reordenação e "4 colunas".
- Em 360, a barra tem 52 px: seletor compacto, "+" e a alternância em duas colunas de 38 px.

### Canvas e cartões

O canvas é 1280 × 700, com o papel `--papel` e uma grade de 120 px a 22% (só textura; o Konva não
precisa desenhá-la).

| Item                 | x    | y   | largura | giro  | z   |
| -------------------- | ---- | --- | ------- | ----- | --- |
| frase-título         | 96   | 46  | 340     | −1,5° | 2   |
| frase curta          | 102  | 178 | 250     | +1,2° | 1   |
| Morar perto de farol | 508  | 38  | 204     | +4,5° | 2   |
| Aurora na Patagônia  | 748  | 54  | 216     | −6,5° | 1   |
| Ateliê com janela    | 1006 | 34  | 198     | +7°   | 2   |
| Casa de pedra        | 118  | 390 | 256     | −3,5° | 4   |
| Aprender a velejar   | 470  | 340 | 198     | −8°   | 3   |
| lavanda (imagem)     | 706  | 348 | 176     | +3,5° | 1   |
| Meia maratona        | 946  | 352 | 224     | +2,5° | 2   |

O giro fica entre −8° e +8°, um por cartão, para o mural não ficar em grade. A imagem é 4:3, com
raio de 7 px dentro do cartão; o cartão tem 7 px de papel em volta, raio 12, borda de 1 px
`--linha` e `--sombra-2` (duas camadas). O hover sobe para `--sombra-3`, sem mexer no giro.

- **Título**: 2 linhas no máximo na largura do cartão; quebra com `text-wrap: pretty`.
- **Linha de meta**: área em `--sonhos-tinta` (peso 560), ponto separador e horizonte em `--tinta-3`.
- **Selo "a caminho"**: adesivo de 22 px de altura, 10,5 px, raio 5, sobre a imagem, a 13 px do
  canto, girado −2° e com `--sombra-1`. Só o cartão que está a caminho.
- **Progresso**: uma linha, trilho de 4 px em `--sonhos-suave`, preenchimento em `--sonhos-meio` e
  o texto "meta 40%" em 11 px `--tinta-2`. A barra tem `aria-hidden`; o número é texto.

### Seleção

- Contorno de 1,5 px `--sonhos-meio`, `outline-offset: 5px`.
- Quatro alças de 10 × 10 px, borda de 1,5 px, fundo `--superficie`, a 11 px para fora dos cantos.
- Alça de girar de 22 px, a 45 px acima do topo, com uma linha de 13 px; o ícone é o `i-girar`.
- Mini-barra em espaço de tela (não gira com o cartão), em (118, 292), com quatro itens de 30 px:
  "Trazer para frente", "Enviar para trás", "Apagar" e "Abrir". Fundo `--superficie`, borda
  `--linha`, raio 10 e `--sombra-2`. Sem seta: é uma barra flutuante, como o Transformer do Konva.
- A barra fica acima da alça de girar; nada se sobrepõe. O `Abrir` desta amostra leva ao detalhe.

### Composição de imagem

As ilustrações são `symbol` SVG locais, usados com `<use>` e dimensionados por CSS. Cada cena tem
paleta própria em `--c-*` com `light-dark()`, então o escuro troca a luz sem filtro por cima. As
cenas não têm texto, pessoas reais, marca ou URL.

## Mosaico

- **1280 px**: 4 colunas de 289 px, `column-gap: 20px`, `padding: 24px 32px`; cada item tem
  `break-inside: avoid` e 20 px de margem inferior. A ordem é a de `mosaic_position`; aqui o texto
  flui nas colunas.
- **360 px**: 2 colunas de 162 px, gap e padding de 12 px; margem de 12 px por item. O cartão
  reduz o título para 13 px, a linha para 10 px e o menu para 26 → 22 px.
- **Cartão**: o mesmo desenho, sem alças. O botão de menu (26 × 26, três pontos, borda
  `--linha-forte`, fundo `--superficie`) fica a 11 px do canto; o menu tem 192 px, raio 10,
  `--sombra-3`, e quatro itens de 12 px: "Abrir", "Mover para…", "Tirar do quadro", "Apagar".
  O menu do cartão da aurora está aberto para a aprovação, com `aria-expanded="true"`.
- **Itens soltos**: a frase-título vira cartão de papel (18 px de padding, 26 px de serifa, −1°),
  a frase curta é um bloco itálico de 19 px, e a imagem decorativa é um cartão de 74% da coluna
  (66% em 360), para não competir com os sonhos.
- **Fim do quadro**: linha de 11 px `--tinta-3` com "Fim do quadro · 9 itens".
- O menu e os cartões são focáveis; o `aria-label` completo de cada cartão é o do contrato
  ("Casa de pedra com vista para o mar, sonho, a caminho, meta 40%, 2027").

## Fundos e véu

- **Papel**: `--papel` + grão de ruído (SVG em `data:image/svg+xml`, 180 px, opacidade 14%). No
  escuro, o grão é branco (token `--ruido-claro`), não uma inversão do claro.
- **Lavanda**: as três lavagens do Jardim em `--lavanda-fundo-1/2/3`, com dois radiais por cima:
  lavanda no canto superior esquerdo, pêssego no inferior direito e a diagonal lavanda › rosa ›
  pêssego. No escuro, são `oklch(30% 0,04 …)`, não o mesmo tom invertido.
- **Céu da noite**: gradiente de `--c-noite/2/3` + estrelas em SVG estático (26 pontos e uma lua);
  nenhuma imagem baixada.
- **Névoa**: SVG de 900 × 560 com quatro camadas (longe, média, faixa de bruma e perto), do mesmo
  espírito do protótipo Névoa.
- **Sua imagem**: palco 16:10, imagem `slice`, véu `--sonhos-suave` a **0,55** e um cartão real por
  cima. O cartão mantém a leitura; a frase "O texto continua legível sobre o véu." fica no próprio
  véu. O número é o deste exemplo: a F3/F5 não usa 0,55 fixo, e sim `veilAlpha(meanLuminance,
textLuminance)` de `dreams/contrast.ts`, entre **0,35 e 0,70**, até o texto chegar a **4,5:1**
  (contrato 2.4). O véu vai junto na exportação.
- As cinco opções são mostradas em miniaturas de 4:3 com dois cartões de papel; o "Sua imagem" ocupa
  a linha inteira para o cartão e o texto caberem sem aperto.

## Detalhe do sonho

- Grade de 1,06fr / 1fr, gap de 40 px, padding de 32 px 40 px. Imagem 4:3, raio 16, borda
  `--linha`, `--sombra-2`; o crédito do Openverse vem em 12 px logo abaixo ("Foto: Ana Lima ·
  CC BY 4.0 · ver origem", com links externos reais no app) e o aviso "Confira a licença antes de
  publicar." em 11 px.
- Título a 38 px; frase a 20 px itálico; ficha em três colunas (horizonte, área, status) e as tags
  na linha de baixo. Tags: `--sonhos-suave` com texto `--sonhos-tinta`, raio 5, 12 px.
- As sete ações ficam num _wrap_ de 6 px de vão: "Editar" (ação), "Transformar em…", "Ligar a…",
  "Marcar como realizado", "Pôr no quadro…", "Copiar para…" e "Apagar" (texto negativo).
- **Caminho**: uma meta com 40% (trilho de 6 px, "R$ 18.000 de R$ 45.000") e uma viagem com o chip
  "planejando" ("Sintra, Portugal · setembro de 2027 · 9 dias"), cada uma com "desligar".
- **Sugestão**: faixa lavanda de 55% sobre `--superficie`, borda `--sonhos-suave`, estrela, a frase
  "Você concluiu a meta “Juntar a entrada”. Marcar como realizado?" e os botões "Marcar" e
  "Agora não".
  - Nota de montagem: a mesma prancha mostra a meta a 40% e a sugestão juntas só para o componente
    ser aprovado. No app a sugestão só aparece com uma ligação **cumprida** (2.6); a F2/F5 deve
    manter essa regra.
- Ao lado: "Aparece em" (Meu quadro com o selo Principal, Família) e "Nota" (o link da nota ligada).
  No app, o painel lateral substitui a página quando o detalhe abre sobre o quadro.

## Mural "Realizados"

- Cabeçalho com o título a 40 px, a contagem **em texto** ("5 sonhos realizados") e dois filtros
  (cúpula e área).
- Linha do tempo: coluna de 86 px para o ano, régua de 1 px `--linha-forte` e cartões à direita. O
  ano é Fraunces 32 px em `--sonhos-tinta`; cada cartão tem um ponto de 9 px `--sonhos-meio` com
  anel de 4 px do fundo.
- Cartão: 186 px de foto (4:3, raio 9) e o texto com data (11 px lavanda), título (18 px), "como
  foi" (13 px) e as ações. O chip "realizado" tem o check; "Levar de volta" é um botão calmo de
  30 px. Dois anos (2026 e 2025), cinco sonhos no total, todos visíveis.
- O realizado sai do quadro ativo, mas a geometria fica guardada: a amostra diz isso na nota.

## Seletor de imagem

- Diálogo de 716 px com as três abas ("Do computador", "Fotos do app", "Buscar online"), 38 px de
  altura, sublinhado de 2 px `--sonhos-meio` na ativa.
- **Do computador**: área tracejada, "Arraste uma foto aqui" e o limite "PNG, JPG ou WEBP · até
  15 MB · reduzida a 2 560 px".
- **Fotos do app**: grupos "Viagens" e "Notas", três fotos cada, com o nome embaixo; a nota lembra
  que a foto é sempre copiada.
- **Buscar online**: campo com Enter/Buscar, a nota "Só CC0, CC BY e CC BY-SA · filtro adulto
  sempre ligado · resultados do Openverse", grade de 3 × 2 e, em cada resultado, **autor e licença
  em texto** (12 px e 11 px). O escolhido tem contorno de 2 px e o selo "selecionada". O rodapé
  tem "Mais resultados", "Página 1 de 5", "Cancelar" e "Usar imagem".
- **Desligado**: a mesma janela ao lado, com "Buscar online" selecionado e o aviso "Busca de
  imagens desligada nos Ajustes" (ícone de busca riscado), a explicação de "Recursos online" e
  "Abrir Ajustes". Nenhuma requisição acontece.
- No app, as miniaturas chegam pelo repasse do servidor (`/dreams/openverse/:id/thumb`), e a imagem
  escolhida é baixada, reduzida e cifrada. Aqui são SVG fictícios; nenhuma imagem vem da internet e
  os créditos são inventados para o desenho.

## Cartão da Início

- Cartão de 380 px (328 px na coluna de 360), fundo `--superficie`, raio 20, borda `--linha`,
  `--sombra-2` + `--relevo`, 8 px de papel em volta.
- Imagem 4:3 com raio 12 e **véu lavanda** em gradiente (10% de `--sonhos-meio`, 30% e 58% de
  `--sonhos-suave`). O véu é mais leve que o do fundo do quadro de propósito: aqui a foto é o
  conteúdo do cartão e precisa aparecer. A imagem tem texto alternativo.
- Texto com 12 px de respiro: a frase em Fraunces itálico 20 px (a frase exata do pedido), o rótulo
  "Quadro dos Sonhos · 2027" com o selo de 22 px e o link "Ver quadro" à direita.
- No escuro, a cena baixa a luz e o véu fica mais profundo; nada é invertido à mão.
- Na Início real, o cartão entra **depois** de `TodayTrip` (7.7), com o sonho do dia vindo do quadro
  principal pessoal. Sem candidato, não aparece.

## Exportar

- Diálogo de 900 px sobre a área livre esmaecida (a miniatura do quadro fica atrás, a 0,42).
- **Quadro inteiro**: estimativa mostrada "≈ 3 924 × 2 304 px" — o retângulo dos itens (1 308 × 768)
  com margem de 64 px e `pixelRatio` 3. O teto de 8 000 px no maior lado é do Konva (2.15).
- **Papel de parede**: 16:9 (3 840 × 2 160) e 9:16 (2 160 × 3 840); o 9:16 está selecionado.
- **Recorte**: retângulo de 148 × 264 (9:16) sobre a área livre de 292 px de altura, com as quatro
  alças, o rótulo da medida e o resto escurecido. Arrastável no app; no celular, centralizado.
- **Prévia**: 196 × 348, com o recorte, dois cartões e o rodapé "Imagens: Ana Lima (CC BY 4.0),
  Tomás Reis (CC BY-SA 4.0), +1" em 8 px, sobre `--tinta` a 66% e texto `--papel`.
- **Rodapé de crédito**: corta em 3 autores e "+N"; quando há mais de 3, a lista completa vai num
  `.txt` ao lado. CC0 aparece se houver autor. Por decisão 2.15, a exportação é no navegador e não
  cria link público; o arquivo é `quadro-<nome>-<AAAA-MM-DD>.png`, por `blob:`.
- O rodapé do diálogo diz "Nada é enviado ao servidor." e o botão final é "Baixar PNG".

## Acessibilidade

- Todo texto é texto real (inclusive as datas, os horizontes, os créditos e os números); os SVG
  decorativos são `aria-hidden`; os cartões têm `aria-label` completo e são focáveis.
- Foco visível em tudo (`--foco`, 2 px). As abas são `role="tablist"`, com `aria-selected`,
  `tabindex` e setas esquerda/direita; os painéis são `role="tabpanel"` e o `hidden` acompanha a
  aba (o JS mínimo só faz isso).
- O botão de menu do mosaico tem `aria-haspopup="menu"` e `aria-expanded`; o menu aberto é
  `role="menu"` com `role="menuitem"`.
- Nenhuma informação só por cor: status e licença são texto; o progresso tem "meta 40%" e "40%".
- A área livre do app será `aria-hidden` com o mosaico como equivalente e o link "Ver como
  mosaico" sempre visível — na prancha o link está na faixa 2 e os cartões são focáveis para a
  revisão de foco.
- O "Pular para o conteúdo" existe e funciona; o script de captura o esconde só nos PNGs, porque
  um elemento `fixed` aparece no recorte de cada amostra.

## Capturas e conferência

- `capturas.mjs` abre `index.html` por `file://`, espera `document.fonts.ready` e fotografa cada
  `figure` (rótulo incluso) em `capturas/`. São **14 PNGs**, abaixo do teto de 16:
  `01-area-livre-claro`, `02-area-livre-escuro`, `03-fundos`, `04-mosaico-1280`,
  `05-mosaico-escuro`, `06-mosaico-360`, `07-detalhe-claro`, `08-detalhe-escuro`, `09-realizados`,
  `10-seletor`, `11-inicio-claro`, `12-inicio-escuro`, `13-inicio-360` e `14-exportar`.
- Para refazer: `node design/prototipos/sonhos/capturas.mjs` (Playwright do repositório, Chrome
  instalado, sem baixar navegador). O script falha se alguma requisição sair de `file://`, se
  houver erro no console ou se o conteúdo estourar a moldura; imprime as medidas e as fontes.
- Conferido: Figtree, Fraunces e o itálico carregam das fontes do Ateliê; zero requisições
  externas; zero erros de console; nenhuma tela estoura; a página não tem ids repetidos; todos os
  31 cartões `.sonho` têm `aria-label`; 208 elementos focáveis.
- `npx prettier --write` com `--ignore-path .gitignore`, porque o `.prettierignore` do repositório
  ignora `design/prototipos` de propósito.

## Para a F3, a F5 e a F6

- **F3 (mosaico, seletor, fundo e véu)**: reproduzir as colunas, os cartões e o menu com componentes
  do `packages/ui`; o CSS columns é o do contrato. O seletor tem três abas e o aviso de desligado
  sem chamada de rede; o véu do fundo vem do `veilAlpha`, e o cartão da Início usa o véu mais leve
  desta prancha. As cinco opções de fundo são CSS/SVG do bundle; o fundo do usuário é o único que
  carrega arquivo.
- **F5 (área livre e exportação)**: as posições da tabela são a geometria inicial do quadro de
  demonstração, não valores de produto. O Konva desenha os cartões no chão do canvas; as alças, a
  mini-barra e a barra de zoom são sobreposição de tela. O cartão de sonho é um grupo com imagem,
  título, linha e progresso; a frase e a imagem solta são itens de `kind` próprio. O exportar usa
  o mesmo recorte 9:16 e o rodapé de 8 px; o texto do crédito vem de `credit.ts`.
- **F6 (Início, crédito e colaboração)**: o cartão "Do Quadro dos Sonhos" reproduz esta medida e
  este véu; entra depois de `TodayTrip`, mostra a frase (ou o título, sem frase) e o horizonte no
  rótulo. O crédito no detalhe é o do Openverse, com "ver origem"; na exportação, o rodapé corta em
  três e o `.txt` leva o resto.
- **O que ficou de fora**: as outras telas e diálogos da fase 9, os estados vazios/carregando/erro,
  o arrastar real, a pinça, o seletor de quadro aberto, o "Novo quadro", o "Transformar em…" e os
  ajustes do sino. A prancha é de aprovação visual, não de fluxo.

## Lacunas e escolhas desta prancha

1. A sugestão de realizado aparece junto de uma meta a 40% só para mostrar o componente na mesma
   tela; no app ela depende de uma ligação cumprida (2.6). Fica registrado para o aceite.
2. O véu da "Sua imagem" é mostrado em 0,55 como exemplo; o valor real é calculado por luminância
   (0,35 a 0,70) e o protótipo não finge uma medição da foto.
3. O cartão da Início usa um véu mais leve que o do fundo (10/30/58%) para a foto não desaparecer;
   é uma decisão visual desta prancha, coerente com o `cartao--sonho` do Ateliê.
4. A grade do mural é textura de papel, não uma grade funcional do Konva; o app não precisa
   desenhá-la.
5. As cenas e os créditos são fictícios e locais. No app, miniatura, original, autor e licença vêm
   do servidor (Openverse) ou do arquivo cifrado.
6. Os tamanhos de tela: as amostras de 1280 px ficam melhores em janelas de 1 360 px ou mais; a
   página rola na horizontal em telas menores, sem esconder conteúdo.
7. A página tem 14 amostras em vez de páginas separadas; o rótulo de cada uma é o "nome da tela"
   para a revisão e para a captura.
