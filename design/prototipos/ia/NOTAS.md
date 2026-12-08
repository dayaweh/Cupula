# IA conectada, pedidos e atividade · prancha da pista P (fase 11)

Protótipo estático das três telas da fase 11, no estilo Ateliê, para o aceite do dono antes da
construção do front (contrato `docs/contratos/fase-11.md`, seção 9.1).

São HTML e CSS sem build, sem servidor e sem rede. Abra `index.html` direto no navegador. O
`prototipo.js` só cuida do tema, dos interruptores, do diálogo da senha mestra, das abas, dos
filtros, do "Copiar" e do atalho "Conectar uma IA". O resto é estático de propósito: esta pista não
mexe em `apps/web`.

## Arquivos

| Arquivo              | O que é                                                                      |
| -------------------- | ---------------------------------------------------------------------------- |
| `index.html`         | índice das três telas e a amostra do sino                                    |
| `configuracoes.html` | Configurações › IA conectada, em `/configuracoes/ia`                         |
| `pedidos.html`       | Pedidos da IA, em `/ia/pedidos`                                              |
| `atividade.html`     | Atividade da IA, em `/ia/atividade`                                          |
| `estilos.css`        | todo o desenho, importando `../atelie/tokens.css`                            |
| `prototipo.js`       | o mínimo de JavaScript descrito acima                                        |
| `capturas.mjs`       | gera as capturas por `file://` com o Playwright do repositório               |
| `capturas/`          | 22 PNGs (16 das quatro páginas nas duas medidas e dois temas, mais 6 extras) |

## O que cada tela mostra

### Configurações › IA conectada

- **Interruptor geral** com o estado "Ligada/Desligada", a explicação do cofre aberto e três selos:
  só com o cofre aberto, só neste computador e tudo no registro. O aviso diz que ligar pede a senha
  mestra e que Finanças, Pessoas e Diário/Revisão pedem de novo para sair do desligado.
- **Nove módulos**: Notas, Tarefas e Projetos, Agenda e lembretes, Metas e Hábitos, Viagens, Quadro
  dos Sonhos, Finanças, Pessoas e Diário/Revisão. Cada um tem ícone da área, o que a IA pode fazer,
  o escopo ("Leitura e escrita" ou "Só leitura"), o cadeado "Pede senha" quando for o caso e o
  interruptor. O rodapé conta "6 de 9 ligados".
- **Dois clientes**: "Claude Code do notebook" (Leitura e escrita) e "Claude Desktop da sala" (Só
  leitura), com "Criado em", "Último uso" e "Revogar". O rodapé conta "2 de 10 clientes".
- **Conectar uma IA**, em quatro passos: nome e escopo; senha mestra; token mostrado uma vez, com
  "Copiar" e o aviso; as duas receitas. A do Claude Code mostra o comando HTTP completo e o aviso do
  histórico do terminal; a do Claude Desktop mostra o `claude_desktop_config.json` com `node`, o
  caminho da ponte e `CUPULA_MCP_TOKEN`, e a nota sobre `CUPULA_MCP_TOKEN_FILE`.
- **Estado vazio** anotado no fim: "Nenhuma IA conectada", com o botão de conectar.

### Pedidos da IA

- Duas abas com contagem: **Esperando (2)** e **Histórico (4)**.
- Os dois cartões pendentes: "Apagar a tarefa “Pagar IPTU” e 2 subtarefas" e "Criar evento no
  calendário Trabalho (Google)". Cada um traz o tipo, o cliente, há quanto tempo foi pedido, o prazo
  ("expira em 23 h" e "expira em 9 h"), o detalhe do que acontece, e "Recusar" e "Aprovar".
- O histórico tem os quatro estados finais: executado, recusado, expirado e não executado, com "O
  item mudou depois do pedido" no último. O rodapé lembra a purga de 90 dias.
- **Estado vazio** anotado no fim da aba Esperando.

### Atividade da IA

- Filtros por cliente e por tipo, com a contagem ao vivo ("11 registros") e "Limpar".
- Linha do tempo por dia (Hoje, Ontem, 27 de novembro) com o cliente e a hora em cada linha.
- **Escrita**: link para o item e "Desfazer". **Leitura**: só o que foi lido ("Leu 12 tarefas do
  projeto Casa"), com "sem conteúdo guardado". **Pedido**: o estado ("Esperando você", "Executado",
  "Recusado") e o link para o pedido.
- **Estado vazio** anotado no fim.

### Índice

- A prancha com as três telas, a rota de cada uma, o que ela aprova e o link para abrir.
- A amostra do **sino** com a notificação "A IA pediu para apagar uma tarefa", o cliente, o prazo e
  "Ver pedido".
- A lista "Para conferir", com o que é clicável.

## Contrato, elemento por elemento

| Elemento da prancha                                       | Seção do contrato | O que cumpre                                                                 |
| --------------------------------------------------------- | ----------------- | ---------------------------------------------------------------------------- |
| Interruptor geral desligado por padrão e senha ao ligar   | 1, 2.8, 5.2       | a IA começa desligada; ligar pede a senha mestra (decisões 11.1.4 e 11.2.13) |
| Nove módulos com interruptor                              | 1, 2.8, 3.2       | um interruptor por módulo, com Finanças, Pessoas e Diário/Revisão desligados |
| Escopo por módulo e por cliente                           | 2.2, 2.4, 2.5     | cliente novo só lê; escrita só no núcleo do dia a dia                        |
| Lista de clientes com nome, escopo, criado, último uso    | 1, 2.2, 7.2       | criação, `last_used_at`, revogação e até 10 clientes                         |
| Token com `cmcp_`, mostrado uma vez, com Copiar           | 2.2               | formato, hash no banco, sem validade e mostrado só na criação                |
| Aviso do histórico do terminal                            | 2.1, 2.2          | o comando do Claude Code grava o token no histórico; a ponte aceita arquivo  |
| Receita do Claude Code (HTTP)                             | 2.1               | `POST /mcp` em `127.0.0.1:4317` com `Authorization: Bearer`                  |
| Receita do Claude Desktop (stdio)                         | 2.1, 2.2          | `node`, caminho da ponte, `CUPULA_MCP_TOKEN` ou `CUPULA_MCP_TOKEN_FILE`      |
| Pedidos com resumo, cliente, prazo e aprovar/recusar      | 2.6, 7.2          | resumo legível, cliente, 24 h, aprovação na tela                             |
| Aprovar sem senha                                         | 5.2               | aprovar e recusar são sessão e CSRF, sem senha mestra                        |
| Evento no Google como pedido                              | 2.5, 11.2.2       | mandar para fora só com aprovação                                            |
| Histórico com quatro estados finais                       | 2.6, 7.2          | executado, recusado, expirado e falha por item alterado                      |
| "O item mudou depois do pedido"                           | 2.6, 11.2.11      | revalidação de `updated_at` e do número de subtarefas                        |
| Nota de 90 dias no histórico                              | 2.6, 3.1          | pedidos finais apagados 90 dias depois                                       |
| Linha do tempo com escrita, leitura e pedido              | 1, 2.10, 7.2      | `activity_log` com "MCP · cliente", leitura sem conteúdo e pedido com estado |
| Escrita com link e Desfazer                               | 1, 2.10           | o desfazer que já existe no registro                                         |
| Leitura só com tipo e ids, sem conteúdo                   | 1, 2.4, 2.10      | `mcp_access_log` guarda ferramenta, tipo e ids, nunca o texto                |
| Filtros por cliente e tipo                                | 7.2               | a linha do tempo filtrável                                                   |
| Sino com "Ver pedido"                                     | 2.10, 2.6         | pedido pendente vira notificação com ação                                    |
| Rotas `/configuracoes/ia`, `/ia/pedidos`, `/ia/atividade` | 7.1               | as três rotas novas                                                          |
| 1280 e 360, claro e escuro, teclado                       | 7.2, critério     | as duas medidas, os dois temas e foco visível                                |
| Pessoas só com nome, empresa, cargo e afins               | 2.8, 11.2.5       | telefone, e-mail, foto e interações ficam fora                               |
| Diário e revisão sempre do dono                           | 2.8, 2.9          | a linha "sempre só os seus" no módulo                                        |
| Clientes, pedidos e registro sempre pessoais              | 2.9               | a frase no aviso do interruptor geral                                        |

## Escolhas visuais onde o contrato não dizia

- **A tela abre com o interruptor geral ligado.** O padrão real do cofre é desligado; a prancha abre
  ligada para o dono ver os módulos, os clientes e o passo a passo de uma vez. O estado desligado
  aparece na captura `configuracoes-senha-*` e ao alternar o interruptor. Ao religar, o diálogo da
  senha mestra aparece de verdade.
- **"Conectar uma IA" é um cartão inline, não um diálogo.** Assim os quatro passos e as duas receitas
  ficam visíveis na mesma tela, sem esconder os clientes. O botão do topo rola até o cartão e foca o
  nome. No app, pode virar diálogo sem mudar o conteúdo.
- **Estados vazios são amostras anotadas.** Ficam no fim da tela, com o rótulo "Estado vazio", para
  o desenho ser aprovado sem esconder o estado cheio. No app, substituem o conteúdo.
- **Dois links no topo da seção.** O contrato leva a Pedidos e Atividade pelo Ctrl+K (2.10); a
  prancha acrescenta "Pedidos da IA" e "Atividade da IA" logo abaixo do título da seção, para a tela
  ser navegável sozinha. É uma escolha de descoberta, não uma quarta rota.
- **O sino do cabeçalho aponta para Pedidos.** No app ele abre o popover; na prancha, o sino é um
  atalho para a tela de pedidos.
- **O cartão do interruptor se chama "Interruptor geral".** Evita repetir "IA conectada" no título da
  seção e no cartão; o rótulo do interruptor continua "IA conectada".
- **Cada módulo mostra o escopo em etiqueta.** "Leitura e escrita" ou "Só leitura", mais o cadeado
  "Pede senha". O contrato define as ferramentas por módulo (2.4 e 2.5); a etiqueta é a tradução
  visual dessa diferença.
- **Contagem "6 de 9" e "2 de 10".** Dá o limite de 10 clientes (1) e o estado dos módulos (2.8) sem
  uma frase a mais.
- **Cores por área nos ícones dos módulos.** Os três tons do Ateliê (`--notas-*`, `--calendario-*`,
  `--financas-*`, `--pessoas-*`, `--viagens-*`, `--sonhos-*`, `--metas-*`) ligam cada módulo à área
  que ele já representa no app.
- **No pedido, o prazo é uma etiqueta âmbar no canto.** O "expira em 23 h" fica no topo direito do
  cartão, separado do "Pedido há 1 h"; o detalhe do que acontece fica numa faixa, e a consequência do
  clique no rodapé, ao lado dos botões.
- **No histórico, a cor do estado é a mesma da atividade.** Executado usa o sálvia da ação; recusado e
  expirado ficam neutros; não executado usa o vermelho semântico.
- **Na atividade, a linha do tempo tem nós coloridos por tipo.** Sálvia para escrita, azul do
  calendário para leitura e âmbar de notas para pedido; a hora fica à direita, alinhada.
- **As receitas ficam empilhadas, não lado a lado.** Com duas colunas, o comando e o JSON ficavam
  cortados; empilhadas, a receita ocupa a largura do cartão e se lê inteira.
- **O código quebra linha em vez de rolar.** O comando do Claude Code é longo; em vez de rolagem
  interna, o texto quebra e o "Copiar" copia o conteúdo inteiro, sem quebras introduzidas.
- **A prancha de capturas desliga o `position: sticky`.** Sem isso, a barra e a lateral ficariam
  presas no topo de uma página de 3.600 px. A captura mostra a lateral inteira e o bloco da pessoa
  logo abaixo da navegação; no app, a lateral é fixa e o bloco fica no pé. É um ajuste só do
  `capturas.mjs`, não do `estilos.css`.
- **O menu do celular é só desenho.** A barra inferior não foi criada; a 360 px a lateral some e o
  cabeçalho compacto assume. O botão de menu não abre gaveta nesta prancha.
- **Tema em três estados.** Claro, escuro e "seguir o sistema"; a escolha fica em
  `localStorage` na chave `cupula-ia-tema`. Sem escolha, o `light-dark()` dos tokens segue o sistema.

## Tokens, fontes e medidas

Nada de cor fixa: `estilos.css` importa `../atelie/tokens.css` e só usa variáveis. O grão do Ateliê
ficou de fora para não precisar de um preto ou branco fixo no data URI; o papel continua vindo de
`--papel`, `--papel-fundo`, `--superficie`, `--superficie-2` e `--superficie-3`.

| Uso              | Tokens                                                                                                               |
| ---------------- | -------------------------------------------------------------------------------------------------------------------- |
| página e cartões | `--papel`, `--papel-fundo`, `--superficie`, `--superficie-2`, `--superficie-3`                                       |
| texto e linhas   | `--tinta`, `--tinta-2`, `--tinta-3`, `--linha`, `--linha-forte`, `--controle`                                        |
| ação e foco      | `--acao`, `--acao-forte`, `--sobre-acao`, `--acao-suave`, `--acao-tinta`, `--foco`                                   |
| semântica        | `--positivo`, `--negativo`, `--aviso-suave`, `--aviso-tinta`, `--selecao`                                            |
| áreas            | `--notas-*`, `--calendario-*`, `--financas-*`, `--pessoas-*`, `--viagens-*`, `--sonhos-*`, `--metas-*`, `--neutro-*` |
| sombra e relevo  | `--sombra-1`, `--sombra-2`, `--sombra-3`, `--relevo`, `--veu`                                                        |

Tipografia: Fraunces com `--fraunces-eixos` nos títulos (h1 de 32 a 49,6 px; h2 de 24; h3 de 18 a
20), Figtree no texto (13 a 15 px) e `--fonte-mono` no token e no código. As medidas são as da
prancha da fase 10: lateral de 252 px, barra de 56 px, conteúdo com 32 px de padding, página de
1120 px, páginas de pedidos e atividade de 940 px e coluna de IA de 780 px. Cartões com raio 18,
bordas de 1 px `--linha`, `--sombra-1` e `--relevo`.

No celular, a lateral some em 760 px, a navegação de Configurações vira uma tira horizontal com
rolagem própria (não rola a página), os módulos mantêm o interruptor no canto e os cartões de pedido
e as linhas da atividade empilham. O alternador de tema continua no cabeçalho.

## Capturas

Geradas com `node design/prototipos/ia/capturas.mjs`, Playwright com o Chrome instalado, abrindo
`file://`, sem servidor, e a mesma quantização de 160 cores da prancha da fase 10. As 16 primeiras
são cada página nas duas medidas e nos dois temas; as 6 extras mostram a aba Histórico e o diálogo da
senha mestra, que não aparecem na captura padrão.

| Arquivo                              | Tamanho |
| ------------------------------------ | ------: |
| `index-1280-claro.png`               |   98 KB |
| `index-1280-escuro.png`              |   99 KB |
| `index-360-claro.png`                |   99 KB |
| `index-360-escuro.png`               |   98 KB |
| `configuracoes-1280-claro.png`       |  233 KB |
| `configuracoes-1280-escuro.png`      |  231 KB |
| `configuracoes-360-claro.png`        |  199 KB |
| `configuracoes-360-escuro.png`       |  196 KB |
| `configuracoes-senha-1280-claro.png` |   83 KB |
| `configuracoes-senha-360-claro.png`  |   35 KB |
| `pedidos-1280-claro.png`             |   80 KB |
| `pedidos-1280-escuro.png`            |   81 KB |
| `pedidos-360-claro.png`              |   61 KB |
| `pedidos-360-escuro.png`             |   61 KB |
| `pedidos-historico-1280-claro.png`   |   62 KB |
| `pedidos-historico-1280-escuro.png`  |   62 KB |
| `pedidos-historico-360-claro.png`    |   43 KB |
| `pedidos-historico-360-escuro.png`   |   43 KB |
| `atividade-1280-claro.png`           |  119 KB |
| `atividade-1280-escuro.png`          |  119 KB |
| `atividade-360-claro.png`            |   96 KB |
| `atividade-360-escuro.png`           |   97 KB |

Total: 22 PNGs, 2,24 MB.

## Verificação

- **Playwright:** 22 capturas, nenhuma requisição fora de `file://` e nenhum erro de console ou de
  página nas quatro telas.
- **360 px:** o script mede `document.documentElement.scrollWidth` contra `clientWidth` e varre os
  elementos com `getBoundingClientRect` fora da viewport. Nas quatro telas, `360 = 360`, sem rolagem
  lateral e sem estouros (os blocos de código e a tira de Configurações têm rolagem interna, que é
  intencional e não move a página).
- **Interação:** um teste temporário com Playwright confirmou o interruptor geral (liga, desliga e
  reabre o diálogo da senha), a senha recusada no módulo, o tema em três estados, as abas por clique
  e pelas setas, os filtros com a contagem e o "Limpar".
- **Acessibilidade estrutural:** todas as páginas têm `lang="pt-BR"`, um único `h1`, nenhum `id`
  duplicado, todas as referências de `aria-labelledby`, `aria-controls` e `label for` resolvem, todos
  os campos têm rótulo e todos os botões têm nome acessível. O foco é visível com `--foco`; há link
  "Pular para o conteúdo", marcos de navegação e `role="switch"`, `role="tablist"`, `role="tab"` e
  `role="tabpanel"`.
- **Prettier:** `npx prettier --check design/prototipos/ia` passa. Como `design/prototipos` está no
  `.prettierignore`, uma segunda conferência com `--ignore-path .gitignore` também foi feita e passou;
  assim a formatação é real, não só o caminho ignorado.

## O que não ficou bom

- **Carregando e erro não estão na prancha.** O contrato 7.2 pede os três estados; esta pista recebeu
  o pedido só do estado vazio. A pista F deve reusar `LoadingRows`, `LoadError` e `EmptyState` do app.
- **Aprovar, Recusar, Revogar, Concluir e o menu do celular não fazem nada.** O pedido era o desenho;
  só tema, interruptores, diálogo, abas, filtros, copiar e o rolo até "Conectar" funcionam.
- **Os dados são de exemplo e fixos.** Não há API, banco nem token real. O `cmcp_...` é inventado.
- **O cliente só de leitura só aparece lendo.** Para os pedidos e as escritas ficarem coerentes, todas
  as linhas de escrita e pedido são do "Claude Code do notebook"; o "Claude Desktop da sala" aparece
  na leitura de 3 notas. A variedade de clientes na atividade ficou menor do que eu queria.
- **A tela abre ligada.** É a escolha para a revisão; o padrão do app é desligado. Se o dono quiser a
  captura principal desligada, é trocar um atributo e regerar.
- **A lateral das capturas é estática.** Ela mostra o desenho inteiro, mas não reproduz a lateral fixa
  do app; o bloco da pessoa fica logo abaixo da navegação, e não no pé da tela.
- **A tira de Configurações a 360 corta os últimos itens.** Ela rola até o item atual e rola dentro
  de si, mas não tem indicação visual de que rola; no app, o mesmo padrão precisa de um fade ou de
  uma dica.
- **O código quebra em pontos arbitrários.** O comando continua copiável e completo, mas a leitura em
  360 exige atenção; a alternativa era rolagem horizontal dentro do bloco.
- **O "Desfazer", "Ver tarefa", "Ver nota" e "Ver lançamento" são `#`.** São âncoras de desenho.
- **O estado vazio é uma amostra anotada.** Não há um botão para alternar entre cheio e vazio; no app,
  o estado vazio substitui o conteúdo.

## Dúvidas

1. O cartão de conexão deve virar diálogo no app (como os formulários de Configurações) ou ficar
   inline como nesta prancha?
2. "Aprovar" numa ação destrutiva deve ser o botão verde de ação ou o vermelho de perigo? Mantive o
   verde porque o contrato chama de aprovação, não de exclusão.
3. Os dois links para Pedidos e Atividade podem ficar no topo da seção de Configurações, ou o dono
   prefere que só o Ctrl+K os encontre?
4. A prancha deve incluir carregando e erro agora, ou fica para a pista F com os componentes do app?

## Aceite do dono (06/12/2026)

O dono aprovou a prancha e as quatro recomendações para a pista F:

1. "Conectar uma IA" vira um **diálogo** no app, com o mesmo conteúdo do cartão da prancha.
2. "Aprovar" fica **vermelho** em pedido de apagar e **verde** em pedido que manda evento ao Google.
3. Os links "Pedidos da IA" e "Atividade da IA" ficam no topo de Configurações › IA.
4. Os estados de carregamento e de erro são desenhados na própria pista F, sem nova prancha.
