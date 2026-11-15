# QA — Fase 2 (Calendário, tarefas e rotinas)

Data: 15/11/2026. Escopo: QA manual exploratório de **Calendário, Tarefas e Rotinas** com o app real (servidor de `apps/server` + build de `apps/web`) no Chrome instalado, dirigido por Playwright, como uma pessoa usaria. Nenhum arquivo de `apps/` ou `packages/` foi alterado; o único arquivo do repositório criado é este.

Esta rodada tem duas bases, e a diferença entre elas importa:

- **Build A** — commit `f698c44` (`feat(web): Inicio com agenda de hoje e integracoes de tela (fase 2, E5)`), árvore limpa, build em `%TEMP%\opencode\qa2\web-dist` às 22:44 UTC. É a base da maior parte do roteiro.
- **Build B** — a árvore em trabalho às 23:33 UTC, depois do commit `9d6ab6d` (revisão de código) e das correções ainda **não commitadas** de outro agente (a árvore tinha 47 arquivos modificados e 7 novos quando esta seção foi escrita). Serve só para rechecar os achados bloqueantes; está identificada como tal em cada um.

## Como rodar

Pré-requisitos: Node 26.13.0, Google Chrome 157.0.8103.79 em `C:\Program Files\Google\Chrome\Application\chrome.exe` e as dependências já instaladas. Nada foi baixado (sem `npx playwright install`).

1. Build temporário, **nunca** em `apps/web/dist`:

   ```powershell
   cd apps/web
   npx vite build --outDir "$env:TEMP\opencode\qa2\web-dist" --emptyOutDir
   ```

   Para a rechecagem, a mesma coisa em `web-dist-b`.

2. **O servidor real não sobe** (QA-2-01). `node apps/server/src/main.ts` morre em `packages/domain/src/recurrence.ts` porque o `rrule` é CJS e o Node recusa `import { RRule, Weekday } from 'rrule'`. Para conseguir fazer a QA, a rodada subiu o mesmo `main.ts` por um lançador de 45 linhas **fora do repositório**, `%TEMP%\opencode\qa2\scripts\servidor.mjs` (importa `createCupula`, `createApp` e `createLineLogger` do projeto, serve com `@hono/node-server` e passa `webDist`), mais um gancho de resolução `gancho.mjs` que troca o `rrule` por uma ponte ESM (`rrule-esm.mjs`) só na memória do processo. Nada disso existe no app entregue: é instrumentação de QA.

   ```powershell
   $env:CUPULA_PORT='4482'
   $env:CUPULA_DATA_DIR="$env:TEMP\opencode\qa2\data"
   $env:CUPULA_WEB_DIST="$env:TEMP\opencode\qa2\web-dist"
   node --import "file:///.../qa2/scripts/gancho.mjs" "$env:TEMP\opencode\qa2\scripts\servidor.mjs"
   ```

   O app abre em `http://cupula.localhost:4482`. Pasta de dados exclusiva da QA, apagada no início; nada de `data/` do repositório.

3. Chrome instalado via `@playwright/test` do workspace `e2e`, importado por caminho absoluto (`playwright` da raiz) em scripts temporários em `%TEMP%\opencode\qa2\scripts\`. Cada script abre o Chrome com `channel: 'chrome'`, `locale: 'pt-BR'`, `timezoneId: 'America/Sao_Paulo'` e captura console, `pageerror`, requisições falhas e respostas ≥ 400.

4. Capturas em `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa2\shots\`; passos em `…\qa2\passos.jsonl`. A pasta inteira é descartável.

Observações que valem para a próxima rodada:

- O servidor reiniciado volta com o cofre fechado; os scripts entram pela tela com a senha `cúpula de teste qa2 2026`.
- O cofre de QA foi criado uma vez (QA2-00) e reutilizado; o cadastro leva ~4 s de Argon2 e a tela fica com o botão girando nesse intervalo (não é defeito).
- **Na build A não havia como criar calendário pela interface** (QA-2-03). Dois calendários (`Pessoal` azul, `Trabalho` âmbar) foram criados por `POST /api/v1/calendars` com o cabeçalho `X-Cupula-Request: 1`, e isso está marcado no relatório. Na build B a criação pela tela funciona (QA-2-03, rechecagem).
- Várias consultas de verificação pela API usaram janelas de até 62 dias; acima disso a rota responde `400` corretamente (limite do contrato 6.1).

## O que foi coberto

|   # | Fluxo                                                                                                                 | Como terminou                                                                                                  |
| --: | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
|   1 | Primeiro acesso e criação do cofre como usuária nova                                                                  | ok                                                                                                             |
|   2 | Calendários: dois, com cores distintas (`Pessoal` azul, `Trabalho` âmbar)                                             | build A só pela API (QA-2-03); build B pela tela, ok                                                           |
|   3 | Evento com hora: local, link, descrição, fuso (`Europe/Lisbon`), deslocamento 30 min, lembrete de 10 min, nota ligada | ok                                                                                                             |
|   4 | Evento de dia inteiro de 18 a 19/11                                                                                   | ok, ocupa as duas colunas da semana                                                                            |
|   5 | Evento recorrente semanal (terças), exceção e séries                                                                  | "só este" falhou na build A (QA-2-04); "este e os próximos" e "todos" ok; na build B "só este" ok              |
|   6 | Editar "só este", "este e os próximos", "todos"                                                                       | QA-2-04 na build A; ok na build B                                                                              |
|   7 | Apagar ocorrência ("só este") e apagar série ("todos"), com o diálogo de escopo                                       | ok                                                                                                             |
|   8 | Arrastar na semana, redimensionar, aviso com desfazer                                                                 | **não foi possível** — a grade não aparece (QA-2-02)                                                           |
|   9 | Conflito entre duas abas no evento (409)                                                                              | ok, com "Manter a minha" e "Usar a do servidor"                                                                |
|  10 | Visões mês/semana/dia/agenda e navegação por período (botões, `PageUp`/`PageDown`, `T`)                               | agenda e navegação ok; mês/semana/dia invisíveis (QA-2-02)                                                     |
|  11 | Esconder calendário e fonte na barra lateral                                                                          | ok                                                                                                             |
|  12 | Semana começando no domingo e troca nas Configurações                                                                 | domingo ok por padrão; **não há tela** para trocar (QA-2-05)                                                   |
|  13 | Fuso nas Configurações                                                                                                | **não há tela** (QA-2-05)                                                                                      |
|  14 | Tarefas nas quatro listas (Hoje, Próximos, Atrasadas, Sem data), captura rápida com Enter                             | ok                                                                                                             |
|  15 | Tarefa com prioridade, estimativa, tags e notas                                                                       | ok; tag "urgente" gravada (`tagIds`)                                                                           |
|  16 | Subtarefas (duas, uma marcada)                                                                                        | ok, contador "1 de 4 subtarefas" (o número é maior no meu cofre por causa de uma repetição do próprio roteiro) |
|  17 | Concluir tarefa recorrente e vê-la voltar na data seguinte                                                            | ok: diária de 15/11 foi para 16/11 e a tela anunciou a próxima                                                 |
|  18 | Reabrir tarefa                                                                                                        | **impossível pela interface** (QA-2-06)                                                                        |
|  19 | Ordenar tarefas ("Mover para cima")                                                                                   | ok                                                                                                             |
|  20 | Lembrete de tarefa                                                                                                    | **não há campo** (QA-2-07)                                                                                     |
|  21 | Rotina com 3 passos e dias da semana, marcar 2 hoje, bloco no dia                                                     | ok (2 de 3; feed com o bloco às 07:00)                                                                         |
|  22 | Lembrete avulso criado na tela de lembretes aparece no calendário                                                     | ok; clicar no item não abre nada (QA-2-08)                                                                     |
|  23 | Lembrete de bloco de nota aparece no calendário e abre a nota no bloco                                                | ok, com realce                                                                                                 |
|  24 | Lembrete recorrente aparece em cada ocorrência                                                                        | ok: 4 ocorrências semanais em um mês                                                                           |
|  25 | Notificação de evento abre o evento                                                                                   | ok (`/calendario?evento=…&data=…` e diálogo)                                                                   |
|  26 | Checklist da nota vira tarefa                                                                                         | ok (`pageId` preenchido, toast, aparece em Hoje/Sem data)                                                      |
|  27 | Aba "Itens da nota"                                                                                                   | ok: lembrete ligado e item de checklist com "Virar tarefa"                                                     |
|  28 | Captura rápida da Início criando tarefa                                                                               | ok (destino "Tarefa")                                                                                          |
|  29 | Início com agenda de hoje                                                                                             | ok: rotina, lembretes, tarefas do dia e atrasadas                                                              |
|  30 | Busca global achando evento, tarefa e rotina e abrindo                                                                | ok; rotina abre sem `&dia=` (QA-2-12)                                                                          |
|  31 | Teclado só: atalhos do calendário, Tab até um evento e `Enter`, captura e conclusão de tarefa com `Space`             | ok; foco perdido depois de `Escape` (QA-2-11)                                                                  |
|  32 | Celular 360 px: quatro visões, tarefas, rotinas, sem transbordo                                                       | ok (mês vira lista de dias; agenda é o padrão)                                                                 |
|  33 | Tema escuro em 1280 e 360                                                                                             | ok, persistido no servidor                                                                                     |
|  34 | Console e rede                                                                                                        | um erro de CSP na build A (QA-2-13); na build B, nenhum                                                        |

Total: 34 fluxos, 39 registros em `passos.jsonl` (contando os refeitos), mais scripts de reprodução e de medição e 113 capturas em `shots/`. Vários passos falharam por seletor do próprio roteiro (por exemplo `getByPlaceholder('O que lembrar')` quando o texto é o rótulo do campo, e `role=dialog` quando o diálogo de escopo é `alertdialog`); esses foram refeitos e não entram como achado.

## Achados

Legenda de severidade: Bloqueante, Alta, Média, Baixa, Cosmética. Nada foi corrigido por esta tarefa. Nos achados sem menção a console ou rede, não houve erro de console nem requisição falha no momento da reprodução (os `net::ERR_ABORTED` de navegação entre telas não contam).

### QA-2-01 — O servidor real não sobe: `rrule` não exporta `RRule` para o Node (Bloqueante)

**Onde provavelmente está:** `packages/domain/src/recurrence.ts:1` — `import { RRule, Weekday } from 'rrule'`. O pacote `rrule@2.8.1` tem `main` CJS (`dist/es5/rrule.js`, um bundle webpack UMD) e o Node 26 não consegue detectar os nomes exportados; o Vitest não vê porque transforma o módulo.

**Reproduzir:**

1. `node apps/server/src/main.ts` (é o que `npm start`/`npm run serve` fazem).
2. Ou `npm start`, que falha depois do build.

**Esperado:** o servidor sobe em `http://cupula.localhost:4317`.

**Obtido:** o processo morre antes de abrir a porta:

```
file:///.../packages/domain/src/recurrence.ts:1
import { RRule, Weekday } from 'rrule';
         ^^^^^
SyntaxError: The requested module 'rrule' does not provide an export named 'RRule'
    at #asyncInstantiate (node:internal/modules/esm/module_job:463:21)
```

Reproduzido na build A e na árvore da build B (o arquivo continua com o mesmo `import`). Também impede `npm run e2e`, que sobe o servidor com `node apps/server/src/main.ts`.

**Evidência:** a saída acima, reproduzida três vezes (`node apps/server/src/main.ts` na build A e na build B, e uma primeira subida do lançador antes do gancho); os logs da rodada (`…\qa2\servidor*.log`) só mostram o servidor de QA já no ar, com o gancho, porque sem ele não há servidor para logar.

**Por que importa:** ninguém consegue abrir o app pela via normal. Foi o único motivo de a QA precisar de um gancho de módulo; sem ele, nenhum fluxo desta rodada existiria. A correção é uma linha (`import pkg from 'rrule'` e desestruturar, ou usar o build ESM do pacote), mas o teste que pegaria isso é de processo, não de unidade: vale um `main.ts` no smoke do CI.

### QA-2-02 — A grade do calendário tem altura zero: mês, semana e dia não aparecem (Bloqueante)

**Onde provavelmente está:** `apps/web/src/pages/calendar/fullcalendar-adapter.tsx:322` (`height: '100%'` no `CalendarOptions`) combinado com o contêiner sem altura definida em `views/month-view.tsx:314-319` e `views/week-view.tsx:444-449` (`rounded-lg border … p-2`, sem `h-*`/`min-h-*`). O FullCalendar mede o pai, obtém 0 e desenha tudo com 0 de altura; as células e os eventos existem no DOM, mas ficam fora da área visível.

**Reproduzir:**

1. Abra `/calendario` (mês) com qualquer cofre que tenha evento.
2. Troque para Semana e para Dia.

**Esperado (contrato 7.3–7.6):** a grade de dias/horas com os eventos posicionados, legível e clicável.

**Obtido:** só a fileira de cabeçalho (dom./seg./…) aparece; o resto do painel fica vazio. Medição no mês: `.fc` **0 px**, `.fc-scrollgrid` 26 px, `.fc-daygrid-body` 342 px (as seis linhas de 57 px existem, mas fora de um `.fc` de 0 px). No dia: `.fc-timegrid-body` 1151 px, `.fc-scrollgrid` 76 px e o eixo de horas invisível. Forçar `height: auto` no `.fc` pela sessão **não** resolve (o layout interno continua 0 px), o que aponta para a opção `height` e não para uma classe de tema. Na semana, o texto de dica ("Arraste um evento…") se sobrepõe ao cabeçalho porque o contêiner não reserva altura.

**Evidência:**

- `…\qa2\shots\qa2-05-visao-mês-1280.png`, `qa2-05-visao-semana-1280.png`, `qa2-05-visao-dia-1280.png`
- `…\qa2\shots\qa2-diag-mes-grid.png`, `qa2-diag-dia-grid.png`, `qa2-50-grade-build2.png` (build B: mesmo resultado)
- medições `{ fc: 0, scrollgrid: 26, celula: 57 }` no mês e `{ fc: 0, corpo: 1151, scrollgrid: 76 }` no dia

**Por que importa:** é o coração da fase. Sem grade, não dá para criar evento clicando num dia, nem arrastar, nem redimensionar, nem ler a semana — e a própria tela deixa de cumprir o critério de pronto. A visão de agenda é a única usável.

### QA-2-03 — Não havia como criar calendário pela interface (Bloqueante na build A; corrigido na build B)

**Onde provavelmente estava:** a barra lateral só lia `GET /calendars`; não existia botão nem diálogo de criação em `calendar-sidebar.tsx`, e o estado vazio dizia "Nenhum calendário ainda." sem ação.

**Reproduzir (build A):**

1. Cofre novo, abra `/calendario`.
2. Olhe a seção **Calendários** e o estado vazio; procure em Configurações e na barra de ferramentas.

**Esperado:** criar um calendário com nome e cor (contrato 7.2/2.3).

**Obtido:** nenhum controle de criação em tela alguma; `POST /calendars` só funcionava pela API. Como "Novo evento" exige calendário ("Crie um calendário antes de adicionar um evento."), nenhum evento podia ser criado por uma pessoa nova.

**Rechecagem (build B):** o botão **"Novo calendário"** aparece na barra lateral; o diálogo pede nome e cor (oito paletas) e o `Salvar` criou `Estudos QA2` vermelho (`POST /calendars` 201; lista final `Pessoal:blue`, `Trabalho:amber`, `Estudos QA2:red`). **Corrigido** na árvore em trabalho.

**Evidência:** `…\qa2\shots\explorar-calendario.png` e `qa2-02-calendarios.png` (build A) e `qa2-51-novo-calendario.png` + `qa2-51b-calendario-criado.png` (build B).

**Por que importa:** era um bloqueio de primeiro uso. Na build A, dois calendários tiveram de ser criados por API para a QA continuar.

### QA-2-04 — Editar "só este" numa série respondia 400 e não gravava nada (Alta na build A; corrigido na build B)

**Onde provavelmente estava:** o diálogo de evento enviava a ocorrência de série com os campos da série (`allDay`, `startAt`, `endAt`, `timeZone`…); a rota `PATCH /events/:id` recusava o conjunto com `scope=this`.

**Reproduzir (build A):**

1. Crie um evento semanal (terças).
2. Abra uma ocorrência na agenda, mude o título e salve.
3. No diálogo "Alterar a repetição", escolha **Só este** e confirme em **Alterar**.

**Esperado:** só aquela data muda; a série continua.

**Obtido:** toast "Não deu para salvar o evento — Este campo é da série; altere com o escopo "todos"." O `PATCH` levou `{"baseRevision":2,"scope":"this","occurrence":1795557600000,"title":…,"allDay":false,"startAt":…,"endAt":…,"timeZone":"America/Sao_Paulo",…}` e voltou `400 {"error":{"code":"validation_error","message":"Este campo é da série; altere com o escopo \"todos\"."}}`; feed e revisão ficaram iguais. "Este e os próximos" (divisão da série com `UNTIL=20261124T215959Z`) e "Todos" funcionaram no mesmo roteiro.

**Rechecagem (build B):** a mesma sequência numa série de três sextas gravou a exceção; o feed passou a mostrar `Série do build 2 (só esta)` junto com a série. **Corrigido** na árvore em trabalho.

**Evidência:** `…\qa2\shots\qa2-30c-somente-este-erro.png` (toast e pedido no console) e `qa2-50-so-este-build2.png`.

**Por que importa:** "editar só este" é metade do critério de pronto da fase 2; na build A, era impossível.

### QA-2-05 — Fuso e início da semana não têm tela nas Configurações (Alta)

**Onde provavelmente está:** `apps/web/src/pages/settings` — as seções são Aparência, Segurança, Backup, Exportar dados, Áreas da vida, Tags, Privacidade e conexões e Sistema; não há nada de calendário. O bloco existe na API: `GET /api/v1/settings` devolve `calendar: { weekStartsOn: 0, hiddenSources: [], defaultCalendarId: null, timeZone: null }`.

**Reproduzir:**

1. Abra `/configuracoes` e percorra as oito seções.
2. Procure "fuso" e "semana".

**Esperado (contrato 3.6, 2.2 e decisão 11):** `users.timezone` editável e a opção de semana começando no domingo (padrão) ou em outro dia.

**Obtido:** nenhuma das duas opções em tela. O padrão domingo funciona (o cabeçalho do mês começa em `dom.`), mas não é configurável. Pela API, `PATCH /settings` com `calendar.weekStartsOn: 1` e `calendar.timeZone: "Europe/Lisbon"` funciona e a semana passou a `seg. 16/11 … dom. 22/11` ao recarregar — a mecânica existe, a tela não.

**Evidência:** `…\qa2\shots\config-aparência.png` … `config-sistema.png` (todas as seções) e `qa2-33-semana-segunda.png` (semana trocada pela API).

**Por que importa:** as duas coisas são exigidas no escopo (o fuso fecha a metade do QA-0-04) e são inalcançáveis para quem usa o app; hoje só quem monta a requisição consegue mudar.

### QA-2-06 — Tarefa concluída desaparece e não há como reabrir (Alta)

**Onde provavelmente está:** `apps/web/src/pages/calendar/tasks-page.tsx` e `task-item.tsx` — as quatro listas pedem `view=today|upcoming|overdue|no_date` e a API só devolve abertas; o menu do item tem Editar, Mover e Excluir, e a caixa de conclusão só existe enquanto a tarefa está aberta. A rota `POST /tasks/:id/reopen` existe.

**Reproduzir:**

1. Crie uma tarefa para hoje e conclua pela caixa.
2. Veja as quatro listas, o menu "Ações de …" e a busca global.

**Esperado (contrato 2.4, 5.3 e roteiro):** conseguir reabrir a tarefa concluída (ou pelo menos vê-la com o estado "Concluída" no dia dela).

**Obtido:** a tarefa some de Hoje e não aparece em nenhuma das quatro listas; não há "Reabrir" no menu, nem filtro de concluídas, nem tela de histórico. `GET /tasks?view=all` mostra `status: done`, então o dado existe; o caminho documentado para voltar atrás é desfazer em Atividades (não exercitado nesta rodada). Reproduzido com "Comprar pão QA2" (`status: done`, revisão 2) na build A e com "Tarefa por teclado QA2" na build B.

**Evidência:** `…\qa2\shots\qa2-11-simples-concluida.png`, `qa2-12-reabrir.png` e `qa2-50e-tarefas-build2.png`; a lista de botões do item não contém nada com "Reabrir".

**Por que importa:** o roteiro pede reabrir e a pessoa não tem como corrigir um clique errado sem passar por Atividades; é uma ação que o contrato marca como desfazível e comum.

### QA-2-07 — Lembrete de tarefa não tem campo no formulário (Média)

**Onde provavelmente está:** `apps/web/src/pages/calendar/task-dialog.tsx` — o formulário tem Título, Prazo, Prioridade, Repetição, Estimativa, Tags, Notas, Nota ligada e Subtarefas, e nenhum campo de lembrete. A API aceita `reminderOffsetMinutes` (`packages/contracts/src/tasks.ts`), e o contrato 2.11 prevê o aviso da tarefa a partir desse campo.

**Reproduzir:** abra "Nova tarefa" e "Editar tarefa" e procure lembrete.

**Esperado:** escolher "na hora", "10 minutos antes" etc. para a tarefa (contrato 2.11).

**Obtido:** nenhum controle; a tarefa criada grava `reminderOffsetMinutes: null` e não gera aviso. Um lembrete de tarefa só é possível via API.

**Evidência:** `…\qa2\shots\qa2-10-dialogo-tarefa.png` e `diag-dialogo-tarefa.png` (lista de campos do diálogo) e o detalhe da tarefa com `reminderOffsetMinutes: null`.

**Por que importa:** é uma das quatro fontes de lembrete que o contrato manda ligar; hoje a única forma de ter aviso de tarefa é criar um lembrete avulso à mão.

### QA-2-08 — Lembrete avulso aparece no calendário, mas não abre lugar nenhum (Média)

**Onde provavelmente está:** `apps/web/src/pages/calendar/calendar-shell.tsx:1654-1661` — no `case 'reminder'`, sem `meta.pageId` a função volta sem navegar; e `notifications.link` para lembrete avulso vem `null` (o servidor só monta destino para página, evento, tarefa e rotina).

**Reproduzir:**

1. Na Início, crie um lembrete em "Lembretes" ("Lembrete avulso QA2", 15/11 17:00).
2. Vá para `/calendario?view=agenda` e clique no item do lembrete.

**Esperado:** abrir o lugar do lembrete — a lista de lembretes da Início, onde ele pode ser concluído ou excluído.

**Obtido:** o item é um `button` com nome "17:00–17:01, Lembrete avulso QA2, lembrete"; o clique não muda a URL e não abre nada. A notificação correspondente também não leva a lugar algum (`link: null`), diferente da notificação de evento e da de bloco de nota.

**Evidência:** `…\qa2\shots\qa2-41-agenda-lembretes.png`, `qa2-41b-sino.png` (item de lembrete no sino) e o registro `urlAvulso: { antes: …/calendario?view=agenda, depois: …/calendario?view=agenda }`.

**Por que importa:** o calendário mostra o lembrete, mas é um beco sem saída; a pessoa vê o aviso e não consegue agir nele.

### QA-2-09 — Evento em outro fuso: o rótulo diz 09:00 e a grade de horários o posiciona às 06:00 (Média)

**Onde provavelmente está:** a hora do chip do mês vem da hora de parede do fuso do evento (`views/month-view.tsx`, título do evento), enquanto o FullCalendar posiciona o bloco pelo instante UTC convertido para o fuso do navegador; a marca de fuso só aparece na visão de agenda (rótulo "09:00–10:00 (Europe/Lisbon)") e no seletor do diálogo.

**Reproduzir:**

1. Crie um evento em 16/11 às 09:00 no fuso `Europe/Lisbon` (o usuário está em `America/Sao_Paulo`).
2. Veja o mês e a semana/dia.

**Esperado (contrato 2.2 e 7.5):** uma hora consistente com a posição e a marca de fuso visível onde a hora aparece.

**Obtido:** no mês o chip diz "09:00 Consulta médica QA2"; a grade de horários desenha o mesmo evento às 06:00 (o texto interno do evento é "06:0009:00 Consulta médica QA2", com a hora do FullCalendar oculta pelo CSS). Na agenda o rótulo é "09:00–10:00 (Europe/Lisbon)". Ou seja, a mesma ocorrência tem duas horas visíveis conforme a visão, e o mês não avisa que é outro fuso.

**Evidência:** `…\qa2\shots\qa2-04-mes-com-eventos.png` (chip 09:00) e `qa2-diag-mes-grid.png` (texto do evento 06:00/09:00 e posição); `qa2-43b-foco-evento.png` (rótulo com o fuso na agenda).

**Por que importa:** viagem é o caso de uso do fuso por evento; hoje é fácil marcar uma reunião achando que ela é às 9h quando o bloco está às 6h — ou o contrário, dependendo da visão.

### QA-2-10 — A tela de Tarefas não tem filtro por tag nem por nota (Baixa)

**Onde provavelmente está:** `apps/web/src/pages/calendar/tasks-page.tsx` — as chaves de i18n `calendar.tasks.filters.*` existem, mas nenhum controle é renderizado na lista (só a captura rápida, as abas e os itens).

**Reproduzir:** abra `/calendario/tarefas` e procure "Filtrar por tag" / "Filtrar por nota".

**Esperado (contrato 7.1/7.2 e 5.3):** filtros por tag e por nota na lista.

**Obtido:** nenhum `select`/combobox de filtro no DOM; só a captura rápida tem um `select` (Hoje/Sem data). A tarefa com a tag "urgente" foi gravada (`tagIds` com o id da tag), mas não há como filtrar por ela pela tela.

**Evidência:** `…\qa2\shots\qa2-45b-filtros.png` e a lista de controles do `main` sem filtro.

**Por que importa:** a tag é mostrada no item, mas sem filtro ela só serve de enfeite; o contrato prevê o filtro.

### QA-2-11 — `Escape` no diálogo do evento não devolve o foco ao item (Baixa)

**Onde provavelmente está:** o fechamento do `Dialog` em `event-dialog.tsx` não guarda/restaura o elemento que abriu; o `DropdownMenu` e o `Select` não têm esse problema.

**Reproduzir:**

1. Só com teclado, abra `/calendario?view=agenda`, dê `Tab` até um evento (44 tabs no meu cofre) e `Enter`.
2. Feche com `Escape`.

**Esperado (contrato 7.6):** o foco volta ao item que abriu o diálogo.

**Obtido:** o diálogo fecha e o foco cai no `body`; a próxima tecla recomeça do topo da página. Isso vale também para quem usa leitor de tela, que perde a posição na lista.

**Evidência:** `…\qa2\shots\qa2-43b-enter-evento.png` e o registro `foco: { tag: 'body', label: '' }` depois do `Escape`.

**Por que importa:** é o caminho de teclado que o contrato trata como oficial na agenda; perder o foco custa 40+ tabs de novo.

### QA-2-12 — A busca global abre a rotina sem o dia pedido (Baixa)

**Onde provavelmente está:** `apps/web/src/shell/command-menu.tsx` — o destino de rotina é montado como `/calendario/rotinas?rotina=<id>`, sem `&dia=<AAAA-MM-DD>` (contrato 2.14).

**Reproduzir:** `Ctrl+K`, digite o nome da rotina e escolha o resultado.

**Esperado:** `/calendario/rotinas?rotina=<id>&dia=<dia da ocorrência>`.

**Obtido:** `/calendario/rotinas?rotina=<id>`; a página abre "Hoje" e não destaca nem rola até o bloco da ocorrência buscada. Com uma rotina só e no dia de hoje, o efeito prático é pequeno; com dias diferentes, a busca não leva ao dia.

**Evidência:** `…\qa2\shots\qa2-42-busca-rotina-aberta.png` e o registro `urlRotina.url`.

**Por que importa:** é uma diferença entre o que o contrato promete ("abrindo o item certo") e o que a rota entrega; só aparece quando a ocorrência não é hoje.

### QA-2-13 — O console acusava CSP bloqueando a fonte de ícones do FullCalendar (Baixa na build A; sem o erro na build B)

**Onde provavelmente está:** a folha que o FullCalendar injeta traz um `@font-face` com `data:application/x-font-ttf;…` (`fcicons`), e a CSP do app é `font-src 'self'`.

**Reproduzir (build A):** abra qualquer visão do calendário e olhe o console.

**Esperado (decisão 11 e roteiro):** nenhum erro de estilo/fonte bloqueado no calendário.

**Obtido (build A):** em toda visita a `/calendario` (mês, semana, dia, agenda), um erro:

```
Loading the font 'data:application/x-font-ttf;charset=utf-8;base64,AAEAAAAL…' violates the
following Content Security Policy directive: "font-src 'self'". The action has been blocked.
```

Não houve erro de `style-src` — o hash da folha do FullCalendar funciona. Na build B, as mesmas telas (mês, semana, dia, agenda, tarefas, rotinas) **não** emitiram o erro; a correção deve ter vindo com as mudanças do adaptador. Vale manter a conferência no e2e, porque é um erro que só aparece no navegador.

**Evidência:** `…\qa2\log-05.txt` e os registros de console das rodadas 02/03/04/05 (build A); `log-50.txt` e `log-50b.txt` sem o erro (build B).

**Por que importa:** é exatamente o tipo de erro de CSP que a decisão 11 pediu para não existir; mesmo sem quebrar a tela, polui o console e esconde erro novo.

## O que funcionou bem

- **Primeiro acesso:** validação, aviso de senha sem recuperação, medidor de comprimento e entrada na casca funcionaram; o cookie durou a rodada toda.
- **Diálogo de evento:** título, dia inteiro, data/hora, fuso (lista IANA com o do sistema no topo), local, descrição, link, deslocamento, três lembretes, recorrência (não repete, diária, dias úteis, semanal, mensal, anual, personalizada com prévia da regra) e nota ligada. O evento com hora gravou tudo: `startAt` 09:00 em Lisboa (09:00 UTC, porque Lisboa está em GMT+0 em novembro), `travelMinutes: 30`, `reminderMinutes: [10]`, `pageId` e a nota apareceu como "Ligada à nota". O de dia inteiro gravou `startDate`/`endDate` inclusivos e ocupou as duas colunas na semana.
- **Recorrência:** semanal criou `FREQ=WEEKLY;BYDAY=TU`; "este e os próximos" dividiu a série com `UNTIL=20261124T215959Z` na velha e uma nova sem `COUNT`; "todos" renomeou as ocorrências futuras. Apagar "só este" gerou a exceção e o feed deixou de listar a data; "este e os próximos" cortou a série.
- **Conflito entre abas:** a barra "O evento mudou em outra aba" apareceu com a hora da última gravação e as duas saídas; "Usar a do servidor" aplicou o título da outra aba (revisão 2) e o dado no servidor ficou com o da aba A.
- **Navegação de período:** botões anterior/hoje/próximo, `PageUp`/`PageDown`, `T`, `M`/`S`/`D`/`A` e `N` funcionaram; a visão de agenda é legível e abre o item certo.
- **Barra lateral:** esconder `Trabalho` removeu o evento dele da grade; esconder a fonte `Tarefas` removeu as tarefas; as duas coisas persistiram no servidor (`hiddenSources`).
- **Tarefas:** captura rápida com Enter, as quatro listas, prioridade (Alta aparece no item), estimativa ("45 minutos"), notas, tag escolhida por botão (`aria-pressed`) e gravada, subtarefas com contador, ordenação ("Mover para cima" deixou B antes de A), conclusão e recorrência rolante ("Tarefa concluída: … Próxima em amanhã" e `dueDate` 16/11).
- **Rotinas:** criar com nome, emoji, 07:00, 30 min, dias (dom + seg–sex) e três passos; o cartão mostra "2 de 3 passos hoje" e anuncia "Alongar marcado. 2 de 3 passos."; `GET /routines/today?date=2026-11-15` devolve os dois marcados; o feed tem o bloco às 07:00.
- **Integração com Anotações:** lembrete de bloco criado pelo popover ("Onde" lista os parágrafos, o título é preenchido com o trecho), aparece no feed com `link: /anotacoes/<id>#b-<blockId>`, abre a nota e o bloco fica realçado; a aba "Itens da nota" lista o lembrete ligado e o item de checklist, e "Virar tarefa" cria a tarefa com `pageId` e o toast "Tarefa criada a partir do item".
- **Lembretes:** avulso criado na tela da Início aparece no feed do dia; o recorrente semanal apareceu em 22/11, 29/11, 6/12 e 13/12; a notificação do evento foi gerada com `link: /calendario?evento=<id>&data=2026-11-15` e o clique no sino abriu a URL e o diálogo do evento. O limite de janela do feed (>62 dias) responde 400.
- **Início:** a captura rápida com destino "Tarefa" criou a tarefa; "Agenda de hoje" mostrou rotina, lembretes e tarefas; "Tarefas e rotinas do dia" mostrou abertas e atrasada; "Lembretes" listou os quatro.
- **Busca global:** achou evento, tarefa e rotina com o tipo no resultado e abriu o diálogo do evento, o detalhe da tarefa (com `?tarefa=`) e a página de rotinas.
- **Teclado:** login por Tab, atalhos do calendário, 44 tabs até um evento e `Enter` abrindo o diálogo, captura de tarefa digitando e `Space` concluindo.
- **Celular 360 px:** `/calendario` abre na agenda; o mês vira lista de dias com pontos; semana e dia viram listas; tarefas e rotinas não transbordam (`scrollWidth = 360` em todas as telas medidas).
- **Tema escuro:** alternou em 1280 e 360, persistiu no servidor e as capturas ficaram legíveis nos dois tamanhos.

Capturas de apoio dos fluxos que funcionaram, na mesma pasta `…\qa2\shots\`: `qa2-03-evento-criado.png`, `qa2-04-mes-com-eventos.png`, `qa2-05-visao-agenda-1280.png`, `qa2-10-captura-rapida.png`, `qa2-10-atrasadas.png`, `qa2-10-sem-data.png`, `qa2-11-recorrente-concluida.png`, `qa2-12-subtarefas.png`, `qa2-20-editor-rotina.png`, `qa2-20-dois-passos-marcados.png`, `qa2-32-conflito-b.png`, `qa2-32-depois-servidor.png`, `qa2-33-calendario-escondido.png`, `qa2-40-itens-da-nota.png`, `qa2-40-tarefa-do-checklist.png`, `qa2-41b-evento-aberto.png`, `qa2-42-inicio-com-agenda.png`, `qa2-42-captura-tarefa.png`, `qa2-42-busca-evento-aberto.png`, `qa2-43-tarefa-teclado.png`, `qa2-44-mobile-mês.png`, `qa2-44-mobile-tarefas.png`, `qa2-44-desktop-mes-escuro.png`, `qa2-44-desktop-tarefas-escuro.png`, `qa2-51b-calendario-criado.png`.

## Problemas visuais observados nas capturas

- **Grade invisível** (QA-2-02): no mês só o cabeçalho; na semana/dia, o cabeçalho e a faixa de "dia inteiro", com a dica de arrastar sobreposta ao texto do cabeçalho.
- **Mês no celular:** a lista de dias mostra só a bolinha de cor, sem o título do item; é o desenho previsto (7.7), mas para um dia com quatro itens de fontes diferentes as bolinhas ficam iguais e não se distingue o que é.
- **Agenda:** com rotina todos os dias, o bloco da rotina se repete em cada dia do intervalo (27 rotinas em um mês), o que é correto mas deixa a lista longa; `truncated` e "Carregar mais" não foram exercitados.
- **Evento de outro fuso:** o chip do mês não traz a marca de fuso, então "09:00" parece hora local (QA-2-09).
- **Tarefas:** a tarefa com tag mostra a etiqueta embaixo do prazo em letras pequenas; sem contraste ruim, mas não há filtro para usá-la (QA-2-10).

## O que não foi possível testar

- **Arrastar e redimensionar na semana, e o aviso com desfazer:** a grade tem altura zero (QA-2-02); não há área para pegar o evento. O mesmo vale para criar evento clicando num dia/horário e para o conflito de arrasto entre abas.
- **Bloco da rotina desenhado no dia/semana:** o feed tem o item, mas a grade não aparece; só a agenda mostra o bloco.
- **Mês clicando no dia:** a grade está invisível; o clique no dia não foi exercitado em 1280 (no 360, a lista de dias funciona).
- **Job de horizonte de lembretes (30 dias):** ele roda de hora em hora; a próxima execução era 20:52 e a rodada terminou antes. Para a notificação do evento usei um lembrete com `entityType: 'event'` criado pela API (75 s antes), que disparou e abriu o evento; a criação automática pelo job não foi observada.
- **Lembrete de tarefa:** sem campo na tela (QA-2-07); só a API aceita.
- **Fuso e início de semana pela tela:** não existem (QA-2-05); conferi a mecânica pela API.
- **Filtro por tag/nota:** não existe na tela (QA-2-10).
- **Reabrir tarefa:** não existe na tela (QA-2-06).
- **Perguntas de escopo num evento de 400 ocorrências, `COUNT` no limite, RRULE explosiva:** fora do roteiro; é território dos testes de domínio.
- **Leitor de tela real (NVDA/VoiceOver):** a acessibilidade foi conferida por papéis, nomes, teclado e foco.
- **Firefox, Edge e Safari:** só o Chrome instalado.
- **Larguras intermediárias (768–1024 px):** a rodada cobriu 1280 e 360.
- **O app entregue por `npm start`:** impossível por QA-2-01; a rodada usou o lançador e o gancho descritos em "Como rodar".

## Situação das verificações do repositório

Na hora de fechar esta rodada, com a árvore em trabalho da build B (commit `9d6ab6d` mais as correções não commitadas de outro agente):

- `npm run typecheck`: **exit 0** (inclui `tsconfig.web.json` e `e2e/tsconfig.json`).
- `npx vitest run`: **149 arquivos, 2 138 testes passando**, exit 0 (140,4 s).
- `npx eslint` nos arquivos desta tarefa: **não se aplica** — o único arquivo criado é este `.md`.
- `npx prettier --write docs/qa/fase-2.md` e `--check`: limpos.
- **Não rodei `npm run e2e`:** ele sobe o servidor por `node apps/server/src/main.ts`, que não funciona (QA-2-01), e compila em `apps/web/dist`, que outro agente estava usando. A rodada inteira foi feita com build e scripts próprios.
- A build de `apps/web/dist` não foi tocada; `package.json` e `package-lock.json` intocados; nenhum `npm install`/`npx playwright install`.

## Arquivos criados ou alterados

- `docs/qa/fase-2.md` (este arquivo), único arquivo do repositório.
- Fora do repositório, em `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa2\`: `web-dist/` e `web-dist-b/` (builds), `data/` (cofre de QA), `scripts/` (lançador, gancho do `rrule`, `lib.mjs` e mais 53 scripts de roteiro/reprodução/medição), `shots/` (113 capturas), `passos.jsonl` e os logs (`servidor*.log`, `log-*.txt`).
- Nada em `apps/` ou `packages/` foi alterado por esta tarefa.

## Sugestões para a próxima rodada

1. **QA-2-01 primeiro:** trocar o `import` do `rrule` e acrescentar um teste de fumaça que suba o `main.ts` (spawn) no CI. Enquanto isso não fechar, a fase não tem como ser demonstrada.
2. **QA-2-02:** usar `height: 'auto'` (ou `contentHeight`) no adaptador, ou dar altura explícita ao contêiner das visões; cobrir com um teste de navegador que meça a altura de uma célula (o teste de unidade não pega layout). Depois disso, refazer o roteiro de arrastar, redimensionar, desfazer e conflito de arrasto.
3. **QA-2-06 e QA-2-07:** decidir onde a tarefa concluída aparece (um filtro "Concluídas" no dia, ou a própria lista com o estado) e levar "Reabrir" ao menu; acrescentar o campo de lembrete de tarefa no diálogo, reusando os presets do evento.
4. **QA-2-05:** criar a seção "Calendário" em Configurações para `weekStartsOn` e `timeZone`; o backend já aceita, então é tela e validação.
5. **QA-2-08:** dar destino ao lembrete avulso (a lista da Início, com o item em foco) e preencher `link` no servidor; hoje a notificação e o item do calendário não levam a lugar nenhum.
6. **QA-2-09:** escolher uma convenção e aplicá-la nas quatro visões: hora do fuso do evento com a marca visível e o bloco na mesma hora, ou hora local com a marca dizendo o fuso de origem. A divergência entre o chip e a posição é o que confunde.
7. **QA-2-10, QA-2-11, QA-2-12:** filtros por tag/nota na lista de tarefas, devolver o foco ao item ao fechar o diálogo do evento e incluir `&dia=` no destino de rotina.
8. Manter no e2e uma conferência de console por tela (QA-2-13), hoje coberta só pela varredura manual.

## Rechecagem na árvore em trabalho (build B)

Depois do commit `9d6ab6d` e das correções ainda não commitadas, a árvore foi compilada em `…\qa2\web-dist-b` (23:33 UTC) e os bloqueantes foram refeitos na mesma sessão do Chrome, com o mesmo cofre.

| Achado                          | Status na build B                  | Evidência                                                                                                      |
| ------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| QA-2-01 — servidor não sobe     | **Continua**                       | `node apps/server/src/main.ts` com o mesmo `SyntaxError`                                                       |
| QA-2-02 — grade com altura zero | **Continua**                       | `.fc` 0 px, `.fc-scrollgrid` 26 px; `qa2-50-grade-build2.png`                                                  |
| QA-2-03 — sem criar calendário  | **Corrigido**                      | botão "Novo calendário" e `POST /calendars` 201; `qa2-51-novo-calendario.png`, `qa2-51b-calendario-criado.png` |
| QA-2-04 — "só este" 400         | **Corrigido**                      | exceção gravada, feed com a ocorrência renomeada; `qa2-50-so-este-build2.png`                                  |
| QA-2-13 — CSP da fonte          | **Sem o erro** nas telas visitadas | `log-50.txt`/`log-50b.txt` sem entradas de console                                                             |

Os demais achados foram conferidos de passagem na build B e continuam: QA-2-06 (a tarefa concluída não aparece e não há "Reabrir" — `qa2-50e-tarefas-build2.png`), QA-2-07 (o detalhe da tarefa continua com `reminderOffsetMinutes: null` e sem campo na tela) e QA-2-10 (a lista de controles de Tarefas não tem filtro). QA-2-05, QA-2-08, QA-2-09, QA-2-11 e QA-2-12 não foram refeitos na build B: as telas de Configurações, o item de lembrete, o chip do mês, o diálogo e o destino de rotina estão entre os arquivos que a árvore em trabalho modificou, e a árvore continua em movimento. Como ela ainda não fechou, a recomendação é repetir esta rodada inteira depois do fechamento, com `npm start` de verdade.
