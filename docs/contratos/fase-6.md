# Contrato da fase 6 — Projetos

Status: proposto em 19/11/2026; aguarda a decisão do dono sobre a seção 11.

Fonte: seção 4.6 do pedido original ("Projetos"), decisões 10 (áreas integradas) e 14 (meta por tarefas só na fase 6) do `PROGRESSO.md`, contrato da fase 2 (tarefas, `project_id`, `/calendario/tarefas` e "arrastar tarefa para virar evento"), contrato e ADR 0012 da fase 4 (registro de fontes de meta), ADR 0006 (caminho para multiusuário), contrato da fase 5 (formato e integração de metas) e o protótipo Ateliê (`data-area="projects"` e os tokens `--area-projects-*`).

## 1. Escopo e critério de pronto

Entra:

- **Cúpulas**: espaço com dono e membros, papéis por cúpula (`owner`, `editor`, `viewer`), uma cúpula pessoal privada por pessoa (criada já na migração para o usuário existente) e outras cúpulas criadas pelo dono ("Casa", "Família"). Nesta fase só **projetos** (com tarefas, marcos e nota ligada) moram numa cúpula; finanças, diário, hábitos e metas continuam pessoais.
- **Projetos**: nome, descrição curta, ícone/emoji com cor, status, data de início e prazo final opcionais, **marcos** opcionais (nome + data), **área da vida de cada membro** (associação pessoal), **nota ligada compartilhada com a cúpula** e prioridade. Sem orçamento em dinheiro e sem pessoas no projeto.
- **Status personalizáveis por cúpula**: a lista nasce com Ideia, Planejado, Em andamento, Pausado, Concluído e Cancelado; renomear, recolorir, reordenar, criar e apagar. Cada status tem um **tipo fixo** (`not_started`, `active`, `paused`, `done`, `cancelled`); quadro, filtros, Início, metas e calendário leem o tipo, nunca o nome. Apagar status com projetos exige escolher para onde movê-los. O tipo `cancelled` sai do quadro e vai para o arquivo.
- **Telas**: `/projetos` com quadro em colunas por status, cards com ícone e cor, nome, barra de progresso, prazo em vermelho quando atrasado, área da vida de quem vê e número de tarefas abertas; arrastar card muda o status com desfazer; teclado e leitor de tela pelo menu "Mover para…". Visão em **lista** com filtros (status, área, prazo), que serve no celular. **Página de detalhe** com cabeçalho, tarefas, marcos, nota ligada compartilhada e aba **Agenda**.
- **Tarefas do projeto**: são as tarefas da fase 2, ligadas por `tasks.project_id`, que ganha a referência de verdade. A tarefa continua em "Hoje" e no calendário de quem a criou. Lista agrupada por marco + seção "sem marco", com arrastar para reordenar pelo padrão de `tasks.position`.
- **Progresso**: automático por tarefas concluídas ÷ tarefas do projeto, sem contar canceladas; manual (0–100) só quando não há tarefa contável. A regra vive num módulo puro único.
- **Calendário**: prazo final e marcos como marcadores de dia inteiro na fonte **"Projetos"**, que liga/desliga na barra lateral; clicar leva ao projeto. Tarefas com data mostram cor e nome do projeto. **Arrastar tarefa para um horário da grade cria um evento ligado à tarefa** (bloco de tempo), local, que nunca vai ao Google. Aba **Agenda** no projeto com eventos ligados e próximos prazos.
- **Tarefas moram em Projetos**: `/projetos` ganha a visão "Tarefas" com todas as tarefas, inclusive o grupo **"Avulsas"** (sem projeto); `/calendario/tarefas` redireciona para lá; "Hoje" e o calendário continuam iguais.
- **Integrações** (2.9): meta com fonte **"Projeto"**; sino 1 dia antes do prazo e de cada marco, desligável por projeto; cartão na **Início** com projetos ativos e próximos prazos; o projeto conta na **área da vida de cada membro**; a busca **Ctrl+K** encontra projetos. Cada integração com o teste que a prova.
- **Testes** na fronteira das rotas HTTP (Hono + domínio + banco temporário real), com e2e só para as jornadas e uma regressão visual nova.

Não entra: compartilhamento real (contas de outras pessoas, convites, servidor, chave por usuário) — vira uma fase própria de multiusuário (pergunta 1); mover projeto entre cúpulas (pergunta 2); Gantt/linha do tempo; dependência entre tarefas; contagem de tempo e Pomodoro (fase 13); modelos de projeto; quadro de tarefas; orçamento e pessoas no projeto. Para "Ideias futuras" ficam Gantt, dependências, modelos, quadro de tarefas, orçamento/pessoas e mover projeto entre cúpulas; contagem de tempo/Pomodoro já tem a fase 13, e compartilhamento real tem a fase de multiusuário.

**Critério de pronto**: criar a cúpula "Casa"; criar o projeto "Reforma da cozinha" com ícone e cor, prioridade alta, a própria área "Casa", início e prazo, nota ligada compartilhada e o marco "Demolição" com data; renomear "Em andamento" para "Mãos à obra" e recolorir; criar tarefas, uma sem marco, e ver o progresso automático mudar ao concluir uma; arrastar o card de "Mãos à obra" para "Pausado" e desfazer; abrir a lista no celular e filtrar por área e prazo; ver o prazo e o marco no calendário na fonte "Projetos", clicar e cair no projeto; ver uma tarefa do projeto com a cor e o nome do projeto no calendário; arrastar a tarefa para uma quarta-feira às 14h e ver o bloco de tempo, concluir a tarefa (o bloco fica) e apagar o bloco (a tarefa fica); criar a meta "Concluir 10 tarefas da Reforma" com fonte Projeto e vê-la subir ao concluir tarefas; rodar o horizonte e ver o aviso do prazo e do marco no sino, desligar os avisos do projeto e vê-los sumir; ver o cartão na Início com os projetos ativos e os próximos prazos; achar "Reforma" no Ctrl+K; abrir `/projetos?vista=tarefas` e o grupo "Avulsas"; confirmar que `/calendario/tarefas` redireciona para lá levando o `?tarefa=`; apagar um status com projetos e escolher o destino; apagar o projeto e ver as tarefas em "Avulsas". Tudo em claro/escuro, 1280 e 360 px, por teclado. App sobe, testes e e2e verdes, nenhum achado crítico ou alto aberto.

## 2. Decisões

### 2.1 Cúpula: espaço com dono, membros e papéis

**Decisão.** `cupolas` é a entidade do espaço. Toda pessoa tem **uma cúpula pessoal** (`is_personal = 1`), privada, criada automaticamente: na migração para o usuário existente, no `setup` para usuário novo e por `ensurePersonal` se a base restaurada vier sem ela. A pessoa pode criar outras cúpulas (`Casa`, `Família`, `Trabalho`) com ou sem membros. Nesta fase só projetos (e o que os compõe: tarefas, marcos e a nota ligada) moram numa cúpula; finanças, diário, hábitos e metas continuam pessoais.

O dono da cúpula é `cupolas.user_id`; `cupola_members` guarda o papel de cada pessoa, inclusive o do dono (`owner`). O papel vale para a **cúpula inteira**, não por projeto:

| Papel    | Lê cúpula, projetos, tarefas, marcos, status e agenda | Cria/edita projeto, status, tarefa e marco; apaga tarefa e marco | Apaga projeto e status, renomeia/apaga cúpula e mexe em membros | Nota ligada e área da vida                               |
| -------- | ----------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------- |
| `viewer` | sim                                                   | não (403)                                                        | não (403)                                                       | lê a nota; associa a própria área                        |
| `editor` | sim                                                   | sim                                                              | não (403)                                                       | lê e edita a nota; associa a própria área                |
| `owner`  | sim                                                   | sim                                                              | sim                                                             | lê, edita, apaga/restaura a nota; associa a própria área |

**Nota é conteúdo do projeto; área é preferência pessoal.** A nota ligada acompanha o projeto: o papel na cúpula decide leitura e escrita (2.2). A área da vida não é conteúdo compartilhado: cada membro associa o projeto à própria área, e ninguém vê a área do outro (2.2).

**Por que o editor não apaga projeto nem status.** Apagar o projeto desliga tarefas e marcos de uma vez, e apagar um status move projetos de todo mundo. São operações de consequência coletiva, então ficam com o dono da cúpula; editor cuida do conteúdo do dia a dia.

**Sem convite nesta fase.** A rota de convidar não existe porque não há conta de outra pessoa para convidar. `addMember`/`setRole`/`removeMember` existem no domínio e são testados com **usuário sintético no mesmo banco** (linha em `users`, sem sessão de navegador); a tela mostra os membros em leitura, com o aviso de que o compartilhamento real chega na fase de multiusuário. Assim a regra de papéis nasce pronta e nada é refeito quando o servidor chegar.

**Cúpula pessoal é privada.** Não aceita membro, não muda de dono e não pode ser apagada; se sumir por restauração, `ensurePersonal` recria. As demais cúpulas só podem ser apagadas quando não têm projeto vivo; apagar é exclusão lógica, com desfazer, e leva junto os status e os membros na mesma transação.

**Sem mover projeto entre cúpulas nesta fase.** O status é da cúpula, e mover exigiria remapear status por tipo. Fica para a fase de multiusuário (pergunta 2); enquanto isso, o projeto nasce na cúpula escolhida e fica nela.

### 2.2 Projeto: campos, conteúdo e nota ligada

**Decisão.** O projeto é a "casca" que reúne tarefas e marcos; ele não tem conteúdo próprio além de nome, descrição curta e a nota ligada. Campos:

| Campo             | Regra                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------ |
| `cupola_id`       | cúpula onde o projeto mora; imutável nesta fase                                            |
| `name`            | 1–120, texto de uma linha                                                                  |
| `description`     | ≤ 280, texto puro (sem HTML)                                                               |
| `icon`            | um emoji ou nome de ícone do design system, ≤ 16 (mesma regra do hábito)                   |
| `palette`         | uma das oito paletas do design system; nada de `#RRGGBB`                                   |
| `priority`        | `none` \| `low` \| `medium` \| `high`, a mesma lista e o mesmo sentido da tarefa           |
| `status_id`       | status da mesma cúpula; sem status, cai no primeiro `not_started` por posição              |
| `start_day`       | `AAAA-MM-DD` opcional                                                                      |
| `due_day`         | `AAAA-MM-DD` opcional, ≥ `start_day` quando os dois existem                                |
| `page_id`         | nota do projeto; `pages.cupola_id` igual à cúpula do projeto; um projeto por nota          |
| `remind_enabled`  | 0/1, padrão 1; desliga o sino do prazo e dos marcos                                        |
| `manual_progress` | inteiro 0–100, só aceito quando não há tarefa contável (2.5)                               |
| `closed_at`       | derivado (não entra na API de escrita): preenchido quando o status vira `done`/`cancelled` |
| `revision`        | revisão otimista (409), como nas fases 2–5                                                 |

O projeto não tem orçamento, pessoas, cor livre, recorrência nem campo calculado aceito na entrada. Progresso, tarefas abertas, atraso e tipo de status são só saída.

**Nota ligada acompanha o projeto.** A nota é uma página da fase 1 que passa a ser uma **nota de cúpula**: `pages.cupola_id` = cúpula do projeto e `pages.user_id` continua o **dono dos dados** (quem criou a página). Todo membro que pode ver o projeto lê a nota, inclusive `viewer`; `editor`/`owner` editam conteúdo, metadados, versões e anexos; o `owner` da cúpula é quem move para a lixeira, restaura e apaga de vez. O criador da página não tem privilégio extra enquanto ela está na cúpula: quem manda é o papel na cúpula. Não-membro e membro removido recebem 404.

Vincular é ato de `editor`/`owner`: escolhe uma página **pessoal sua, sem subpáginas**, que ainda não seja nota de outro projeto; o serviço grava `cupola_id`, solta `parent_id` (a nota de cúpula é plana e sai da árvore pessoal) e sobe a revisão. A página continua do criador como dono dos dados, e `projects.page_id` é a ligação. Um projeto por nota (único parcial), e a nota de um projeto não pode estar em outra cúpula. Desvincular ou apagar o projeto devolve a página ao estado pessoal (`cupola_id` nulo, raiz da árvore do dono dos dados), sem apagar conteúdo, versões, anexos ou links; o desfazer do projeto religa e devolve a cúpula. Se a página já tiver sido ligada a outro projeto nesse meio-tempo, o desfazer responde 409 e não reverte o resto.

Listas pessoais (árvore, favoritos, recentes, caixa de entrada, lixeira e grafo) não mostram páginas de cúpula; a nota é aberta pelo projeto ou por link direto. Nota na lixeira aparece no projeto como "nota na lixeira" e só o dono da cúpula restaura ou apaga de vez. `[[ ]]` de uma nota de cúpula resolve só outras notas da mesma cúpula; vínculo entre nota pessoal e nota de cúpula fica para a fase de multiusuário. Anexos, capa, versões e exportação seguem o acesso da página (4.5).

**Área da vida é de cada membro.** Não existe `life_area_id` no projeto. `project_member_areas` guarda uma linha por `(projeto, membro)` com a área daquele membro; cada membro escolhe a sua (inclusive `viewer`, porque é organização pessoal) e card, detalhe e filtro mostram só a de quem pediu. É o desenho mais simples que respeita "cada membro": uma linha por pessoa, sem permissão de projeto para escolher a própria área, sem cópia da área no projeto e sem leitura cruzada. Apagar a área limpa as linhas daquela pessoa; remover membro apaga as dele; a Roda da Vida continua individual e manual, sem nota calculada por projeto.

**Apagar projeto.** O dono da cúpula apaga o projeto com desfazer; as tarefas do projeto **não são apagadas**: voltam para "Avulsas" (`project_id` e `milestone_id` nulos), os marcos são excluídos, as linhas de área dos membros somem e a **nota volta a ser pessoal do dono dos dados**, sem ser apagada. O retrato do desfazer guarda projeto, marcos, a nota (cúpula, pai e revisão), as áreas por membro e, para cada tarefa, projeto, marco e posição, para religar tudo na ordem antiga. Antes o diálogo diz quantas tarefas voltarão para "Avulsas" e que a nota sai da cúpula.

### 2.3 Status por tipo, quadro e arquivo

**Decisão.** `project_statuses` é por cúpula. A lista inicial é:

| Nome         | Tipo          | Paleta   |
| ------------ | ------------- | -------- |
| Ideia        | `not_started` | `blue`   |
| Planejado    | `not_started` | `violet` |
| Em andamento | `active`      | `amber`  |
| Pausado      | `paused`      | `orange` |
| Concluído    | `done`        | `green`  |
| Cancelado    | `cancelled`   | `red`    |

O **tipo é fixo**: `PATCH` muda nome e paleta, nunca o tipo; a posição muda pela rota de ordem. Para outro tipo, cria-se um status e movem-se os projetos. Várias colunas podem ter o mesmo tipo ("Em revisão" também é `active`); toda leitura que pergunta "está concluído?", "está ativo?" ou "sai do quadro?" pergunta ao tipo.

- **Quadro**: uma coluna por status na ordem de `position`, menos os de tipo `cancelled`. Projetos cancelados não aparecem no quadro; aparecem no **arquivo**. Projetos concluídos continuam na coluna "Concluído".
- **Lista**: agrupada por tipo na ordem `not_started`, `active`, `paused`, `done`; cancelados só no arquivo. O filtro de status é por **tipo** (as cinco opções), não pelo nome que a pessoa deu.
- **Início**: "projetos ativos" são os de status tipo `active` (não `paused`, não `not_started`).
- **Calendário e metas**: cancelado sai dos marcadores e congela a meta; concluído continua no histórico e não recebe aviso.
- **`closed_at`**: quando um projeto entra num status `done` ou `cancelled`, o serviço grava `closed_at = agora`; quando sai, limpa. O campo é derivado, não aceito na entrada, e é o corte da meta (2.8) e da ordenação do arquivo.
- **Padrão**: projeto criado sem `status_id` usa o primeiro status `not_started` por posição; se não houver, o primeiro status da cúpula. Toda cúpula tem pelo menos um status.
- **Apagar**: sem projeto, apaga direto. Com projeto (inclusive cancelado), a rota exige `moveTo` de um status da mesma cúpula; os projetos mudam de status e `closed_at` é recalculado na mesma transação. Apagar o **último** status é recusado. O desfazer devolve o status e o status/`closed_at` de cada projeto afetado.
- **Nome**: 1–40, único na cúpula sem diferenciar maiúsculas/minúsculas. Renomear não muda o tipo nem os projetos.

### 2.4 Tarefas de projeto dentro da cúpula

**Decisão.** O conteúdo do projeto são as tarefas da fase 2, ligadas por `tasks.project_id`; o marco é `tasks.milestone_id`. A tarefa continua sendo a mesma linha de `tasks`, com prazo, prioridade, recorrência, subtarefas, tags, nota e histórico; não nasce um segundo modelo.

**Quem vê e quem edita.** A tarefa de um projeto é conteúdo do projeto:

- **Todo membro da cúpula vê** as tarefas do projeto no detalhe, no quadro, na visão "Tarefas" e na aba Agenda do projeto, inclusive as criadas por outra pessoa.
- **`owner` e `editor` criam, editam, concluem, reordenam e apagam** tarefas e marcos; `viewer` só lê (403 em qualquer escrita de projeto). A nota ligada ao projeto segue o mesmo papel (2.2): `viewer` lê, `editor`/`owner` editam, e só o `owner` apaga/restaura; a **área própria** é a exceção pessoal e o `viewer` pode escolher a dele.
- **"Hoje" e o calendário continuam pessoais**: mostram as tarefas cujo `user_id` é a pessoa, inclusive as de projeto. A tarefa criada por outro membro aparece para ele no projeto e na Agenda do projeto, mas não invade a Início nem o calendário de quem não a criou. Não existe campo "responsável" nesta fase, então o criador é a referência pessoal. É uma escolha conservadora: a agenda pessoal não vira a agenda da cúpula.
- A visão **"Tarefas"** de `/projetos` é o workspace: mostra todas as tarefas que a pessoa pode ver — as próprias, as avulsas e as de projetos de cúpulas de que participa — agrupadas por projeto e "Avulsas". É a diferença deliberada entre "meu dia" (Hoje/calendário) e "nosso trabalho" (Projetos).
- **Subtarefa não é tarefa de projeto**: só a tarefa de primeiro nível tem `project_id`/`milestone_id`; a subtarefa herda a leitura pelo pai e é recusada se tentar entrar num projeto. Assim o progresso conta 1 pai = 1 unidade e a lista do projeto não duplica o que se lê dentro do pai.
- **Tarefa recorrente pode estar num projeto** e aparece nele, mas fica fora do progresso automático (2.5) porque nunca "termina" enquanto a regra rolar; o histórico de conclusões dela alimenta a meta (2.8). O projeto mostra quantas recorrentes têm à parte.
- **Mover tarefa para outro projeto/marco** é edição de conteúdo: exige `editor` no projeto de destino e no de origem; a tarefa sai da lista antiga, entra no fim do grupo novo e a ordem antiga fecha o buraco.
- **Remover membro** (quando o compartilhamento real existir) move para "Avulsas" as tarefas que ele criou nos projetos da cúpula e apaga as associações de área dele; **a nota fica na cúpula** e o removido perde o acesso a ela e ao projeto (404). A página e o projeto continuam com o `user_id` de quem os criou, mas a autorização é da cúpula. O desfazer da remoção devolve as tarefas, as áreas e o acesso, sem tirar a nota da cúpula.

**Nota da tarefa.** A tarefa pode ter `page_id` (fase 2). Essa nota é **pessoal do criador da tarefa** e não se confunde com a nota do projeto: os outros membros veem a tarefa e `tasks.notes`, mas não a página da tarefa; abrir a página de outro usuário responde 404.

**Busca.** O índice é por pessoa. Nesta fase, com um usuário real, todo projeto é dele e o Ctrl+K acha; um membro sintético de cúpula compartilhada ainda não acha o projeto alheio, porque indexar por cúpula entra junto com o compartilhamento real. A nota de projeto é indexada para o dono dos dados (quem criou a página); os outros membros a abrem pelo projeto, não pelo Ctrl+K. É a mesma limitação de tarefas de outro membro.

**Nada de quadro de tarefas.** A tarefa se organiza por marco e posição, não por coluna de status; o quadro é só de projetos.

### 2.5 Progresso automático e manual

**Decisão.** A regra vive em `packages/domain/src/projects/progress.ts`, pura, usada pelo servidor e nunca recalculada na tela:

```
tarefas contáveis = tarefas de primeiro nível, vivas, do projeto,
                    com status diferente de cancelled e sem rrule
feitas            = contáveis com status = done
total             = contáveis (feitas + abertas)
percentual        = total = 0 ? manual_progress ?? 0 : round(feitas / total × 100)
```

- **Cancelada não conta** nem no numerador nem no denominador.
- **Subtarefa não conta**: o pai é a unidade; concluir o pai é o que muda o projeto.
- **Recorrente não conta**: a tarefa recorrente rola e nunca chega a `done` enquanto a regra existir; contá-la deixaria o projeto eternamente incompleto. Ela aparece no projeto com um selo "recorrente" e o histórico dela alimenta a meta (2.8). Se o projeto **só** tem recorrentes, não há tarefa contável e o manual fica disponível (pergunta 3).
- **Manual** é inteiro 0–100 e só é aceito quando `total = 0` (projeto sem tarefa contável: nenhuma, só canceladas ou só recorrentes). Com tarefa contável, a API recusa `manualProgress` (400) em vez de ignorar em silêncio; a tela esconde o controle. Quando a primeira tarefa contável entra, o serviço limpa `manual_progress` para nulo na mesma transação; quando a última sai, o controle volta com 0.
- **Saída** do projeto: `progress: { percent, mode: 'tasks' | 'manual' | 'empty', done, total }` e contadores `tasksOpen` (abertas, inclusive recorrentes), `tasksDone`, `tasksCancelled`, `tasksRecurring`, `milestones`. O card usa `percent`, `tasksOpen` e `isOverdue`; a tela não soma tarefas.
- **Atraso** é derivado no servidor, no fuso do usuário: `due_day < hoje` e status fora de `done`/`cancelled`. O card mostra `isOverdue`, ícone e texto, nunca só a cor.
- **Status do projeto não altera o percentual**: um projeto "Concluído" com 60% de tarefas mostra 60% e o status; são informações diferentes, e a tela não mente.

### 2.6 Marcos, agrupamento e ordem das tarefas

**Decisão.** `project_milestones` tem nome (1–120) e data (`AAAA-MM-DD`) obrigatórios; não tem "concluído" próprio. O marco é um marcador de calendário e um agrupador de tarefas; quem diz se o trabalho acabou são as tarefas. A lista do projeto mostra os marcos por data crescente e, no fim, a seção **"Sem marco"**. Projeto sem marco mostra só "Sem marco".

- **Tarefa num marco**: `tasks.milestone_id` só existe com `project_id`, e o marco tem de ser do mesmo projeto; id de outro projeto responde 404. Sem `milestone_id`, a tarefa é "sem marco".
- **Ordem**: `position` continua sendo a ordem, mas o grupo de irmãos passa a ser `(parent_id, project_id, milestone_id)`. Tarefa avulsa mantém o grupo antigo (`parent_id` nulo, projeto e marco nulos), então nada muda para quem não usa projeto. O `POST /tasks/:id/move` reaproveita o padrão de `task_move` (retrato da ordem inteira, desfazer), aceita `milestoneId` opcional para trocar de grupo e valida que `beforeId` está no grupo de destino; a troca e a posição acontecem numa escrita só, com um desfazer só.
- **Trocar de marco/projeto** coloca a tarefa no fim do grupo novo e fecha o buraco na ordem antiga, como a troca de pai já faz.
- **Apagar marco** não apaga tarefa: as tarefas do marco voltam para "Sem marco" na mesma transação, com desfazer que devolve o vínculo e a posição de cada uma. O diálogo diz quantas tarefas serão movidas.
- **Sem quadro de tarefas e sem dependência**: o marco não vira coluna nem bloqueia tarefa.

### 2.7 Calendário: fonte "Projetos", cor do projeto e blocos de tempo

**Decisão.** A fonte nova `projects` no feed da agenda devolve **um item de dia inteiro por prazo final e por marco** de projeto vivo, exceto status tipo `cancelled`:

- título do prazo = nome do projeto; título do marco = `Projeto · Marco`; `id` = id do projeto no prazo e id do marco no marco, para dois marcadores do mesmo projeto no mesmo dia não colidirem;
- `kind = 'project'`, `palette` = paleta do projeto, `icon = 'folder-kanban'`;
- `meta = { projectId, projectName, milestoneId?, projectItem: 'deadline' | 'milestone' }`;
- clicar abre `/projetos/<id>` (marco rola até o marco);
- a barra lateral ganha "Projetos" em `hiddenSources`, ligada por padrão; esconder a fonte esconde só os marcadores, não as tarefas (que são a fonte `tasks`).

**Tarefa com projeto no calendário.** O provedor de tarefas passa a juntar o projeto: a ocorrência usa a **paleta do projeto** (em vez do `orange` fixo da fase 2) e o `meta` ganha `projectId`, `projectName` e `projectPalette`; o chip mostra o nome do projeto em texto, não só a cor. Tarefa sem projeto continua `orange`. Vale para a grade e para a visão Agenda.

**Bloco de tempo.** Arrastar uma tarefa **do painel "Tarefas para agendar"** (ou usar "Agendar bloco…" no menu dela) para um horário da grade cria um **evento local** ligado à tarefa; o chip da ocorrência da tarefa continua só de leitura, como na fase 2. Sem duração no gesto, o bloco usa `estimateMinutes` da tarefa ou 30 min, limitado a 5–480:

| Campo                       | Regra                                                                                          |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| `events.task_id`            | FK para `tasks`; só a rota de bloco preenche, nunca o `POST /events` genérico                  |
| `events.task_occurrence_at` | ocorrência da tarefa no momento da criação (`due_at`, meia-noite local do `due_date`, ou nulo) |
| calendário                  | sempre **local**; nunca calendário-espelho do Google                                           |
| horário                     | `start_at`/`end_at`, no mesmo dia local, duração 5–480 min; `all_day = 0`; `rrule` nulo        |
| lembrete                    | nenhum por padrão (a tarefa já tem o dela); editar o evento pode acrescentar                   |
| edição                      | mover/redimensionar é edição normal do evento, restrita a calendário local                     |

**Ciclo de vida do bloco:**

- **Concluir a tarefa**: o bloco **fica**; a Agenda e a grade o mostram como concluído (texto/ícone, não só cor). O bloco é registro do tempo alocado, não a tarefa.
- **Apagar a tarefa**: os blocos ligados são excluídos logicamente na mesma transação; o desfazer da tarefa devolve tarefa e blocos. Sem isso sobraria evento órfão apontando para tarefa morta.
- **Apagar o bloco**: a tarefa fica; o desfazer devolve o bloco.
- **Apagar o projeto**: as tarefas vão para "Avulsas" e os blocos continuam ligados a elas, agora sem projeto.
- **Editar a tarefa** (título, prazo) não reescreve o bloco; o título do bloco é o da tarefa no momento da criação e pode ser editado no evento. O vínculo é por id, não por texto.
- **Vários blocos por tarefa** são permitidos (duas sessões de trabalho).
- **Nada vai ao Google**: o bloco nasce em calendário local (se o padrão for espelho, o serviço usa/cria o "Pessoal" local), a rota recusa calendário de origem Google e o motor de envio ignora evento com `task_id` (defesa em profundidade). O teste prova zero requisição ao Google.

O bloco é um evento normal na fonte `events` (o provedor de eventos leva `taskId` no `meta` e a grade o marca como bloco de tarefa); a Agenda do projeto o lê pela tarefa.

**Aba Agenda do projeto** (`GET /projects/:id/agenda?from=&to=`): devolve, na mesma janela máxima de 62 dias do feed, os marcadores de prazo/marco do projeto, as ocorrências das tarefas do projeto e os blocos ligados a elas, no contrato `AgendaOccurrence` (a tela reusa `AgendaItem`).

### 2.8 Meta com fonte `project`

**Decisão.** A fase 4 deixou o registro de fontes aberto (I10). Fonte nova `project`, registrada em `goals/sources.ts` sem mudar rota, tela nem cálculo de `goals/progress.ts`:

- **Só meta numérica**, com unidade fixa **"tarefas"** (como "R$" na fonte financeira). `projectId` obrigatório e acessível ao dono da meta; meta é pessoal mesmo quando o projeto está numa cúpula compartilhada.
- **Valor atual** = `start_value` + número de **conclusões registradas** em `task_completions` das tarefas de primeiro nível do projeto, vivas e não apagadas, com dia da conclusão entre `start_day` e hoje (ou `closed_at`, se o projeto estiver fechado). Cada ocorrência de tarefa recorrente conta; subtarefa não conta; tarefa cancelada não conta.
- **Série** = acumulado por dia de conclusão, no fuso do usuário, começando em `start_value`.
- **Projeto concluído** (`done`) continua contando até `closed_at`; **cancelado** congela no `closed_at` e marca `projectCancelled`. **Projeto apagado ou fora do acesso** devolve `projectRemoved` e a tela oferece "converter para manual" (o valor atual vira o primeiro check-in), como "hábito removido".
- **Leitura em lote**: `readMany` resolve todas as metas de projeto com uma consulta de tarefas e uma de conclusões, sem N+1.
- **Poda**: o job `agenda.prune` deixa de apagar `task_completions` de tarefas de projetos com meta existente (não apagada, arquivada inclusive) de fonte `project`; o resto continua com o histórico de 2 anos. Sem isso, uma meta de três anos perderia as primeiras conclusões.
- **Recorrência**: a meta conta cada conclusão de tarefa recorrente; o progresso do projeto não a conta (2.5). São métricas diferentes de propósito: o projeto mede estado atual, a meta mede esforço acumulado. Reabrir uma tarefa não apaga a conclusão histórica, então a meta não recua (como o registro de um hábito), enquanto o projeto recua.

### 2.9 Integração com outras áreas (resumo e testes)

| Id  | Ligação                                                                                                                               | Teste obrigatório                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| I1  | Tarefas do projeto no quadro, na lista e no progresso; cancelada fora, recorrente à parte                                             | `apps/server`: rota de projeto; `packages/domain`: progresso   |
| I2  | Prazo e marcos na fonte `projects` do feed; tarefa com cor/nome do projeto; fonte liga/desliga                                        | `packages/domain`: provedores; `apps/web`: calendário          |
| I3  | Arrastar tarefa cria bloco local ligado; concluir/apagar tarefa e apagar bloco têm o ciclo da 2.7; zero Google                        | `packages/domain`: bloco + Google; `apps/server`: rota         |
| I4  | Meta de fonte `project` sobe com conclusão; congela no cancelamento; avisa projeto removido                                           | `packages/domain`: fonte + `readMany`; `apps/server`: `/goals` |
| I5  | Sino 1 dia antes do prazo e de cada marco, às 09:00 locais; desligável por projeto; concluído/cancelado não avisa                     | `packages/domain`: horizonte; `apps/server`: rota de projeto   |
| I6  | Cartão da Início com projetos ativos e próximos prazos; esconde quando não há nada                                                    | `apps/server`: overview; `apps/web`: Início                    |
| I7  | Área da vida de cada membro no projeto; filtro/card pela área de quem vê; Roda individual; apagar limpa só a daquela pessoa           | `packages/domain`: `life-areas`; `apps/server`: filtro         |
| I8  | Busca acha projeto por nome/descrição; Ctrl+K abre o detalhe; tarefa abre a nova visão                                                | `packages/domain`: busca; `apps/web`: paleta                   |
| I9  | Atividade e desfazer em toda escrita: projeto, status, marco, tarefa, bloco, nota, área, cúpula e membro                              | `packages/domain`: atividade/undo; `transaction-guard.test.ts` |
| I10 | Exportação e backup incluem páginas de cúpula, versões, anexos, links, áreas por membro e as tabelas novas                            | `packages/domain`: export; `packages/db`: import/migrate       |
| I11 | Nota de projeto: `viewer` lê; `editor`/`owner` editam; não-membro/removido 404; a página, versões, anexos e exportação checam o papel | `packages/domain`: páginas/arquivos; `apps/server`: rotas      |

### 2.10 Onde ficam as tarefas

**Decisão.** Tarefas passam a morar em Projetos na navegação, sem mudar o modelo:

- `/projetos?vista=tarefas` mostra **todas as tarefas que a pessoa pode ver**, agrupadas por projeto e pela seção **"Avulsas"** (sem projeto). A visão tem filtros por status, área, prazo e projeto, e cria tarefa inline.
- `/calendario/tarefas` deixa de ser tela: a rota do router redireciona no cliente, com `replace`, para `/projetos?vista=tarefas`, preservando `?tarefa=<id>` (e qualquer `dia`), para o link da busca e o histórico continuarem valendo.
- **"Hoje" e o calendário continuam iguais**: a Início mostra as tarefas do dia de quem está logado, e a fonte `tasks` do calendário segue a mesma regra pessoal da fase 2. A visão de Projetos é o workspace; não é uma segunda Início.
- A paleta de comandos passa a mandar tarefa para `/projetos?vista=tarefas&tarefa=<id>` e projeto para `/projetos/<id>`.
- O detalhe do projeto lista as tarefas do projeto (todas as do grupo, com permissão de leitura), separadas por marco; a edição continua nas rotas de tarefa.

## 3. Esquema

### 3.1 Tabelas novas (migração `0013_projects.sql`)

Todas com `baseColumns()` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`) e índices parciais `deleted_at is null`, como nas fases anteriores. A última migração existente é `0012_finance_transactions_indexes.sql`; a nova é a `0013`.

**`cupolas`**

| Coluna        | Tipo           | Regra                                 |
| ------------- | -------------- | ------------------------------------- |
| `user_id`     | text → `users` | dono da cúpula                        |
| `name`        | text           | 1–80                                  |
| `is_personal` | integer        | 0/1; uma cúpula pessoal viva por dono |
| `revision`    | integer        | revisão otimista                      |

Índices: `cupolas_personal_uq (user_id) WHERE is_personal = 1 AND deleted_at IS NULL`; `cupolas_name_idx (user_id, name) WHERE deleted_at IS NULL`.

**`cupola_members`**

| Coluna      | Tipo             | Regra                                       |
| ----------- | ---------------- | ------------------------------------------- |
| `user_id`   | text → `users`   | **o membro** (não o dono da linha de dados) |
| `cupola_id` | text → `cupolas` | cúpula                                      |
| `role`      | text             | `owner` \| `editor` \| `viewer` (`CHECK`)   |
| `revision`  | integer          | revisão otimista                            |

Índices: `cupola_members_uq (cupola_id, user_id) WHERE deleted_at IS NULL`; `cupola_members_user_idx (user_id, cupola_id) WHERE deleted_at IS NULL`; `cupola_members_owner_uq (cupola_id) WHERE role = 'owner' AND deleted_at IS NULL`.

**`project_statuses`**

| Coluna      | Tipo             | Regra                                                                    |
| ----------- | ---------------- | ------------------------------------------------------------------------ |
| `user_id`   | text → `users`   | quem criou o status                                                      |
| `cupola_id` | text → `cupolas` | dona da configuração                                                     |
| `name`      | text             | 1–40, único na cúpula sem diferenciar maiúsculas                         |
| `kind`      | text             | `not_started` \| `active` \| `paused` \| `done` \| `cancelled` (`CHECK`) |
| `palette`   | text             | uma das oito paletas (`CHECK`)                                           |
| `position`  | integer          | ordem das colunas                                                        |
| `revision`  | integer          | revisão otimista                                                         |

Índices: `project_statuses_pos_idx (cupola_id, position) WHERE deleted_at IS NULL`; `project_statuses_name_uq (cupola_id, name COLLATE NOCASE) WHERE deleted_at IS NULL`.

**`projects`**

| Coluna            | Tipo                      | Regra                                                                                        |
| ----------------- | ------------------------- | -------------------------------------------------------------------------------------------- |
| `user_id`         | text → `users`            | criador do projeto; a nota tem dono de dados próprio (`pages.user_id`) e a área é por membro |
| `cupola_id`       | text → `cupolas`          | cúpula; imutável nesta fase                                                                  |
| `status_id`       | text → `project_statuses` | mesmo `cupola_id`; conferido no serviço                                                      |
| `name`            | text                      | 1–120                                                                                        |
| `description`     | text null                 | ≤ 280                                                                                        |
| `icon`            | text null                 | emoji ou nome de ícone, ≤ 16                                                                 |
| `palette`         | text                      | uma das oito paletas (`CHECK`)                                                               |
| `priority`        | text                      | `none` \| `low` \| `medium` \| `high` (`CHECK`)                                              |
| `start_day`       | text null                 | `AAAA-MM-DD`                                                                                 |
| `due_day`         | text null                 | `AAAA-MM-DD`; ≥ `start_day` quando os dois existem (`CHECK`)                                 |
| `page_id`         | text null → `pages`       | nota do projeto; `pages.cupola_id` igual à cúpula do projeto; um projeto por nota            |
| `remind_enabled`  | integer                   | 0/1, padrão 1                                                                                |
| `manual_progress` | integer null              | 0–100 (`CHECK`); só quando não há tarefa contável                                            |
| `closed_at`       | integer null              | derivado do tipo do status; não entra na escrita                                             |
| `revision`        | integer                   | revisão otimista                                                                             |

Índices: `projects_cupola_idx (cupola_id, status_id) WHERE deleted_at IS NULL`; `projects_due_idx (cupola_id, due_day) WHERE due_day IS NOT NULL AND deleted_at IS NULL`; `projects_closed_idx (cupola_id, closed_at) WHERE closed_at IS NOT NULL AND deleted_at IS NULL`; `projects_page_uq (page_id) WHERE page_id IS NOT NULL AND deleted_at IS NULL`.

**`project_milestones`**

| Coluna       | Tipo              | Regra                   |
| ------------ | ----------------- | ----------------------- |
| `user_id`    | text → `users`    | criador                 |
| `project_id` | text → `projects` | projeto                 |
| `title`      | text              | 1–120                   |
| `day`        | text              | `AAAA-MM-DD`, data real |
| `revision`   | integer           | revisão otimista        |

Índice: `project_milestones_day_idx (project_id, day, id) WHERE deleted_at IS NULL`.

**`project_member_areas`** — a área da vida que **cada membro** associa ao projeto (2.2). `user_id` é o membro, e não o dono dos dados do projeto.

| Coluna         | Tipo                | Regra                      |
| -------------- | ------------------- | -------------------------- |
| `user_id`      | text → `users`      | membro que escolheu a área |
| `project_id`   | text → `projects`   | projeto                    |
| `life_area_id` | text → `life_areas` | área do próprio membro     |
| `revision`     | integer             | revisão otimista da linha  |

Índices: `project_member_areas_uq (project_id, user_id) WHERE deleted_at IS NULL`; `project_member_areas_area_idx (user_id, life_area_id) WHERE life_area_id IS NOT NULL AND deleted_at IS NULL`.

### 3.2 Colunas novas e reconstruções

- **`pages`**: `cupola_id text null → cupolas`, por `ALTER TABLE ... ADD COLUMN` (FK nula é aceita; não há reconstrução). Índice `pages_cupola_idx (cupola_id, updated_at) WHERE cupola_id IS NOT NULL AND deleted_at IS NULL`. `cupola_id` nulo = página pessoal (regra da fase 1); preenchido = **nota de cúpula**, plana (`parent_id` nulo, conferido no serviço) e acessível pelo papel na cúpula. `pages.user_id` continua o dono dos dados, e os filhos (`page_contents`, `page_versions`, `note_db_fields`, `note_db_rows`, `attachments`, `taggings`, `links`) não mudam de esquema: continuam com `user_id` do dono dos dados, não do membro que edita.
- **`tasks`**: `project_id` deixa de ser texto sem FK e passa a `text → projects`; entra `milestone_id text null → project_milestones`. Como o SQLite não acrescenta FK a coluna existente, a tabela é **reconstruída** (3.3). Índices: o `tasks_project_idx` existente é recriado e entra `tasks_project_order_idx (project_id, milestone_id, position, id) WHERE project_id IS NOT NULL AND deleted_at IS NULL`.
- **`events`**: `task_id text null → tasks` e `task_occurrence_at integer null`; índice `events_task_idx (user_id, task_id) WHERE task_id IS NOT NULL AND deleted_at IS NULL`. São colunas novas por `ALTER TABLE ... ADD COLUMN` (FK nula é aceita); não há reconstrução de `events`.
- **`goals`**: `project_id text null → projects`; o `CHECK` `goals_source_ck` da `0011` fecha `('manual', 'habit', 'finance')`, então acrescentar `project` exige **reconstruir `goals`** de novo, com o mesmo vaivém de `goal_checkins`, `goal_milestones` e `goal_finance_accounts` da `0011` (3.3). Índice `goals_project_idx (user_id, project_id) WHERE project_id IS NOT NULL AND deleted_at IS NULL`.
- **`projects`**: não ganha `life_area_id`; a área da vida é por membro em `project_member_areas` (3.1), e `page_id` ganha o único parcial `projects_page_uq`.
- **Contratos sem `CHECK` no banco**: `AGENDA_SOURCE_IDS` ganha `projects` (7), `AGENDA_KINDS` ganha `project` (7), `AGENDA_ICONS` ganha `folder-kanban` (6), `REMINDER_SOURCES` ganha `project`, `GOAL_SOURCES` ganha `project`; `LIMITS.agendaSources` sobe para 7 e `agendaIcons` para 6. `settings.calendar.hiddenSources` passa a aceitar `projects` (e continua recusando `habits`, REV-4-12).
- **`project_statuses.kind` e `cupola_members.role`** têm `CHECK` novo; não há valor antigo a migrar.

### 3.3 Migração

Ordem da `0013`, dentro do backup `pre_migration` de sempre:

1. `CREATE TABLE`/`CREATE INDEX` de `cupolas`, `cupola_members`, `project_statuses`, `projects`, `project_milestones` e `project_member_areas`.
2. **Backfill da cúpula pessoal**: para cada usuário vivo, uma `cupolas` com `name = 'Pessoal'` e `is_personal = 1`, uma linha `owner` em `cupola_members` e os seis status padrão. Os ids são UUIDv7 válidos gerados no SQL (`randomblob`), com `not exists` para a migração ser idempotente. O `setup` faz o mesmo para usuário novo, e `ensurePersonal` cobre base restaurada sem a linha.
3. **Reconstrução de `tasks`**: `CREATE TEMP TABLE __bak_task_completions AS SELECT * FROM task_completions`, `DELETE FROM task_completions`, cria `__new_tasks` com as FKs novas, copia com `PRAGMA defer_foreign_keys = ON` (a tabela tem auto-FK de `parent_id`; subtarefa pode vir antes do pai na cópia), troca, recria os índices e devolve `task_completions`. Nenhuma tarefa, subtarefa, conclusão ou `revision` muda.
4. **`events`**: `ALTER TABLE` das duas colunas e o índice.
5. **`pages`**: `ALTER TABLE pages ADD COLUMN cupola_id` (FK a `cupolas`, nula) e o índice `pages_cupola_idx`; as páginas existentes ficam com `cupola_id` nulo e continuam pessoais. Nenhuma linha de `page_contents`, `page_versions`, `note_db_fields`, `note_db_rows`, `attachments`, `taggings` ou `links` muda.
6. **Reconstrução de `goals`**: mesmo desenho da `0011` — tabela nova, cópia, troca, `goal_checkins`, `goal_milestones` **e `goal_finance_accounts`** guardados em tabelas temporárias e devolvidos com ids, `revision` e FKs intactos (a `0011` não precisou do vaivém da tabela de contas porque ela nasceu vazia; agora ela tem linhas). O `INSERT` grava `project_id` nulo nas metas antigas e o `CHECK` de `source` passa a aceitar `project`.
7. **Índices** novos e o snapshot/journal do Drizzle.

`migrate.test.ts`: banco com 0000–0012 e dados de todas as áreas — tarefas com subtarefa, recorrente e conclusões; eventos locais e do Google; rotinas; notas com documento, versões, anexos, capa, tags e `[[ ]]`; metas `manual`, `habit` e `finance` com check-ins, marcos e contas; finanças — recebe 0013 e nada some. Conferir contagens antes/depois, ids, `revision`, FKs, a cúpula pessoal com seis status, `pages.cupola_id` nulo em todas as páginas antigas e que `tasks.project_id` continua nulo. Rodar `ensurePersonal` outra vez e reabrir o cofre não duplicam cúpula nem status.

`export.test.ts`: as tabelas novas (incluindo `project_member_areas`) e os filhos das páginas (`page_contents`, `page_versions`, `attachments`, `links`, `files` e `taggings`) saem no `data.json`; a importação restaura, reindexa a busca e não cria sessão; um membro restaurado continua sem login.

### 3.4 Registro de entidades

| Tipo                  | Tabela                 | `linkable` | `undoable` | `searchDoc`      |
| --------------------- | ---------------------- | ---------- | ---------- | ---------------- |
| `cupola`              | `cupolas`              | não        | sim        | —                |
| `cupola_member`       | `cupola_members`       | não        | sim        | —                |
| `project`             | `projects`             | sim        | sim        | nome + descrição |
| `project_status`      | `project_statuses`     | não        | sim        | —                |
| `project_milestone`   | `project_milestones`   | não        | sim        | —                |
| `project_member_area` | `project_member_areas` | não        | sim        | —                |

Escritas em mais de uma tabela passam por `Core.transaction` e entram em `transaction-guard.test.ts`: apagar projeto (tarefas para Avulsas + marcos + nota de volta a pessoal + áreas), apagar status com `moveTo` (status + projetos), apagar marco (tarefas para "Sem marco"), apagar cúpula (membros + status), remover membro (tarefas + áreas dele; a nota fica), vincular/desvincular nota (projects + pages), apagar área (hábitos/metas + `project_member_areas`), apagar tarefa com blocos (tarefa + `events`) e apagar de vez uma nota de projeto (pages + projects.page_id).

Tipos de atividade próprios, além dos genéricos: `project_delete`, `project_status_delete`, `project_milestone_delete`, `project_status_order`, `project_note`, `project_area`, `cupola_delete` e `cupola_member_remove`. O bloco é evento e usa a atividade genérica de evento; a edição da nota usa a atividade de página (4.5). O retrato guarda o estado necessário para o desfazer, como `task_delete` já faz com as subtarefas: projeto/marco/posição das tarefas desligadas, estado da nota (`cupola_id`, `parent_id`, `revision`), áreas por membro, status e `closed_at` dos projetos movidos e ids dos blocos apagados.

## 4. Serviços de domínio

### 4.1 Módulos puros (sem banco), em `packages/domain/src/projects/`

- `progress.ts`: `projectProgress(tasks, manualProgress)` → `{ percent, mode, done, total }`; `projectCounts(tasks)` → contadores da 2.5; `isOverdue(dueDay, kind, today)`.
- `roles.ts`: `ROLE_RANK`, `canRead(role)`, `canEdit(role)`, `canOwn(role)`, `assertRole` (erro tipado).
- `status.ts`: `DEFAULT_PROJECT_STATUSES`, `isArchiveKind(kind)`, `isClosedKind(kind)`, `defaultStatusFor(statuses)`, `closedAtFor(kind, now, current)`.
- `blocks.ts`: `blockEnd(startAt, durationMinutes)`, `assertBlockWindow(startAt, endAt, timeZone)` (mesmo dia, 5–480 min), `blockOccurrenceOf(task, timeZone)`.
- `goal-source.ts`: `projectGoalSeries(completions, startDay, endDay, startValue)` e as flags de projeto removido/cancelado.

### 4.2 `CupolasService` (`services/cupolas.ts`)

`ensurePersonal(ctx)`, `list(ctx)`, `get(ctx, id)`, `create(ctx, { name })`, `rename(ctx, id, baseRevision, name)`, `remove(ctx, id)`, `members(ctx, id)`, `setRole(ctx, id, userId, role, baseRevision)`, `removeMember(ctx, id, userId)`, `addMember` (só domínio/teste). Toda leitura passa por `roleOf(ctx.userId, cupolaId)`; `create` já cria os seis status; `ensurePersonal` é idempotente e roda na abertura do cofre e no `setup`. `remove` recusa cúpula pessoal e cúpula com projeto vivo; `removeMember` recusa o `owner`, move para Avulsas as tarefas que o removido criou nos projetos da cúpula, apaga as linhas de `project_member_areas` dele **e mantém a nota na cúpula**: o removido perde o acesso à página e aos projetos (404), mas o conteúdo, as versões e os anexos continuam para os demais membros. O desfazer devolve tarefas, áreas e acesso.

### 4.3 `ProjectStatusesService` (`services/project-statuses.ts`)

`list(ctx, cupolaId)`, `create`, `update(id, baseRevision, { name?, palette? })`, `remove(id, moveTo?)`, `reorder(cupolaId, ids)`; `kind` nunca entra no `update`. `remove` confere `moveTo` da mesma cúpula, recusa o último status e move os projetos com recálculo de `closed_at`; `reorder` grava todas as posições num `mutate` só (padrão de `PUT /life-areas/order`, REV-0-06) e o desfazer devolve a ordem inteira.

### 4.4 `ProjectsService` (`services/projects.ts`)

`board(ctx, cupolaId, filters)`, `list(ctx, cupolaId, filters)`, `archive(ctx, cupolaId, filters)`, `get(ctx, id)`, `create(ctx, input)`, `update(ctx, id, baseRevision, patch)`, `setArea(ctx, id, lifeAreaId)`, `remove(ctx, id)`, `overview(ctx)`, `tasks(ctx, id)`, `agenda(ctx, id, range)`, `addMilestone`, `updateMilestone`, `removeMilestone`, `progress(ctx, id)`.

- `resolveAccess(ctx, projectId, minimum)` é o único caminho de leitura/escrita: acha o projeto vivo, a cúpula, o papel do usuário e devolve 404 quando não é membro ou 403 quando é membro sem papel. `create` exige `editor` na cúpula; `remove` exige `owner`; criar/editar/reordenar status e mexer em marco exige `editor`; apagar status exige `owner`.
- O quadro devolve statuses (sem `cancelled`) com os cards e os contadores numa leitura só; a lista é a mesma consulta achatada e o arquivo filtra `kind = 'cancelled'`; filtro/card de área usam a linha de `project_member_areas` do **requester**.
- `create`/`update` validam status da mesma cúpula, `start_day ≤ due_day`, prioridade, ícone e paleta; `create` aceita `pageId` e `lifeAreaId` e grava a nota/área do criador. `update` aceita `pageId` (editor; `null` desvincula) e passa pelo vínculo da 2.2, mas não aceita `cupolaId` nem `lifeAreaId`; a área muda por `setArea`.
- `setArea` exige só leitura (qualquer papel, inclusive `viewer`) e grava/limpa **apenas a linha do requester**, com a área dele; ninguém muda a área de outro membro.
- `remove` exige `owner`, desliga tarefas para Avulsas, apaga marcos, apaga as áreas por membro e **desvincula a nota** (a página volta a ser pessoal do dono dos dados; não é apagada); o retrato restaura tudo.
- `overview` devolve os projetos ativos (tipo `active`) com o próximo prazo e os próximos prazos/marcos de 30 dias, para a Início.
- `tasks` devolve as tarefas de primeiro nível do projeto agrupadas por marco + "Sem marco"; `agenda` compõe marcadores, tarefas com data e blocos.
- `progress` chama `projects/progress.ts`; não grava percentual.

### 4.5 Páginas de projeto: acesso, histórico, anexos, links e exportação

**Resolvedor único.** `resolvePageAccess(ctx, pageId, minimum)` devolve `{ page, dataOwnerId, role }` e é a única porta de entrada de página:

- `pages.cupola_id = null`: página pessoal; só o `user_id` da página entra, que é o `dataOwnerId`; qualquer outro usuário recebe **404**. É o comportamento da fase 1, sem mudança.
- `pages.cupola_id` preenchido: nota de cúpula; o papel vem de `cupola_members`. Qualquer membro lê (`viewer` inclusive); `editor`/`owner` escrevem conteúdo, metadados, versões e anexos; só o `owner` move para a lixeira, restaura e apaga de vez. Não-membro e membro removido recebem **404**; membro sem papel para a escrita recebe **403**. O `pages.user_id` não dá privilégio extra na cúpula.
- **Dono dos dados × ator.** `dataOwnerId` é sempre `pages.user_id`; as linhas filhas (`page_contents`, `page_versions`, `note_db_fields`, `note_db_rows`, `attachments`, `taggings` e `links`) continuam gravadas e lidas com esse `user_id`, nunca com o `ctx.userId` do membro. Arquivo enviado com `pageId` também nasce com `dataOwnerId`; um arquivo pessoal reutilizado pelo editor mantém o dono original e ganha acesso pela página. O ator entra no `activity_log` e na atividade da página. É isso que mantém os índices `(user_id, page_id)` e o isolamento da fase 1 intactos.
- **Listas.** `GET /pages` (árvore), favoritos, recentes, caixa de entrada, lixeira e grafo filtram `cupola_id is null`; a nota de cúpula não aparece na árvore pessoal de ninguém. `GET /pages/:id` abre direto para membro e devolve `cupolaId` e `myRole`. A nota é aberta pelo projeto ou por link direto.
- **Criação, metadados e movimento.** `create` só cria página pessoal; ela vira nota de cúpula quando o projeto a liga (2.2). `create`/`move` só aceitam pai pessoal: nota de cúpula não recebe filha e não pode ser filha de ninguém. `update` de título, ícone e capa é escrita de página (editor); favorito, fixado e caixa de entrada são pessoais e recusados em nota de cúpula; `move` de nota de cúpula é recusado (a nota é plana, `parent_id` nulo). A página só pode ser ligada se não tiver subpáginas.
- **Conteúdo e versões.** `pages-content.saveContent` exige escrita e usa `dataOwnerId` para conteúdo, anexos, tags e índice; `assertDocumentFileRefs` aceita arquivo do dono dos dados **ou** do próprio editor (ele pode trazer um arquivo pessoal), mas a linha de `attachments` é gravada no dono dos dados. `revision` é uma só, compartilhada (dois editores concorrentes recebem 409). `page-versions.list/get` exigem leitura; `create/restore/session-end` exigem escrita; as versões usam `dataOwnerId`, e o ator aparece na atividade.
- **Links.** `page-links` resolve `[[ ]]` **dentro da mesma classe**: página pessoal só acha páginas pessoais do dono; nota de cúpula só acha notas da mesma cúpula. `GET /pages/link-targets?cupolaId=` alimenta o autocomplete da nota de cúpula; sem o parâmetro, o autocomplete é pessoal. Backlinks/outgoing de nota de cúpula filtram a mesma cúpula; não há vínculo entre nota pessoal e nota de cúpula nesta fase. `GET /pages/graph` continua pessoal.
- **Itens ligados.** `GET /pages/:id/attached`, em nota de cúpula, lista só os itens cujo `user_id` é o do requester (as tarefas/eventos/lembretes pessoais dele) mais o projeto ligado, que o membro já vê no detalhe do projeto; não mostra tarefa pessoal de outro membro. As tarefas do projeto aparecem no detalhe do projeto, não no painel da página.
- **Anexos, capa e arquivos.** `POST /files` com `pageId` de nota de cúpula exige escrita; o arquivo e a linha de `attachments` nascem com `user_id = dataOwnerId` (o uploader fica na atividade). `GET /files/:id` (conteúdo e meta) de arquivo citado por nota de cúpula exige leitura da página, e `DELETE` exige escrita; o mesmo vale para `cover_file_id`. O arquivo citado pode ter sido enviado pelo dono dos dados ou por um editor com escrita. Anexos, capa e contagem continuam sob os tetos da fase 1.
- **Lixeira, restauração e purga.** `trash`, `restore` e `purge` de nota de cúpula exigem `owner`; o projeto mostra "nota na lixeira". `DELETE /pages/trash` (esvaziar a lixeira pessoal) não toca em nota de cúpula. `purge` desliga `projects.page_id` na mesma transação, inclusive nas linhas de projeto excluídas logicamente (para um desfazer antigo não apontar para página morta), e apaga conteúdo, versões, anexos, tags, links e arquivos órfãos.
- **Exportação e busca.** `GET /pages/:id/export.md` exige leitura e exporta conteúdo e anexos acessíveis. O índice de busca da página usa `dataOwnerId`; os outros membros a abrem pelo projeto (limitação da 2.4). O backup/export do cofre leva a página, `cupola_id` e todos os filhos; a importação restaura e reindexa.

### 4.6 Tarefas e blocos de tempo

`TasksService` ganha `projectId`/`milestoneId` na criação e edição, com as validações da 2.4; o `move` passa a usar o grupo `(parent_id, project_id, milestone_id)`, aceita `milestoneId` opcional e guarda no retrato a ordem dos grupos antigo e novo; `complete`, `remove` e `update` exigem `editor` quando a tarefa é de projeto; `remove` exclui os blocos ligados na mesma transação; `createTimeBlock(ctx, taskId, { startAt, endAt, calendarId? })` e `listTimeBlocks` para a Agenda.

- Atribuir, desmarcar, tirar a recorrência ou mudar de cancelada para aberta reavalia a contagem: quando o projeto passa a ter a primeira tarefa contável, `manual_progress` é limpo; quando perde a última, o manual volta a valer (nulo = 0). Remover não inventa valor.
- `project_id`/`milestone_id` só em tarefa de primeiro nível; o marco tem de ser do projeto; trocar de projeto limpa o marco incompatível.
- Criar bloco: escolhe calendário **local** (o informado precisa ser local; o padrão local é o `defaultCalendarId`, se local, senão o primeiro local, senão cria "Pessoal"), grava `task_id`, `task_occurrence_at`, duração da 2.7 e não define lembrete; recusa tarefa de projeto sem `editor`.

`EventsService` ganha: `taskId`/`taskOccurrenceAt` só de saída; `PATCH`/`DELETE` de evento com `task_id` exige `editor` no projeto da tarefa; mudar para calendário Google, `all_day`, `rrule` ou duração fora de 5–480 min em bloco é recusado; o envio ao Google ignora evento com `task_id` (além da garantia de calendário local).

### 4.7 Ajustes em serviços existentes

- `agenda/providers/projects.ts` + registro + `AGENDA_SOURCE_IDS`/`AGENDA_KINDS`/`AGENDA_ICONS` (I2).
- `agenda/providers/tasks.ts`: junta o projeto para paleta e `meta.projectName` (I2).
- `reminder-horizon.ts`: itens `project` (prazo) e `project_milestone` (marco), 09:00 locais um dia antes; editar prazo/marco, desligar `remind_enabled`, mudar para concluído/cancelado ou apagar limpa os pendentes do item, e o horizonte recria o que ainda vale; concluído/cancelado não gera (I5).
- `goals/sources.ts`: registra `project` e `readMany` (I4); `goal-source.ts` novo.
- `search.ts`: projeto pesquisável; destino da paleta (I8). O registro e o documento de busca ficam em `entities.ts`, na pista A3.
- `life-areas.ts`: apagar área apaga as linhas de `project_member_areas` **daquele usuário** em todos os projetos; a área dos outros membros não muda e a Roda continua individual (I7). O retrato de `life_area_delete` leva os pares projeto/área do usuário para o desfazer religar as associações, como já leva `habitIds` e `goalIds`.
- `pages.ts`: `resolvePageAccess` (4.5) em cada método; listas filtram `cupola_id is null`; o painel de itens ligados lista o projeto por `page_id` e a nota na lixeira aparece como aviso.
- `pages-content.ts`, `page-versions.ts` e `page-links.ts`: `dataOwnerId` nas linhas filhas, escrita pelo papel da cúpula e vínculos dentro da mesma classe.
- `tags.ts`/rotas genéricas de tag: quando a entidade é página de cúpula, resolvem `resolvePageAccess` e gravam `taggings` com `dataOwnerId`; `viewer` recebe 403.
- `files.ts`: upload com `pageId` de nota de cúpula usa o `dataOwnerId` para `files`/`attachments`; leitura e exclusão resolvem a página (4.5).
- `exporter.ts` e importação: tabelas novas e os filhos da página, sem tabela operacional nova (I10).
- `scheduler`/prune: preserva conclusões de projetos com meta viva (2.8).

### 4.8 Jobs

Nenhum job novo. O horizonte de lembretes passa a varrer projetos e marcos; o job de poda ganha a exceção da meta de projeto. Rodam na cadência atual.

## 5. API (`/api/v1`, mesmas regras de sessão, CSRF, `Origin` e cota)

### 5.1 Cúpulas

| Método e caminho                      | Uso                                                      |
| ------------------------------------- | -------------------------------------------------------- |
| `GET /cupolas`                        | lista com papel, `isPersonal`, nº de membros e projetos  |
| `POST /cupolas`                       | cria `{ name }`                                          |
| `GET /cupolas/:id`                    | detalhe                                                  |
| `PATCH /cupolas/:id`                  | renomeia (`baseRevision`, `owner`)                       |
| `DELETE /cupolas/:id`                 | exclusão lógica (`owner`; sem projeto vivo; não pessoal) |
| `GET /cupolas/:id/members`            | membros com papel                                        |
| `PATCH /cupolas/:id/members/:userId`  | muda papel (`owner`; `baseRevision`)                     |
| `DELETE /cupolas/:id/members/:userId` | remove membro (`owner`; nunca o dono)                    |

Sem `POST /cupolas/:id/members`: convite real não entra nesta fase. As rotas de papel existem para o dia em que houver membro (importação/teste) e para a fase de multiusuário.

### 5.2 Status

| Método e caminho                        | Uso                                |
| --------------------------------------- | ---------------------------------- |
| `GET /projects/statuses?cupolaId=`      | lista na ordem                     |
| `POST /projects/statuses`               | cria (nome, tipo, paleta)          |
| `PATCH /projects/statuses/:id`          | nome/paleta (`baseRevision`)       |
| `DELETE /projects/statuses/:id?moveTo=` | apaga, movendo projetos            |
| `PUT /projects/statuses/order`          | `{ cupolaId, ids }`, uma transação |

### 5.3 Projetos e marcos

| Método e caminho                                                                   | Uso                                                               |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `GET /projects?cupolaId=&view=board\|list\|archive&statusKind=&areaId=&due=&q=`    | quadro/lista/arquivo com cards e contadores                       |
| `POST /projects`                                                                   | cria; `pageId` liga a nota e `lifeAreaId` cria a área do criador  |
| `GET /projects/:id`                                                                | detalhe com progresso, contadores, marcos, nota e área de quem vê |
| `PATCH /projects/:id`                                                              | edita (`baseRevision`); status e `pageId` mudam aqui              |
| `PUT /projects/:id/area`                                                           | `{ lifeAreaId }` do **próprio** membro (qualquer papel)           |
| `DELETE /projects/:id`                                                             | apaga (`owner`), tarefas para Avulsas e nota volta a pessoal      |
| `GET /projects/:id/tasks`                                                          | tarefas agrupadas por marco + "Sem marco"                         |
| `GET /projects/:id/agenda?from=&to=`                                               | marcadores + tarefas + blocos (janela ≤ 62 dias)                  |
| `POST /projects/:id/milestones`                                                    | cria marco                                                        |
| `PATCH /projects/:id/milestones/:milestoneId`                                      | edita marco (`baseRevision`)                                      |
| `DELETE /projects/:id/milestones/:milestoneId`                                     | apaga marco; tarefas para "Sem marco"                             |
| `GET /projects/overview`                                                           | cartão da Início                                                  |
| `GET /projects/tasks?cupolaId=&projectId=&statusKind=&areaId=&due=&cursor=&limit=` | visão "Tarefas", paginada por cursor                              |

As rotas estáticas (`/projects/statuses`, `/projects/overview`, `/projects/tasks`) entram antes de `/projects/:id` no registro, como `/tasks/today` na fase 2.

`cupolaId` ausente vale a **cúpula pessoal** em `/projects` (quadro/lista/arquivo) e em `/projects/statuses`; em `/projects/tasks`, ausente vale **todas as cúpulas acessíveis** (é o workspace, e "Avulsas" não tem cúpula). `/projects/overview` sempre varre todas as cúpulas acessíveis, porque alimenta a Início.

Formas de saída (contratos em `packages/contracts/src/projects.ts` e `cupolas.ts`):

- `CupolaSummary`: `id`, `name`, `isPersonal`, `role`, `memberCount`, `projectCount`, `revision`.
- `CupolaMember`: `userId`, `displayName`, `role`, `revision`.
- `ProjectStatus`: `id`, `cupolaId`, `name`, `kind`, `palette`, `position`, `revision`.
- `ProjectSummary`/`ProjectCard`: `id`, `cupolaId`, `name`, `description`, `icon`, `palette`, `priority`, `status` (o objeto acima), `startDay`, `dueDay`, `isOverdue`, `progress`, `tasksOpen`, `tasksDone`, `tasksCancelled`, `tasksRecurring`, `milestoneCount`, `lifeAreaId` (a área do **requester**, nula se ele não associou), `revision`; `pageId`, `note` e `remindEnabled` só no detalhe.
- `ProjectDetail`: o card + `milestones`, `manualProgress`, `closedAt`, `note` (`{ pageId, title, deletedAt, myRole }`, ou nulo) e a lista de contadores; a área vem da linha do requester.
- `GET /projects?view=board`: `{ cupola, statuses: [{ status, projects: ProjectCard[] }], archiveCount }`; a lista é a mesma informação achatada.
- `GET /projects/tasks`: página de `TaskSummary` + `projectName`/`projectPalette` (nulos em "Avulsas"), ordenada por projeto (Avulsas no fim) e, dentro do grupo, pela ordem da tarefa; o front agrupa os itens contíguos e continua o grupo na página seguinte.

### 5.4 Tarefas e blocos

| Método e caminho                   | Uso                                                                           |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| `POST /tasks` / `PATCH /tasks/:id` | ganham `projectId` e `milestoneId` (contrato e serviço)                       |
| `POST /tasks/:id/move`             | grupo `(parent, projeto, marco)`; `beforeId` e `milestoneId?` numa escrita só |
| `POST /tasks/:id/time-blocks`      | cria bloco local `{ startAt, endAt, calendarId? }`                            |

`GET /tasks` continua pessoal; a visão de Projetos usa `GET /projects/tasks`. O detalhe do evento (`GET /events/:id`) passa a trazer `taskId` e `taskOccurrenceAt`; `POST /events` e o `PATCH` genérico **não** aceitam `taskId` (só a rota de bloco cria o vínculo).

### 5.5 Páginas e arquivos

| Método e caminho                                                                           | Papel na nota de cúpula e uso                                                                                |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `GET /pages`, `/favorites`, `/recent`, `/inbox`, `/trash`, `/graph`; `DELETE /pages/trash` | só páginas pessoais (`cupola_id is null`)                                                                    |
| `GET /pages/:id`                                                                           | leitura; devolve `cupolaId` e `myRole`                                                                       |
| `POST /pages`                                                                              | cria página pessoal (a nota vira cúpula ao ligar no projeto)                                                 |
| `PATCH /pages/:id`                                                                         | título/ícone/capa: escrita; favorito/fixado/caixa: só pessoal                                                |
| `PUT /pages/:id/move`                                                                      | recusado em nota de cúpula (nota plana)                                                                      |
| `PATCH /pages/:id/content`                                                                 | escrita; `revision` compartilhada (409 entre editores)                                                       |
| `GET /pages/:id/versions`, `GET …/versions/:versionId`                                     | leitura                                                                                                      |
| `POST /pages/:id/versions`, `…/restore`, `…/session-end`                                   | escrita                                                                                                      |
| `GET /pages/:id/backlinks`, `GET /pages/link-targets?cupolaId=`                            | leitura; vínculos só dentro da mesma cúpula                                                                  |
| `GET /pages/:id/attached`                                                                  | leitura; itens do requester + o projeto ligado                                                               |
| `GET /pages/:id/export.md`                                                                 | leitura; conteúdo e anexos acessíveis                                                                        |
| `DELETE /pages/:id`, `POST /pages/:id/restore`, `DELETE /pages/:id/purge`                  | só `owner` da cúpula na nota de projeto                                                                      |
| `POST /files` (com `pageId`), `GET /files/:id`, `/meta`, `DELETE /files/:id`               | escrita para enviar/apagar, leitura para baixar; envio com `pageId` grava arquivo/anexo sob o dono dos dados |

Vincular/desvincular a nota é `PATCH /projects/:id { pageId }` (5.3). O `POST /pages` não aceita `cupolaId`: a página nasce pessoal e o vínculo a converte, para uma falha de vínculo não deixar nota de cúpula órfã. A capa, os anexos e as versões usam as rotas existentes, com o papel da página.

### 5.6 Metas, agenda, busca e Início

- `POST /goals`/`PATCH /goals/:id` aceitam `projectId`; a saída ganha `projectId`, `projectRemoved` e `projectCancelled` (padrão falso para resposta antiga).
- `GET /agenda` aceita a fonte `projects`; `hiddenSources` aceita `projects`.
- `GET /search` passa a devolver `project` (sem rota nova).
- `GET /projects/overview` alimenta o cartão da Início.

### 5.7 Contratos (`packages/contracts`)

Arquivos novos `projects.ts` e `cupolas.ts`, com `PROJECT_STATUS_KINDS`, `PROJECT_PRIORITIES`, `PROJECT_VIEWS`, `PROJECT_DUE_FILTERS`, `CUPOLA_ROLES`, `PROJECT_PALETTES` (reuso de `calendarPaletteSchema`), o esquema de `project_member_areas` e os de nota (`note: { pageId, title, deletedAt, myRole }`) e área (`{ lifeAreaId }`). Tetos em `LIMITS`:

- `cupolaName` 80, `projectName` 120, `projectDescription` 280, `projectStatusName` 40;
- `cupolas` 20 (incluindo a pessoal), `cupolaMembers` 20, `projectStatuses` 50, `projects` 200, `projectsPerCupola` 100, `projectMilestones` 50, `projectTasks` 1 000;
- `projectBlockMinutesMin` 5, `projectBlockMinutesMax` 480;
- `agendaSources` 7, `agendaIcons` 6.

Acréscimos em `tasks.ts` (`projectId`, `milestoneId`), `events.ts` (`taskId`/`taskOccurrenceAt` só na saída), `goals.ts` (`projectId`, flags), `agenda.ts` (fonte, kind, meta de projeto), `reminders.ts` (fonte `project`), `settings.ts` (fonte escondível), `notes.ts` (`cupolaId` e `myRole` na página; `notePrivate` sai) e `common.ts` (tetos). Nenhum campo calculado (progresso, contadores, `isOverdue`, `closed_at`, papel) é aceito na entrada.

### 5.8 Cliente do front

`apps/web/src/api/projects.ts` e `cupolas.ts` + hooks. Chaves: `['projects']`, `['projects', cupolaId, view, filtros]`, `['projects', id]`, `['projects', id, 'tasks']`, `['projects', id, 'agenda', from, to]`, `['projects', 'overview']`, `['project-statuses', cupolaId]`, `['cupolas']`, `['cupolas', id, 'members']`. Escrita de tarefa invalida `['projects']`, o detalhe, `['agenda']`, `['goals']` (fonte projeto) e `['search']`; escrita de status/projeto invalida quadro, lista, overview e busca; editar a nota invalida `['notes']`, `['projects', id]` e `['agenda']`; mudar a área invalida `['projects']` e `['life-areas']`.

## 6. Segurança

### 6.1 Entrada

Nome, descrição e título com tetos e sem caracteres de controle; ícone pela mesma regra do hábito (emoji ou nome curto, nunca URL); paleta e tipo em lista fechada; prioridade em lista fechada; `day`/`due_day` com regex estrita e validação de calendário (`2026-02-30` recusado); `manualProgress` inteiro 0–100; `role` em lista fechada; bloco com `startAt`/`endAt` inteiros, mesma data local e 5–480 min; `moveTo` id válido. Texto renderizado como texto, nomes em `<bdi>`, sem HTML.

### 6.2 Acesso e papéis

`roleOf(userId, cupolaId)` resolve o papel por `cupola_members` (a cúpula pessoal do dono é sempre `owner`). Não existe `scoped(userId)` suficiente para projeto: toda consulta de projeto/status/marco/tarefa de projeto passa por `resolveAccess`, que confere a **cúpula**, não só o dono da linha. Regra de resposta:

- id de cúpula/projeto de quem não é membro: **404**, nunca 403 (não confirma existência);
- membro com papel insuficiente para a escrita: **403** (ele já sabe que o projeto existe);
- página pessoal de outro usuário (`cupola_id` nulo): **404**; página de cúpula de quem não é membro: **404**; membro sem papel para escrever na página: **403**;
- `life_area_id` de outro usuário: **404**; cada membro só lê e grava a própria linha de área;
- id de status/marco de outra cúpula/projeto: **404**.

Tarefas avulsas continuam `scoped(user_id)`. Tarefas de projeto leem pela cúpula (`GET /projects/:id/tasks` e `/projects/tasks`), mas "Hoje" e o calendário continuam `scoped(user_id)` (2.4). `TasksService.get/update/complete/remove` confere: avulsa = dono; de projeto = `editor` para escrever e `viewer` para ler. Toda rota de página, versão, anexo, capa, link e exportação chama `resolvePageAccess` (4.5) antes de tocar em qualquer linha filha.

### 6.3 Nota, área e dados pessoais

A nota de projeto é **compartilhada com a cúpula**, não privada: todo membro que lê o projeto lê a página, versões, anexos, capa e exportação; `editor`/`owner` escrevem; `viewer` não (403). O criador da página não tem atalho: o papel na cúpula manda, e membro removido ou não-membro recebe 404 mesmo sendo `pages.user_id`. O **dono dos dados** (`pages.user_id`) continua sendo quem criou a página; as linhas filhas usam esse `user_id`, e arquivos enviados com `pageId` também (um arquivo pessoal reutilizado continua do editor, com acesso pela página). O ator da edição fica na atividade — é o que preserva o isolamento da fase 1 sem misturar os dados de dois usuários. O retrato de atividade de projeto não guarda o conteúdo da página.

Nada de vazamento entre classes: listas pessoais não mostram nota de cúpula; `[[ ]]` de nota pessoal não resolve nota de cúpula e vice-versa; `attached` de nota de cúpula não mostra tarefa pessoal de outro membro; o índice de busca da nota fica com o dono dos dados, e os demais a abrem pelo projeto (2.4). A **área da vida** é por membro em `project_member_areas`: ninguém lê a área do outro, e remover membro apaga só as linhas dele. Nenhum log leva nome de projeto, título de tarefa, título ou conteúdo de nota, nome de membro ou caminho de arquivo. A remoção de membro mantém a nota na cúpula e tira o acesso dele (2.4).

### 6.4 Google e blocos

Bloco de tarefa é **local por definição**: a rota só aceita calendário `origin = 'local'`, recusa `rrule`, dia inteiro e duração fora da faixa, e o motor de envio ignora `events.task_id`. Uma tarefa, um marco ou um projeto nunca entram na fila do Google. O teste de integração afirma zero requisição ao servidor falso do Google ao longo de uma jornada inteira de projeto, incluindo bloco.

### 6.5 Tetos e custo

20 cúpulas, 20 membros por cúpula, 50 status por cúpula, 200 projetos, 100 projetos por cúpula, 50 marcos por projeto, 1 000 tarefas de primeiro nível por projeto, uma área por membro/projeto, uma nota por projeto e um projeto por nota, agenda de projeto ≤ 62 dias, lista de tarefas por cursor (100 por página), quadro com 200 projetos. Estourar responde `409`, como as fases 4 e 5. O quadro agrega contadores e progresso com `GROUP BY` no índice de projeto, sem carregar tarefas em memória; `readMany` da meta resolve todas as metas de projeto com duas consultas. Medições em `docs/medicoes/fase-6.md`.

### 6.6 Front e CSP

Sem biblioteca nova, sem `innerHTML`, sem `<style>`; a CSP continua a da fase 3/5. O arrastar usa o `@fullcalendar/interaction` já instalado; o menu "Mover para…" é o caminho de teclado e de leitor de tela. Cor sempre acompanhada de texto/ícone; a paleta do projeto e a do status saem dos tokens `data-area`, nunca de hex livre.

### 6.7 Testes de segurança obrigatórios

Não-membro em cúpula/projeto/status/marco/tarefa/página responde 404 em toda rota com id; `viewer` escrevendo projeto, tarefa, marco, status ou bloco responde 403; `editor` apagando projeto/status ou mexendo em membros responde 403; `owner` não pode ser removido nem rebaixado; cúpula pessoal não aceita membro nem exclusão. Usuário sintético no mesmo banco prova a matriz inteira.

Na nota de projeto, `viewer` lê página, conteúdo, versões, backlinks, anexos, capa e `export.md`, mas recebe 403 em `PATCH` de metadados, `PATCH` de conteúdo, criação/restauração de versão, upload/exclusão de anexo ou capa; `move` de nota de cúpula é recusado para todos; `editor` faz o resto menos lixeira/restauração/purga, que são do `owner`. Membro removido e não-membro recebem 404 na página e em todas as rotas filhas; a página continua na cúpula para os demais. A página de outro usuário (pessoal) responde 404. Arquivo de nota de cúpula baixa para membro e não baixa para não-membro; `DELETE` de arquivo exige escrita. `pageId` de outra cúpula, página com subpáginas, página já ligada a outro projeto e página na lixeira são recusados no vínculo; `projects_page_uq` impede duas ligações. `trash`/`purge` de nota de cúpula não apaga o projeto: o projeto mostra a nota na lixeira, e `purge` desliga `page_id` na mesma transação; esvaziar a lixeira pessoal não toca em nota de cúpula. `GET /pages`, favoritos, recentes, caixa, lixeira e grafo não listam nota de cúpula; `link-targets` sem `cupolaId` não devolve nota de cúpula, e `[[ ]]` não atravessa a fronteira pessoal/cúpula; criar ou mover filha sob nota de cúpula é recusado; `attached` não mostra item pessoal de outro membro.

A área é por membro: `PUT /projects/:id/area` de um membro não muda a área nem o filtro de outro; apagar a área limpa só as linhas do dono dela; remover membro apaga as linhas dele. Nenhum desses caminhos responde 403 para `viewer` (é organização pessoal) nem deixa ler a área alheia. `projectId`/`milestoneId` de outra cúpula responde 404; tarefa de projeto com `viewer` não conclui; bloco em calendário Google, com `rrule`, dia inteiro ou 600 min é recusado; apagar tarefa apaga blocos e o desfazer devolve os dois; apagar status sem `moveTo` com projetos é recusado; `moveTo` de outra cúpula é 404; último status é recusado; apagar projeto desliga tarefas para Avulsas, devolve a nota a pessoal (e o desfazer religa); tetos respondem 409; nenhum texto de projeto/tarefa/nota, nome de membro ou caminho de arquivo em log.

## 7. Front

### 7.1 Rotas (substituem o `AreaPlaceholderPage` de `/projetos`)

| Rota                                                      | Tela                                                                                 |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `/projetos?cupula=&vista=quadro\|lista\|tarefas\|arquivo` | quadro (padrão), lista, visão Tarefas ou arquivo                                     |
| `/projetos/:projectId`                                    | detalhe com cabeçalho, tarefas, marcos, nota e aba Agenda                            |
| `/projetos/cupulas`                                       | cúpulas: criar, renomear, apagar, membros em leitura                                 |
| `/calendario/tarefas`                                     | redireciona no cliente (`replace`) para `/projetos?vista=tarefas`, preservando query |

Bloco lazy próprio, `data-area="projects"`. A barra lateral já tem Projetos (`FolderKanban`); o rótulo da área não muda. A rota antiga de tarefas deixa de existir como tela; o redirecionamento é uma rota de router, testada.

### 7.2 Quadro

Colunas por status na ordem, sem os de tipo `cancelled`; cards com ícone/emoji e cor, nome, prioridade, barra de progresso, prazo (vermelho + ícone/texto se `isOverdue`), **área de quem vê** (a associação própria do membro, se houver), número de tarefas abertas e selo de recorrentes. Arrastar card muda o status com atualização otimista e toast "Desfazer" de 5 s; o desfazer chama a atividade. O menu do card tem **"Mover para…"** com os status permitidos, foco preso, `aria-live` ("Projeto movido para Pausado") e funciona sem ponteiro fino. Em 360 px o quadro rola na horizontal; a lista é o modo recomendado e o padrão em telas estreitas. Vazio, carregando e erro com "tentar de novo" em toda tela.

### 7.3 Lista e arquivo

Lista agrupada por tipo (`not_started`, `active`, `paused`, `done`) com filtros de tipo de status, **área de quem vê**, prazo (atrasado, 7 dias, 30 dias, sem prazo) e busca. Cada linha vira cartão em 360 px. O arquivo lista cancelados com o motivo/data e a ação "Reabrir" (mover para um status não cancelado). A visão escolhida fica na URL e é lembrada por pessoa.

### 7.4 Detalhe

Cabeçalho com ícone/cor, nome, cúpula, status (menu "Mover para…"), prioridade, datas, **área de quem vê** (com "trocar a minha área"; cada membro muda só a sua), progresso (barra/anel) e controle manual só quando `mode = 'manual'`/`'empty'`. Abas: **Tarefas** (grupos por marco + "Sem marco"; checkbox, prazo, prioridade, subtarefas, menu "Agendar bloco…", arrastar para reordenar e entre marcos), **Marcos** (lista por data, criar/editar/apagar com confirmação de quantas tarefas ficam sem marco), **Agenda** (feed do projeto com marcadores, tarefas e blocos; próximos prazos) e **Nota** (abrir no editor; trocar/desligar para `editor`; "nota na lixeira" e restaurar/apagar para `owner`; `viewer` só abre). O botão "Nova tarefa" cria já com o projeto (e marco, se a seção estiver aberta).

### 7.5 Editor da nota de projeto

A nota de cúpula abre em `/anotacoes/:id` com o selo "Nota do projeto · <nome>" e o papel de quem está vendo. `viewer` vê conteúdo, histórico, anexos e exportação em modo leitura, sem botões de salvar, versão, anexo, capa, mover ou apagar. `editor`/`owner` editam título, ícone, capa, conteúdo, versões e anexos com a revisão otimista de sempre. A árvore pessoal, favoritos, fixados, caixa de entrada e favoritar ficam fora da nota de cúpula; `[[ ]]` sugere só outras notas da mesma cúpula; mover é desabilitado com explicação; lixeira/restauração/purga só aparecem para o `owner`. A prévia do projeto e o link direto usam o mesmo editor, e a página mostra o aviso "esta nota acompanha o projeto; sair do projeto devolve a nota ao dono dos dados".

### 7.6 Tarefas e redirecionamento

`/projetos?vista=tarefas` lista todas as tarefas visíveis, agrupadas por projeto e "Avulsas", com filtros e criação inline; tarefa de projeto aberta leva ao detalhe do projeto com a tarefa em foco. `/calendario/tarefas` redireciona preservando `tarefa` e `dia`; a paleta de comandos usa a rota nova. A Início e o calendário não mudam de comportamento.

### 7.7 Calendário

A barra lateral ganha a fonte **"Projetos"** (ligada por padrão, em `hiddenSources`). Marcadores de prazo/marco são itens de dia inteiro na paleta do projeto, com nome e ícone; clicar abre o projeto (marco rola até ele). Tarefas de projeto aparecem na cor do projeto e com o nome no chip/na Agenda. Um painel "Tarefas para agendar" na barra lateral lista as tarefas abertas e usa o `Draggable` do FullCalendar: arrastar para a semana/dia cria o bloco no horário; no mês, cai às 09:00 com a duração padrão. O menu "Agendar bloco…" abre diálogo com dia, hora e duração (5–480 min) para teclado e celular. O bloco é editável como evento, mas o seletor de calendário só mostra locais; a marca de concluído aparece quando a tarefa está concluída.

### 7.8 Cúpulas e status

`/projetos/cupulas` lista as cúpulas com papel, nº de membros e projetos; qualquer pessoa cria uma cúpula, mas renomear e apagar são do dono; a pessoal não se apaga e uma cúpula só se apaga sem projeto vivo; membros em leitura com o aviso "o compartilhamento real chega na fase de multiusuário". O seletor de cúpula fica no cabeçalho de `/projetos` e persiste na URL. O editor de status (diálogo do quadro) permite criar, renomear, recolorir, reordenar e apagar com `moveTo`; o tipo é mostrado como rótulo fixo ("Em andamento — ativo") e não é editável.

### 7.9 Início e busca

Cartão **"Projetos"** na Início com até 3 projetos ativos (nome, cor, próximo prazo) e os próximos prazos/marcos de 30 dias; escondido quando não há nada. Cada item leva ao projeto. A busca Ctrl+K acha projeto por nome/descrição e abre o detalhe; tarefa abre a visão Tarefas. A paleta ganha o ícone da área e o tipo "projeto".

### 7.10 Estados, teclado e celular

Vazio, carregando e erro em toda tela; foco visível; menu acessível em todo card e tarefa; `aria-live` para mover status, reordenar e criar bloco; nenhuma informação só por cor. 360 px: quadro com rolagem própria ou lista, detalhe em coluna, agenda com rolagem; 1280 px: quadro completo e detalhe em duas colunas quando couber. Claro/escuro pelos tokens da área. O leitor de tela real continua não medido (limitação das fases anteriores), mas papéis, nomes, ordem de foco e anúncios entram no QA.

## 8. Dependências novas

Nenhuma. O arrastar usa `@fullcalendar/interaction` 6.1.22, já instalado desde a fase 2 (`Draggable`), os gráficos/indicadores são os componentes da fase 4, e o resto é React e CSS existentes. `package.json` e `package-lock.json` não mudam.

## 9. Plano de implementação

Construção em TDD: vermelho → verde → refatorar, um comportamento por vez, pela interface pública. A fronteira principal é a **rota HTTP** com Hono + domínio + banco temporário real, no molde de `finance.test.ts` e `goals.test.ts`; a secundária é o **e2e Playwright** das jornadas; os testes de tela com `fake-api` ficam só onde a regra é visual (estado do card, "Mover para…", arrastar). Não há fronteira nova: o harness, o fake-api e o adaptador do FullCalendar são os das fases 2–5.

### 9.1 Pista A — contratos, banco e registro (bloqueia o resto)

1. **A1 contratos** (`packages/contracts`): `projects.ts`, `cupolas.ts`, testes; acréscimos em `notes.ts` (`cupolaId`, `myRole`; `notePrivate` sai), `tasks.ts`, `events.ts`, `goals.ts`, `agenda.ts`, `reminders.ts`, `settings.ts`, `common.ts`, `index.ts`.
   Testes primeiro, nesta ordem: projeto recusa nome vazio, ícone inválido, paleta fora da lista, `due_day` antes de `start_day` e manual >100; status recusa tipo fora da lista e nome repetido; `viewer`/`owner`/`editor` são a lista fechada; tarefa aceita `projectId`/`milestoneId` e subtarefa com projeto é recusada no contrato; meta de projeto exige `projectId`, só numérica e unidade "tarefas"; agenda aceita `projects`, `AGENDA_KINDS`/`AGENDA_ICONS`/`REMINDER_SOURCES`/`GOAL_SOURCES` ganham os valores; `LIMITS` sobe; bloco recusa duração fora de 5–480 e `endAt` antes de `startAt`; evento de saída tem `taskId` e a entrada genérica não tem; a página devolve `cupolaId`/`myRole`, a nota do projeto é `{ pageId, title, deletedAt, myRole }`, a área é `{ lifeAreaId }` e não existe `notePrivate`.
2. **A2 banco** (`packages/db`): `schema/projects.ts`, `schema/cupolas.ts`, acréscimos em `schema/notes.ts`, `schema/agenda.ts`, `schema/goals.ts`, `schema/index.ts`; `0013_projects.sql` + snapshot/journal; `migrate.test.ts`, `export.test.ts`.
   Testes primeiro: migração 0012→0013 preserva tarefa com subtarefa e conclusão, evento, página com conteúdo/versão/anexo/capa/tag/link, metas das três fontes e finanças; a cúpula pessoal nasce uma vez com seis status; `pages.cupola_id` fica nulo nas páginas antigas; os índices únicos (pessoal, dono, membro, projeto-por-nota) recusam duplicata; exportação/importação levam as tabelas e filhos da página; FK de `tasks.project_id`, `events.task_id`, `pages.cupola_id` e `project_member_areas` recusa id inexistente.
3. **A3 registro** (`packages/domain/src/entities.ts`; os tipos de atividade do contrato ficam em A1, `packages/contracts/src/activity.ts`): tipos, busca, rótulos e manipuladores de desfazer.
   Testes primeiro: projeto é pesquisável; tipos novos não podem repetir; `project_delete`, `project_note`, `project_area`, `project_status_delete`, `project_milestone_delete` e `cupola_delete` têm retrato e restauração; `project_member_area` é desfazível.

### 9.2 Pista B — domínio (depende de A)

1. **B1 puros** (`packages/domain/src/projects/{progress,roles,status,blocks,goal-source}.ts` + testes): progresso com cancelada/subtarefa/recorrente e manual; arredondamento 0/100; matriz de papéis; status padrão e `closed_at`; janela do bloco; série da meta.
2. **B2 cúpulas** (`services/cupolas.ts` + teste): `ensurePersonal` idempotente; criar/listar/renomear/apagar; membros e papéis; pessoal sem membro; cúpula com projeto não apaga; remoção de membro move tarefas, apaga as áreas dele, **mantém a nota na cúpula** e tira o acesso dele.
3. **B3 projetos, status e marcos** (`services/project-statuses.ts`, `services/projects.ts`, fiação em `services/index.ts` + testes): CRUD e filtros do quadro/lista/arquivo; status por tipo e ordem; apagar com `moveTo` e recalcular `closed_at`; projeto com status de outra cúpula 404; vincular/desvincular nota (converte e devolve a pessoal, sem filhos, um projeto por nota, mesma cúpula); `setArea` por membro e filtro/card pela área do requester; apagar projeto desliga tarefas, apaga marcos/áreas e devolve a nota; marco apagado devolve tarefas para "Sem marco"; overview.
4. **B4 páginas e arquivos** (`services/page-access.ts`, `services/{pages,pages-content,page-versions,page-links,files,tags}.ts` + testes): página pessoal continua igual; nota de cúpula `viewer` lê e `editor` escreve; não-membro/removido 404; `owner` na lixeira/restauração/purga; linhas filhas no dono dos dados e arquivo enviado com `pageId` também, ator na atividade; listas não mostram nota de cúpula; `move`/favorito recusados; `link-targets`/backlinks só na mesma cúpula; `attached` sem item alheio; upload/download/delete de anexo e capa; `export.md`; purga desliga `projects.page_id`; tag de página de cúpula pelo papel.
5. **B5 tarefas e blocos** (`services/tasks.ts`, `services/events.ts` + testes): atribuir projeto/marco; subtarefa recusada; grupo de posição e `move`; concluir/editar/apagar com papel; bloco local, duração, ocorrência; apagar tarefa apaga blocos; apagar bloco não mexe na tarefa; concluir mantém bloco; zero Google; agenda do projeto.
6. **B6 integrações** (`goals/sources.ts`, `goals` teste, `agenda/providers/{projects,tasks}.ts`, `reminder-horizon.ts`, `life-areas.ts`, `search.ts`, `exporter.ts` + testes): meta sobe/congela/avisa removido e `readMany`; provedor de projetos e meta de tarefa; sino do prazo/marco e desligar; área apagada por membro; busca e overview; poda preserva conclusões com meta viva; exportação; `pages.ts` fica em B4.

### 9.3 Pista C — servidor

`apps/server/src/routes/projects.ts`, `cupolas.ts`; acréscimos em `pages.ts`, `page-versions.ts`, `page-links.ts`, `page-export.ts`, `files.ts`, `tasks.ts`, `events.ts`, `agenda.ts`, `goals.ts`; `app.ts` e OpenAPI; testes `projects.test.ts`, `cupolas.test.ts`, `projects-pages.test.ts`, `projects-integration.test.ts`, `projects-security.test.ts`.

Testes primeiro, nesta ordem: criar cúpula e projeto e ler no quadro; status CRUD e apagar com `moveTo`; `PATCH` de status com `baseRevision` (409); tarefa com projeto/marco e progresso; vincular/desvincular nota e `PUT /projects/:id/area`; página de cúpula lida por membro e escrita por papel; versões, anexo, capa e `export.md`; apagar projeto desliga tarefas e devolve a nota; `GET /projects/tasks` paginado com "Avulsas"; agenda do projeto; bloco e zero Google; overview; meta de projeto via `/goals`; sino via horizonte; busca; 404/403 da matriz; tetos; validação de entrada. O papel do **usuário sintético no mesmo banco** é exercitado pelos serviços com o `ctx` dele (sem cookie), porque a sessão do cofre é de um usuário só; as rotas provam o caminho do dono e o 404 de id alheio.

### 9.4 Pista D — front (começa contra `fake-api`)

1. **D1 cliente** (`apps/web/src/api/projects.ts`, `cupolas.ts`, hooks e `fake-api` + testes): contratos de leitura/escrita, invalidação de `['projects']`, `['agenda']`, `['goals']`, `['notes']` e `['search']`.
2. **D2 quadro, lista, arquivo e cúpulas** (`apps/web/src/pages/projects/{board,list,archive,cupolas,status-dialog}.tsx` + testes): card com progresso/atraso/área de quem vê/abertas; colunas por tipo; arrastar + desfazer; "Mover para…" por teclado; filtros e 360; criar/renomear/apagar cúpula; editor de status; estados.
3. **D3 detalhe** (`apps/web/src/pages/projects/detail*.tsx` + testes): cabeçalho; tarefas por marco + "Sem marco"; criar/concluir/editar; arrastar e menu; marcos com confirmação; área "a minha"; nota compartilhada (viewer lê, editor edita, owner lixeira); Agenda; manual só sem tarefa contável.
4. **D4 tarefas e router** (`apps/web/src/pages/projects/tasks*.tsx`, `apps/web/src/router.tsx` + testes): grupos por projeto + Avulsas; filtros; redirecionamento de `/calendario/tarefas` preservando query; rota de detalhe; lazy.
5. **D5 calendário** (`apps/web/src/pages/calendar/*` + testes): fonte Projetos; marcadores; cor/nome da tarefa; painel de tarefas; `Draggable`; diálogo de bloco; restrição a calendário local; estado concluído.
6. **D6 Início e paleta** (`apps/web/src/pages/home/*`, `shell/command-menu.tsx` + testes): cartão; esconder quando vazio; projeto na busca; tarefa na rota nova.
7. **D7 editor de nota de projeto** (`apps/web/src/pages/notes/*`, `apps/web/src/api/notes*` + testes): selo da cúpula, leitura/escrita por papel, sem árvore/favorito/mover, `[[ ]]` só da cúpula, anexos/capa/versões/exportação, aviso de que a nota acompanha o projeto.

### 9.5 Pista E/F — fechamento

Segurança, revisão e QA no Chrome em paralelo; correções. **F2**: e2e `projetos.spec.ts` (critério de pronto: criar cúpula/projeto/status/marco; vincular e abrir a nota pelo projeto; arrastar card e desfazer; calendário com prazo/marco; arrastar tarefa e criar bloco; concluir/apagar; meta; sino semeado; cartão; busca; redirecionamento; 1280/360) e baselines `96-regressao-visual-projetos.spec.ts` (quadro claro/escuro, lista, detalhe com nota, editor de nota, arquivo, cúpulas; 1280/360). **F3**: medições em `docs/medicoes/fase-6.md` — quadro com 200 projetos e 50 000 tarefas p95 < 120 ms, detalhe com 1 000 tarefas p95 < 100 ms, agenda de 62 dias p95 < 80 ms, `readMany` de 50 metas p95 < 50 ms, criar bloco p95 < 50 ms. **E**: `docs/arquitetura.md`, ADR 0014, `SECURITY.md`, `PROGRESSO.md`.

### 9.6 Ordem, paralelismo e posse de arquivos

A1 → A2 → A3 → (B1 ∥ D1) → (B2 ∥ B3 ∥ B4 ∥ C1 esqueleto ∥ D2 esqueleto) → (B5 ∥ B6 ∥ D3 ∥ D4 ∥ D7) → (C1 ∥ D5 ∥ D6) → auditorias → correções → F2/F3 → E.

Cada pista possui seus arquivos e não edita os das outras: A1 só `packages/contracts`; A2 só `packages/db`; A3 `entities.ts`/rótulos; B1–B6 só `packages/domain` (B4 é o único que toca `pages*`/`files.ts`/`tags.ts`, B5 o único que toca `tasks.ts`/`events.ts`); C só `apps/server`; D1 `api/projects*`/`api/cupolas*`; D2/D3/D4 `pages/projects/*` e `router.tsx` (só D4); D5 `pages/calendar/*`; D6 `pages/home/*` e `shell/command-menu.tsx`; D7 `pages/notes/*` e `api/notes*`. `packages/i18n/src/locales/pt-BR.ts` é o único arquivo compartilhado: cada pista só acrescenta chaves em bloco próprio, sem reordenar nem reescrever as das outras. Nenhum par de pistas paralelas edita o mesmo arquivo.

## 10. Riscos

| Id  | Risco                                                                     | Mitigação                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Reconstruir `tasks` perder tarefa, subtarefa ou conclusão                 | tabela temporária + `defer_foreign_keys`, teste 0012→0013 com subtarefa/recorrente/conclusões, backup `pre_migration`                                                     |
| R2  | Reconstruir `goals` de novo perder meta, check-in, marco ou conta de meta | vaivém da 0011 **mais** `goal_finance_accounts`, teste com as três fontes e contagem antes/depois                                                                         |
| R3  | Vazamento entre cúpulas por uma consulta esquecida                        | `resolveAccess` único em todo método, matriz 404/403, usuário sintético no mesmo banco em todas as rotas                                                                  |
| R4  | "Hoje" e "Tarefas" divergirem e confundirem                               | regra escrita na 2.4, teste de rota dos dois lados e aviso na tela de que a agenda é pessoal                                                                              |
| R5  | Bloco de tarefa ir parar no Google                                        | calendário local obrigatório, `rrule`/dia inteiro recusados, motor ignora `task_id`, teste de zero requisição                                                             |
| R6  | Quadro/progresso lentos com 50 000 tarefas                                | contadores e progresso por `GROUP BY` no índice de projeto, teto de 1 000 tarefas por projeto, medição F3                                                                 |
| R7  | Status apagado quebrar quadro, calendário e metas                         | leitura sempre pelo tipo, `moveTo` transacional, `closed_at` recalculado, teste com projeto no status apagado                                                             |
| R8  | Nota compartilhada furar o isolamento por `user_id` da fase 1             | `resolvePageAccess` único em página, versão, anexo, capa, link, exportação e busca; linhas filhas no dono dos dados; testes com usuário sintético em todas as superfícies |
| R9  | Meta de projeto perder histórico pela poda de 2 anos                      | poda preserva conclusões de projeto com meta viva; teste de horizonte/poda e de meta longa                                                                                |
| R10 | Escopo crescer para "multiusuário de verdade"                             | convite/servidor/chave ficam fora; só o domínio de papéis entra, com a tela em leitura; pergunta 1 decide a fase                                                          |
| R11 | Nota de cúpula presa à árvore pessoal ou com subpáginas                   | só liga página sem filhos; `parent_id` nulo e listas pessoais filtram `cupola_id`; teste de árvore, filhos e undo                                                         |
| R12 | Desvincular/deletar projeto e o desfazer colidir com outra ligação        | um projeto por nota (`projects_page_uq`), vínculo em transação, desfazer responde 409 se a nota já foi religada                                                           |
| R13 | Área da vida de um membro vazar para outro                                | `project_member_areas` por `(projeto, membro)`, rota grava só a linha do requester, filtro/card pela área dele                                                            |

## 11. Perguntas para o dono do produto

1. **Onde entra a fase de multiusuário e cúpulas compartilhadas no roteiro?** **Decidido pelo dono (19/11/2026):** primeiro termina a estrutura do app; o compartilhamento entra depois, e toda fase até lá nasce preparada para ele (cúpula, papéis). Posição proposta: **entre a 13 (Módulos extras) e a 14 (Auditoria/Tauri)**, como uma fase 13.5. O app pessoal termina inteiro (Pessoas, Viagens, Sonhos, Início/busca/diário/revisão semanal, MCP/chat, Automações, extras) antes de abrir um servidor; e a 14 audita e empacota uma arquitetura só, já sabendo se o Tauri conversa com um backend. O conflito é real: compartilhar cúpula exige contas, chave por usuário, HTTPS, hospedagem, LGPD e sincronização — é outro produto, não uma tela. Fazer a 13.5 **antes** da 14 deixa o modelo de ameaça e o empacotamento do Tauri serem desenhados uma vez, com o servidor no horizonte; fazer **depois** da 14 obrigaria a reabrir os dois. Como o domínio já aplica papéis agora (decisão 5), o retrabalho fica restrito a autenticação, chave, armazenamento e transporte, não à regra de projeto.
2. **Projeto pode mudar de cúpula nesta fase?** **Decidido pelo dono (19/11/2026):** **não**. O status é da cúpula e mover exigiria remapear status por tipo; criar na cúpula certa desde o início evita um diálogo confuso. A mudança entra na fase de multiusuário, com o remapeamento explícito e desfazer.
3. **Recorrente no progresso do projeto.** **Decidido pelo dono (19/11/2026):** **fora do progresso automático** (nunca "termina" enquanto a regra rolar), contando só no histórico da meta de projeto. Se o projeto só tem recorrentes, o progresso manual fica disponível. Não se conta cada ocorrência como uma tarefa do projeto.
4. **Tarefas compartilhadas no "Hoje".** **Decidido pelo dono (19/11/2026):** **não** — "Hoje" e o calendário continuam pessoais (tarefas de quem as criou); o projeto e a visão "Tarefas" mostram tudo o que a cúpula pode ver. Quando houver pessoas de verdade, um filtro "cúpula" no Hoje resolve sem misturar agendas.
5. **Nota e área do projeto em cúpula compartilhada.** **Decidido pelo dono (19/11/2026):** a **nota acompanha o projeto**: todo membro que pode ver o projeto (`viewer` inclusive) lê a nota, e quem pode editar o projeto (`editor`/`owner`) edita a nota; membro removido e não-membro recebem 404. A **área da vida é de cada membro**: cada um associa o projeto à própria área, vê e filtra pela sua, e a Roda da Vida segue individual; apagar a área limpa só a associação daquela pessoa.
6. **Apagar projeto.** **Decidido pelo dono (19/11/2026):** **o dono apaga, as tarefas voltam para "Avulsas"** (nada se perde), os marcos somem e **a nota volta a ser pessoal do dono dos dados** (não é apagada); o desfazer religa tudo. As tarefas não são apagadas junto.
7. **"O projeto conta na área da vida".** **Decidido pelo dono (19/11/2026):** cada membro **associa** o projeto à sua própria área; o projeto aparece no filtro e no cartão com a área de quem está vendo, e apagar a área limpa só o vínculo daquela pessoa. A Roda da Vida continua manual, sem nota calculada por projeto. Um painel por área (quantos projetos, tarefas e prazos) é da fase 10, com a Início/revisão semanal.

## 12. Anexo — o que foi conferido no código

- `packages/db/src/schema/agenda.ts:204` já tem `projectId` (`project_id`, sem FK) e `:224-226` o índice `tasks_project_idx`; `:42` fixa `TASK_STATUSES = open|done|cancelled`; `:233-246` define `task_completions` com `occurrence_at`/`completed_at` e único `(user_id, task_id, occurrence_at)`.
- `packages/db/src/schema/users.ts:4-9`: `users` tem só `displayName`, `locale` e `timezone`; não há conta, e-mail nem chave por usuário.
- `packages/db/src/schema/notes.ts:32-69` mostra `pages` com `user_id` em todas as linhas; `:75-90` `page_contents`, `:93-118` `page_versions`, `:120-168` `note_db_fields`/`note_db_rows`; `packages/db/src/schema/relations.ts:86-101` `attachments`, `:7-34` `links`, `:50-67` `taggings`, `:70-84` `files`. As tabelas filhas guardam `user_id` e os índices existentes partem dele (por página, entidade ou dono): por isso a nota de cúpula mantém `pages.user_id` como dono dos dados e o acesso vem de fora, sem espalhar o membro pelas linhas filhas.
- `packages/domain/src/services/pages.ts` é o serviço da árvore e da página; `pages-content.ts:262` lê o conteúdo por `(user_id, page_id)`, `:305` valida cada `fileId`, `:329` reconcilia `attachments` e `:999` salva o documento; `page-versions.ts:95-107` acha página/conteúdo por `user_id` e `:587` grava a versão com `ctx.userId`; `page-links.ts:285-394` resolve e reconcilia `[[ ]]` por `ctx.userId`; `files.ts:151-171` confere o alvo do anexo por `scoped(userId)` e `:202-267` grava o arquivo com `ctx.userId`. São exatamente os pontos que passam a receber `dataOwnerId`/`resolvePageAccess` na 4.5.
- `apps/server/src/routes/pages.ts:44-188`, `page-versions.ts:30-86`, `page-links.ts:30-61`, `page-export.ts:24-27` e `files.ts:32-90` são as rotas que ganham o papel da cúpula; `packages/domain/src/services/exporter.ts:23` e `:30` já despejam todas as tabelas e excluem só as operacionais, então a página de cúpula e os filhos entram no backup sem lista extra.
- `packages/db/drizzle` termina em `0012_finance_transactions_indexes.sql`; a `0011_finance.sql:224-281` é o precedente de reconstrução de tabela com filhos em tabelas temporárias (usado de novo para `goals` e adaptado para `tasks`).
- `packages/db/src/schema/goals.ts:121-159`: `goals` com `source` `CHECK` (`manual`, `habit`, `finance`) e `project_id` ainda inexistente; `packages/db/src/schema/finance.ts:410-428` mostra o padrão de tabela de ligação de meta (`goal_finance_accounts`), que a fonte de projeto não precisa porque acompanha um projeto só.
- `packages/contracts/src/tasks.ts:86-87` expõe `projectId` reservado no resumo, mas `:125-144` e `:147-174` não aceitam `projectId`/`milestoneId` na entrada; `packages/domain/src/services/tasks.ts:162` já mapeia `projectId`, `:587-601` calcula a próxima posição e `:1147-1198` implementa `move` por irmãos de `parent_id`.
- `packages/domain/src/agenda/providers/tasks.ts:40-80` monta a ocorrência da tarefa com `meta` fixo e paleta `orange`; é o ponto que ganha o projeto (cor e nome).
- `packages/contracts/src/agenda.ts:25-48` lista as seis fontes, seis kinds e cinco ícones; `:111-154` é o `meta` fechado que ganha os campos de projeto; `packages/contracts/src/common.ts:73-75` tem os tetos `agendaSources: 6` e `agendaIcons: 5`, que sobem para 7 e 6.
- `packages/contracts/src/settings.ts:53-61` define `hiddenSources` a partir de `agendaSourceIdSchema` e recusa `habits` (REV-4-12); a fonte `projects` entra sem caso especial.
- `packages/domain/src/goals/sources.ts:82-90` é a interface `GoalSource` com `read`/`readMany`; `:918-923` registra `manual`, `habit` e `finance`, e o comentário de cabeçalho (`:26-34`) já prevê `project` na fase 6. O `readMany` existe em `:444` e `:891`.
- `docs/adr/0012-metas-e-habitos.md:37-41` fixa o registro aberto de fontes e `:72` diz que as fases 5 e 6 não reabrem a meta; `docs/contratos/fase-4.md:70` e `:367` confirmam que a meta por tarefas entra na fase 6; `docs/arquitetura.md:690` documenta o `readMany` e `:696` a fonte pendente.
- `docs/arquitetura.md:375` e `:697` fixam "só evento de calendário-espelho vai ao Google"; `packages/domain/src/services/index.ts:340-348` enfileira a escrita de calendário-espelho, ponto onde o bloco de tarefa é excluído.
- `docs/contratos/fase-2.md:68` diz que `task_completions` existe para a fase 6 ler o histórico; `:318` e `:321` fixam `project_id` e `tasks_project_idx`; `:808` põe Tarefas em `/calendario/tarefas` e `:813` já anuncia o redirecionamento na fase 6.
- `docs/revisao/fase-0.md:126-134` (REV-0-06) fixa o padrão de reordenação numa única escrita (`PUT .../order`), aplicado aos status; `packages/db/src/schema/agenda.ts:210` e `:216-220` mostram os índices de ordem das tarefas.
- `apps/web/src/router.tsx:180` ainda é `AreaPlaceholderPage area="projects"`; `packages/ui/src/components/page.tsx:5-15` já tem `projects` em `AREA_IDS`; `apps/web/src/areas.ts:31` já aponta a área para `/projetos` com `FolderKanban`.
- `apps/web/src/shell/command-menu.tsx:77` manda tarefa para `/calendario/tarefas?tarefa=`, destino que muda na 2.10; `apps/web/src/pages/calendar/use-calendar-drag.ts:227-229` só move `kind === 'event'` (tarefa é leitura na grade hoje), e `apps/web/src/pages/calendar/fullcalendar-adapter.tsx:578` liga `editable` a `eventDrop`/`eventResize` — o `Draggable` de `@fullcalendar/interaction` já instalado cobre o bloco de tempo.
- `apps/web/package.json:18-23` confirma `@fullcalendar/interaction` 6.1.22; `packages/domain/src/services/exporter.ts:23` e `:30` mostram que a exportação despeja todas as tabelas e a importação só exclui as operacionais, então as tabelas novas entram sem lista extra.
- `packages/domain/src/vault.ts:1270-1290` é o `setup` que cria o usuário e semeia áreas e categorias; é o ponto do seed da cúpula pessoal e dos seis status para usuário novo.
