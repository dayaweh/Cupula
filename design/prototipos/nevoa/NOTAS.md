# Névoa · notas de direção

## Conceito
Manhã fria, calma nórdica. Muito ar, linhas finas, cartões quietos. O acolhimento vem de três escolhas: branco levemente azulado em vez de branco hospitalar, pastéis acinzentados nas áreas (cada uma com o seu) e movimento de mola curto. O "uau" fica em dois lugares só: a bruma de camadas translúcidas atrás da saudação (e a captura rápida sobre ela) e a paisagem em camadas do Quadro dos Sonhos. O resto é cartão limpo.

## Paleta
- Neutros em OKLCH com matiz 250 a 262 e croma 0,002 a 0,026: o azul está na neblina, nunca na cor de marca.
- Acento de ação: índigo acinzentado `oklch(45% 0.07 265)` no claro; no escuro sobe para `oklch(80% 0.065 268)` (pastel dessaturado, não o mesmo tom invertido).
- Escuro: azul-noite `oklch(21% 0.02 260)`, superfícies sobem em luminosidade (24,6 a 29%) para dar camadas; pastéis das áreas viram "tinta" clara sobre fundo escuro-colorido.
- Cada área tem 3 tokens: `-nevoa` (fundo pastel), `-meio` (barras, ≥3:1) e `-tinta` (texto e ícone, ≥4,5:1). Calendário azul-névoa, Notas creme-âmbar, Finanças sálvia, Metas e Hábitos pêssego, Pessoas rosa-chá, Viagens água-marinha, Sonhos lavanda; Projetos ganhou um cinza-azulado neutro.
- Todos os tokens usam `light-dark()`: "seguir o sistema" funciona até sem JavaScript.

## Tipografia
Bricolage Grotesque variável (títulos, eixo `opsz` automático) e Hanken Grotesk variável (texto), woff2 locais (latin e latin-ext, mais itálico do Hanken). Números financeiros com `tabular-nums`.

## Contraste medido (WCAG 2.x)
Script: `scratchpad\nevoa\contraste.mjs` (converte OKLCH para sRGB com recorte de gamut e calcula a razão). 84 pares medidos, 0 falhas. Resumo (todos os pares estão no script; abaixo, os de pior caso por grupo):

| Par (frente / fundo) | Mínimo | Claro | Escuro |
|---|---|---|---|
| texto / fundo | 4,5 | 14,23 | 14,59 |
| texto / realce (hover) | 4,5 | 12,65 | 11,63 |
| texto-suave / realce | 4,5 | 7,07 | 7,50 |
| texto-tenue / fundo-recuado (barra lateral) | 4,5 | 5,41 | 6,96 |
| texto-tenue / superficie-funda (placeholder, código) | 4,5 | 5,27 | 6,85 |
| acento / fundo (links) | 4,5 | 7,12 | 9,42 |
| acento / acento-nevoa (`[[link]]`) | 4,5 | 6,22 | 7,03 |
| sobre-acento / acento (botão principal) | 4,5 | 7,20 | 9,48 |
| contorno de checkbox / superficie | 3 | 4,24 | 4,81 |
| anel de foco / fundo, cartão, lateral | 3 | 5,06 | 8,59 |
| `*-tinta` / `*-nevoa` (8 áreas) | 4,5 | todos ≥ 7,0 | todos ≥ 8,3 |
| texto e texto-suave / paisagem do sonho | 4,5 | passam | passam |
| `*-meio` / superficie (barras de progresso) | 3 | menor: 3,75 (metas) | menor: 4,81 |

Os valores de borda decorativa (`--borda`, `--borda-forte`) são deliberadamente baixos e não carregam informação sozinhos.

## O que eu mudaria com mais tempo
- Os links de áreas que não são Início e Anotações apontam para `#`; faltam telas.
- Ilustração do sonho e da capa são paisagens genéricas; o produto real deveria aceitar imagem do usuário com véu de contraste garantido.
- Paleta de comandos só filtra por texto; falta busca real e ações ("criar nota", "alternar tema").
- Gráfico de gasto por categoria com mais personalidade (hoje são barras finas) e um modo de leitura compacto na árvore de páginas.
- Testar com leitor de tela real e com zoom 200%; fiz apenas a revisão estrutural.
- Afinar a troca de tema (hoje é transição de cor, sem View Transition).
