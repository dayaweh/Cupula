# QA — Fase 6 (Projetos)

Data: 19/11/2026. Escopo: QA manual dirigido de **Projetos** — cúpulas e status, projeto com
todos os campos e nota ligada, quadro (arrastar, desfazer e "Mover para…"), lista com filtros,
arquivo e reabrir, detalhe com marcos e tarefas por marco, progresso automático e manual, nota
compartilhada e `[[ ]]`, calendário na fonte "Projetos" e bloco de tempo, visão Tarefas com
"Avulsas", redirecionamento de `/calendario/tarefas`, meta de fonte Projeto, sino, cartão da
Início, Ctrl+K, apagar o projeto e desfazer, tema escuro e acessibilidade (rótulos, foco e
árvore ARIA), com o app real (`apps/server` + build de `apps/web`) no Chrome instalado,
dirigido por Playwright, como uma pessoa usaria.

Nenhum arquivo de `apps/` ou `packages/` foi alterado por esta tarefa. Além deste relatório, o
repositório ganhou o fluxo `projetos` e derivados e o mapa da funcionalidade na skill
`verify-cupula` (ver "Arquivos criados ou alterados").

Base da rodada: commit **`71d1d4f`** (`fix(web): fase 6, meta de projeto removido continua
editavel e o formulario nao reenvia projectId sem mudanca`). No início e no fim, a árvore tinha
alterações **não commitadas de outro agente** em `packages/domain/src/agenda/providers/*.ts`,
`packages/domain/src/goals/sources*.ts`, `packages/domain/src/services/projects*.ts`,
`packages/domain/src/agenda/day-bounds.ts` e `scripts/bench-projects.ts`; elas entraram no build
desta rodada e **não** são desta pista. O trabalho de outra pista não foi tocado.

Regra que esta rodada respeitou: **sem Google, sem rede externa**. A skill sobe o servidor com
`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` neutralizados, cofre em pasta temporária e porta
própria (`4460`); a pasta `data/` e a porta `4317` não foram usadas. O bloco de tempo nasceu no
calendário local "Pessoal".

## Como rodar

Pré-requisitos: Node 26.13.0, Google Chrome em `C:\Program Files\Google\Chrome\Application\chrome.exe`
e as dependências já instaladas. Nada foi baixado (sem `npm install`, sem `npx playwright install`).

1. **Um build**, com a árvore como estava (19:26 locais), porque a skill não roda build:

   ```powershell
   npm run build
   ```

   Vite 8.3.8, 2 855 módulos, 1,52 s; `dist/index.html` com 1 883 bytes. O aviso de sempre do
   bloco de Anotações (831 kB). O `apps/web/dist` não foi regravado por outro processo durante a
   rodada (o `doctor` confere `mtime`/tamanho a cada passo).

2. **Skill de verificação** (nenhuma alteração no app):

   ```powershell
   node .claude/skills/verify-cupula/scripts/launch.mjs
   node .claude/skills/verify-cupula/scripts/doctor.mjs --run <run>
   ```

   A execução final foi `20261119-201247-6hqcul`, em `http://cupula.localhost:4460`, cofre em
   `%TEMP%\cupula-verify-20261119-201247-6hqcul-*`. O `launch` levou ~2,4 s e o `doctor` deu
   `PRONTO` em todas as conferências.

3. **Fluxos**, todos no mesmo `--run` (o cofre é o mesmo; os nomes levam o sufixo `6hqcul`):

   ```powershell
   node .claude/skills/verify-cupula/scripts/drive.mjs --run 20261119-201247-6hqcul --flow acesso
   node .claude/skills/verify-cupula/scripts/drive.mjs --run 20261119-201247-6hqcul --flow projetos
   node .claude/skills/verify-cupula/scripts/drive.mjs --run 20261119-201247-6hqcul --flow projetos-detalhe
   node .claude/skills/verify-cupula/scripts/drive.mjs --run 20261119-201247-6hqcul --flow projetos-fim
   node .claude/skills/verify-cupula/scripts/drive.mjs --run 20261119-201247-6hqcul --flow projetos-bloco
   node .claude/skills/verify-cupula/scripts/drive.mjs --run 20261119-201247-6hqcul --flow projetos-papeis
   node .claude/skills/verify-cupula/scripts/drive.mjs --run 20261119-201247-6hqcul --flow projetos-360
   node .claude/skills/verify-cupula/scripts/drive.mjs --run 20261119-201247-6hqcul --flow projetos-escuro
   ```

   Os sete resumos de fluxo de Projetos terminaram com `"passed": true`, **zero** erro de console,
   zero `pageerror` e zero violação de CSP. O fluxo `acesso` também passou.

4. **Papéis e horizonte pelo domínio**, no mesmo banco do cofre, como os testes fazem (usuário
   sintético em `users` + `cupola_members`, sem sessão), com a senha descartável da skill:

   - `papeis/papeis.json`: matriz `viewer`/`editor`/`owner`.
   - `horizonte/horizonte.json`: o job `agenda.reminder_horizon` cria e limpa os lembretes de
     prazo e marco.

5. **Evidência** em `.claude/skills/verify-cupula/evidence/20261119-201247-6hqcul/` (gitignored,
   preservada no encerramento): **62 capturas PNG**, 62 árvores ARIA do mesmo instante e 27
   leituras de API em JSON, além de `run.json`, `doctor.json` e `server.log`.

## O que foi coberto

|   # | Fluxo                                                                                                    | Como terminou                                                                                                                                                                                                  |
| --: | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | Primeiro acesso pela tela; cúpula pessoal com os seis status                                             | ok: cofre criado, senha fraca recusada, sair/entrar; "Pessoal" com Ideia, Planejado, Em andamento, Pausado, Concluído e Cancelado, cada um com o tipo fixo                                                     |
|   2 | Criar a cúpula "Casa QA 6hqcul"                                                                          | ok: "Cúpula criada", card "1 membro · 0 projeto"                                                                                                                                                               |
|   3 | Status: renomear, recolorir, criar, reordenar, apagar sem projeto e apagar com `moveTo`                  | ok, com a ressalva do layout (QA-6-01): "Em andamento" → "Mãos à obra", turquesa; "Em revisão" criado, subiu e foi apagado; "Para revisar" com o projeto manual foi apagado movendo para "Pausado"             |
|   4 | Criar o projeto com todos os campos, inclusive a nota ligada pelo seletor                                | ok: 🍳, violeta, prioridade alta, "Mãos à obra", 19/11–03/12/2026, área "Saúde", nota "Notas da reforma 6hqcul" (API `08-api-project-detail.json`)                                                             |
|   5 | Quadro: arrastar o card, desfazer e "Mover para…" pelo teclado                                           | ok: "Projeto movido para Pausado", "Mudança desfeita"; menu por Tab + Enter levou a "Concluído"; a coluna de destino precisou ser rolada (QA-6-02)                                                             |
|   6 | Lista com filtros de tipo, área e prazo; 1280 e 360 px                                                   | ok: filtros combinados, vazio com "Nenhum projeto com esses filtros"; a 360 o router caiu na lista, sem rolagem lateral (`scrollWidth = 360`)                                                                  |
|   7 | Arquivo e reabrir                                                                                        | ok: o cancelado aparece no arquivo, "Reabrir projeto" em "Pausado" e o projeto volta ao quadro; a linha do arquivo não é `article` (QA-6-03)                                                                   |
|   8 | Detalhe: marcos; tarefas por marco com arrastar e menu; progresso; manual sem tarefas                    | ok: "Demolição" criado; 3 tarefas (2 no marco, 1 sem); concluir "Comprar piso" deu 33% (1 de 3); "Mover para marco…" e arrastar reordenaram; o manual aceitou 40% e a API confirmou `mode: manual`             |
|   9 | Nota: vincular e abrir; selo; `[[ ]]` só da cúpula                                                       | ok: "Abrir nota" levou a `/anotacoes/<id>`, selo "Nota do projeto · Reforma da cozinha 6hqcul" e "Seu papel: Dono"; `[[Nota` sugeriu "Notas da reforma" e "Notas do manual", não a "Nota pessoal"              |
|  10 | Calendário: fonte Projetos, prazo e marco, arrastar a tarefa para a grade, bloco com projeto e concluído | ok: marcadores de prazo (03/12) e marco (26/11); desligar a fonte escondeu o marcador e manteve a tarefa; bloco criado às 14h (14:00–15:00) e, depois de concluir a tarefa, o chip ficou marcado "concluída"   |
|  11 | Visão Tarefas com "Avulsas" e o redirecionamento de `/calendario/tarefas`                                | ok: `/calendario/tarefas?tarefa=<id>` → `/projetos/tarefas?tarefa=<id>`, grupo "Avulsas" e o projeto no topo                                                                                                   |
|  12 | Meta com fonte Projeto                                                                                   | ok: meta numérica "Projeto", 0→10 tarefas; concluir uma tarefa nova subiu o valor de 2 para 3 (API `35-api-goal-*.json`); a tela mostra "3 tarefas de 10 tarefas" e 30% (ressalva QA-6-04)                     |
|  13 | Sino                                                                                                     | ok: "Notificações" com "Reforma da cozinha 6hqcul"; o horizonte criou prazo (02/12 09:00) e marco (25/11 09:00), limpou os dois com `remindEnabled = false` e os recriou ao religar                            |
|  14 | Cartão na Início                                                                                         | ok: "Em andamento", projeto com barra, prazo e tarefas abertas; "Próximos prazos e marcos" com o marco e o prazo; "Ver todos os projetos"                                                                      |
|  15 | Ctrl+K                                                                                                   | ok: "Reforma…" na paleta com o tipo "Projeto"; Enter abriu `/projetos/<id>`                                                                                                                                    |
|  16 | Apagar o projeto e desfazer                                                                              | ok: diálogo com "voltam para Avulsas" e "nota"; as tarefas ficaram em "Avulsas" (`projectId: null` na API) e "Desfazer" restaurou o projeto                                                                    |
|  17 | Tema escuro                                                                                              | ok: lista e detalhe em 1280, detalhe em 360; tokens da área coerentes, texto e ícones mantidos                                                                                                                 |
|  18 | Leitor de tela: rótulos e foco                                                                           | ok com ressalvas: Tab alcança o menu do card, anel de foco visível, menu com "Mover para…"/"Editar projeto", `aria-valuenow="40"` na barra, papéis "Dono/Leitor/Editor" e `aria-live` de status; sem NVDA real |
| 18b | Membros `viewer`/`editor` no mesmo banco e a tela do dono                                                | ok: matriz no domínio (veja abaixo) e diálogo "Membros de Casa QA 6hqcul" com "Você Dono", "Maria (leitora) Leitor" e "Pedro (editor) Editor" + aviso de multiusuário                                          |

A matriz de papéis (`papeis/papeis.json`), pelo domínio e no mesmo cofre:

| Papel    | Lê o projeto | Cria tarefa | Muda status/paleta | Apaga projeto | Mexe em membro | Define a própria área |
| -------- | ------------ | ----------- | ------------------ | ------------- | -------------- | --------------------- |
| `viewer` | sim          | 403         | 403                | 403           | 403            | sim                   |
| `editor` | sim          | sim         | sim                | 403           | 403            | sim                   |
| `owner`  | sim          | sim         | sim                | sim           | sim            | sim                   |

A área da dona continuou "Saúde" depois de a leitora definir a área dela (a linha é por membro).

## Achados

Legenda de severidade: Bloqueante, Alta, Média, Baixa, Cosmética. Nada foi corrigido por esta
tarefa. Nos achados sem menção a console ou rede, não houve erro de console nem requisição
falha no momento da reprodução; os sete fluxos de Projetos terminaram sem erro de console,
`pageerror` ou CSP.

### QA-6-01 — Editor de status sobrepõe os controles e o clique em "Apagar <status>" cai no seletor de cor (Média)

**Onde provavelmente está:** `apps/web/src/pages/projects/status-dialog.tsx` — cada linha é
`grid ... sm:grid-cols-[minmax(0,1fr)_auto]` com o nome e o seletor de cor na primeira coluna e
as ações na segunda. O bloco do nome tem o texto longo ("Mãos à obra — ativo") e o seletor de
cor com `w-full` dentro de `flex max-w-xs`; a segunda coluna (Renomear + Subir + Descer +
Apagar) é mais larga que a sobra, a primeira coluna colapsa e o conteúdo transborda por cima
dos botões. O `<select>` de cor fica por cima do centro do botão "Apagar".

**Reproduzir:**

1. Abra `/projetos` com uma cúpula que tenha os seis status.
2. Clique "Status" e olhe qualquer linha (por exemplo "Mãos à obra — ativo").
3. Tente clicar "Apagar Mãos à obra" no centro do botão.

**Esperado (7.8 e 7.10):** nome, cor e ações em colunas distintas, sem sobreposição; "Apagar
<status>" acionável por mouse e teclado.

**Obtido:** o texto do nome, o seletor de cor e os botões se desenham no mesmo espaço; o
seletor de cor cobre o centro do botão de apagar e o clique é interceptado por ele. Pelo
teclado (foco + Enter) o diálogo de apagar abre normalmente, e o fluxo fechou a prova assim.
O mesmo acontece com "Renomear", "Subir" e "Descer" nas linhas mais longas, que ficam com o
texto sobreposto. O restante do diálogo (formulário de criação) está correto.

**Evidência:** `…/20261119-201247-6hqcul/projetos/05-status-renomeado-e-recolorido.png`,
`06-status-criado-e-reordenado.png`, `07-status-apagado.png`; a tentativa de clique por
ponteiro e o erro do Playwright ("`<select>` … intercepts pointer events") ficaram em
`…/20261119-194217-c6bsx6/projetos/falha.png` de uma passada anterior no mesmo build.

**Por que importa:** "apagar um status com projetos e escolher o destino" é item explícito do
critério de pronto; um mouse que erra o alvo e abre/aciona a cor no lugar do apagar é um beco
sem sinal. O caminho de teclado existe, mas a linha está visualmente quebrada em qualquer
leitura.

### QA-6-02 — O quadro não cabe em 1280: a última coluna visível é cortada e a rolagem lateral não aparece (Média)

**Onde provavelmente está:** `apps/web/src/pages/projects/board.tsx` — as colunas usam
`auto-cols-[minmax(17rem,20rem)]` dentro do `ScrollArea axis="x"`. Com os cinco status visíveis
(o cancelado sai do quadro), o conteúdo fica em **1 648 px** e a área visível em **944 px** na
janela de 1280; só três colunas aparecem e a terceira é cortada na borda direita, com o card,
o número de tarefas abertas e o menu "…" cortados. A barra de rolagem horizontal não é visível
na captura.

**Reproduzir:**

1. Abra `/projetos?cupula=<Casa>` em 1280 × 800 com os seis status padrão.
2. Olhe a terceira coluna ("Mãos à obra") e o card do projeto.

**Esperado (7.10: "1280 px: quadro completo"):** as colunas do quadro visíveis por inteiro em
1280, ou um sinal claro de que há mais colunas (barra/indicador) e o card inteiro legível.

**Obtido:** a coluna "Mãos à obra" é cortada na borda direita; o card mostra "0 tarefa aber…" e
o menu "…" fica parcialmente fora. O quadro rola na horizontal (medido: `scrollWidth` 1 648,
`clientWidth` 944) e o arrasto para uma coluna fora da janela só funciona depois de rolar até
ela. Em 360 a lista é o destino (`/projetos` → `/projetos/lista`) e isso está correto.

**Evidência:** `…/20261119-201247-6hqcul/projetos/09-projeto-no-quadro.png`,
`10-card-arrastado.png`, `12-mover-pelo-teclado.png`; a medição do `ScrollArea` está no
`summary.json` de `…/20261119-194217-c6bsx6/projetos-debug/summary.json`
(`scrollLeft: 684`, `scrollWidth: 1648`, `clientWidth: 944`) — sonda descartada depois.

**Por que importa:** o quadro é a tela principal da área e o contrato pede "quadro completo" em 1280. A rolagem funciona, mas sem barra visível o corte do card e do menu parece um card
quebrado; é o primeiro contato de quem abre Projetos.

### QA-6-03 — As linhas do Arquivo não são `article` com o nome do projeto, ao contrário do quadro e da lista (Baixa)

**Onde provavelmente está:** `apps/web/src/pages/projects/archive.tsx` — cada item é
`<li><ProjectRow … /></li>`, sem o `<article aria-label={project.name}>` que o quadro
(`board.tsx`) e a lista (`list.tsx`) usam. O `ProjectRow` continua com o link, o status e
"Reabrir".

**Reproduzir:**

1. Abra `/projetos/arquivo?cupula=<Casa>` com um projeto cancelado.
2. No leitor de tela (ou na árvore ARIA), procure o projeto por papel "article" ou por landmark
   com o nome dele.

**Esperado (7.3 e 7.10, e a consistência com quadro/lista):** cada projeto do arquivo exposto
como um artigo nomeado, como nas outras duas visões, para a navegação por artigos/landmarks
encontrar o item.

**Obtido:** não existe `article` no arquivo; o nome do projeto é um link dentro de um
`listitem` sem nome acessível próprio. O fluxo só conseguiu localizar a linha pelo texto do
projeto. As ações continuam rotuladas ("Reabrir <nome>").

**Evidência:** `…/20261119-201247-6hqcul/projetos/16-arquivo.png` e
`16-arquivo.aria.txt`; o roteiro precisou trocar `getByRole('article')` por texto justamente
porque o papel não existe.

**Por que importa:** é uma inconsistência pequena, mas o arquivo é a terceira visão da mesma
lista e quem navega por landmarks/artigos perde o agrupamento que o quadro e a lista dão.

### QA-6-04 — O gráfico da meta de projeto mostra frações de "tarefas" e repete o mesmo dia no eixo (Baixa)

**Onde provavelmente está:** o gráfico do detalhe da meta (componente da fase 4 reusado em
`apps/web/src/pages/goals/…`): com a fonte `project`, a unidade é "tarefas" (inteira), mas o
eixo Y calcula quatro faixas entre o valor atual e o alvo (por exemplo 3 → 10) e escreve
"3,3333 tarefas" e "3,6667 tarefas"; o eixo X repete o mesmo dia ("19/11, 19/11, 20/11,
20/11") quando a série tem poucos pontos.

**Reproduzir:**

1. Crie a meta "Concluir 10 tarefas da reforma" com fonte "Projeto" e conclua uma tarefa do
   projeto (aqui, valor atual 3 de 10).
2. Abra o detalhe da meta e olhe o gráfico.

**Esperado (2.8: unidade fixa "tarefas"):** faixas inteiras (3, 4, … 10) e dias distintos, ou
um gráfico adequado a uma série curta de contagem.

**Obtido:** os rótulos do eixo Y são "3 tarefas", "3,3333 tarefas", "3,6667 tarefas" e
"4 tarefas"; o eixo X mostra "19/11, 19/11, 20/11, 20/11". O valor principal está certo ("3
tarefas de 10 tarefas", 30%) e o cartão da meta não é afetado.

**Evidência:** `…/20261119-201247-6hqcul/projetos-fim/35-meta-de-projeto.png`;
`35-api-goal-before.json`/`35-api-goal-after.json` (2 → 3).

**Por que importa:** uma tarefa é contável; "3,3333 tarefas" e o mesmo dia repetido passam a
impressão de dado quebrado, num painel que a pessoa abre para acompanhar o esforço. O número
grande continua correto, por isso a severidade é baixa.

## O que funcionou bem

- **Cúpula pessoal e status:** a cúpula "Pessoal" nasce com os seis status na ordem e com o
  tipo certo; o card mostra papel, membros e projetos. A renomeação/recoloração não mexe no
  tipo, e o editor mostra "Mãos à obra — ativo".
- **Criação do projeto:** o diálogo guarda nome, descrição, emoji, paleta (sem hex livre),
  status, início, prazo, prioridade, a área do criador e a nota; a API devolve os mesmos
  valores e a nota aparece no card ao voltar.
- **Quadro e teclado:** o arrasto move com atualização otimista e o aviso "Desfazer" restaura;
  "Mover para…" funciona com Tab/Enter e o `aria-live` anuncia o novo status. O card lê
  progresso, prazo, área e tarefas abertas do servidor.
- **Lista:** os filtros de tipo, área e prazo combinam; o vazio é explícito; em 360 as linhas
  viram cartões e a página não rola para o lado.
- **Arquivo:** o cancelado sai do quadro e aparece no arquivo; "Reabrir" escolhe um status
  aberto e o devolve; o caminho do prazo/status está legível.
- **Detalhe e tarefas:** marcos por data, grupos por marco + "Sem marco", concluir, reabrir,
  editar pelo menu, "Mover para marco…" e arrastar/reordenar com a ordem confirmada pela API.
  O progresso automático é 1 de 3 = 33% e o manual só aparece sem tarefa contável (40%).
- **Nota:** a nota é aberta pelo projeto, o selo diz o projeto e o papel, e o editor mostra o
  aviso de que a nota acompanha o projeto. `[[ ]]` sugere só as notas da cúpula; a nota
  pessoal e a nota de fora não aparecem (a API de `link-targets` confirma).
- **Calendário:** a fonte "Projetos" liga por padrão; prazo e marco são marcadores de dia
  inteiro com o nome, e a tarefa do projeto leva a cor e o nome do projeto. O bloco criado pelo
  arrasto fica local ("Pessoal"), 14:00–15:00, e depois de concluir a tarefa continua na agenda
  marcado "concluída".
- **Tarefas, meta, sino e Início:** `/calendario/tarefas` leva à visão nova com o `tarefa` na
  URL; "Avulsas" aparece no fim. A meta de projeto subiu 2 → 3 ao concluir uma tarefa nova; o
  sino mostrou o aviso do projeto; o cartão da Início trouxe o projeto ativo, o progresso, o
  prazo e o marco.
- **Apagar e desfazer:** o diálogo avisa que as tarefas voltam para "Avulsas" e que a nota sai
  da cúpula; as tarefas ficaram em "Avulsas" (`projectId: null`) e o desfazer restaurou o
  projeto (e o retrato do desfazer devolveu a nota à cúpula).
- **Busca, tema e acessibilidade:** Ctrl+K achou o projeto e abriu o detalhe; claro e escuro
  funcionam em 1280 e 360; o anel de foco (2 px) aparece no menu do card, o menu é navegável por
  teclado, a barra expõe `aria-valuenow` e os membros têm papel por extenso.
- **Zero erro de console/CSP** nos sete fluxos de Projetos, inclusive na nota e no calendário.
- **Papéis:** a matriz pelo domínio confirma 403 para escrita de `viewer`, criação de tarefa
  para `editor` e 403 para apagar projeto/mexer em membros; o `viewer` pode definir a própria
  área. A tela do dono lista os três membros em leitura.

## Problemas visuais observados nas capturas

- **Editor de status** (QA-6-01): linhas com nome, seletor de cor e ações sobrepostos
  (`05-status-renomeado-e-recolorido.png`, `06-status-criado-e-reordenado.png`).
- **Quadro em 1280** (QA-6-02): terceira coluna e card cortados na borda; sem barra horizontal
  visível (`09-projeto-no-quadro.png`).
- **Gráfico da meta** (QA-6-04): "3,3333 tarefas"/"3,6667 tarefas" e datas repetidas
  (`35-meta-de-projeto.png`).
- **Capturas `fullPage`:** a barra lateral fixa se repete e "Pular para o conteúdo" aparece
  flutuando (por exemplo `18-detalhe-cabecalho.png`); é artefato do `fullPage` com
  `position: fixed`, não defeito do app.
- **Diálogos capturados durante a animação:** `05-status-…` e `39-apagar-projeto.png` saíram
  translúcidos porque o Radix ainda estava animando; as capturas após ~400 ms (por exemplo
  `47-membros-com-papeis.png`) saem nítidas. É artefato do roteiro, não do app.
- **Cabeçalho do período no calendário a 360:** "03/12/2026 – 02/01/20…" fica truncado; o
  intervalo continua legível e as setas navegam. Observação cosmética, não é achado.

## O que não foi possível testar

- **Leitor de tela real (NVDA/VoiceOver):** a conferência foi por árvore ARIA, papéis, nomes,
  ordem de Tab, `aria-live` e `aria-valuenow`, com uma árvore por captura.
- **Firefox, Edge e Safari:** só o Chrome instalado.
- **Larguras intermediárias (768–1024 px):** a rodada cobriu 1280 e 360.
- **Apagar o bloco de tempo e conferir que a tarefa fica:** o bloco foi criado e concluído, mas
  o ciclo "apagar o bloco → a tarefa fica" não foi exercitado nesta rodada.
- **Tarefa recorrente, subtarefa e cancelada fora do progresso:** a regra foi lida no código e
  no contrato, mas não montada na tela.
- **Nota de projeto na lixeira, restauração e purga:** o selo e o aviso existem, mas o ciclo da
  lixeira não foi exercitado.
- **Renomear/apagar cúpula e editar/remover membro pela tela:** criar cúpula e ler membros
  foram feitos; as demais ações de cúpula não.
- **`[[ ]]` a partir de uma nota pessoal:** só o lado da nota de cúpula foi provado.
- **Google:** o ambiente estava sem credenciais e o bloco ficou em calendário local "Pessoal";
  não houve medição de "zero requisição" ao servidor falso do Google nesta rodada.
- **A cadência real do horizonte e do `reminders.fire`:** o horizonte foi chamado pelo domínio
  e o aviso do sino foi entregue pelo job real do servidor; não esperei a hora cheia do job.
- **e2e (`npm run e2e`):** não rodei — a tarefa pediu QA com build e fluxos próprios; a suíte
  usa `apps/web/dist` e podia cruzar com o build de outro agente.

## Observações de instrumentação

- **Um build só:** `npm run build` uma vez (19:26), porque a skill serve o `apps/web/dist` e não
  roda build. O `doctor` confirmou, em cada fluxo, que o `mtime`/tamanho do `index.html` era o da
  subida; nenhum outro processo regravou o build durante a rodada.
- **Instância isolada:** `launch.mjs` escolheu a porta 4460, criou a pasta
  `cupula-verify-20261119-201247-6hqcul-*` em `%TEMP%` e neutralizou o Google. O `cleanup` mata
  só o PID guardado, confere a porta e apaga a pasta; a evidência fica.
- **Fluxos em partes:** a jornada passa de dez minutos e o `drive` executa **um** fluxo por vez;
  a prova foi dividida em `projetos` (cúpulas/status/projeto/quadro/lista/arquivo),
  `projetos-detalhe` (detalhe/tarefas/nota/calendário/bloco), `projetos-fim` (Tarefas/meta/sino/
  Início/Ctrl+K/apagar/tema/foco), `projetos-bloco`, `projetos-papeis`, `projetos-360` e
  `projetos-escuro`. As partes são retomáveis: acham pelo nome com o sufixo do run e não
  duplicam o que já existe.
- **Arrasto:** o quadro e a grade são HTML5 drag. O gesto do Playwright precisa de pausa entre
  `mousedown` e o primeiro movimento e de a coluna de destino estar dentro da janela; o fluxo
  rola o destino para o centro antes (foi o que separou um defeito real de uma limitação do
  gesto na primeira tentativa).
- **Papéis:** `viewer`/`editor` são usuários sintéticos no mesmo banco, criados por um script de
  domínio (`createCupolasService(...).addMember`), sem sessão de navegador, como em 6.7. A tela
  do dono é a única tela possível; a matriz de 403/404 fica em `papeis/papeis.json`.
- **Sino:** o aviso da prova é uma linha de `reminders` criada pela API (entidade `project`) e
  entregue pelo job real `reminders.fire` (o fluxo espera até 2,5 min). O horizonte em si foi
  chamado pelo domínio (`refreshReminderHorizon`) e o resultado está em
  `horizonte/horizonte.json`: um lembrete para o prazo e um para o marco, ambos às 09:00 um dia
  antes; `remindEnabled = false` apaga os dois e religar os recria.
- **Tema:** é preferência persistida; um fluxo que termina no escuro deixaria o próximo escuro.
  Os fluxos que precisam do claro fazem `PATCH /settings { theme: 'light' }` antes de capturar, e
  o de 360 alterna claro → escuro para as duas capturas.
- **Cofre da prova:** o cofre é novo por run. As tarefas, metas e avisos citados são os do run
  final `6hqcul`; os números do quadro (29%, 2 de 7) são do estado depois da matriz de papéis
  (que cria uma tarefa de editor) e da meta (que cria mais uma). Nada foi "consertado" por fora
  para a captura.

## Situação das verificações do repositório

Esta tarefa é **QA**: não alterou `apps/` nem `packages/`. Os únicos arquivos de código mexidos
são os da skill de verificação (`.mjs`) e o mapa/relatório (`.md`). Assim:

- `npx prettier --write` e `npx prettier --check` nos arquivos alterados: limpos.
- `npx eslint` nos fluxos e no `drive.mjs`: limpo (quando o caminho é coberto pelo lint do
  repositório).
- `npm run typecheck`, `npx vitest run`, `npm run e2e` e o build de novo: **não rodados** — o
  app não foi tocado por esta tarefa e o build desta rodada é o que a skill serviu.

## Arquivos criados ou alterados

- `docs/qa/fase-6.md` (este arquivo).
- `.claude/skills/verify-cupula/scripts/drive.mjs` — registra os fluxos de Projetos.
- `.claude/skills/verify-cupula/scripts/flows/projetos.mjs` — cúpulas, status, projeto, quadro,
  lista e arquivo.
- `.claude/skills/verify-cupula/scripts/flows/projetos-detalhe.mjs` — detalhe, marcos, tarefas,
  manual, nota, calendário e bloco.
- `.claude/skills/verify-cupula/scripts/flows/projetos-fim.mjs` — Tarefas, meta, sino, Início,
  Ctrl+K, apagar/desfazer, tema e foco.
- `.claude/skills/verify-cupula/scripts/flows/projetos-bloco.mjs` — bloco concluído na agenda.
- `.claude/skills/verify-cupula/scripts/flows/projetos-papeis.mjs` — membros na tela do dono.
- `.claude/skills/verify-cupula/scripts/flows/projetos-360.mjs` — detalhe, calendário e Tarefas a
  360 px, claro e escuro.
- `.claude/skills/verify-cupula/scripts/flows/projetos-escuro.mjs` — detalhe a 1280 no escuro.
- `.claude/skills/verify-cupula/features/projetos.md` e `features/README.md` — mapa da
  funcionalidade.
- Fora do repositório, em `%TEMP%\opencode\qa6-*.mjs`: o seed de papéis e o exercício do
  horizonte; em `%TEMP%\cupula-verify-20261119-201247-6hqcul-*`, o cofre, apagado no cleanup.
- A pasta de evidência `.claude/skills/verify-cupula/evidence/20261119-201247-6hqcul/` ficou
  preservada (gitignored): 62 PNGs, 62 árvores ARIA, 27 JSONs, `run.json`, `doctor.json` e
  `server.log`. Os fluxos de tentativas anteriores (`194217-c6bsx6`, `195129-t6agcq`) também
  ficaram, com as capturas que provam o QA-6-01 (a interceptação do clique) e a sonda do
  `ScrollArea`.

## Sugestões para a próxima rodada

1. **QA-6-01 primeiro:** trocar o grid da linha do status por um layout que não dependa de a
   segunda coluna caber (`flex-wrap` com o nome/cor e as ações em linhas separadas, ou ações em
   `DropdownMenu`), e cobrir com um teste de tela que clique em "Apagar" com o ponteiro. Hoje o
   item "apagar status com `moveTo`" só fecha pelo teclado.
2. **QA-6-02:** decidir entre colunas menores, um indicador de rolagem ou o `ScrollArea` com
   barra sempre visível em 1280; se o quadro completo não couber, ajustar o texto de 7.10 e
   avisar na tela que há mais colunas.
3. **QA-6-03:** envolver cada linha do arquivo no mesmo `<article aria-label>` do quadro/lista
   (ou dar um `role="listitem"` nomeado) e prender isso num teste de árvore ARIA.
4. **QA-6-04:** formatar o eixo da meta pela unidade (`tarefas` inteiras) e não repetir dias
   quando a série tem um ponto; vale um teste do componente de gráfico com a fonte `project`.
5. **Cobertura que ficou:** apagar o bloco e a tarefa ficar, recorrente/subtarefa/cancelada no
   progresso, lixeira/restauração/purga da nota, renomear/apagar cúpula, membro pela tela,
   `[[ ]]` a partir da nota pessoal, 768–1024 px, leitor de tela real e o e2e de Projetos.

## Status depois das correções

Data: 19/11/2026. Base: `7ae9e42` (o commit deste QA) com as alterações não commitadas do
outro agente no domínio, que entraram no build. O estado foi conferido no código, nos testes de
tela, no e2e e numa instância nova da `verify-cupula` (`20261119-204948-lakk8k`), com as
capturas em `…/evidence/20261119-204948-lakk8k/qa6-fix/` e a leitura em `result.json`.

| Achado  | Estado    | Correção / evidência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QA-6-01 | Corrigido | `status-dialog.tsx`: cada linha agora tem duas faixas — nome e ações na primeira, cor na segunda —, então o seletor não cobre mais os botões. O clique por ponteiro em "Apagar Em andamento" abriu o diálogo de confirmação na instância de verificação (`qa6-fix/02-status-corrigido.png`, `result.json` com `alertVisible: true`). Não há teste de layout no jsdom (não mede caixa); os testes de tela do editor (criar, renomear, reordenar, apagar com `moveTo`) seguem verdes.                                                                                                                                                                                              |
| QA-6-02 | Corrigido | `board.tsx`: as colunas passam a `minmax(17rem,1fr)` — esticam quando cabem, param no mínimo e o quadro rola — e o quadro ganhou um indicador de rolagem horizontal próprio, visível quando `scrollWidth > clientWidth`, que acompanha a rolagem e aceita clique para pular. Em 1280 com os cinco status, o card fica inteiro na coluna e a barra mostra que há mais colunas (`qa6-fix/01-quadro-corrigido.png`; `scrollWidth` 1 408, `clientWidth` 944, 5 colunas no `result.json`). As 4 baselines do quadro (1280/360, claro/escuro) foram regravadas e conferidas; a 360 cresceu porque a coluna agora tem 272 px e o card quebra em mais linhas, com o indicador no rodapé. |
| QA-6-03 | Corrigido | `archive.tsx`: cada linha do arquivo é um `<article aria-label={project.name}>`, como no quadro e na lista. `archive.test.tsx` ganhou a asserção do papel `article` e o teste falhava antes; no Chrome, `archiveArticles` devolveu `["Mudança de armários"]` (`qa6-fix/03-arquivo-article.png`).                                                                                                                                                                                                                                                                                                                                                                                 |
| QA-6-04 | Corrigido | A causa estava no **front**, não no domínio: `LineChart` ganhou `integerY` (marcas inteiras) e passa a deduplicar rótulos do eixo X; a meta de projeto passa `integerY={goal.source === 'project'}`. Os testes novos de `charts.test.tsx` e `goal-detail-page.test.tsx` falhavam antes ("5.333333333333334 tarefas" e 5 marcas para 2 dias) e passam; no Chrome, o eixo Y mostra "1 tarefas"/"2 tarefas" e o X "19/11"/"20/11" (`qa6-fix/04-meta-corrigida.png`). `packages/domain` não foi tocado.                                                                                                                                                                              |

**Verificações desta rodada:**

- `npx vitest run apps/web/src/pages/projects apps/web/src/pages/goals packages/ui/src/components/charts`:
  23 arquivos e **157 testes** verdes. Depois do último ajuste do quadro, os 5 arquivos
  afetados (`board`, `status-dialog`, `archive`, `goal-detail-page` e `charts`) foram rodados de
  novo: **39 testes** verdes.
- `npx tsc -p tsconfig.web.json --noEmit`: limpo.
- `npm run build`: usado pelo e2e e pela instância de verificação.
- `npm run e2e -- tests/projetos.spec.ts tests/96-regressao-visual-projetos.spec.ts`:
  **47 testes passaram** (23 de `projetos` + 24 baselines; os demais ficam pulados pelos
  projetos do Playwright, como de costume). As 4 baselines do quadro foram as únicas
  regravadas; as outras 20 não mudaram. O comando `npx playwright test e2e/tests/...` a partir
  da raiz **não** carrega o `e2e/playwright.config.ts` (sem `baseURL`/`webServer`) e falha com
  "Invalid URL"; o caminho certo é `npm run e2e -- tests/...` (ou rodar de `e2e/`).
- `verify-cupula` `20261119-204948-lakk8k`: o quadro com 5 status mostra o indicador e o card
  inteiro, o editor de status está sem sobreposição e aceita o clique em apagar, o arquivo
  expõe o `article` e o gráfico da meta de projeto não tem frações nem dia repetido.

**Arquivos alterados nesta correção:**

- `apps/web/src/pages/projects/status-dialog.tsx`, `board.tsx`, `archive.tsx` e
  `archive.test.tsx`.
- `apps/web/src/pages/goals/goal-detail-page.tsx` e `goal-detail-page.test.tsx` (só o gráfico e
  a formatação do eixo).
- `packages/ui/src/components/charts/line-chart.tsx` e `charts.test.tsx` (o gráfico da meta
  mora em `packages/ui`).
- `e2e/tests/96-regressao-visual-projetos.spec.ts-snapshots/quadro-{1280,360}-{light,dark}-desktop-win32.png`
  (4 baselines).
- `docs/qa/fase-6.md` (este status).

**Veredito:** os quatro achados estão corrigidos e cobertos por teste de tela, de componente,
baseline visual ou clique real na instância de verificação. Nada no domínio foi alterado; a
lista de cobertura que ficou fora da rodada de QA continua a mesma.
