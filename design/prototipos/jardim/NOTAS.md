# Jardim de Inverno · notas do protótipo

Protótipo estático da direção "Jardim de Inverno" para o Cúpula. Abra `index.html` (Tela Inicial "Hoje") ou `nota.html` (anotação "Reforma da cozinha") direto no navegador; não há build nem rede.

## Conceito

Uma estufa em dia nublado: luz difusa, cores de pétala, nada gritando. Só dois gestos chamam atenção por tela.

1. **A atmosfera por área.** Cada área tem uma cor-assinatura que lava o topo da tela em gradiente muito suave e muda ao navegar. Para ver as nove, passe o mouse (ou o foco do teclado) pelos itens da barra lateral, ou clique nas amostras "Atmosferas" ao lado da captura rápida, que fixam a cor.
2. **A saudação tipográfica.** "Bom dia, Dã" em Instrument Serif grande, sem enfeite. O clima ao lado ficou menor de propósito, para não disputar com ela.

O resto é silencioso: cartões brancos-creme com sombra em camadas, um único conjunto de ícones (grade 24, traço 1,6, pontas redondas), emoji só como ícone de página.

## Paleta

- **Claro:** fundo creme rosado, superfícies quase brancas e quentes, tinta ameixa-escura no lugar de preto. O acento de ação é ameixa, usado com parcimônia (caixas marcadas, links, botão Guardar).
- **Escuro:** ameixa-grafite (L 22%, nunca preto), desenhado à parte: as lavagens caem para L 30% com croma baixo, as tintas das áreas sobem para pastéis claros e o acento vira um rosa-malva claro com texto escuro por cima.
- **Áreas:** Início creme rosado, Calendário azul-névoa, Anotações creme-âmbar, Metas e Hábitos pêssego, Finanças sálvia, Projetos malva, Pessoas rosa-chá, Viagens água-marinha acinzentada, Sonhos lavanda. Cada uma tem quatro tons com papel fixo: `lavagem` (atmosfera), `suave` (selos, trilhos), `forte` (progresso, contornos) e `tinta` (texto e ícone).
- Todas as cores estão em OKLCH em `tokens.css`, declaradas com `light-dark()`. Luminosidade e croma são alinhados entre as áreas, então trocar de atmosfera muda o matiz sem mudar o peso visual nem o contraste. Fora de `tokens.css` não há cor fixa.

Fontes locais em `fonts/`: Instrument Serif 400 (normal e itálico; o itálico aparece só na citação) e Onest variável, usada em 400, 500 e 600.

## Contraste medido (WCAG 2.x)

Medido por script: tokens OKLCH convertidos para sRGB e razão de contraste calculada para os pares realmente usados. Cada linha mostra o **pior caso** do grupo. "Lavagens" inclui a composição das três camadas do gradiente sobre o fundo, amostrada em 216 combinações de opacidade para cada uma das 9 atmosferas.

| Par (texto ou elemento / fundo) | Mínimo | Claro | Escuro |
|---|---|---|---|
| Texto principal sobre a página e as lavagens (saudação, prosa da nota) | 4.5:1 | 12.02 ok | 11.08 ok |
| Texto secundário sobre a página e as lavagens (barra lateral, data, frase, clima) | 4.5:1 | 6.78 ok | 7.41 ok |
| Texto terciário sobre a página e as lavagens (rótulos, aviso, tarefa feita na nota) | 4.5:1 | 5.01 ok | 5.38 ok |
| Links e [[elos]] em acento sobre a página e as lavagens | 4.5:1 | 6.97 ok | 7.48 ok |
| Texto principal em cartões e superfícies | 4.5:1 | 13.52 ok | 11.34 ok |
| Texto secundário em cartões e superfícies | 4.5:1 | 7.63 ok | 7.58 ok |
| Texto terciário em cartões (placeholder, tarefa concluída, evento passado) | 4.5:1 | 5.64 ok | 5.50 ok |
| Acento em cartões (link ao passar o mouse) | 4.5:1 | 7.84 ok | 7.66 ok |
| Texto sobre botão de acento (Guardar, avatar, pular) | 4.5:1 | 8.44 ok | 9.71 ok |
| Texto sobre acento-suave (item ativo da paleta, tema marcado, elo em hover) | 4.5:1 | 6.92 ok | 6.87 ok |
| Entradas e saídas (positivo/negativo) em cartões | 4.5:1 | 6.96 ok | 7.67 ok |
| Evento próximo e cartão da água: texto sobre lavagem azul | 4.5:1 | 6.92 ok | 7.48 ok |
| Callout: texto sobre lavagem pêssego | 4.5:1 | 8.34 ok | 9.65 ok |
| Cartão dos Sonhos: texto sobre o gradiente lavanda > rosa > pêssego | 4.5:1 | 8.13 ok | 9.50 ok |
| Tags: tinta âmbar sobre âmbar suave | 4.5:1 | 7.41 ok | 7.53 ok |
| Menções e avatares: tinta rosa sobre rosa suave | 4.5:1 | 7.26 ok | 7.31 ok |
| Sequência de hábito cumprido: tinta pêssego em cartão | 4.5:1 | 9.18 ok | 9.64 ok |
| Botão +250 ml: tinta azul sobre superfície e azul suave (hover) | 4.5:1 | 7.40 ok | 7.28 ok |
| Código: texto, comentário, número e nome | 4.5:1 | 5.79 ok | 6.81 ok |
| Código em linha: texto sobre fundo de código | 4.5:1 | 13.32 ok | 15.12 ok |
| INTERFACE · anel de foco sobre página, lavagens, cartões e tons suaves | 3:1 | 6.13 ok | 5.69 ok |
| INTERFACE · contorno das caixas de seleção sobre cartão, página e lavagens | 3:1 | 3.17 ok | 3.64 ok |
| INTERFACE · caixa marcada (acento) sobre cartão, página e lavagens | 3:1 | 6.97 ok | 7.48 ok |
| INTERFACE · visto da caixa marcada | 3:1 | 8.44 ok | 9.71 ok |
| INTERFACE · ícones das áreas sobre o próprio tom suave (9 áreas) | 3:1 | 7.22 ok | 7.26 ok |
| INTERFACE · ícones em tinta terciária (tema, setas da árvore, +) sobre página, lavagens e cartões | 3:1 | 5.01 ok | 5.38 ok |
| INTERFACE · barras de progresso: preenchimento sobre o cartão (metas, finanças) | 3:1 | 4.02 ok | 6.64 ok |
| INTERFACE · copos de água: contorno e preenchimento sobre a lavagem azul e o copo vazio | 3:1 | 3.29 ok | 5.73 ok |
| INTERFACE · chama da sequência (pêssego forte) em cartão | 3:1 | 3.64 ok | 5.84 ok |
| INTERFACE · amostras de atmosfera: contorno forte sobre página e lavagens (9 x 9) | 3:1 | 3.16 ok | 5.45 ok |
| INTERFACE · dias futuros da semana: contorno tracejado em cartão | 3:1 | 3.93 ok | 4.24 ok |
| INTERFACE · marca Cúpula (traço em acento) sobre página e lavagens | 3:1 | 6.97 ok | 7.48 ok |
| Tinta de cada área sobre a própria lavagem (9 áreas) | 4.5:1 | 8.20 ok | 9.48 ok |
| Tinta de cada área sobre o próprio tom suave (9 áreas) | 4.5:1 | 7.22 ok | 7.26 ok |
| Tinta de cada área em cartão (9 áreas) | 4.5:1 | 9.01 ok | 9.41 ok |
| INFORMATIVO · preenchimento forte sobre o trilho suave da barra (o valor também vem em texto) | n/a | 2.85 | 4.32 |

Resultado: 35 grupos com mínimo exigido, nos dois modos (70 medições de pior caso), nenhuma falha. A menor folga é 3,16:1 contra o mínimo de 3:1 (contorno âmbar da amostra de atmosfera sobre a lavagem do Início, modo claro). No texto normal, o pior caso é 5,01:1 (tinta terciária sobre a lavagem do Início, modo claro).

Ressalvas:

- A última linha é informativa: o preenchimento da barra sobre o próprio trilho chega a 2,85:1 no claro. O preenchimento passa de 3:1 contra o cartão e o valor sempre aparece também em texto.
- As bordas finas de campos e botões com contorno (captura rápida, Buscar, seletor de tema) são decorativas e ficam abaixo de 3:1. Esses controles são identificados pelo ícone e pelo texto, que passam. Uma leitura mais rígida do critério 1.4.11 pediria borda mais escura.
- Cinco tokens claros ficam uma fração fora do gamut sRGB e são recortados na conversão; a medição usa o valor recortado.

## O que mudaria com mais tempo

- Testar com leitor de tela de verdade (NVDA, VoiceOver) e em Firefox e Safari. Só o Chrome foi verificado; `light-dark()` e `@property` exigem navegadores recentes, e sem `@property` a atmosfera troca sem transição.
- Prender o foco dentro da gaveta no celular enquanto ela está aberta.
- No cartão de Hábitos e no de Pessoas sobra espaço vazio quando o vizinho da linha é mais alto; ajustaria a grade ou o conteúdo para fechar a linha.
- A capa da nota no escuro ficou mais terrosa do que as demais superfícies; criaria tons de capa próprios para o modo escuro.
- Desenhar os estados vazios e de primeira execução, e uma segunda atmosfera para a noite ("Boa noite").
- Trocar os emojis de página por um conjunto próprio, já que a aparência deles muda conforme o sistema.
