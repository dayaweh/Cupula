# Cartão de embarque · Próxima viagem

Protótipo estático da pista P (fase 8, seção 9.1). É a prancha de aprovação do cartão
"Próxima viagem" da Início: quatro estados, dois temas e a medida de 360 px. O cartão real da F6
reproduz este desenho com componentes do `packages/ui`; o Ateliê continua sendo a direção.

## O que a página mostra

| #   | Estado                   | O que muda em relação ao cartão base                                                             |
| --- | ------------------------ | ------------------------------------------------------------------------------------------------ |
| 01  | Antes da viagem, claro   | contagem "faltam 12 dias", próxima reserva "Voo TP 82 · 03/03 · 22:40" e anel da Mala em 7 de 12 |
| 02  | O mesmo cartão no escuro | `data-tema="escuro"` no palco; nada é invertido à mão, tudo vem dos tokens                       |
| 03  | Durante a viagem         | a contagem vira "dia 3 de 7" e o canhoto mostra o roteiro de hoje com três itens e horário       |
| 04  | Sem viagem marcada       | "Que tal Kyoto?" no lugar do destino, linha tracejada até um pino e o botão "Planejar viagem"    |
| 05  | Em 360 px                | as quatro variantes empilhadas numa coluna de 360 px, com o cartão a 324 px                      |

Sem viagem e sem lugar em "Quero conhecer" o cartão não aparece (contrato 7.11); por isso não há uma
quinta variante.

## Conceito

Um cartão de embarque de papel, não um card de produto. A capa é uma faixa de aquarela no topo, com
véu água-marinha; o destino em letras de sinalização; a contagem em peças de painel de aeroporto; o
canhoto separado por picote. Tudo que parece impresso (rótulos, código, datas) é texto real; o
picote, o avião e as peças são desenho.

O cartão tem um só momento de cor forte (as peças do painel, em `--viagens-tinta`) e um só momento de
imagem (a capa). O resto é papel, tinta e linhas — de propósito.

## Tokens

Nenhuma cor fora de `../atelie/tokens.css`. O arquivo de estilos importa os tokens com
`@import url("../atelie/tokens.css")`, então as fontes continuam vindo de `../atelie/fonts/`.

| Uso                 | Token                                                                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| papel da página     | `--papel`, `--papel-fundo`                                                                                                               |
| cartão              | `--superficie`, `--superficie-2`, `--linha`, `--linha-forte`                                                                             |
| tinta               | `--tinta`, `--tinta-2`, `--tinta-3`                                                                                                      |
| área Viagens        | `--viagens-suave` (véu, trilho do anel), `--viagens-meio` (anel), `--viagens-tinta` (rótulos, peças)                                     |
| peças do painel     | `--viagens-tinta`, `--viagens-suave`, `--codigo-fundo`, `--tinta`                                                                        |
| capa                | `--aguada-agua`, `--aguada-nevoa`, `--aguada-salvia`, `--aguada-pessego`, `--aguada-ambar`, `--aguada-rosa`, `--aguada-sol`, `--pessego` |
| link e botão        | `--acao`, `--acao-forte`, `--sobre-acao`, `--acao-tinta`                                                                                 |
| grão, sombra e foco | `--grao`, `--sombra-1`, `--sombra-2`, `--relevo`, `--foco`                                                                               |

As peças do painel usam `light-dark(--viagens-tinta, --codigo-fundo)` no fundo e
`light-dark(--viagens-suave, --tinta)` no dígito: no claro, água-marinha profundo com dígito claro; no
escuro, grafite com dígito creme. É a mesma leitura de painel nos dois temas, sem cor fixa.

O véu é `--viagens-suave` a `opacity: .68`, com máscara que vai de sólida no topo (onde ficam os
rótulos) a transparente a 97%. A capa também tem máscara (sólida até 56%) para derreter no papel.

## Tipografia

- **Código do destino** (`LIS`): Figtree, 640, `clamp(2.9rem, 15cqw, 4.2rem)`, `line-height: .78`,
  `letter-spacing: -.035em`. A sinalização do aeroporto pede sans, não serifa.
- **Cidade e nome da viagem**: Fraunces com `--fraunces-eixos` (SOFT 100, WONK 0), 14 px e 14 px.
- **"faltam" / "dia"**: Fraunces itálico, 17 px, em `--tinta-2`. É o único itálico do cartão.
- **"dias" / "de 7"**: Figtree 15 px.
- **Rótulos** ("PRÓXIMA VIAGEM", "PRÓXIMA RESERVA", "MALA"): Figtree 11 px, 620, caixa alta,
  `letter-spacing: .09em`. É tipografia de bilhete, não _eyebrow_ decorativo: nomeia o campo.
- **Números**: `font-variant-numeric: tabular-nums lining-nums` (classe `.num`).
- **Título da página e "Que tal Kyoto?"**: Fraunces; o nome do lugar a 2,35–3,05 rem.

## Medidas

- Cartão: largura máxima 460 px (o palco largo), 324 px na coluna de 360; raio 20 px; borda 1 px.
- Capa: `aspect-ratio: 480 / 170` (cerca de 163 px de altura a 460 e 115 px a 324), mínimo de 112 px.
- Respiro horizontal do corpo: 22 px; abaixo de 380 px de cartão, 16 px (container query).
- Peças: 39,2 × 51,2 px, dígito 32 px, raio 7 px, vão 4 px; abaixo de 380 px, 35,2 × 48 e dígito 28,8 px.
- Picote: 2 px tracejado (`--linha-forte`); recortes de 24 px de diâmetro, metade para fora de cada
  borda, preenchidos com a cor do palco (`--fundo-palco`) para parecer corte de papel.
- Anel: SVG de 56, r = 24, traço 4,5; 52 px (46 px abaixo de 380). O valor fica em texto ao lado,
  nunca dentro do SVG, porque o anel gira −90°.
- Rodapé: nome e datas empilhados à esquerda, link à direita; 10 px de altura de respiro.
- Página: 1120 px de largura máxima, pranchas em 2 colunas acima de 900 px, coluna única abaixo.

## Movimento

- **Peças**: ao carregar, a metade de cima de cada peça cai de `rotateX(-91deg)` até 0 em 620 ms com
  `cubic-bezier(0.5, 0.05, 0.6, 1)`, com um excesso de 3° a 62% do caminho. Atraso de 0 e 100 ms por
  peça (as contagens usam no máximo duas peças). A metade de baixo fica parada; o vão central é uma
  linha de 1 px.
- **Anel**: o arco desenha de 0 até 7/12 em 900 ms (`stroke-dashoffset` de 150,8 para 62,83).
- **`prefers-reduced-motion: reduce`**: nenhuma das duas animações roda e o botão de repetir some. O
  conteúdo continua inteiro, só estático.
- O JavaScript é opcional: só liga a classe `.vira` (e o botão "Repetir a virada das peças", que é
  ferramenta de bancada, não do produto). Sem JS, as peças mostram os dígitos parados.

## Acessibilidade

- A contagem é `role="img"` com `aria-label` completo: "Faltam 12 dias para a viagem a Lisboa" e
  "Dia 3 de 7 da viagem". A F6 precisa do plural certo: "falta 1 dia" / "faltam 12 dias".
- O anel é `role="img"` com "Checklist Mala: 7 de 12 itens prontos"; o texto visível "7 de 12" é texto
  real (fica oculto do leitor só porque o rótulo do anel já diz o mesmo).
- O destino, as cidades, a reserva, o roteiro, o nome da viagem e as datas são texto, não imagem.
- O cartão é um `article` com `aria-label` do nome da viagem; o link "Abrir viagem" tem
  `aria-label="Abrir viagem …"`. O avião, a linha, o picote e a capa são `aria-hidden`.
- Contraste AA pelos pares medidos no Ateliê: tinta no cartão 15,2:1 / 12,9:1; tinta-2 8,3 / 8,5;
  tinta-3 6,1 / 5,9; viagens-tinta sobre viagens-suave 7,5 / 8,1; ação 6,6 / 9,4. O véu mistura
  `--viagens-suave` com a aquarela clara, então o rótulo do topo fica em cerca de 7:1 nos dois temas.
- Nada é só cor: o status tem texto ("Reservada", "Em andamento", "Na lista"), o progresso tem
  "7 de 12", o destino tem nome e código. Foco visível em tudo (`--foco`, 2 px).
- Só há _hover_ no link e no botão; o cartão não finge ser clicável.

## Para a F6

- Fonte dos dados: `GET /travel/trips/overview` (`TravelOverview`) já entrega `next`, `current` e
  `wish`, com `destinationCode`, `daysUntil`, `dayNumber`, `totalDays`, `nextReservation`,
  `checklist` e `coverFileId`. Use esses campos; não recalcule status nem contagem na tela.
- Capa: `<img>` da rota de arquivo (`GET /files/:id`) com texto alternativo (legenda da foto ou
  "Foto 3 de 12") e `object-fit: cover`; o véu é o gradiente de `--viagens-suave` por cima. Nenhuma
  imagem de fundo além da capa (9.1).
- A capa deste protótipo é um SVG local de Lisboa e outro de Kyoto; no app é a foto escolhida da
  galeria. Mantenha a proporção e a máscara.
- Componentes sugeridos: `BoardingPass` (artigo), `SplitFlap` (as peças, com `role="img"` e o rótulo),
  `ProgressRing` (anel com `aria-label`), `Perforation` (picote), `TodayItinerary` (canhoto em curso).
  Os valores chegam prontos; o componente só formata.
- A F6 deve reproduzir as medidas acima com os tokens e sem `style=` de cor. As peças precisam do
  `light-dark(...)` para não ganharem cor fixa.

## Lacunas do contrato encontradas

1. **Roteiro de hoje**: a variante "durante" mostra até 4 itens com hora (7.11), mas
   `TravelOverviewTrip` não carrega os itens do dia. A F6 precisa de uma segunda leitura
   (`GET /travel/trips/:id/itinerary`) ou de `todayItems` no overview; a pista A decide.
2. **Origem do voo**: o cartão mostra "GRU" pequeno, mas o overview não tem a origem da próxima
   reserva. Sem `flight.origin` no overview, a saída simples é esconder o código de origem e começar a
   linha tracejada num ponto neutro (ou usar a cidade do usuário). O protótipo usa "GRU" como conteúdo.
3. **Rótulo do botão**: o contrato 7.11 diz "Criar viagem para cá" para o lugar sorteado; a tarefa
   pediu "Planejar viagem" e o protótipo mostra "Planejar viagem". A ação é a mesma (criar a viagem a
   partir do lugar); o rótulo fica para o dono aprovar.
4. **Código do destino**: o protótipo exibe "LIS" porque o contrato cita esse exemplo. No dado real,
   `destinationCode` vem do servidor; quando não houver, a F6 usa o nome da cidade em Fraunces, como
   no cartão de Kyoto. Não invente código de aeroporto no front.

## Arquivos e conferência

- `index.html`, `estilos.css` (importa `../atelie/tokens.css`), `capturas.mjs` e `capturas/`.
- Capturas: `capturas/claro.png` (1280), `capturas/escuro.png` (1280, `color-scheme: dark`) e
  `capturas/360.png` (360). Para refazer: `node design/prototipos/embarque/capturas.mjs` (Playwright
  com o Chrome instalado, sem baixar navegador).
- A página abre por `file://`, sem CDN, sem Google Fonts, sem requisição externa. O script de captura
  falha se alguma requisição sair de `file://` ou se houver erro no console.
- `npx prettier --write` foi rodado com `--ignore-path .gitignore`, porque o `.prettierignore` do
  repositório ignora `design/prototipos` de propósito.
