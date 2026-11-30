# Início, diário, revisão e "Meu ano" · prancha da pista P (fase 10)

Protótipo estático da pista P (contrato `docs/contratos/fase-10.md`, seção 9.1). É a prancha de
aprovação das sete telas da fase 10 e das variantes de tema e de largura: a Início completa com o
modo **Editar Início**, o diário do dia com o painel **"O dia"**, o calendário do diário, a revisão
semanal em cinco passos, o **"Meu ano"** e a imagem exportada nas duas proporções.

A direção é o Ateliê: papel, cerâmica e caderno bem cuidado. Os tokens e as fontes vêm de
`../atelie/tokens.css` (importado, não copiado). O clima editorial da Névoa aparece no "Meu ano":
muito ar, linhas finas e a retrospectiva tratada como revista, não como dashboard.

Abra `index.html` direto no navegador. Não há build, servidor nem rede. `prancha.js` só duplica a tela
principal nas variantes de tema e de 360 px; cada tela funciona sem ele.

## O que a página mostra

| #   | Amostra              | Tema   | Medida  | O que aprova                                                                       |
| --- | -------------------- | ------ | ------- | ---------------------------------------------------------------------------------- |
| 01  | Início               | claro  | 1280 px | saudação, aviso da revisão e os quinze cartões na ordem do contrato                |
| 01  | Início               | escuro | 1280 px | o mesmo desenho com a luz trocada pelos tokens                                     |
| 01  | Início               | claro  | 360 px  | uma coluna, o aviso empilhado e a barra inferior                                   |
| 02  | Editar Início        | claro  | 1280 px | linhas com alça, interruptor, setas, cartão arrastado, restaurar/cancelar/concluir |
| 03  | Diário do dia        | claro  | 1280 px | nota de 30/11, humor, estrela, destaque e o painel "O dia" ao lado                 |
| 03  | Diário do dia        | escuro | 1280 px | o caderno no escuro, com o mesmo painel                                            |
| 03  | Diário do dia        | claro  | 360 px  | nota e o painel "O dia" abaixo, recolhido                                          |
| 04  | Calendário do diário | claro  | 1280 px | o mês de novembro com humor, estrelas, "Diário de hoje", revisão e Meu ano         |
| 05  | Revisão semanal      | claro  | 1280 px | os cinco passos num rolo, com o passo atual no rail                                |
| 05  | Revisão semanal      | escuro | 1280 px | o mesmo rolo no escuro                                                             |
| 05  | Revisão semanal      | claro  | 360 px  | um passo por tela, com o indicador "Passo 1 de 5"                                  |
| 06  | Meu ano              | claro  | 1280 px | capa, por área, o que ficou, ritmo, dinheiro, humor, escrita e destaques           |
| 06  | Meu ano              | escuro | 1280 px | a retrospectiva no escuro                                                          |
| 07  | Imagem exportada     | claro  | 1280 px | a história 1080 × 1920 e a quadrada 2160 × 2160, reduzidas                         |

Total: 14 PNGs, 3,9 MB. O teto era 16 e 5 MB.

## Tokens, fontes e materiais

Nada de interface fora de `../atelie/tokens.css`. Não há cor fixa em `estilos.css`; a única exceção
material é o ruído do grão, que é preto ou branco com alfa no data URI (textura, não cor de
interface).

| Uso                       | Tokens                                                                             |
| ------------------------- | ---------------------------------------------------------------------------------- |
| página e superfícies      | `--papel`, `--papel-fundo`, `--superficie`, `--superficie-2`, `--superficie-3`     |
| linhas e texto            | `--linha`, `--linha-forte`, `--controle`, `--tinta`, `--tinta-2`, `--tinta-3`      |
| ação                      | `--acao`, `--acao-forte`, `--sobre-acao`, `--acao-suave`, `--acao-tinta`, `--foco` |
| semântica                 | `--positivo`, `--negativo`, `--aviso-suave`, `--aviso-tinta`, `--selecao`          |
| sombra e relevo           | `--sombra-1`, `--sombra-2`, `--sombra-3`, `--relevo`                               |
| aquarelas (só ilustração) | `--aguada-*`, `--capa-base`, usadas nas capas de viagem e sonho e no "Meu ano"     |
| grão                      | data URI de 180 px com turbulência; 14% no claro e 10% no escuro                   |

**Cores por área.** O selo de cada cartão, as barras, os anéis e os marcadores usam `data-area` e os
três tons do Ateliê:

| Área            | Token        | Onde aparece                                 |
| --------------- | ------------ | -------------------------------------------- |
| calendário      | `calendario` | agenda, tarefas, clima, projetos (barras)    |
| notas           | `notas`      | diário, lembretes, destaques e revisões      |
| finanças        | `financas`   | finanças, reserva e dinheiro da revisão      |
| metas e hábitos | `metas`      | foco, hábitos, metas e saúde                 |
| pessoas         | `pessoas`    | pessoas e relacionamentos                    |
| viagens         | `viagens`    | viagem, lazer e a "Também hoje" do diário    |
| sonhos          | `sonhos`     | sonho, frase do dia e destaques do "Meu ano" |
| neutro          | `neutro`     | captura, projetos e carreira                 |

**Tipografia.** Fraunces com `--fraunces-eixos` (SOFT 100, WONK 0) nos títulos, nas frases e nos
números de capa; Figtree no texto. A hierarquia da Início é: hero 49,6 px (clamp de 32 a 49,6);
título de cartão 17 px/1,25; texto 14 px; apoio 12–13 px; números tabulares (`.num`). O diário usa a
serifa só no título, na pergunta e no destaque; o corpo é Figtree 16/1,7. A revisão usa Fraunces 24
no título do passo e 30 no número do contador. O "Meu ano" usa Fraunces até 120 px no `2026` e 24 no
título da seção.

**Grão.** O Ateliê usa um filtro SVG de ruído fixo. Aqui o mesmo material virou um tile de 180 px
(`feTurbulence` + `feColorMatrix` para alfa) em `background-image`, com `opacity` 0,14 no claro e
0,10 no escuro. Foi a escolha para o teto de 5 MB das capturas: o grão continua no papel, mas não
infinito em cada pixel. O tile não aparece nas capturas a 100% e não faz requisição.

## Início (1280 px)

- **Estrutura:** barra lateral de 252 px, conteúdo de 1028 px, padding 32 px e `max-width` 1080 px.
  A grade é de três colunas iguais, `gap: 18px`, e as linhas se esticam; os cartões têm
  `align-self: stretch`.
- **Ordem e ocupação:** captura rápida ocupa as três colunas; o diário, a agenda e as tarefas ficam
  na primeira linha; foco, hábitos e finanças na segunda; metas, projetos e pessoas na terceira;
  viagem, sonho e clima na quarta; a frase ocupa duas colunas e os lembretes a terceira. A ordem do
  DOM é exatamente a da seção 1 do contrato.
- **Cartão:** padding 16 px, borda 1 px `--linha`, raio 18 px, fundo `--superficie`, sombra
  `--sombra-1` + `--relevo`. Cabeçalho com selo de 26 px (raio 8, `--a-suave`/`--a-tinta`), título em
  Fraunces 17/570 e nota de 12 px. Corpo 14 px, meta 12 px. Rodapé com `border-top` e o link "Ver…",
  sempre ancorado no fim do cartão.
- **Abertura:** "Bom dia, Dã" em Fraunces 49,6/300 e a data em Figtree 15 (dia em 520). "Editar
  Início" à direita, 38 px, borda e relevo.
- **Aviso "Revisão da semana pendente":** faixa acima dos cartões, não é cartão e não entra em
  `settings.home`. Fundo `--notas-suave`, borda esquerda de 3 px `--notas-meio`, raio 10, padding
  13/16. Título Fraunces 16/580, apoio 13, selo de 34. "Pular esta semana" é contorno âmbar; "Fazer
  agora" é preenchido com `--notas-tinta` e texto `--superficie`.
- **Captura:** cartão de largura total, raio 20, padding 9/16, sombra 2. Campo de 44 px com o
  placeholder em Fraunces itálico 17; tipos em 32 px, ativo em `--acao-suave`; botão Guardar 32.
- **Diário de hoje:** faixa de 3 px `--notas-meio` à esquerda e linhas de caderno de 32 px em
  `--linha` a 52%. Cinco botões de humor iguais (ícone 24, rótulo 11 px), seleção com borda
  `--notas-meio` e fundo `--notas-suave`. Estrela 30 px com `aria-pressed`; a frase de destaque fica
  em Fraunces itálico 15, logo abaixo. "Abrir diário" no canto.
- **Agenda:** três linhas com hora de 12 px, marcador de 8 px e o próximo com fundo `--a-suave`;
  rodapé "Ver a semana · Semana 49".
- **Tarefas:** quatro linhas, caixa de 18 px, uma feita com risco; rodapé "Ver tarefas".
- **Foco da semana:** quatro tarefas, a última riscada, e a contagem "4 de 5 · Semana 49"; o limite
  suave de 5 aparece na nota. Acima de 5, a nota vira "+N" e o rodapé avisa; o teto duro de 50 é da
  API.
- **Hábitos:** água em 62,5% (1.250 de 2.000 ml) e três hábitos, dois feitos; rodapé "Ver hábitos ·
  2 de 3".
- **Finanças do mês:** "R$ 3.240 de R$ 4.500" (72%), barra de 8 px, três categorias perto do limite
  (Mercado 94%, Restaurantes 87%, Transporte 81%, as duas primeiras em `--negativo`) e três
  vencimentos nos próximos sete dias (03/12 internet, 05/12 fatura, 06/12 jornal).
- **Metas em andamento:** três anéis de 42 px (SVG de 48, r=20, traço 4) com o percentual dentro,
  ordenadas pelo prazo mais próximo: Ler 24 livros (71%, 31/12/2026), Meia maratona (56%,
  21/03/2027), Reserva (61%, 30/06/2027). Sem prazo vai depois; sem meta ativa, o cartão some.
- **Projetos:** três barras de 4 px e a nota de prazos; **pessoas:** quatro linhas com avatar de 34 px
  e uma ação de lembrete.
- **Viagem:** capa de aquarela local com `flex: 1` (mínimo 150 px), título "Paraty" em Fraunces 18,
  "faltam 12 dias" em `--viagens-tinta` e o rodapé "Mala 7 de 12 · reservada".
- **Sonho:** capa 4:3, frase em Fraunces itálico 15 e o selo do quadro; **clima:** 24° em Fraunces
  40, condição, quatro dias (hoje, ter, qua, qui) com ícones de 19 px, detalhes de vento/umidade e
  "Atualizado há 2 horas"; sem dado, o cartão some. **Frase:** Fraunces itálico 20 com aspas
  penduradas em 3,4 rem e autor 12; **lembretes:** três linhas com sino e horário.
- **360 px:** uma coluna, `gap: 12`, cartões com padding 14 e raio 16; o aviso empilha as ações; a
  captura quebra "Nota/Tarefa/Ideia" para a segunda linha; o clima e a viagem continuam legíveis; a
  barra inferior de 60 px aparece no fim da página (o protótipo mostra a página inteira). A navegação
  usa a barra inferior e o menu da barra superior; o cartão do diário e a revisão continuam no topo.

Os cartões continuam com o estado vazio do contrato: o que não tem dado some (viagem, sonho, clima,
frase, foco), menos o diário, que aparece se estiver visível. Carregando e erro são esqueletos e
mensagens com "Tentar de novo" na F2; a prancha mostra o estado cheio.

## Editar Início (1280 px)

- Lista centrada em 760 px; cada linha tem 51 px, borda inferior de 1 px, fundo `--superficie` e
  padding 6/8. A primeira e a última arredondam 10 px.
- **Alça** de 30 × 34 px com seis pontos (ícone `i-alca`), `aria-roledescription="alça de arrastar"`
  e rótulo "Arrastar Diário de hoje". Selo de 26 px, nome 14/520, uma nota curta de 11 px ("sempre
  visível", "some sem conta").
- **Interruptor "Mostrar":** 34 × 20 px, trilho `--superficie-3`/`--controle`, botão de 14 px que
  desliza 14 px; quando ligado, `--acao` e `--sobre-acao`. O texto "Mostrar" é visível.
- **Setas:** botões de 30 px "Mover para cima/baixo", desabilitados no topo e no fim (opacidade 0,3).
  O teclado percorre alça, interruptor e setas na ordem; a linha não é um botão.
- **Arrastando:** a linha de "Finanças do mês" sobe 2 px, gira −0,4°, ganha borda forte e
  `--sombra-3`; a linha de destino ("Metas em andamento") ganha uma linha de 2 px `--acao` no topo. O
  estado é decorativo na prancha; na F2 o `dnd` mantém o foco e anuncia em `aria-live`.
- **Rodapé:** "Restaurar padrão" à esquerda; "Cancelar" e "Concluir" à direita. O status `aria-live`
  fica acima: "Finanças do mês movida para a posição 7 de 15. 14 cartões visíveis."
- O modo de edição não carrega os dados dos cartões: só nome, ícone e a condição de aparecer.
  "Concluir" grava `settings.home` de uma vez; "Cancelar" descarta; "Restaurar padrão" volta à ordem
  da seção 1.

## Diário do dia (`/diario/2026-11-30`, 1280 px)

- Mesma casca da Início. Título "Diário: 30 de novembro de 2026" em Fraunces até 44 px (a 1280 fica
  em uma linha), meta "Segunda-feira · Coleção Diário · Só você vê · editada há 4 minutos".
- **Humor e estrela no topo:** os cinco botões em grupo de rádio (`role="radiogroup"`), 26 px de
  ícone e 11 px de rótulo, seleção em `--notas-suave`/`--notas-tinta`; o botão de estrela de 30 px
  fica embaixo do grupo, alinhado à direita, com `aria-pressed`.
- **Destaque:** faixa âmbar com estrela de 34 px, a frase em Fraunces itálico 20 e a nota "Destaque
  do dia · entra nos destaques do Meu ano". O gradiente é `--notas-suave` + `--pessego-suave`.
- **Grade:** `minmax(0, 1fr) 330px`, gap 24. A nota tem padding 26/30/30/40 e uma linha de margem de
  1 px a 24 px do canto, como caderno; o topo tem um gradiente de `--notas-suave` para `--superficie`
  em 150 px. No escuro, o gradiente sobe para 55%.
- **Nota:** "Como foi o dia?" em Fraunces itálico 18; corpo Figtree 16/1,7; títulos de seção em
  Fraunces 20; lista de gratidão com marcador de 5 px; "Amanhã" com a lista de tarefas (caixa de
  18 px); "Notas soltas" em `<details>`. O rodapé mostra "Salvo às 21:42 · 428 palavras" e "Ver
  versões".
- **Painel "O dia":** 330 px, `position: sticky` a 76 px, padding 16. Cabeçalho "O dia" + "ao vivo"
  (ponto de 6 px `--acao`); blocos com ícone 14, contagem à direita, linhas de 13 px e divisores de
  1 px. Agenda (3), tarefas feitas (2), hábitos marcados (3, incluindo água), gastos (total
  R$ 214,80 e os três maiores lançamentos) e "Também hoje" (Paraty em 12 dias e a tigela). O botão
  "Inserir resumo" é `btn--calmo`; a nota abaixo explica que ele cola uma cópia fixa de texto e que
  o painel continua ao vivo.
- **360 px:** a grade vira uma coluna; o painel fica abaixo da nota e recolhido (cabeçalho "O dia ·
  ao vivo" com o chevron); o humor e a estrela vão para uma linha, com o grupo ocupando a largura. O
  painel continua sendo o mesmo componente, com o corpo fechado.

## Calendário do diário (`/diario`, 1280 px)

- Cabeçalho "Diário" (Fraunces 40) e a descrição de uma nota por dia; "Diário de hoje" no canto
  direito. Os atalhos "Revisão da semana pendente" e "Meu ano de 2026" ficam numa faixa de 12 px com
  ícones de 15.
- Card do mês com padding 16 e raio 20; título "Novembro de 2026" em Fraunces 24; setas de 36 px e
  "Hoje" de 32. A grade tem sete colunas, `gap: 6`; cada dia tem altura mínima de 76 px, padding 8,
  raio 10, borda 1 px. O dia com diário fica com `--notas-suave` a 46% sobre a superfície; o dia de
  hoje ganha um anel de 2 px `--acao` e o sufixo "hoje".
- **Marcas:** o humor é um ícone de rosto de 24 px (o mesmo conjunto de ícones), e a estrela é um
  ícone cheio de 13 px. O dia sem diário fica só com o número. O mês de novembro mostra 22 dias com
  diário, 8 estrelas e o dia 30 marcado. A legenda repete os três símbolos com texto.
- **Acessibilidade:** cada célula é um `li` com o número visível e um `span` só para leitor de tela
  ("Tem diário, humor bom, com estrela."); a navegação por setas é do mês, não da grade (a F3
  implementa o foco por setas dentro da grade).
- **Resumo do mês:** três células (22 de 30 dias, humor médio 3,7 de 5, 8 estrelas) em uma `dl` com
  divisores de 1 px.
- Os dias de dezembro aparecem apagados na última linha, sem diário.

## Revisão semanal (`/revisao/2026-11-23`, 1280 px)

- Título "Revisão: semana 48" em Fraunces 40, meta "23 a 29 de novembro de 2026", selo "Pendente",
  a nota de segunda a domingo e "Só você vê".
- **Rail:** 238 px, sticky, com os cinco passos como lista ordenada de links. O passo atual tem
  `aria-current="step"`, fundo `--acao-suave`, número em `--acao` e texto `--acao-tinta`; os outros
  são contorno. Cada item tem número de 28 px e uma linha de descrição de 11 px. O pé diz "Leva uns
  12 minutos. Qualquer passo pode ser pulado. Nada é salvo antes de concluir."
- **Conteúdo:** 702 px, cinco painéis com padding 20/22, raio 20 e gap 18. No computador, os cinco
  aparecem num rolo (é a prancha); no app, "Próximo/Voltar" troca o painel. No 360, um passo por tela
  e um indicador "Passo 1 de 5" com cinco barras.
- **Passo 1:** quatro contadores em grade de 1 px (tarefas 18, atrasadas 2, hábitos 31 de 35,
  eventos 9), valor em Fraunces 30, delta de 11. O humor médio 3,8 fica num cartão de 2 colunas: à
  esquerda o rosto de 44 px e a média; à direita o gráfico de sete dias com trilhos de 88 px, marcas
  de 13 px a cada 17 px e um dia vazio com círculo tracejado (não zero). A legenda "1 péssimo / 5
  ótimo" e uma nota editorial fecham o passo.
- **Passo 2:** dois blocos de dinheiro (semana R$ 742,18, +7,8%; mês até domingo R$ 3.240 de
  R$ 4.500, barra em 72%) e a lista das três maiores despesas com valor, data e categoria.
- **Passo 3:** três grupos (metas, sonhos e viagens) com linhas de 13 px, valor em `--a-tinta` e a
  nota de que nenhuma viagem começou ou terminou na semana.
- **Passo 4:** uma caixa de texto por pergunta (78 px de altura mínima), com contador de 11 px. A
  pergunta "Destaque da semana" tem borda `--notas-meio` e o selo "entra no Meu ano"; é a pergunta
  fixa que não pode ser apagada.
- **Passo 5:** duas colunas. À esquerda, o foco que sobrou com "Manter" e "Soltar" por tarefa (um par
  por item) e "Manter todos"; à direita, a busca nas tarefas abertas (campo com lupa e sugestões), os
  focos escolhidos em chips e o aviso "Você escolheu 6 focos… o recomendado é até 5; dá para
  continuar". O aviso só aparece acima de 5; o teto duro de 50 é da API.
- **Ações:** barra no fim com "Voltar", "Próximo", o status "Passo 1 de 5 · a nota só é criada ao
  concluir" e "Concluir revisão" (primário). "Pular passo" fica no cabeçalho de cada painel.
- O gráfico e a distribuição usam SVG e CSS próprios, sem biblioteca; os dias sem humor ficam vazios.

## Meu ano (`/meu-ano/2026`, 1280 px)

- **Capa:** card de 30/32, raio 20, com dois gradientes de aquarela (`--aguada-sol` a 48% e
  `--aguada-nevoa` a 34%) e um círculo de pêssego desfocado no canto. "Meu ano" em Figtree 20,
  `2026` em Fraunces 120/300, a frase em Fraunces itálico 18 e a meta em 12. "Exportar imagem" à
  direita com a nota "PNG história ou quadrada. Sem link, sem envio."
- **Por área:** tabela de seis linhas com as seis áreas da Roda da Vida (Saúde, Finanças, Carreira,
  Estudos, Relacionamentos, Lazer), cada uma com o selo da cor da área e as colunas Tarefas, Metas,
  Hábitos, Sonhos, Viagens, Projetos e Roda (barra de 46 px + nota). Padding 7/12; cabeçalho 11;
  números tabulares. A Roda é a média do ano, de 0 a 10, mostrada como 7,8 etc.
- **O que ficou:** três cards de 16 px com listas de 13 px. Sonhos realizados (3 de 5, miniatura de
  40 px e data), viagens (2, com miniatura e período) e metas concluídas (3 de 4, com selo de check).
  O card de viagens ancora "Próxima: Paraty em 12 dias." no pé.
- **Ritmo e dinheiro:** duas colunas. As maiores sequências em Fraunces 30 (47, 31, 22 dias) e o
  dinheiro do ano em três células (receitas R$ 96.400, despesas R$ 61.280, saldo R$ 35.120) com as
  três maiores categorias em barras de 4 px.
- **Humor:** duas colunas. À esquerda, 12 barras de 150 px com o valor de cada mês e dezembro vazio
  (—); à direita, a distribuição 1–5 com rosto de 16 px, barra de 5 px e "6 · 3%" etc. A média do ano
  é 3,8 e há 200 dias com registro.
- **Escrita:** um card de largura total com 188 dias de diário, 41 revisões e 63 notas em Fraunces 40;
  as notas não contam diário nem revisões.
- **Destaques:** duas colunas com três entradas cada (as datas lidas de cima para baixo na primeira
  coluna e depois na segunda), com uma linha vertical, ponto de 8 px, estrela ou ícone de revisão e a
  frase em Fraunces itálico 15. São as estrelas do diário e os "Destaque da semana" das revisões, em
  ordem de data.
- **360 px:** coluna única; a tabela rola na horizontal; as listas, o ritmo, o humor e os destaques
  empilham. O botão de exportar continua no topo.

## Imagem exportada

- **História:** 1080 × 1920, padding 92/96/76. Marca de 22 px com a cúpula, `2026` em Fraunces
  240/300, a frase em 42 px, oito números em duas colunas (78 px), o gráfico de humor de 12 barras
  (150 px), três destaques (data de 20 px e frase de 28) e o pé "30 de novembro de 2026 · feito no
  Cúpula".
- **Quadrada:** 2160 × 2160, padding 168/176/140. Duas colunas de 100 px de vão: à esquerda, a marca,
  o `2026` de 380 px, a frase de 64, os seis destaques (34 px) e o pé; à direita, os mesmos oito
  números em duas colunas (88 px), as três maiores sequências, o humor de 12 barras (220 px) e o
  resumo financeiro (R$ 96.400 entraram, R$ 61.280 saíram, saldo de R$ 35.120).
- A prancha mostra a história a 0,26 (281 × 499) e a quadrada a 0,20 (432 × 432) em molduras com
  sombra. O PNG real é gerado pelo mesmo caminho do Quadro dos Sonhos (ADR 0017), sem link, sem envio
  e com até seis destaques. As finanças da imagem são só as pessoais.
- O texto é real na arte; só o grão e as aquarelas são desenho. A arte não faz requisição.

## Acessibilidade

- Contraste AA pelos pares medidos no Ateliê. Os pares novos desta prancha são os tokens já medidos:
  `--notas-tinta` sobre `--notas-suave` 7,18 (claro) e 8,30 (escuro); `--notas-tinta` sobre
  `--superficie` 8,37/10,32; `--notas-tinta` sobre `--papel` 7,31/12,08; `--negativo` sobre
  `--superficie` 7,33/7,95; `--acao-tinta` sobre `--superficie` 8,71/9,59; `--foco` acima de 3:1. O
  grão não cobre texto. Nada usa cor sozinha: o humor tem rótulo, o progresso tem número, o dia tem
  texto acessível, o passo tem número.
- Humor como `role="radiogroup"` com cinco rádios nativos e rótulos visíveis; setas mudam, Espaço
  marca, o foco é visível no rótulo (`:has(input:focus-visible)`).
- Passos como `<ol>` com `aria-current="step"`; no 360, o indicador "Passo 1 de 5" também carrega
  `aria-current`.
- "Editar Início": alças com `aria-roledescription`, setas com rótulos, interruptor `role="switch"`,
  status `aria-live`, foco preservado.
- Calendário: cada dia tem um `span` só para leitor de tela ("Tem diário, humor bom, com estrela."),
  e a legenda repete os símbolos com texto.
- O export é `role="img"` com um resumo completo; a imagem não é a única fonte de informação (os
  mesmos números estão na tela).
- Skip link em todas as páginas; HTML sem `id` duplicado nos clones (o `prancha.js` sufixa `id` e
  `name` de cada cópia; não há `for`/`aria-labelledby` dependendo de id).

## Movimento

- Entrada de 420 ms no `.tela` (`surgir`, opacidade e 6 px). O resto é estático para a captura. Com
  `prefers-reduced-motion: reduce`, todas as animações e transições caem para 1 ms. O modo de edição
  não tem animação de arrastar na prancha (o desenho mostra o estado); a F2 usa a mola do Ateliê.

## Arquivos e conferência

- `index.html` (01 e 02), `diario.html` (03 e 04), `revisao.html` (05), `meu-ano.html` (06 e 07),
  `estilos.css`, `prancha.js`, `capturas.mjs` e `capturas/`.
- Capturas: 14 PNGs, 3,9 MB. `node design/prototipos/hoje/capturas.mjs` refaz tudo com o Chrome
  instalado; se o `ffmpeg` existir, cada PNG é quantizado para 128 cores (o que mantém o total sob
  5 MB). O script falha se houver requisição fora de `file://`, erro de console, mais de 16 PNGs ou
  mais de 5 MB.
- `npx prettier --write --ignore-path .gitignore "design/prototipos/hoje/*"` (o `.prettierignore` do
  repositório ignora `design/prototipos` de propósito; o `--ignore-path` usa o `.gitignore`).
- Nenhuma página faz requisição externa: tokens e fontes são locais, o grão é data URI, as aquarelas
  são SVG inline e os ícones são um sprite local. Não há CDN, Google Fonts, imagem remota nem favicon.
- A página abre por `file://`. O `prancha.js` só clona a tela principal para as variantes de tema e de
  360 px (e sufixa os `name` dos rádios); sem ele, as telas principais continuam inteiras.

## O que fica para F2–F5

- **F2:** a grade de três colunas no computador e uma no celular; o aviso acima da grade; o `Editar
Início` com o `dnd` e as setas; os cartões novos; os estados vazio/carregando/erro; a ordenação por
  prazo das metas e as cores por área. O cartão do diário sempre aparece se visível; os outros somem
  sem dado.
- **F3:** a nota como página comum, a data em `journal_days`, o humor e a estrela no topo, o painel
  "O dia" ao lado (sticky) e recolhido no celular, o "Inserir resumo" pelo editor e o calendário com
  humor/estrela e o texto acessível.
- **F4:** o rail com `aria-current`, os cinco passos num painel no computador e um por tela no
  celular, o gráfico de sete dias, o dinheiro, as perguntas, o foco manter/soltar e o aviso acima de
  5; a nota da revisão e o foco aplicado ao concluir.
- **F5:** o "Meu ano" com a tabela de seis áreas, as listas, o dinheiro, o humor, a escrita e os
  destaques; a exportação 1080 × 1920 / 2160 × 2160 com até seis destaques; o link no `/diario`.
- **Para a F2/F5:** o rail da revisão é a única navegação; a revisão e o "Meu ano" não ganham item na
  barra lateral (decisão 11.28). O "Diário" fica abaixo de Anotações com o ícone `BookHeart` (aqui
  desenhado como livro com coração).

## Escolhas da prancha (para o aceite)

- Os cinco passos aparecem num só rolo a 1280 para o dono ver o conteúdo inteiro; no app, o rail e
  "Próximo/Voltar" trocam o painel e o 360 mostra um passo por tela. O `aria-current` fica no passo 1
  do rail.
- O "Meu ano" usa as seis áreas da Roda da Vida (Saúde, Finanças, Carreira, Estudos, Relacionamentos,
  Lazer), não os módulos do app. As cores são as do Ateliê, associadas a essas áreas.
- A frase do dia usa Fernando Pessoa, "Tudo vale a pena se a alma não é pequena" (Mensagem, 1934),
  domínio público; é só um exemplo de rodízio, não a lista final.
- O clima mostra o estado "atualizado há 2 horas" (dado velho) para o cartão não parecer sempre fresco;
  sem dado, ele some.
- A imagem exportada mostra a história e a quadrada em escala; o PNG real tem 1080 × 1920 e
  2160 × 2160. A prévia não é o arquivo final, é a composição.
- O total de capturas é 14 (7 em claro, 4 em escuro, 3 em 360), 3,9 MB, dentro do teto.
