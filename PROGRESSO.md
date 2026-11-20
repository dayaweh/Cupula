# Progresso da Cúpula

Atualizado em 19/11/2026. Este arquivo permite retomar o trabalho em qualquer sessão.

## Estado: fase 6 (Projetos) concluída; próxima é a fase 7 (Pessoas)

Contrato em `docs/contratos/fase-6.md` (decisão 17). A fase 7 ainda não tem contrato: o primeiro passo é escrever `docs/contratos/fase-7.md`.

### Fase 0 (fundação): concluída

- Monorepo npm workspaces, TypeScript estrito, ESLint, Prettier, Vitest, Playwright, CI, varredura de segredos no pre-commit.
- Cofre cifrado (SQLCipher, Argon2id, AES-256-GCM), servidor Hono só em `127.0.0.1` com nome `cupula.localhost`, sessão, CSRF, CSP, arquivos, agendador, backup, exportação, restauração e importação.
- Design system Ateliê (`packages/ui`), i18n pt-BR, casca do app, Configurações, Atividades, notificações e lembretes.
- Auditoria, revisão e QA da fase 0 com correções (`docs/seguranca/fase-0.md`, `docs/revisao/fase-0.md`, `docs/qa/fase-0.md`).

### Fase 1 (Anotações): concluída

Contrato: `docs/contratos/fase-1.md`. Arquitetura: seção "Anotações" de `docs/arquitetura.md` e ADR 0008.

- Banco: migrações `0004_notes` (páginas, conteúdo, versões, modelos, banco do bloco, vínculos pendentes, lembrete de bloco) e `0005` (índice de recentes).
- Domínio e API: páginas em árvore, conteúdo com revisão otimista (`409`), versões (automática, manual, antes de restaurar, fim de sessão), lixeira com purga em 30 dias, vínculos `[[ ]]` com backlinks e grafo, modelos (7 embutidos + próprios), banco de dados do bloco (7 tipos de campo), anexos com `pageId` e prévia de PDF, exportação `.md`, `GET /pages/link-targets`.
- Editor (`packages/editor`, TipTap 3, `injectCSS: false`): vocabulário fechado, menu `/`, markdown ao digitar, colagem saneada, imagem, arquivo e PDF, callout, toggle, colunas, tabela (`role="grid"`), wikilink com sugestões, banco de dados com 4 visões, celular (toque longo, barra fixa, teclado virtual).
- Telas (`/anotacoes/*`, bloco lazy): casca com árvore (teclado, arrastar, "Mover para…"), captura rápida, início da área, nota aberta (autosave 800 ms com flush, barra de conflito, capa, ícone, tags, favorito, fixar, lembrete de bloco), versões, backlinks, grafo, lixeira, modelos (duplicar, editar, salvar nota como modelo), celular e acessibilidade.
- Desempenho (`docs/medicoes/fase-1.md`): p95 do salvamento de nota ~10 ms (meta 50 ms); grafo de 500 nós p95 12,5 ms.
- Auditoria de segurança (`docs/seguranca/fase-1.md`): 0 crítico/alto, 1 médio, 3 baixos, 9 informativos; todos corrigidos, menos o SEG-1-12, que era só documentação e foi resolvido no `SECURITY.md`.
- Revisão de código (`docs/revisao/fase-1.md`): 1 alta, 8 médias, 14 baixas; corrigidas (REV-1-14 mapeado, sem remoção).
- QA no Chrome (`docs/qa/fase-1.md`): 13 achados (1 bloqueante de perda de dado no toggle) corrigidos e retestados; achados do reteste (QA-1-14 a 17) corrigidos no commit `890bd72`.
- Testes no fechamento (15/11/2026): Vitest 95 arquivos / 1 497 testes verdes; e2e (Playwright) 95 passaram, 0 falharam, 19 pulados, em duas rodadas seguidas; 9 fluxos de Anotações e 28 baselines visuais (claro/escuro, 1280 e 360 px).
- A verificação no navegador foi feita pelo QA (Chrome real, 1280 e 360 px, reteste de todos os achados) e pelo e2e; o orquestrador revisou as capturas, mas não fez uma passada manual própria antes de encerrar, a pedido do dono.

### Fase 2 (calendário local, tarefas e rotinas): concluída

Contrato: `docs/contratos/fase-2.md`. Arquitetura: seção "Calendário, tarefas e rotinas (fase 2)" de `docs/arquitetura.md` (inclui divergências contrato × código e limitações), ADRs 0009 e 0010.

- Banco: migrações `0006_agenda` (calendários, eventos, exceções, tarefas, rotinas, `reminders.occurrence_at`), `0007` (`tasks.reminder_offset_minutes`) e `0008` (`due_key`, `priority_rank`).
- Domínio e API: série + exceções expandidas na leitura (gramática RRULE fechada em `packages/contracts/src/rrule.ts`); feed único de agenda com provedores (eventos, tarefas, rotinas, lembretes), janela de 62 dias, cursor e `truncated`; revisão otimista (`409`); escopos `this|following|all`; desfazer (inclusive de ocorrência arrastada); lembretes por ocorrência com horizonte de 30 dias e jobs `agenda.reminder_horizon` e `agenda.prune` (2 anos); vínculo nota ↔ item por `page_id`; calendário "Pessoal" criado ao abrir o cofre.
- Telas: `/calendario` com mês, semana, dia e agenda (FullCalendar 6.1.22, MIT), abas de tarefas e rotinas, diálogos de evento, escopo, recorrência, fuso e conflito; arrastar e redimensionar com desfazer; Agenda de hoje e Tarefas do dia na Início; painel de itens ligados na nota e checklist → tarefa; paleta de comandos abre o dia certo; configurações do calendário.
- Integrações I1–I11 (seção 2.16 do contrato), com testes de integração e e2e.
- CSP: a da fase 1 mais só o hash da string vazia em `style-src` (o FullCalendar injeta um `<style>` vazio e usa CSSOM); `@font-face` de ícones removido no adaptador. `unsafe-inline` em `style-src` não voltou.
- Desempenho (`docs/medicoes/fase-2.md`): feed de mês cheio (767 ocorrências) p95 45 ms (meta 80 ms); concluir tarefa p95 7 ms; bloco `/calendario/*` 396 kB.
- Segurança (`docs/seguranca/fase-2.md`): 0 crítico/alto, 2 médios; todos corrigidos (o resto do SEG-2-01, orçamento agregado de iterações, foi fechado no início da fase 3).
- Revisão (`docs/revisao/fase-2.md`): 20 achados corrigidos; REV-2-07 (setas dentro da grade) aceito.
- QA no Chrome (`docs/qa/fase-2.md`): 18 achados no total (13 + 5 do reteste), todos corrigidos (último lote no commit `80c21da`).
- Testes no fechamento (16/11/2026): Vitest 154 arquivos / 2 193 testes verdes; e2e 152 passaram, 0 falharam, 76 pulados, em duas rodadas seguidas; 3 specs novos (13 fluxos de calendário, 12 de integração, 32 baselines visuais).

### Fase 3 (Google Calendar): concluída

Contrato: `docs/contratos/fase-3.md`. Arquitetura: seção "Integração com o Google Calendar (fase 3)" de `docs/arquitetura.md` (divergências contrato × código e limitações), ADR 0011. Passo a passo do Google Cloud: `README.md`, "Google Calendar (opcional)".

- Antes de construir: fechado o resto do SEG-2-01 (orçamento agregado de iterações do feed e do horizonte de lembretes).
- Banco: migração `0009_google_calendar` (6 tabelas: contas, calendários escolhidos, `state` do OAuth, fila de envio, conflitos, séries espelhadas; 5 colunas novas, sem rebuild). Subchave `cupula/tokens/v1`: só o refresh token vai ao disco, cifrado; o access token vive na memória e é zerado no bloqueio e no fechamento.
- OAuth de app de computador com PKCE S256 e redirect de loopback; callback com exceção estreita em `security.ts` (só GET, caminho exato, Host `127.0.0.1:<porta>`). Escopos: `calendar.events.owned` + `calendar.calendarlist.readonly`, em `packages/domain/src/google/scopes.ts` (fora do bundle do front, S28).
- Cliente HTTP sem dependência nova (fetch nativo, hosts fixos, sem redirect, timeout de 8 s, teto de resposta, `fields`). Motor: reconciliar → enviar (fila com hash e coalescência, `iCalUID`/`409`, `If-Match`/`412`) → puxar (`syncToken`, `410` → completa, páginas retomáveis) → espelho por instância (7 dias atrás a 120 à frente) para regra fora da gramática. Conflito: vence o mais recente, com registro. Jobs com trava por conta, orçamento e aviso no sino. Desconectar mantém os eventos por padrão.
- Telas: Configurações › Integrações (conectar, escolher calendários, status, sincronizar agora, desconectar), calendário padrão, campo "Calendário" no diálogo de evento, marca de nuvem nos eventos do Google, linha de status com conflitos resolvidos nas últimas 24 h, sincronização ao voltar o foco (mínimo de 30 s).
- Testes nunca falam com a rede: guarda global de rede nos dois projetos do Vitest e servidor falso do Google (`test-support/google-fake-server.ts`), também usado no e2e.
- CSP inalterada desde a fase 2.
- Desempenho (`docs/medicoes/fase-3.md`): feed com 50 séries importadas p95 20 ms (meta 80 ms); rodada incremental com 1.000 eventos p95 307 ms; "sincronizar agora" sem mudança 9,6 ms e 0 escrita; primeira completa com 5.000 itens 18,2 s.
- Segurança (`docs/seguranca/fase-3.md`): 0 crítico/alto, 1 médio, 4 baixos, 3 informativos; corrigidos (ou aceitos com registro em `SECURITY.md`).
- Revisão (`docs/revisao/fase-3.md`): 22 achados (1 alta, 9 médias, 12 baixas); corrigidos, menos REV-3-18 (sem link para o README, decisão do dono) e a segunda metade do REV-3-06 (aceita).
- QA no Chrome (`docs/qa/fase-3.md`): 11 achados; corrigidos.
- e2e: o S28 achou `googleapis.com` no bundle do front (escopos no pacote de contratos); corrigido.
- Spike P0 na conta real (`docs/seguranca/fase-3-spike-p0.md`), só no calendário `Cupula teste`: id de instância, `EXDATE`, "este e os próximos" e `If-Match`/`412` passaram; `409 duplicate` só no servidor falso. Achou e corrigiu um bug: "só este" sem mudar horário mandava ao Google o início da primeira ocorrência.
- Testes no fechamento (16/11/2026): Vitest 186 arquivos / 2 753 testes verdes; e2e 172 passaram, 0 falharam, 84 pulados, em duas rodadas seguidas; specs novos `google.spec.ts` (critério de pronto contra o servidor falso + varredura S28 do `dist`) e 12 baselines de Integrações.

### Fase 4 (Metas e Hábitos): concluída

Contrato: `docs/contratos/fase-4.md` (commit `815538a`, decisão 14). Arquitetura: seção "Metas e Hábitos (fase 4)" de `docs/arquitetura.md` (divergências contrato × código e limitações), ADR 0012, seção da fase 4 em `SECURITY.md`.

- Banco: migração `0010_goals_habits` (6 tabelas, só `CREATE`). Hábito é modelo próprio: uma linha por hábito por dia local (`habit_logs`), valor 0 apaga a linha, incremento atômico por upsert. Piso de início `MIN_START_DAY = 2000-01-01`.
- Cálculo na leitura, em módulos puros (`packages/domain/src/habits/{schedule,stats}.ts`, `goals/{progress,sources}.ts`), com fuso, `today` e `weekStartsOn` como parâmetro; sem valor denormalizado. `GET /habits/:id/stats` devolve calor, sequência, série, comparação e as taxas de semana/mês/ano prontas (a tela não recalcula).
- Metas: numérica, por marcos e por check-in; fontes `manual` e `habit` num registro extensível (fases 5 e 6), percentual, ritmo, projeção e status; hábito removido mantém a meta e permite converter para manual.
- Roda da Vida: áreas da vida do usuário, uma avaliação por mês (editável no mês atual e nos passados), histórico de área apagada, limpar mês com desfazer.
- Integração: hábitos na visão Agenda e na Agenda de hoje, fora da grade por padrão (`calendar.habitsInGrid`, fonte "Hábitos" na barra lateral); lembretes de hábito com horizonte de 7 dias; busca e paleta; painel da nota; áreas da vida; exportação/importação com conferência de dono e limites; cartão "Hábitos de hoje" na Início.
- Gráficos em SVG próprio em `packages/ui` (calor, linha, barras, radar), cada um com tabela equivalente; sem dependência nova. CSP inalterada (guarda do `@font-face` do FullCalendar importada antes do `@fullcalendar/*`, QA-4-03).
- Desempenho (`docs/medicoes/fase-4.md`, depois das correções): stats de 3 anos em balde diário p95 13–14 ms (meta 50; eram 60–65); `GET /habits/today` com 100 hábitos p95 5,4–5,7 ms (meta 30); feed de um mês com 50 hábitos p95 ~5,8 ms (meta 80); `GET /goals` com 200 metas 6–7 consultas fixas (eram 701).
- Segurança (`docs/seguranca/fase-4.md`): 0 crítico/alto, 1 médio, 3 baixos, 4 informativos; corrigidos ou aceitos com registro.
- Revisão (`docs/revisao/fase-4.md`): 22 achados (2 altas); corrigidos, menos os aceitos listados nas limitações.
- QA no Chrome (`docs/qa/fase-4.md`): 6 achados (1 alta: marco e check-in davam erro na tela); corrigidos e cobertos por teste automatizado.
- e2e: `metas-habitos.spec.ts` (critério de pronto inteiro, celular e computador, console sem erro de CSP) e 16 baselines novas em `94-regressao-visual-metas`; 4 baselines da Início regravadas pelo cartão novo. Os servidores do e2e não leem mais as credenciais do Google do `.env` real (FIX-F) e o spec 08 espera o rótulo do sino com retry.
- Testes no fechamento (17/11/2026): Vitest 219 arquivos / 3 283 testes verdes; e2e 202 passaram, 0 falharam, 114 pulados, em duas rodadas seguidas sem variável especial.

### Fase 5 (Finanças): concluída

Contrato: `docs/contratos/fase-5.md` (decisão 15). Arquitetura: seção "Finanças (fase 5)" de `docs/arquitetura.md` (divergências contrato × código e limitações), ADR 0013, seção da fase 5 em `SECURITY.md`.

- Banco: migrações `0011_finance` (oito tabelas com os `CHECK` das listas fechadas e a reconstrução de `goals` para a fonte `finance`) e `0012_finance_transactions_indexes` (índice de cobertura da lista, sem tocar em tabela nem em dado), em `packages/db/drizzle/`; `migrate.test.ts` aplica as duas sobre um banco `0010` e confere contagens, ids, revisões e chaves estrangeiras.
- Dinheiro em centavos inteiros numa moeda só (BRL), com leitor único de reais (`parseBrl`) e teto de valor e de soma; o **mês da fatura** é calculado e gravado na escrita, a parcela conta no mês em que é cobrada e pagar a fatura é uma transferência com teto no que falta pagar.
- Recorrência materializada: a ocorrência é virtual até o dia, quando o job `finance.materialize` (agendador e abertura do cofre, lote de 500 candidatos com cursor) a transforma em lançamento previsto; pausa vira exceção, pular é idempotente e a assinatura calcula o custo mensal e anual.
- Orçamento com padrão **versionado** (linha viva e linhas com `deleted_at`, então os meses anteriores mantêm o orçado que tinham), ajuste por mês e alertas de 80 % e 100 % no sino, avaliados na escrita pelos três caminhos que criam despesa (rota, recorrência e importação).
- Meta financeira pela fonte `finance` do registro da fase 4 (ADR 0012), métricas `balance` e `saved`, contas escolhidas e leitura em lote, com aviso de conta arquivada ou apagada; a tela de meta ganhou a fonte, a métrica e o seletor de contas.
- Importação CSV/OFX com leitor próprio (sem dependência nova), prévia em memória presa à sessão por 15 minutos, duplicado certo e provável, categoria sugerida e desfazer do lote; exportação com BOM, `;`, decimal vírgula e célula de texto neutralizada.
- Seis painéis em `finance/reports.ts` (puros): gastos por categoria, receita × despesa, patrimônio, projeção do mês, maiores gastos e fluxo de caixa, cada um com tabela equivalente; a visão geral compõe tudo numa chamada.
- Integração: vencimentos na agenda e na Agenda de hoje com a fonte "Finanças" ligada por padrão, aviso no sino, meta financeira, painel da nota, busca e paleta, atividade com desfazer e backup/exportação/importação das oito tabelas.
- Desempenho (`docs/medicoes/fase-5.md`, seção 7, depois das correções): lista de 5 anos p95 18–26 ms (era 58–118; meta 50), visão geral 63–87 ms (era 608–699; meta 150), pior painel 111–138 ms (`top-expenses`, sem folga), saldo da conta 13–15 ms, prévia de 10 000 linhas até 141 ms (meta 2 s) e `materializeDue` de 84–95 s para ~3 s.
- Segurança (`docs/seguranca/fase-5.md`): 1 alta (importação não ligada ao app), 1 média, 4 baixas, 3 informativos; todos corrigidos, nenhum aceito como risco.
- Revisão (`docs/revisao/fase-5.md`): 26 achados (2 altas, 12 médias, 12 baixas); 25 corrigidos e REV-5-19 aceito (semeadura preguiçosa das categorias padrão).
- QA no Chrome (`docs/qa/fase-5.md`): 9 achados (1 alta, 4 médias, 4 baixas), todos corrigidos nos commits `7ce0997` e `444b3f3` e cobertos por teste de tela ou rota; a rodada de QA não foi refeita depois das correções.
- Bug de fuso achado pelo CI em UTC: a grade do calendário posicionava o evento pelo fuso do processo; corrigido em `eb0dd0a` (plugin de fuso nomeado no FullCalendar e dia da célula pela própria biblioteca) e registrado como QA-2-09 resolvido.
- e2e: `financas.spec.ts` (critério de pronto inteiro, com anexo, parcelas e fatura, recorrência e sino, orçamento, assinatura, meta, importação e exportação, os seis painéis e console sem erro de CSP) e 24 baselines novas em `95-regressao-visual-financas` (visão geral, lançamentos, fatura, orçamento e relatórios; claro/escuro; 1280 e 360 px).
- Revisão de código do repositório inteiro (18/11/2026): 7 defeitos de domínio (importação: zero no par débito/crédito, vírgula no modo ponto, transferência recebida no duplicado, duplicados por contagem; orçamento sem soma dupla mãe/filha; recorrência nos dias 29/30 e 29/02 no último dia do mês; fusos IANA válidos aceitos pelo Intl) e 10 dos e2e de Finanças, corrigidos nos commits `9282fb7`, `1b06bc1`, `efe8002` e no seguinte.
- Testes no fechamento (18/11/2026): `npm run typecheck` limpo nos três projetos; `npm run lint` limpo (ESLint e Prettier); Vitest 268 arquivos / 4 327 testes verdes; e2e 246 passaram, 0 falharam, 158 pulados, em duas rodadas seguidas (17,0 min e 17,1 min), sem baseline regravada.

### Fase 6 (Projetos): concluída

Contrato: `docs/contratos/fase-6.md` (perguntas 1 a 7 decididas pelo dono em 19/11/2026, decisão 17). Arquitetura: seção "Projetos (fase 6)" de `docs/arquitetura.md` (divergências contrato × código e limitações), ADR 0014, seção da fase 6 em `SECURITY.md`.

- Banco: migração `0013_projects` com `cupolas`, `cupola_members`, `project_statuses`, `projects`, `project_milestones` e `project_member_areas`, o backfill da cúpula pessoal (seis status, ids gerados no SQL, `not exists`), a reconstrução de `tasks` (FK de `project_id`/`milestone_id`, `task_completions` preservadas com `defer_foreign_keys`), as colunas de `events.task_id`/`task_occurrence_at` e `pages.cupola_id`, e a reconstrução de `goals` para a fonte `project` levando `goal_checkins`, `goal_milestones` e `goal_finance_accounts`; `migrate.test.ts` aplica a 0013 sobre 0012 com dados de todas as áreas e confere contagens, ids, revisões e FKs.
- **Cúpula como espaço**, preparada para multiusuário mesmo com um usuário só: dono, membros e papéis `owner`/`editor`/`viewer` aplicados no domínio (`projects/roles.ts`, `resolveAccess`), cúpula pessoal privada e semeada de forma idempotente, um `owner` por cúpula e `owner` que não é removido nem rebaixado; `addMember`/`setRole`/`removeMember` testados com usuário sintético no mesmo banco, e a tela mostra os membros em leitura até a fase de multiusuário.
- **Status por tipo**: Ideia, Planejado, Em andamento, Pausado, Concluído e Cancelado, com tipo fixo (`not_started`, `active`, `paused`, `done`, `cancelled`); renomear/recolorir não muda o tipo, quadro/lista/Início/calendário/metas leem o tipo, cancelado sai do quadro para o arquivo, `closed_at` é derivado e apagar status com projeto exige `moveTo`.
- **Projetos** com nome, descrição, ícone/emoji, paleta, prioridade, status, início, prazo, marcos, nota ligada, área da vida do membro e aviso de prazo ligável; quadro com arrastar e desfazer, "Mover para…" por teclado, lista com filtros, arquivo com "Reabrir" e detalhe com abas Tarefas, Marcos, Agenda e Nota.
- **Progresso** por tarefas concluídas ÷ contáveis (primeiro nível, vivas, não canceladas e sem recorrência) num módulo puro único (`projects/progress.ts`), com manual 0–100 só quando não há tarefa contável; a tela não soma tarefas e o status não altera o percentual.
- **Tarefas de projeto** ligadas por `tasks.project_id`/`milestone_id`, com grupo de ordem `(parent_id, project_id, milestone_id)`, mover entre grupos numa escrita só, subtarefa recusada, recorrente fora do progresso e a visão **Tarefas** com "Avulsas" e cursor; `/calendario/tarefas` redireciona preservando `tarefa` e `dia`, e "Hoje" e o calendário continuam pessoais.
- **Blocos de tempo locais**: arrastar a tarefa cria um evento ligado por `events.task_id`, sempre em calendário local, 5–480 min no mesmo dia, sem `rrule` e sem dia inteiro; concluir a tarefa mantém o bloco, apagar a tarefa apaga os blocos e o desfazer devolve os dois, e **zero requisição** vai ao Google (o motor ignora `task_id`).
- **`page-access.ts` como resolvedor único da nota de cúpula**: `viewer` lê, `editor`/`owner` escrevem, `owner` na lixeira/restauração/purga, não-membro e removido recebem 404, e as linhas filhas continuam no `dataOwnerId` (`pages.user_id`); listas pessoais filtram a nota, `[[ ]]` não atravessa a classe e a auditoria fechou os filhos que faltavam (blocos de banco de dados, `/links`, arquivos, busca).
- **Integrações**: fonte `projects` no calendário (prazo e marco, ligada por padrão) e tarefa com cor/nome do projeto; meta de fonte `project` no registro do ADR 0012 (unidade "tarefas", conclusões, congelamento no cancelamento, `readMany` em lote, poda preservando o histórico); sino 1 dia antes do prazo e de cada marco; cartão na Início com projetos ativos e próximos prazos; busca Ctrl+K; área da vida por membro; atividade, desfazer, exportação e backup das tabelas novas.
- **Desfazer com revalidação do destino**: `assertUndoDestination` confere o papel atual e o estado do destino antes de restaurar e responde 409 quando a cúpula foi apagada, a tarefa mudou de cúpula, o marco/projeto sumiu ou a nota foi religada (SEG-6-05).
- **Commits principais**: contrato `0e9e796`; contratos `ab53473` e migração `d8709a7`; registro `1937150`; domínio puro `8351840` e serviços `c91197e`, `b230983`, `a601e87`, `57389f9` e `61bd0cf`; servidor `ea0aff1`, `a392729` e `a6fda24`; front `f7f67ed`, `a7f55cb`, `bf58c36`, `45ea545`, `c661e46`, `88022bd` e `e19fc1b`; segurança `e6e161d`; correções `f210155`, `ee63ca6`, `07198f6` e `824d204`; e2e `1e21f24`; QA `2e3c839` e `52ca332`; revisão `d6a15d3`; medições `24901e5`.
- **Auditoria** (`docs/seguranca/fase-6.md`): 0 crítico, **2 altos** (blocos de banco de dados da nota fora do papel e desfazer sem conferir a cúpula), 3 médios (`/links` genérico, atalho do dono dos dados em `files` e busca sem revalidar acesso), 1 baixo (sino não limpo para os outros membros) e 1 informativo (`[[ ]]`/backlinks presos ao dono dos dados); **os 7 corrigidos** em `ee63ca6` e `824d204`, com teste de regressão. Nenhum aceito como risco.
- **Revisão de código**: achados corrigidos em `f210155` (R1: bloco de tempo com projeto e estado da tarefa no provedor de eventos, âncora do marco no detalhe, fake-api fiel em `move`, páginas de cúpula e papel da nota) e `d6a15d3` (CR2: meta de projeto removido continua editável e o formulário não reenvia `projectId` sem mudança). O relatório `docs/revisao/fase-6.md` não foi criado.
- **QA no Chrome** (`docs/qa/fase-6.md`, rodada `20261119-201247-6hqcul`, 18 passos): 4 achados — editor de status com sobreposição (média), quadro cortado sem rolagem visível em 1280 (média), arquivo sem `article` nomeado (baixa) e gráfico da meta com frações/dias repetidos (baixa) — **todos corrigidos** em `52ca332` e conferidos numa instância nova (`20261119-204948-lakk8k`), com o e2e verde.
- **Desempenho** (`docs/medicoes/fase-6.md`, seção 7, depois de `24901e5`): quadro da cúpula 48–80 ms (meta 120), detalhe 8 ms + tarefas 42–56 ms (meta 100), agenda de 62 dias 50–74 ms e feed `projects,events` 38–46 ms (meta 80), `readMany` de 50 metas 24–42 ms (era 79; meta 50) e criar bloco 14–21 ms (meta 50). As causas corrigidas foram o fuso resolvido item a item na agenda (cache de limites do dia), o `OR` que impedia o índice na fonte de tarefas (faixa de `due_key`) e a leitura de 13 100 tarefas na meta (junção das conclusões).
- **e2e**: `projetos.spec.ts` (critério de pronto inteiro: cúpula, status, projeto, nota, quadro com arrastar/desfazer, calendário e bloco, meta, sino, cartão, busca, redirecionamento, 1280 e 360, console sem erro de CSP) e 24 baselines em `96-regressao-visual-projetos` (quadro, lista, detalhe, nota, arquivo e cúpulas; claro/escuro); a rodada do QA das correções passou 47 testes (`23 + 24`), com as 4 baselines do quadro regravadas depois do QA-6-02.
- **Testes no fechamento**: <a preencher>.
- **Limitações aceitas**: a visão Tarefas (71–97 ms) e o cartão da Início (226–232 ms) ficam fora das metas do 9.5; o feed com as sete fontes orbita os 80 ms; multiusuário é de domínio, não de produto; a busca e o `[[ ]]` de outro membro só fecham na fase 13.5; o QA não cobriu o ciclo de apagar bloco, recorrente/subtarefa/cancelada no progresso, lixeira da nota, ações de cúpula/membro pela tela e a cadência real dos jobs; leitor de tela real, Firefox/Edge/Safari e 768–1024 px não foram medidos. Detalhes em `docs/arquitetura.md`, "Limitações conhecidas da fase 6".

## Próximos passos (fase 7: Pessoas)

1. Ler este arquivo, `docs/arquitetura.md` (seções das fases 1 a 6), `docs/contratos/fase-6.md` e o ADR 0014 como modelo de contrato.
2. Escrever `docs/contratos/fase-7.md` no mesmo formato, com a seção de integração (decisão 10) e a resposta explícita a "Pessoas pode morar numa cúpula compartilhada?" (ADR 0014, decisão 3): se puder, qual papel lê e escreve e o que continua pessoal; se não, por quê e em que fase muda.
3. Levar as perguntas ao dono, cada uma com recomendação, antes de construir.
4. Construir em pistas paralelas, depois segurança, revisão, QA no Chrome, correções, e2e e baselines, documentação, resumo ao dono.
5. **Roteiro**: a fase de multiusuário e cúpulas compartilhadas entra como **13.5**, entre a 13 (Módulos extras e insights) e a 14 (Auditoria final, Tauri e documentação) — decidida pelo dono em 19/11/2026. O app pessoal termina inteiro antes de abrir servidor, e a 14 audita e empacota uma arquitetura só; **todo contrato de fase da 7 em diante diz se a área pode morar numa cúpula compartilhada**.

## Como relançar os subagentes (Orca + OpenCode)

- Orquestrador: Claude Opus 5.5 nesta conversa. Subagentes: DeepSeek V4.1 Flash pelo OpenCode Go, como workers do Orca (o dono quer vê-los no Orca).
- Modelo: `~\.config\opencode\opencode.json` com `"model": "opencode-go/deepseek-v4.1-flash"`. Não passar `--model` ao Orca (ele recusa).
- O CLI do OpenCode é o do app Desktop, exposto como `opencode` por `~\.local\bin\opencode.cmd`.
- Lançar: `"$env:LOCALAPPDATA\Programs\orca\resources\bin\orca.exe" orchestration worker-start --spec-file <arquivo.md> --task-title "<título>" --worktree current --agent opencode --keep-open --json`. Run atual: `run_6f65eff9a480` (ou criar outro com `orchestration run-create`).
- Quando o coordenador não estiver ligado a um run, rodar `orchestration run-use --id <run>` **antes** do `worker-start`; sem isso o `worker-start` volta `ok:false`.
- A especificação precisa dizer "não encerre o turno antes do `worker_done`": vários workers paravam sem reportar e deixavam o trabalho pela metade aos olhos do coordenador.
- Acompanhar: `orchestration check --run <run>`, `orchestration reply --id <msg>`, `orchestration send --to dispatch:<ctx> ...`, `orchestration worker-read --dispatch <ctx> --json`.
- O CLI do Orca sai com código 255 mesmo quando dá certo; confira o `"ok":true`. No PowerShell 5.1, aspas duplas dentro de `--body` quebram o argumento: aponte para um arquivo de especificação em vez disso.
- Encerrar cada worker com `orchestration worker-release --dispatch <ctx>` assim que o trabalho dele for aprovado e commitado.
- Sessões fantasmas do OpenCode: o app Desktop mantém um servidor compartilhado (`opencode-cli serve --service`), e as sessões continuam rodando nele depois que o terminal fecha (e retomam após reiniciar). Isso gerou escritores duplicados e mensagens trocadas na fase 2. Mitigação usada: toda especificação começa com "ATENÇÃO: esta é uma sessão nova. Ignore qualquer tarefa ou conversa de sessões anteriores…", e terminais sobrando são fechados; conferir os arquivos antes de commitar. Correção definitiva proposta, aguardando o dono: acrescentar `--standalone` em `~\.local\bin\opencode.cmd` (servidor próprio por instância).
- Cada especificação termina com as regras comuns: português, Node `.ts` com extensão, só arquivos listados, sem `npm install`, sem git que altere o repositório, nunca a pasta `data/`, verificação antes do `worker_done`. Só um agente por vez roda `npm run build`/`npm run e2e` (eles usam `apps/web/dist`); os outros usam build temporário.

## Como rodar

- Depois de clonar: `npm ci` e, uma vez, `npm run prepare` (ativa o hook de varredura de segredos).
- `npm start` sobe tudo. O app abre em `http://cupula.localhost:4317`.
- Verificações: `npm run typecheck`, `npm run lint`, `npm test`, `npm run e2e` (Chrome instalado, pasta de dados temporária).

## Regras de trabalho dos agentes

- Orquestrador planeja, integra, verifica e commita. Vários agentes em paralelo, desde que não editem os mesmos arquivos.
- Agentes não rodam `npm install` nem comandos git que alterem o repositório.
- Testes nunca usam a pasta `data/` do repositório; sempre pasta temporária.
- Quem escreve não aprova: Segurança, QA e Revisão são agentes separados do autor.

## Decisões do dono do produto

1. A chave do banco depende só da senha mestra. Cofre do sistema operacional fica como opção futura.
2. Servidor só em `127.0.0.1`. Celular fica para depois (Tailscale).
3. IA: construir a parte do agente; a integração com provedores (embeddings, transcrição) ele decide e faz depois.
4. Repositório git com commits e registro de tudo; criar repositório remoto no GitHub.
5. Projeto fica em `Documents\prj_IA\my_notes`, que não é sincronizada pelo OneDrive.
6. (12/11/2026) Direção visual: Ateliê como base, com a saudação grande e a atmosfera por área do Jardim de Inverno em versão discreta.
7. (14/11/2026) Subagentes: orquestrador em Opus 5.5; subagentes no Orca com DeepSeek V4.1 Flash (OpenCode Go), vários em paralelo sem sobrepor arquivos. O envio de código ao provedor foi aceito pelo dono.
8. (14/11/2026) Fase 1: aceitas as 7 recomendações da seção 11 de `docs/contratos/fase-1.md` (pasta = página, lixeira com purga em 30 dias, 50+100 versões, `[[ ]]` cria nota, anexos 50 MiB/200 por nota, PDF com cartão de reserva, banco de dados com 7 campos e 4 visões).
9. (14/11/2026) Parar ao fim da fase 1 e retomar depois a partir deste arquivo.
10. (15/11/2026) As áreas devem interagir entre si quando houver relação que faça sentido (ex.: lembretes, inclusive os de notas, aparecem no calendário). Todo contrato de fase tem uma seção de integração com as outras áreas.
11. (15/11/2026) Fase 2: aceitas as 8 recomendações da seção 11 de `docs/contratos/fase-2.md` (tarefas e rotinas como abas de `/calendario`; CSP com hash do CSS do FullCalendar no app inteiro, e `unsafe-inline` em `style-src` só voltando ao dono se o hash falhar; semana no domingo, configurável; rotina ocupa bloco na grade; tarefa recorrente rola depois de concluir; lembretes de item 30 dias à frente com soneca por ocorrência; histórico de 2 anos; arrastar muda só a ocorrência, com desfazer).
12. (16/11/2026) Fase 3: aceitas as 6 recomendações da seção 11.2 de `docs/contratos/fase-3.md` (rotina fica fora do Google nesta fase, publicação de mão única depois; ao desconectar, manter os eventos importados como cópia local, apagar como opção explícita; só calendários próprios, escopo mínimo `calendar.events.owned` + `calendar.calendarlist.readonly`; publicar o app do Google em "In production"; série com regra fora da gramática espelhada por instância em 120 dias; "enviar ao Google" de tarefas e lembretes fica para a fase 12). Spike P0 autorizado na conta real, só num calendário de teste, depois que o dono criar a credencial.
13. (16/11/2026) O app do Google fica em "Testando", e não em "In production" como dizia a decisão 12: publicar exige logotipo, página inicial, política de privacidade e domínio, que um app local não tem. O dono é o único usuário de teste; a autorização expira a cada 7 dias e "Reconectar" resolve.
14. (17/11/2026) Fase 4: aceitas as 6 recomendações da seção 11 de `docs/contratos/fase-4.md` (hábitos na visão Agenda e na Agenda de hoje, escondidos na grade por padrão com a fonte "Hábitos" na barra lateral; registro retroativo em qualquer dia passado desde o início, nunca futuro; sequência pela regra da seção 2.5; meta por hábito com soma das quantidades ou dias cumpridos, sem conversões; Roda da Vida com as áreas da vida do usuário, uma avaliação por mês, editável no mês atual e nos passados; meta por tarefas só na fase 6).
15. (18/11/2026) Fase 5: aceitas as 9 recomendações da seção 11 de `docs/contratos/fase-5.md` (só BRL, em centavos; recorrência gera lançamento previsto até confirmar, com "efetivar automaticamente" e aviso 2 dias antes; cartão com fechamento/vencimento 1–28, todas as parcelas na compra, pagamento de fatura como transferência, parcial permitido; meta financeira pelo saldo de uma ou mais contas, com opção "só o que entrou desde o início"; investimento sem cotação, saldo atualizado por ajuste; importação CSV e OFX com prévia, duplicados, categoria sugerida e desfazer do lote; orçamento por categoria repetido todo mês com ajuste mensal e alertas em 80 % e 100 %, parcela no mês da fatura; projeção do mês com média dos últimos 3 meses; vencimentos na grade do calendário com a fonte "Finanças"; fase única com a importação como última pista).
16. (18/11/2026) Repositório privado `dayaweh/Cupula` no GitHub, com o CI (`.github/workflows/ci.yml`) ativo.
17. (19/11/2026) Fase 6: aceitas as 7 respostas da seção 11 de `docs/contratos/fase-6.md` (o compartilhamento real vira uma fase própria de multiusuário — 13.5 —, depois das áreas e antes de Auditoria/Tauri; projeto não muda de cúpula nesta fase; tarefa recorrente fica fora do progresso do projeto e conta cada conclusão na meta; "Hoje" e o calendário continuam pessoais; a nota acompanha o projeto pelo papel da cúpula e a área da vida é por membro; o dono apaga o projeto e as tarefas voltam para "Avulsas"; cada membro associa o projeto à própria área). Todo contrato futuro diz se a área pode morar numa cúpula compartilhada.

## Depende do dono do produto

- Apagar as pastas `C:\localhost` e `C:\127.0.0.1`, criadas por engano durante a auditoria de segurança da fase 0 (cópias cifradas de um backup de teste, sem dados reais).
- Autorizar (ou não) o `--standalone` no `opencode.cmd` (ver "Como relançar os subagentes").
- Decidir se a varredura de segredos (`scripts/scan-secrets.mjs`) pode ignorar valores sem aspas que são identificadores em código (hoje cada falso positivo é marcado com `scan-secrets: allow`). O orquestrador não mexe no scanner sem autorização.

## Achados abertos e adiados

- `npm audit`: avisos moderados só em dependências de desenvolvimento (`drizzle-kit`, `minimatch`). Não entram no app em execução.
- QA-0-04 (fuso horário e moeda nas Configurações): o fuso foi resolvido na fase 2 em Configurações › Calendário (`users.timezone`, QA-2-05); a moeda continua fixa em BRL (decisão 15) e o idioma em pt-BR, e os formatadores gerais de `packages/i18n/src/format.ts` seguem no fuso do produto — calendário e Finanças usam o fuso do usuário.
- Nota perto do teto de 512 KiB salva com p95 ~61 ms (volume de JSON, não validação).
- Bloco de Anotações com ~790 kB (~242 kB gzip), acima do aviso de 500 kB do Vite; é lazy e não pesa a Tela Inicial.
- Leitor de tela real (NVDA/VoiceOver) não foi testado; a acessibilidade foi conferida por papéis, nomes e teclado.
- Firefox e Edge não foram testados com o nome `cupula.localhost`.
- Linhas antigas de `activity_log` com texto extraído de arquivo são limpas na leitura (API e exportação), não no banco.
- Grafo: para evitar sobreposição, alguns nós de uma cadeia ficam sem rótulo no desenho (o nome aparece no foco e na lista ao lado); o layout com poucos nós ainda espalha muito. Melhorar numa fase futura.
- Modelos: o bloco de banco de dados dentro de um modelo mostra só a configuração, sem dados (decisão da D8).
- Fase 2, limitações aceitas (detalhes em `docs/arquitetura.md`): sem setas dentro da grade do FullCalendar (REV-2-07; a visão de agenda é o caminho acessível); cada página do feed reexpande a janela inteira (custo limitado pelo orçamento agregado); `GET /events` pode devolver menos que o `limit`; "carregar mais" da grade e filtro por tag não exercitados pelo QA; o hash do `<style>` vazio vale para qualquer `<style>` vazio (risco baixo, em `SECURITY.md`).
- `e2e/tests/08-notificacoes` falhou 2 vezes de forma intermitente durante a fase 2 (lê o contador do sino antes da consulta resolver); passou nas rodadas finais. Corrigido na FIX-F da fase 4 (espera o rótulo com retry).
- Fase 3, limitações aceitas (detalhes em `docs/arquitetura.md`): app do Google em "Testando" (reconectar a cada 7 dias); não dá para mover evento entre calendário local e do Google (o domínio não suporta); `409 duplicate` verificado só no servidor falso; LWW de ocorrência sem fila exigiria interface maior (REV-3-06, segunda metade); risco residual de página dominada por descrição gigante (SEG-3-02); com a conta desconectada, editar evento do espelho deixa envio pendente até reconectar (SEG-3-06).
- Fase 4, limitações aceitas (detalhes em `docs/arquitetura.md`): tetos respondem `409`, não `400/422` (REV-4-05); `LifeWheelService.get` sem rota (REV-4-22); `completed_at` de meta por hábito gravado na leitura (REV-4-16); importação não confere o tipo do hábito em `habit_logs` (valor de caixa acima de 1 passa até a próxima escrita); detalhe do hábito ainda faz duas chamadas de `stats` e lê a lista de metas para filtrar as ligadas (REV-4-21); comentário de `HabitsService.archive` desatualizado; mudar a meta diária recalcula o passado; o QA no Chrome não refez os roteiros depois das correções (cobertas por teste e pelo e2e); leitor de tela real e larguras de 768–1024 px não medidos.
- Fase 5, limitações aceitas (detalhes em `docs/arquitetura.md`, `docs/qa/fase-5.md` e `docs/medicoes/fase-5.md`, seção 7.12): categorias padrão semeadas sob demanda (REV-5-19); histórico do padrão de orçamento em linhas com `deleted_at`; busca textual em 5 anos sem índice (~150–212 ms, sem meta); painel de maiores despesas sem índice em `amount_cents`, no fio da meta; custo de atividade por linha no `materializeDue`; patrimônio e fluxo de 365 dias passam com ~1,7× de folga e são os próximos a olhar se o histórico passar de 5 anos; o aviso do sino da recorrência no e2e é semeado pela API; fechar exige uma rota de e2e para disparar jobs (por exemplo `POST /api/v1/system/jobs/:kind/run` só com `CUPULA_E2E=1`); regra com COUNT (a API aceita, a tela não cria) conta candidatos do RFC e o dia do fim do mês antecipa a contagem; a tela de resultado da importação só oferece "Importar outro extrato" depois de desfazer o lote (observação de UX); o QA no Chrome não refez os roteiros depois das correções; leitor de tela real, Firefox/Edge e larguras de 768–1024 px não medidos; a cadência real dos jobs não foi esperada por 24 h (rodados na hora pelo canal de QA); o QA não exercitou desfazer a importação, edição de parcela com escopo, ajuste mensal de orçamento, OFX 2.x, CSV com débito/crédito em colunas separadas, exportação filtrada, conta de investimento com ajuste e a métrica "só o que entrou" (parte disso tem teste de rota ou tela).
- Fase 6, limitações aceitas (detalhes em `docs/arquitetura.md`, "Limitações conhecidas da fase 6", e `docs/medicoes/fase-6.md`, seção 8): a **visão Tarefas** faz 71–97 ms no p95 para a primeira página e 87–105 ms para a segunda, e o **cartão da Início** (`GET /projects/overview`) fica em 226–232 ms no p50 — os dois fora das metas do 9.5 (que não os nomeiam); as causas são a ordenação `(Avulsas, projeto, posição, id)` sem índice e a composição dos agregados das cúpulas, sem correção nesta fase. O feed com as sete fontes orbita o teto de 80 ms (63,68–82,08 ms); o quadro com 200 projetos são duas chamadas porque `projectsPerCupola` é 100; multiusuário é só domínio (sem conta, convite, chave por usuário ou servidor), e a busca e o `[[ ]]` de outro membro só fecham na fase 13.5.
- Fase 6, cobertura que o QA deixou sem verificar: apagar o bloco e a tarefa ficar, recorrente/subtarefa/cancelada no progresso, lixeira/restauração/purga da nota, renomear/apagar cúpula e editar/remover membro pela tela, `[[ ]]` a partir de nota pessoal, larguras de 768–1024 px, leitor de tela real, Firefox/Edge/Safari, a cadência real dos jobs por 24 h e o "zero requisição" ao Google (provado só pelo teste de integração). O e2e de Projetos foi rodado à parte (47 testes, com as 24 baselines) e não refaz essa lista.
- Fase 6, comando do e2e: `npx playwright test` a partir da raiz **não** carrega `e2e/playwright.config.ts` (sem `baseURL`/`webServer`) e falha com "Invalid URL"; o caminho certo é `npm run e2e -- tests/...` (ou rodar de `e2e/`).
- Fase 6, documentação: `docs/revisao/fase-6.md` não está no repositório; os achados da revisão de código estão nos commits `f210155` (R1) e `d6a15d3` (CR2).
- Testes intermitentes vistos na rodada final (18/11/2026), a endurecer: `apps/web/src/shell/app-shell.test.tsx` ("abre com Ctrl+K e leva a qualquer área", depende do tempo do bloco lazy de Finanças sob carga) e `e2e/tests/93-regressao-visual-google.spec.ts:352` (cartão com erro no tema escuro; o `google.sync_poll` bem-sucedido limpa o erro entre as capturas clara e escura). Ambos passaram isolados e nas rodadas seguintes.
- Métodos de serviço sem rota nem tela (REV-1-14): mapeados em `docs/revisao/fase-1.md`, ficam para as fases que os usarem.

## Próximas fases

7 Pessoas (CRM) · 8 Viagens · 9 Quadro dos Sonhos · 10 Início, busca, diário, revisão semanal · 11 MCP e chat · 12 Automações e integrações · 13 Módulos extras e insights · 13.5 Multiusuário e cúpulas compartilhadas · 14 Auditoria final, Tauri e documentação.

## Ideias futuras

- Baselines visuais com tolerância menor nas telas de nota (a de 1% não pegou os marcadores de lista sumidos).
- Fórmulas e relações no banco de dados do bloco, se fizer falta (hoje travado em 7 tipos e 4 visões).
- Extrair o CSS do FullCalendar para um arquivo do app e tirar o hash do `<style>` vazio da CSP (recomendação do spike da fase 2).
- Navegação por setas dentro da grade do calendário, se o FullCalendar permitir no futuro.
- Mover evento entre calendário local e do Google (hoje o campo fica só leitura nesse caso).
- Publicação de mão única das rotinas no Google e "enviar ao Google" de tarefas e lembretes (decisão 12; fase 12).
- Fase 4: `GET /goals?habitId=` para o detalhe do hábito não ler a lista inteira de metas; endpoint leve só de taxas.
- Fase 4: retrospectiva anual "Meu ano", cartão "Metas em andamento" na Início, conquistas, hábitos "negativos", histórico da meta diária do hábito (hoje mudar a meta recalcula o passado).
- Fase 4: notificação do sistema operacional para lembretes de hábito (hoje só o sino, com o cofre aberto).
- Exercitar o `409 duplicate` na conta real com uma falha de rede simulada, se algum dia fizer falta.
