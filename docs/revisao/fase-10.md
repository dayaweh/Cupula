# Revisão de código da fase 10 — Início, busca, diário e revisão (pista R)

Revisão do código da fase 10 commitado até `e47223c` (HEAD no fechamento), conferida contra `docs/contratos/fase-10.md` (30/11/2026), na ordem do contrato: contrato × código → segurança → correções → regressões → o que ficou aceito. O ponto de partida é o relatório `C:\Users\Dã Yaweh\AppData\Local\Temp\sr-fase10.md` (achados A1, A2, M1, M2 e B1–B19), que leu `git log c40be2e..HEAD` porque o diff pedido (`9f574a4..HEAD`) não incluía o banco e deixava de fora a maior parte dos contratos e do domínio.

- **Não editei código.** Só este documento.
- As linhas citadas são as do **HEAD**. A árvore de trabalho tem edições em andamento de outras pistas de fechamento; nenhuma delas foi tocada.
- A numeração do relatório foi mantida na forma `R10-NN`, na mesma ordem: R10-01 = A1, R10-02 = A2, R10-03 = M1, R10-04 = M2, R10-05 a R10-23 = B1 a B19.
- Os testes de confirmação do relatório ficaram fora do repositório, em pasta temporária, e as correções têm teste no arquivo da própria camada, em TDD.

## Resumo por severidade

| Severidade | Quantos | Achados                |
| ---------- | ------- | ---------------------- |
| Alta       | 1       | R10-01                 |
| Média      | 3       | R10-02, R10-03, R10-04 |
| Baixa      | 19      | R10-05 … R10-23        |

**Corrigidos:** 21 dos 23 (todos os altos e médios, 17 baixos; R10-22 tem a maior parte corrigida). **Aceitos/adiados:** R10-16 (padrão "manter" no foco, com o dano maior removido por R10-08) e a parte restante de R10-22 (dois itens de código sem consumidor e a semana ISO em cinco cópias).

## Tabela de achados e correções

| Id     | Origem | Severidade | Título                                                                                                      | Correção                                                                                         | Commit                          | Estado    |
| ------ | ------ | ---------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------- | --------- |
| R10-01 | A1     | Alta       | Diário e revisão vazavam para a cúpula ao ligar a nota a um projeto                                         | Guarda único `special-page-guard.ts` chamado pelo vínculo de projeto e por `pages.update`/`move` | `a96ef8e`                       | corrigido |
| R10-02 | A2     | Média      | A 6.7.2 era provada por rejeição de schema; o `PATCH /pages/:id` com `cupolaId` do contrato não existe      | Prova reescrita pelo caminho real e contrato 2.10/6.7.2 alinhado                                 | `a96ef8e`                       | corrigido |
| R10-03 | M1     | Média      | `/reviews/:weekStart/summary` e `complete` quebravam com 404 ao apagar meta com check-in                    | `goals.readMany` em lote, pulando as metas ausentes                                              | `a96ef8e`                       | corrigido |
| R10-04 | M2     | Média      | O passo 5 da revisão só procurava entre as 50 primeiras tarefas                                             | `q` no `GET /tasks` (FTS no título) e passo 5 pelo servidor                                      | `18b8ebe`, `bacfa54`            | corrigido |
| R10-05 | B1     | Baixa      | Pular revisão já concluída deixava a nota órfã e a conclusão seguinte duplicava a nota                      | `skip` de semana `done` responde 409 e a nota continua a mesma                                   | `a96ef8e`                       | corrigido |
| R10-06 | B2     | Baixa      | "Editar Início" nos Ajustes levava a `/?editar=inicio` e a Início ignorava                                  | `HomePage` lê o parâmetro, abre o editor e limpa a URL                                           | `18b8ebe`                       | corrigido |
| R10-07 | B3     | Baixa      | `journal.open` não era idempotente sob concorrência                                                         | Transação única, releitura e violação de único tratada como "já existe"                          | `a96ef8e`                       | corrigido |
| R10-08 | B4     | Baixa      | Concluir a revisão substituía todo o foco já marcado para a semana seguinte                                 | União com as linhas existentes, com teto de 50                                                   | `a96ef8e`                       | corrigido |
| R10-09 | B5     | Baixa      | A busca classificava tarefa de projeto de cúpula como pessoal                                               | `cupolaOfHit` resolve o projeto da tarefa                                                        | `a96ef8e`                       | corrigido |
| R10-10 | B6     | Baixa      | Contagens da revisão: hábito apagado no numerador, atrasada aberta agora e evento de calendário invisível   | Join em `habits`, atraso pelo estado no fim da semana e agenda visível                           | `a96ef8e`                       | corrigido |
| R10-11 | B7     | Baixa      | Cartão de finanças mostrava "R$ X de R$ 0" e barra com máximo zero                                          | Sem orçamento, mostra só o gasto e esconde a barra                                               | `18b8ebe`                       | corrigido |
| R10-12 | B8     | Baixa      | Dia com estrela e sem destaque virava destaque vazio no "Meu ano"                                           | Só entram estrelas com `highlight` não vazio                                                     | `a96ef8e`                       | corrigido |
| R10-13 | B9     | Baixa      | Lembrete da revisão em dia diferente de domingo apontava para a semana errada                               | Usa `pendingWeek(day)`, a mesma regra da faixa da Início                                         | `a96ef8e`                       | corrigido |
| R10-14 | B10    | Baixa      | `journal.month` fazia N+1 de página viva                                                                    | Um `leftJoin` em `pages` para o mês inteiro                                                      | `a96ef8e`                       | corrigido |
| R10-15 | B11    | Baixa      | Busca pagava 1–4 consultas por resultado e reavaliava entre rodadas                                         | Hits agrupados por tipo com `inArray`, sem reavaliar entre rodadas                               | `5458f2f`                       | corrigido |
| R10-16 | B12    | Baixa      | Foco "manter" era o padrão sem escolha explícita                                                            | Não corrigido; o dano maior foi fechado por R10-08                                               | —                               | aceito    |
| R10-17 | B13    | Baixa      | Campo de resposta da revisão sem `maxLength`                                                                | `maxLength={LIMITS.reviewAnswer}`                                                                | `18b8ebe`                       | corrigido |
| R10-18 | B14    | Baixa      | Desfazer do "pular" pegava o último `review_skip` sem casar a semana                                        | Filtra `entityId === weekStart`                                                                  | `18b8ebe`                       | corrigido |
| R10-19 | B15    | Baixa      | `quotes.reorder` não era transacional                                                                       | `core.transaction` como em `life-areas/order`                                                    | `a96ef8e`                       | corrigido |
| R10-20 | B16    | Baixa      | `weather_cache` entrava por importação forjada                                                              | `weather_cache` em `IMPORT_EXCLUDED_TABLES`                                                      | `a96ef8e`                       | corrigido |
| R10-21 | B17    | Baixa      | Mensagens com mojibake em `export.ts`                                                                       | Textos em UTF-8                                                                                  | `a96ef8e`                       | corrigido |
| R10-22 | B18    | Baixa      | Código morto e duplicação (`carryOver`, filtro de foco, guarda em três lugares, semana ISO em cinco cópias) | `carryOver` removido, filtro do servidor usado, guarda unificado; restam dois pontos             | `a96ef8e`, `18b8ebe`, `bacfa54` | parcial   |
| R10-23 | B19    | Baixa      | Front fazia um `GET /projects/:id` por linha do cartão de foco                                              | `GET /tasks/focus` traz `myRole` e o cartão não consulta projeto                                 | `5458f2f`                       | corrigido |

## Alta

### R10-01 (A1) — Diário e revisão vazavam para a cúpula pelo vínculo de projeto

**Onde estava:** `packages/domain/src/services/projects.ts:799-845` (`assertLinkablePage`/`attachNote`) e `:1015-1018`/`:1052-1055` (create/update); `pages.ts:959-1003` (o guarda existente); `page-links.ts:763-791` (`link-targets` listava a nota porque ela é pessoal e não tem subpáginas); `project-dialog.tsx:166-186` e `:478-484` (o caminho pela tela).

**O que estava errado:** `assertLinkablePage` não perguntava se a página é nota de diário, de revisão ou página-mãe, e `attachNote` gravava `pages.cupola_id` direto no banco. A nota do dia tem `parentId`, mas nenhuma filha, então passava em todas as checagens. Qualquer membro, inclusive `viewer`, abria `/pages/:id` e lia o diário; `editor`/`owner` podiam editar. Confirmado por sonda no relatório.

**Correção:** `special-page-guard.ts` (`specialPageKindOf`, `assertPageIsNotSpecial`, `SpecialPagePersonalError`). O `pages.update`/`pages.move` e `assertLinkablePage` usam o mesmo guarda; `POST /projects` e `PATCH /projects/:id` com `pageId` especial respondem 400 `special_page_personal`, e `pages.cupola_id` continua nulo. Testes de rota em `today-security.test.ts` (três páginas no `POST`, a de diário no `PATCH`, leitura pelo dono e 404 para `editor`, `viewer` e não membro), de serviço em `projects.test.ts` e `pages-special.test.ts`. A busca e a importação passaram a usar o mesmo módulo/SQL.

## Média

### R10-02 (A2) — a prova da 6.7.2 era vácua e o mecanismo do contrato não existia

**Onde estava:** `packages/contracts/src/notes.ts:130-146` (`strictObject` sem `cupolaId`); `apps/server/src/routes/pages.ts:108-124`; `today-security.test.ts:303-320` (só `status === 400`).

**O que estava errado:** o 400 vinha do schema, antes do serviço; sem `assertScopeChangeAllowed` o teste continuava verde. O contrato descrevia "mover para cúpula por `PATCH /pages/:id` com `cupolaId`", que não existe desde a fase 6 — o caminho real é o vínculo com projeto.

**Correção:** o teste passou a chamar `POST` com o `pageId` de diário, revisão e página-mãe e `PATCH` com o de diário, exigindo `code === 'special_page_personal'` e `pages.cupola_id` nulo; o contrato 2.10 e 6.7.2 foi alinhado no mesmo commit. O `PageUpdateServiceInput.cupolaId`/`PageMoveServiceInput.cupolaId` continua sem rota (ver R10-22).

### R10-03 (M1) — resumo e conclusão da revisão quebravam com meta apagada

**Onde estava:** `weekly-reviews.ts:324-345` (`goalsOfWeek`), usado por `buildSummary` e `complete`. `goals.get` filtra `deletedAt` e responde `NotFoundError`; `goals.remove` não apaga os check-ins.

**Correção:** `deps.goals.readMany(ctx, unique)`, que já existia, ignora as metas ausentes. Teste `depois de apagar uma meta com check-in, o resumo e a conclusão continuam funcionando` em `weekly-reviews.test.ts`: o resumo segue 200 e a meta sai da lista.

### R10-04 (M2) — o passo 5 só via as 50 primeiras tarefas

**Onde estava:** `step-focus.tsx:39-42` (`useTasks({ view: 'all', limit: 50 })`), com `openTasks` filtrando o array em memória. `useTasks` é `useInfiniteQuery`, mas a tela nunca paginava.

**Correção, em duas etapas:** `18b8ebe` subiu o limite e passou a buscar a próxima página enquanto o filtro não achava 8 resultados; `bacfa54` trocou o filtro local pela **busca do servidor**, com `q` novo no `GET /tasks` (FTS no título, termos normalizados, até 200 caracteres) e debounce de 250 ms. O teste da tela cobre a busca e o contrato/rota/domínio cobrem `q`; com 20 000 tarefas, o passo 5 acha a tarefa que não estava entre as primeiras.

## Baixas

### R10-05 (B1) — pular revisão concluída deixava a nota órfã e duplicava na conclusão seguinte

`skip` numa semana `done` gravava `skipped` e zerava `pageId`, mas não mandava a nota para a lixeira; um `complete` posterior criava outra nota com o mesmo título. **Correção:** `skip` numa semana `done` responde **409** (`ConflictError`, "Esta revisão já foi concluída.") e não toca na nota. Teste `recusa pular uma semana já concluída e a nota continua a mesma`.

### R10-06 (B2) — "Editar Início" dos Ajustes abria uma URL ignorada

O link ia para `/?editar=inicio`, mas `HomePage` inicializava `editing` com `useState(false)`. **Correção:** lê `useSearchParams`, começa com `editing` verdadeiro e limpa o parâmetro com `replace`; teste de tela `abre o editor pelo atalho dos Ajustes`.

### R10-07 (B3) — abertura concorrente do diário

Dois `POST /journal/:day/open` simultâneos podiam estourar o único de `journal_days` ou criar duas notas. **Correção:** `open` roda numa `core.transaction`, trata a violação de único como "já existe", relê a linha e, se outra abertura venceu no meio, manda a nota perdedora para a lixeira e devolve a vencedora; a coleção "Diário" usa o mesmo tratamento idempotente. Testes `dois open simultâneos do mesmo dia devolvem a mesma nota`, `se outra abertura grava a nota no meio, a perdedora devolve a vencedora e não deixa nota viva` e `duas aberturas concorrentes criam uma única coleção "Diário"`.

### R10-08 (B4) — concluir a revisão substituía todo o foco da semana seguinte

`applyFocusWeek` apagava toda linha da semana-alvo que não estivesse em `keepFocus + newFocus`; quem já tinha marcado 3 tarefas pela tela de Tarefas perdia as marcas ao concluir sem passar pelo passo 5. **Correção:** o desejado é **unido** às linhas existentes da semana-alvo, com o teto de 50 no conjunto; nada é apagado. Testes `concluir a revisão preserva o foco que já existia na semana seguinte` e `a união do foco com a semana seguinte respeita o teto de 50`. Isso também reduziu o alcance de R10-16.

### R10-09 (B5) — busca tratava tarefa de cúpula como pessoal

`cupolaOfHit` não resolvia `task`, então `scope=personal` incluía tarefas de projeto de cúpula e `scope=<cúpula>` as escondia. **Correção:** para `task`, resolve o `cupolaId` do projeto com um join, como já se fazia para `project`. Teste em `search-filters.test.ts`.

### R10-10 (B6) — contagens da revisão

Três defeitos no mesmo bloco: `habitMarks` contava log de hábito apagado (percentual podia passar de 100%), `tasksOverdue` contava só tarefas abertas **agora** (subestimava semanas antigas) e `events` não filtrava calendário invisível nem fonte escondida. **Correção:** join em `habits` com a mesma janela do denominador, atraso pelo estado no fim da semana (tarefa não concluída antes do fim) e a mesma leitura de agenda do painel "O dia" (`calendars.isVisible` + `hiddenSources`). Testes `conta marcações só de hábitos vivos, o mesmo conjunto do denominador`, `conta como atrasada a tarefa aberta no fim da semana mesmo concluída depois` e `não conta evento de calendário invisível nem de fonte escondida`.

### R10-11 (B7) — finanças do mês com orçamento zero

Com conta e gasto, mas sem orçamento, o cartão mostrava "R$ X de R$ 0" e barra com `max=0`. **Correção:** com `budgetCents === 0`, mostra só o gasto ("R$ X gastos no mês") e esconde a barra; teste de tela.

### R10-12 (B8) — estrela sem destaque no "Meu ano"

A estrela é independente do `highlight`; o `/year` listava todos os dias com estrela, com `text: ''`, e o PNG gastava uma das 6 vagas com um cartão em branco. **Correção:** só entram estrelas com `highlight` não vazio (trim). Teste em `year-summary.test.ts`.

### R10-13 (B9) — lembrete da revisão na semana errada

`collectWeeklyReviewReminders` usava `weekStartOf(day)`; com `weekday = 1` (segunda), isso é a semana que **começa**, enquanto a pendência daquele dia é a anterior. **Correção:** usa `pendingWeek(day)`, a mesma regra de `GET /reviews/pending` e da faixa da Início; teste de domínio comparando o `entityId` com a pendência em `weekday = 1`.

### R10-14 (B10) — N+1 de página viva no mês do diário

`journal.month` chamava `alivePage` por linha (até 31 consultas). **Correção:** um `leftJoin` em `pages` com `userId` e `deletedAt is null` para o mês inteiro.

### R10-15 (B11) — busca com consultas por resultado e reavaliação entre rodadas

Cada hit pagava 1–4 consultas e a busca filtrada reavaliava todos os hits da rodada anterior, chegando a ~240 avaliações × 3–6 consultas. **Correção (M, `5458f2f`):** os hits de cada rodada são agrupados por tipo e resolvidos em bloco com `inArray` (linhas da entidade, páginas vivas, papel, área do projeto, `special` e o dia da ocorrência); o mapa já conferido é preservado entre rodadas. Provado por contagem de preparações do driver: 11 consultas tanto para 3 quanto para 50 resultados, e a segunda rodada acrescenta 1 (a do índice). O p95 filtrado ficou em 28,17 ms (meta 100).

### R10-16 (B12) — foco "manter" como padrão sem escolha explícita

Quem conclui sem passar pelo passo 5 mantém automaticamente todo o foco não feito; reabrir uma semana antiga e concluir de novo reaplica as escolhas à semana seguinte daquela semana. **Aceito/adiado:** o contrato 2.6 diz que o foco "é oferecido para manter (passa para a semana nova) ou soltar", sem fixar o padrão; depois de R10-08 a conclusão **não apaga** mais as marcas já existentes na semana seguinte, então o efeito destrutivo do achado original desapareceu. O que resta é UX (o padrão poderia exigir escolha explícita e/ou mostrar o foco já marcado), registrado para uma fase futura. Desfazível pelo histórico.

### R10-17 (B13) — resposta da revisão sem `maxLength`

O teto de 10 000 era só do envio; o texto em excesso se perdia. **Correção:** `maxLength={LIMITS.reviewAnswer}` no `Textarea`, com o contador que já existia.

### R10-18 (B14) — desfazer do "pular" pegava a semana errada

`offerUndo` procurava o último `review_skip` não desfeito sem comparar `entityId`. **Correção:** filtra `item.entityId === weekStart`; teste de tela com dois pulos.

### R10-19 (B15) — `quotes.reorder` sem transação

N `UPDATE` soltos podiam deixar a ordem parcial. **Correção:** `core.transaction`, como em `life-areas/order`.

### R10-20 (B16) — `weather_cache` por importação forjada

Ver SEG-10-03 em `docs/seguranca/fase-10.md`. **Correção:** `IMPORT_EXCLUDED_TABLES` ganhou `weather_cache`; teste `ignora weather_cache forjado na importação`.

### R10-21 (B17) — mojibake em `export.ts`

`DreamImportError` e o erro de valor não suportado estavam com o texto duplamente codificado. **Correção:** "A exportação tem um sonho inválido." e "Tipo de valor não suportado na exportação", em UTF-8.

### R10-22 (B18) — código morto e duplicação (parcial)

**Corrigido:** `taskFocus.carryOver` removido (não tinha rota nem chamada de produção e usava `entityId` de um id que não era o inserido); o filtro `focusWeek` do `GET /tasks` passou a ser usado pela tela de Tarefas (antes só a `fake-api`); a checagem "é página especial" saiu de três lugares e virou `special-page-guard.ts` (usado por páginas, projetos e busca; a importação continua em SQL, porque roda antes dos serviços).

**Aceito:** `PageUpdateServiceInput.cupolaId`/`PageMoveServiceInput.cupolaId` continuam alcançáveis só pelo serviço (a rota não os aceita); removê-los mexeria na assinatura pública de `pages.update`/`move` por causa de um caminho que a API não oferece, e o teste de serviço ainda os usa. O número da semana ISO continua reimplementado em `today/week.ts`, `review/week.ts`, `home-format.ts`, `year-page.tsx` e `habits/stats.ts`; todos concordam hoje, e o front não importa o domínio — mover para `@cupula/contracts` atravessa pistas e fica para uma fase de limpeza. Nenhum comentário novo foi encontrado no código da fase 10.

### R10-23 (B19) — N+1 de projeto no cartão de foco

O cartão fazia `useProject` por linha (até 5 `GET /projects/:id`). **Correção (M):** `focusSchema` ganhou `myRole`; o serviço resolve o papel em lote por projeto (`projectRolesOf`), a rota repassa, a `fake-api` calcula igual e o cartão usa `item.myRole`. Testes de contrato, domínio, rota e tela.

## O que foi conferido e está correto (para não reabrir)

- **Semana e pendência no fuso (9.6).** `weekStartOf`, `pendingWeek` (domingo = semana corrente; segunda a sábado = anterior), `weekRange` (recusa não-segunda), número ISO e os títulos "semana N (d a d de mês)" vivem em `packages/domain/src/today/week.ts` e `journal-title.ts`; tudo usa `userTimeZone`. As rotas recusam semana não-segunda (`review_invalid_week`) e semana futura (`review_future_week`), e os testes cobrem a virada de sábado para domingo e o dia futuro no fuso mesmo quando o UTC já virou. O lembrete usa a mesma pendência (R10-13). **O fuso do front acompanha**: `useUserTimeZone` cai no `TIME_ZONE` (São Paulo) quando a configuração é o padrão, igual ao `users.timezone`.
- **Tolerância da Início (9.6).** `normalizeHomeCards` descarta id desconhecido, põe o faltante visível no fim e mantém só o primeiro repetido; `homeSettingsSchema` transforma e o `PATCH` normaliza de novo; "Restaurar padrão" volta aos 15. Testes de contrato e de tela; o e2e reordena, esconde e recarrega.
- **Recusa de cúpula (9.6).** O guarda é único (R10-01/R10-02); a importação recusa página especial em cúpula e anula ligação órfã; a busca marca `special` sem expor diário a outro membro; `/year` e o painel por área filtram por usuário e papel.
- **Desfazer da revisão (9.6).** O retrato `reviewCompleteSnapshot` guarda a linha, a nota e o foco das duas semanas; `review_complete` apaga a linha criada, restaura a nota anterior (ou manda a criada para a lixeira) e reverte o foco; `review_skip` apaga a linha; `journal_star` restaura a linha com a checagem de "alterado depois"; `task_unfocus` restaura. O QA-10-01 achou e corrigiu o `sameJson` que fazia o desfazer da conclusão original responder 409 depois de desfazer a reabertura (`e47223c`), com teste no domínio.
- **Fontes das frases (9.6).** Ver a seção seguinte.
- **Colisão de atalhos (9.6).** Nenhum atalho de tecla única novo: a paleta continua em Ctrl+K/Cmd+K, os comandos novos ("Diário de hoje", "Fazer revisão da semana", "Meu ano", "Buscar em tudo") são itens da paleta e os atalhos de área existentes não foram tocados. O "Buscar em tudo" não pontua mais no ranking: o grupo tem `pinLast: true` e fica sempre na última linha quando há texto (FX1), o que resolve a corrida em que ele vencia "Configurações" e o Enter abria `/busca?q=config` (F6).
- **Início em grade.** Três colunas em `md`, uma em 360; a captura ocupa a largura toda; a ordem de edição é a de leitura; a célula de cartão vazio usa `empty:hidden`, então cartão escondido não reserva espaço (QA-10-02).
- **Diário e revisão como notas.** Título, modelo, coleção, humor sem criar nota, estrela, destaque, reabrir religando, restaurar sem trocar a ligação, renomear livre; a nota da revisão tem os números dos passos 1–3 como texto fixo e as respostas em seções.
- **Clima e privacidade.** Hosts fixos, coordenadas a 2 casas, fila de 1/s por usuário, cache de 1 h com `stale`, desligado não chama fora, `weather_cache` fora da exportação/importação; CSP sem mudança.
- **Busca.** Filtros de tipo, área, data e escopo; grupos com 5 e "Ver mais"; recentes gravadas ao enviar e ao escolher resultado com texto, normalizadas (minúsculas, espaços colapsados, sem acento), teto de 10 e "Limpar" que apaga de fato; `q` do `GET /tasks` usa FTS no título e normaliza os termos.
- **Tetos e entrada.** 50 em foco, 500 frases, 8 perguntas, 10 000 de resposta, 50 resultados de busca, 200 de termo, 280 de destaque do dia, 500 do destaque da revisão, 120 da pergunta; dia/mês/ano/semana/`from`/`to` por zod; corpos `strictObject`.
- **XSS e SQL.** Nenhum `dangerouslySetInnerHTML`/`innerHTML` novo; texto de usuário vai como texto React/`bdi`/nó do editor; SQL novo parametrizado.
- **PNG do "Meu ano".** Canvas local, sem `img`/`fetch`/link, 1080 × 1920 e 2160 × 2160, até 6 destaques, nome `meu-ano-<ano>-historia|quadrada.png`.
- **Cúpula nas leituras novas.** Início, painel por área, "Meu ano" e busca mostram o que o usuário lê e o que é das cúpulas em que ele está, com o papel; leitor vê e não escreve (o cartão de foco desabilita a conclusão); não membro e área alheia 404.

## Fontes das frases embutidas (FX1 e FX2)

A lista final tem **60 frases**, cada uma com `text`, `author` e `source` (obra e ano), em `packages/domain/src/today/quotes.ts`, e o teste trava o número, a unicidade, o teto de texto/autor e a presença de ano na fonte. A curadoria tirou as frases irônicas ou sombrias que não servem para "frase do dia" (por exemplo "Ao vencedor, as batatas!", "Não tive filhos…", "Marcela amou-me…", "A vida sem luta é um mar morto…", "Não sou nada…", "Pensar em Deus…"), e corrigiu as obras que estavam trocadas:

- "A vida é uma ópera, e uma grande ópera." passou de **Brás Cubas** para **Dom Casmurro, 1899**;
- "Ser poeta é ser mais alto…" para **Charneca em Flor, 1931**;
- "Ama, com fé e orgulho, a terra em que nasceste!" para **Poesias Infantis, 1904**;
- "Longe do estéril turbilhão da rua…" para **Tarde, 1919**.

**Duas frases ficam com a fonte menos certa**, registradas para conferência futura, sem serem removidas (ambas são de autores mortos há mais de 70 anos e o texto é de domínio público):

- **"Olha estas velhas árvores, mais belas do que as árvores novas, mais amigas."** — Olavo Bilac, fonte **Poesias, 1902**. O verso é de Bilac, mas a edição de 1902 é uma atribuição aproximada (a mesma coletânea aparece em outras edições).
- **"Não te irrites se te pagarem mal um benefício: antes cair das nuvens que de um terceiro andar."** — Machado de Assis, fonte **Memórias Póstumas de Brás Cubas, 1881**. A frase é atribuída ao romance, mas não foi localizada com certeza numa edição; pode ser de outro texto de Machado.

A revisão não achou frase com autor vivo ou morto há menos de 70 anos, nem tradução de terceiro sem domínio público. As frases próprias ficam na tabela `quotes` (teto de 500, texto 500, autor 120) e o rodízio é `hash(userId, dia) mod n`, estável no dia e trocando à meia-noite do fuso.

## Regressões de fases anteriores

- **Anotações:** a nota do diário e a da revisão são páginas comuns, com versões, lixeira, menções, exportação `.md` e backup; o `pages.update`/`move` só ganhou o guarda de página especial, e a prova de regressão da fase 1 segue verde. O seletor de nota do projeto (`link-targets`) ainda lista a nota especial, mas escolhê-la é recusado com `special_page_personal` no salvamento — é UX, não vazamento, e foi registrado nas limitações.
- **Agenda, tarefas e hábitos:** o painel "O dia" e a revisão leem a mesma rota de ocorrências e as mesmas regras de visibilidade; a tarefa em foco continua sendo tarefa normal (`task_focus` é marca à parte, e concluir mantém a marca até o fim da semana); o `q` e o `focusWeek` do `GET /tasks` são filtros aditivos e não mudam a ordenação nem o cursor.
- **Finanças:** o cartão do mês deixou de usar `reports.overview` e passou a ler só o que mostra (gasto, orçamento, 3 categorias, 3 vencimentos); a visão geral de Finanças continua existindo para a tela dela.
- **Metas, sonhos e viagens:** a revisão lê `goals.readMany`, sonhos e viagens em lote; apagar meta com check-in não quebra mais o resumo (R10-03). Nada escreve em sonho, meta ou viagem.
- **Notas de cúpula:** a menção de nota de cúpula a nota de diário segue a regra de páginas pessoais; `special_page_personal` é código novo, e o teste de `/links` da fase 7/9 continua verde.
- **Sino:** as duas fontes novas entram no horizonte existente, com a janela e o fuso das outras; abrir o diário ou marcar humor limpa a pendência do dia, concluir/pular limpa a da semana. Nenhum job novo.
- **Backup e exportação:** as 7 tabelas novas entram (menos `weather_cache`), a migração `0017` preserva um banco da fase 9 e os únicos/CHECKs/FKs são conferidos por `migrate.test.ts` e `export.test.ts`.

## Comandos e resultados

Os comandos do relatório de origem, antes das correções (11 arquivos de rota/segurança com 78 testes e 13 arquivos de domínio com 159 testes, todos verdes; `tsc` limpo nos dois projetos), foram repetidos nas fatias corrigidas durante FX3–FX5, M e Q. A verificação desta pista (D) está no `worker_done`: não houve alteração de código, só documentação; a suíte inteira, o build e o e2e completo são do orquestrador.

## Decisão → telas (tabela 7.2, conferida)

Têm tela conforme o contrato: Início personalizável e os seis cartões novos, o aviso da revisão, `/diario`, `/diario/:day`, `/revisao` e `/revisao/:weekStart` com os 5 passos, foco no cartão e em Tarefas (filtro e selo), `/meu-ano/:ano` e exportação, `/areas/:id`, `/busca` e Ctrl+K, e os blocos de Ajustes (Início, Diário, Revisão, Clima, Frases). O "Editar Início" abre pelo cabeçalho e pelo atalho dos Ajustes (R10-06). A busca tem filtros, grupos e recentes; o leitor de tela real e os outros navegadores ficam como nas fases anteriores.

## Pendências fora desta pista

- **R10-16** e a parte restante de **R10-22** ficam aceitos com o motivo acima e registrados nas limitações do ADR 0018, do `docs/arquitetura.md` e do `PROGRESSO.md`.
- **O número do e2e completo** e a regravação final de baselines são do orquestrador; a F6 registrou 59 testes nas duas suítes novas (duas rodadas), 488 passed e 2 failed no e2e completo (pessoas, dependente de data).
- **O total do "Meu ano" soma só por área**: tarefa concluída sem área não entra no cabeçalho nem no PNG; o contrato 2.8 só define números por área e a QA registrou a observação. Fica como decisão de produto para o fechamento (não é defeito).
- **A entrega do sino no horário exato** não foi observada na QA; o horizonte e as limpezas são cobertos por teste de domínio.
