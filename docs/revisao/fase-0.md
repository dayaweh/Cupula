# Revisão de código — Fase 0

Data: 13/11/2026. Escopo: todo o código da fase 0 (pacotes `crypto`, `storage`, `db`, `contracts`, `domain`, `i18n`, `ui`; apps `server` e `web`; scripts e CI), as ADRs e a documentação em `docs/`. Segurança já tem auditoria própria em `docs/seguranca/fase-0.md`; aqui o foco é qualidade e correção, e só se registram problemas de segurança novos.

Legenda de estado: **confirmado** (reproduzido ou verificado em execução), **provável** (verificado por leitura, sem reprodução), **sugestão** (melhoria, não defeito).

## 1. Resumo

Veredito: **aprovado com ressalvas**. A base é sólida e o padrão de escrita única por `Core.mutate` é bom, mas há três problemas que precisam ser corrigidos antes de a fase 1 construir em cima deles: o desfazer genérico apaga alterações mais novas sem aviso, uma exportação que falha no meio deixa texto puro no disco, e o script `npm run e2e` está quebrado.

| Prioridade | Quantidade |
| ---------- | ---------- |
| Alta       | 3          |
| Média      | 8          |
| Baixa      | 24         |
| **Total**  | **35**     |

Resultado dos comandos (todos rodados nesta revisão):

| Comando                                    | Resultado                                                                                                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`                        | ok (exit 0)                                                                                                                                 |
| `npx eslint .`                             | ok (exit 0), nenhum aviso                                                                                                                   |
| `npx prettier --check .`                   | ok                                                                                                                                          |
| `npm run check`                            | ok (é a soma dos três acima)                                                                                                                |
| `npx vitest run`                           | ok: 36 arquivos, 698 testes, 23 s, sem avisos                                                                                               |
| cobertura                                  | indisponível: `@vitest/coverage-v8` não está instalado                                                                                      |
| `npm run build -w @cupula/web`             | ok, mas um único chunk JS de 839,45 kB (gzip 250,61 kB) com o aviso do Vite de "> 500 kB"; CSS 67 kB                                        |
| `npm run e2e`                              | **falha**: `Error: No tests found`                                                                                                          |
| `npm start` (porta 4431, pasta temporária) | sobe; "Servidor no ar." em `http://cupula.localhost:4431`; `/api/v1/status` 200; `127.0.0.1` responde 308 para o endereço canônico; `/` 200 |

Com o servidor no ar foram exercitados: configuração inicial, criação de lembrete, backup manual (cerca de 30 ms), verificação de backup, exportação (0,6 s) e validação de `PATCH`. Tudo funcionou. Experimentos adicionais foram feitos com um script fora do repositório usando os `test-helpers` dos pacotes (detalhes em cada achado).

## 2. Tabela de achados

| Id       | Prioridade | Título                                                                       | Local                                                                                                         | Estado     |
| -------- | ---------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------- |
| REV-0-01 | Alta       | Desfazer uma entrada antiga sobrescreve alterações mais novas                | `packages/domain/src/services/activity.ts:130-139`                                                            | confirmado |
| REV-0-02 | Alta       | Exportação que falha deixa cópia parcial em texto puro                       | `packages/domain/src/services/exporter.ts:42-90`                                                              | provável   |
| REV-0-03 | Alta       | `npm run e2e` quebrado: não há configuração nem testes                       | `e2e/package.json`, `package.json` (script `e2e`)                                                             | confirmado |
| REV-0-04 | Média      | Remoção no `search_fts` faz varredura completa a cada escrita                | `packages/db/src/search.ts:83-100`                                                                            | confirmado |
| REV-0-05 | Média      | Desfazer "Lembrete disparado" gera notificação duplicada                     | `packages/domain/src/services/reminders.ts:148-193`                                                           | confirmado |
| REV-0-06 | Média      | Reordenar áreas de vida são N `PATCH` independentes                          | `apps/web/src/api/hooks.ts:151-161`                                                                           | provável   |
| REV-0-07 | Média      | Bundle único de 839 kB; todas as rotas carregadas de início                  | `apps/web/src/router.tsx`                                                                                     | confirmado |
| REV-0-08 | Média      | Trabalho síncrono pesado bloqueia o event loop do servidor                   | `packages/db/src/backup.ts:27-47,65`; `exporter.ts`; `routes/files.ts:136`; `static.ts:97-98`; `vault.ts:694` | provável   |
| REV-0-09 | Média      | Listas sem limite (`GET /reminders` e outras)                                | `packages/domain/src/services/reminders.ts:55-73` e outros                                                    | provável   |
| REV-0-10 | Média      | `PROGRESSO.md` desatualizado                                                 | `PROGRESSO.md`                                                                                                | confirmado |
| REV-0-11 | Média      | Dependências não declaradas (funcionam por hoisting) e dependências sem uso  | `apps/web/package.json`, `package.json`, `packages/ui/package.json`, `vitest.config.ts`                       | confirmado |
| REV-0-12 | Baixa      | `check-licenses.mjs` aceita `MIT AND GPL`                                    | `scripts/check-licenses.mjs:32-33`                                                                            | provável   |
| REV-0-13 | Baixa      | Encerramento não espera o job em andamento                                   | `apps/server/src/main.ts:50-68`                                                                               | provável   |
| REV-0-14 | Baixa      | Pastas `.partial` órfãs nunca são limpas                                     | `packages/domain/src/backup-folder.ts`                                                                        | provável   |
| REV-0-15 | Baixa      | `setupFromExport` ignora arquivo sem blob em silêncio                        | `packages/domain/src/vault.ts:511-528`                                                                        | provável   |
| REV-0-16 | Baixa      | Upload grava o blob antes da linha no banco                                  | `packages/domain/src/services/files.ts:88`                                                                    | provável   |
| REV-0-17 | Baixa      | Entidade `tagging` sem registro: sem desfazer e sem rótulo                   | `packages/domain/src/services/tags.ts`; `apps/web/src/pages/activity.tsx:45-56`                               | provável   |
| REV-0-18 | Baixa      | Corrida entre backup em execução e mudança do horário                        | `packages/domain/src/services/index.ts:73-85`; `settings.ts:173-191`                                          | provável   |
| REV-0-19 | Baixa      | `nextTimeOfDay` pula um dia inteiro na transição de horário de verão         | `packages/domain/src/time.ts`                                                                                 | confirmado |
| REV-0-20 | Baixa      | Comentário falso no `IdleLock`                                               | `apps/web/src/session/session-gate.tsx:17-20`                                                                 | provável   |
| REV-0-21 | Baixa      | `ENTITY_LABELS` sem `vault` e `tagging`                                      | `apps/web/src/pages/activity.tsx:45-56`                                                                       | confirmado |
| REV-0-22 | Baixa      | Resumos de atividade gravados em pt-BR no banco                              | `packages/domain/src/services/*`                                                                              | sugestão   |
| REV-0-23 | Baixa      | Duas fontes de fuso horário; configuração `locale` sem uso                   | `packages/i18n/src/format.ts`; `users.timezone`                                                               | provável   |
| REV-0-24 | Baixa      | Palavras-chave da paleta de comandos fixas em pt-BR                          | `apps/web/src/shell/command-menu.tsx`                                                                         | sugestão   |
| REV-0-25 | Baixa      | Mapa `#lastSeen` não é limpo para sessões expiradas por job                  | `packages/domain/src/vault.ts:169`                                                                            | provável   |
| REV-0-26 | Baixa      | Constantes de enum duplicadas entre `contracts` e `db` sem teste de paridade | `packages/contracts`, `packages/db`                                                                           | provável   |
| REV-0-27 | Baixa      | `writeBackupFolder` contorna o `FileStore`                                   | `packages/domain/src/backup-folder.ts:115-120`                                                                | provável   |
| REV-0-28 | Baixa      | Nomes de pasta de backup e exportação em UTC                                 | `packages/domain/src/time.ts` (`folderStamp`)                                                                 | provável   |
| REV-0-29 | Baixa      | Tabela da API em `architecture.md` incompleta                                | `docs/architecture.md`                                                                                        | confirmado |
| REV-0-30 | Baixa      | `BackupSchedule` atribui qualquer erro de validação ao campo `dir`           | `apps/web/src/pages/settings/backup.tsx:82-88`                                                                | provável   |
| REV-0-31 | Baixa      | Corrida check-then-rename em `freeFinalDir`                                  | `packages/domain/src/backup-folder.ts:89-97,137-138`                                                          | provável   |
| REV-0-32 | Baixa      | Restore decide se o servidor está no ar só pela porta configurada            | `scripts/restore.ts:21`                                                                                       | provável   |
| REV-0-33 | Baixa      | `POST /backups` com `Content-Type: application/json` e corpo vazio dá 400    | `apps/server/src/routes/system.ts`                                                                            | confirmado |
| REV-0-34 | Baixa      | CI não roda o build do web nem o e2e                                         | `.github/workflows/ci.yml`                                                                                    | confirmado |
| REV-0-35 | Baixa      | Lacunas de teste e ausência de cobertura                                     | vários                                                                                                        | confirmado |

## 3. Detalhe dos achados

### REV-0-01 — Desfazer uma entrada antiga sobrescreve alterações mais novas (Alta, confirmado)

**Local:** `packages/domain/src/services/activity.ts:130-139`.

**Problema:** o desfazer genérico aplica o `beforeJson` da entrada escolhida sem verificar que o estado atual da entidade ainda é o `afterJson` daquela entrada. Reprodução: criar a tag `A`, renomear para `B`, renomear para `C` e desfazer a entrada "A→B". A tag volta a `A` e a alteração para `C` some, sem erro nem aviso. A página de atividades oferece "desfazer" em qualquer entrada da lista, então o caminho está exposto ao usuário.

**Por que importa:** é perda silenciosa de dados, e o padrão vai valer para notas, tarefas e todas as entidades das fases seguintes. Quanto mais campos uma entidade tiver, maior o estrago.

**Correção:** antes de aplicar, comparar as colunas mutáveis do estado atual com o `afterJson` da entrada; se diferirem, lançar `ConflictError` ("esta alteração já foi modificada depois; desfaça as mais recentes primeiro"). Uma alternativa mais simples é permitir desfazer só a entrada mais recente de cada entidade. Adicionar teste com a sequência acima.

### REV-0-02 — Exportação que falha deixa cópia parcial em texto puro (Alta, provável)

**Local:** `packages/domain/src/services/exporter.ts:42-90`.

**Problema:** `exportAll` escreve direto em `exports/<stamp>/`, decifrando banco e blobs, sem `try/catch`. Se algo falhar no meio (um `decryptBlob` com erro, disco cheio, processo encerrado), a pasta parcial fica no disco, decifrada, e o usuário só vê "a exportação falhou". Ele não tem motivo para procurar e apagar essa pasta.

**Por que importa:** o produto inteiro gira em torno de dados cifrados em repouso. Uma cópia em texto puro que o usuário não sabe que existe contraria isso. É um problema de segurança novo, que não está na auditoria da fase 0.

**Correção:** escrever em `exports/<stamp>.partial/`, renomear para o nome final só ao terminar, e no `catch` fazer `rm(..., { recursive: true, force: true })` da pasta parcial antes de relançar. Na inicialização, apagar `exports/*.partial` que tenham sobrado. Adicionar teste que força falha no meio (por exemplo, blob corrompido) e verifica que nada ficou no disco.

### REV-0-03 — `npm run e2e` quebrado (Alta, confirmado)

**Local:** `e2e/package.json` e o script `e2e` no `package.json` da raiz.

**Problema:** `npm run e2e` termina com `Error: No tests found`. A pasta `e2e/` contém só o `package.json`, sem `playwright.config.ts` e sem testes.

**Por que importa:** é um script de topo, anunciado no README e no contrato. Pela definição desta revisão, script principal quebrado é Alta. Quem rodar o script para validar uma mudança recebe um erro que parece regressão.

**Correção (o código deve mudar, não o contrato):** adicionar `playwright.config.ts` que sobe o servidor com `CUPULA_DATA_DIR` temporário e um teste mínimo (configuração inicial, login, criar lembrete, travar). Se isso não couber agora, retirar o script e marcá-lo como pendente em `PROGRESSO.md` até existir.

### REV-0-04 — Remoção no `search_fts` faz varredura completa a cada escrita (Média, confirmado)

**Local:** `packages/db/src/search.ts:83-100`.

**Problema:** a remoção usa `DELETE FROM search_fts WHERE user_id = ? AND entity_type = ? AND entity_id = ?`. Colunas comuns de uma tabela FTS5 não têm índice; o `EXPLAIN QUERY PLAN` mostra `SCAN search_fts VIRTUAL TABLE`. Medido: 20 remoções com 200 mil documentos levaram cerca de 2 s (cerca de 100 ms cada). Toda mutação de entidade pesquisável faz remover e inserir.

**Por que importa:** hoje há poucos documentos. Na fase de notas cada salvamento vai pagar uma varredura completa, dentro da transação de escrita, e o custo cresce linearmente.

**Correção:** guardar o `rowid` do FTS numa tabela lateral indexada `(user_id, entity_type, entity_id) -> rowid` e remover por `rowid`. Outra opção é usar uma tabela de conteúdo externo (`content=`) com a chave como `rowid`. Adicionar um teste de plano de consulta para travar a regressão.

### REV-0-05 — Desfazer "Lembrete disparado" gera notificação duplicada (Média, confirmado)

**Local:** `packages/domain/src/services/reminders.ts:148-193`, combinado com o desfazer genérico.

**Problema:** o disparo de um lembrete é registrado como mutação desfazível. Desfazer devolve o lembrete ao estado `pending`, e o próximo `fireDue` cria uma segunda notificação. Reproduzido: duas notificações para o mesmo lembrete. A notificação original não é removida, porque foi criada por outra entidade.

**Por que importa:** o usuário vê "desfazer" numa entrada que não deveria ser desfazível, e o resultado é ruído. Além disso, o padrão (efeitos colaterais do sistema registrados como desfazíveis) vai se repetir com jobs futuros.

**Correção:** registrar o disparo com `undoable: false` (ou ator `system` sem desfazer). Documentar no `Core.mutate` que ações do agendador não são desfazíveis.

### REV-0-06 — Reordenar áreas de vida são N `PATCH` independentes (Média, provável)

**Local:** `apps/web/src/api/hooks.ts:151-161`.

**Problema:** a reordenação envia um `PATCH /life-areas/:id` para cada área cuja posição mudou. Não é atômica: uma falha no meio deixa a ordem inconsistente. Cada `PATCH` gera uma entrada de atividade, então desfazer uma reordenação exige N desfazeres, e desfazer só um deles deixa posições duplicadas.

**Por que importa:** a reordenação vai aparecer em tarefas, projetos e listas nas fases seguintes. Se o padrão ficar, o problema se multiplica.

**Correção:** criar `PUT /life-areas/order` com `{ ids: string[] }`, aplicado num único `mutate` com uma única entrada de atividade (antes e depois com a lista completa). Atualizar o contrato e o `architecture.md`.

### REV-0-07 — Bundle único de 839 kB (Média, confirmado)

**Local:** `apps/web/src/router.tsx`.

**Problema:** todas as rotas são importadas de forma estática, inclusive o `/styleguide` (`components.tsx` com 957 linhas e `foundations.tsx` com 552), que o usuário final nunca abre. Resultado: um chunk de 839,45 kB (250,61 kB gzip) e o aviso do Vite em todo build.

**Por que importa:** o app é local, então a rede não é o gargalo, mas o tempo de parse e de primeira renderização cresce a cada fase. O aviso permanente também faz a equipe parar de olhar para avisos de build.

**Correção:** `React.lazy` com `Suspense` para styleguide, configurações e atividades; `build.rollupOptions.output.manualChunks` separando Radix e `lucide-react`. Definir um limite (`chunkSizeWarningLimit` no valor real desejado) e tratar o aviso como falha no CI.

### REV-0-08 — Trabalho síncrono pesado bloqueia o event loop (Média, provável)

**Locais e problema:**

- `packages/db/src/backup.ts:27-47`: `VACUUM INTO` roda síncrono no processo principal.
- `packages/db/src/backup.ts:65`: `verifyDatabaseFile` roda `PRAGMA integrity_check` síncrono.
- `packages/domain/src/services/exporter.ts`: `dumpTable` e `JSON.stringify` do banco inteiro em memória, e cada blob é decifrado inteiro em memória.
- `apps/server/src/routes/files.ts:136`: `new Uint8Array(content.bytes)` copia o download; no upload há 3 ou 4 cópias do arquivo (formData, `file.arrayBuffer`, cifragem).
- `apps/server/src/static.ts:97-98`: `index.html` é relido do disco a cada requisição.
- `packages/domain/src/vault.ts:694`: `authenticate` chama `readSettings` a cada requisição.

**Por que importa:** enquanto o `VACUUM INTO` ou o `integrity_check` rodam, o servidor não responde nada, inclusive o status e o desbloqueio. Com um banco de algumas centenas de MB isso vira segundos de travamento a cada backup automático. Hoje o backup leva cerca de 30 ms, então o problema ainda não aparece.

**Correção:** mover `VACUUM INTO`, `integrity_check` e a exportação para `worker_threads` (cada worker abre sua própria conexão com a chave). Fazer a exportação em streaming (arquivo por arquivo). Guardar `index.html` em memória na inicialização e cachear as configurações invalidando no `mutate` de settings. Se a decisão for aceitar o custo por enquanto, registrar numa ADR com o limite de tamanho a partir do qual vira obrigatório.

### REV-0-09 — Listas sem limite (Média, provável)

**Local:** `packages/domain/src/services/reminders.ts:55-73` (`GET /reminders`); também `links.list`, `tags.list`, `backups.list` e `scheduler.list`.

**Problema:** `GET /reminders` devolve todos os lembretes do usuário, inclusive os concluídos e os dispensados. O card do web busca tudo e filtra no cliente. As outras listas citadas também não têm `limit` nem paginação.

**Por que importa:** a quantidade de lembretes concluídos só cresce. O contrato já define paginação por cursor (que funciona bem em atividades e notificações), mas estas rotas não a seguem, e as próximas fases tendem a copiar o que existe.

**Correção:** em `GET /reminders`, aceitar `status=pending|fired|done|dismissed` (o card pede `pending,fired`) e paginar com o mesmo cursor de atividades. Em `backups.list` e `scheduler.list`, um `limit` padrão basta. Tags e links podem ficar sem paginação se o contrato disser isso explicitamente.

### REV-0-10 — `PROGRESSO.md` desatualizado (Média, confirmado)

**Local:** `PROGRESSO.md`.

**Problema:** o arquivo está datado de 12/11 e lista `contracts`, `domain`, `server`, `ui` e `web` como pendentes, mas todos estão implementados e com testes. Também não menciona a auditoria de segurança nem as correções do commit `d2635db`.

**Por que importa:** é o documento usado para retomar sessões. Desatualizado, ele leva a retrabalho ou a decisões baseadas num estado que não existe mais.

**Correção:** atualizar com o estado real (pacotes concluídos, e2e pendente, achados desta revisão) e incluir a atualização do `PROGRESSO.md` na definição de pronto de cada etapa.

### REV-0-11 — Dependências não declaradas e sem uso (Média, confirmado)

**Problema:**

- `apps/web` importa `lucide-react` em 18 lugares sem declará-lo no seu `package.json`; funciona só porque o pacote foi elevado para a raiz.
- `vitest.config.ts` da raiz importa `@vitejs/plugin-react`, declarado apenas em `apps/web`.
- `tsx` está em `devDependencies` da raiz e não é usado (o Node 24 roda TypeScript direto).
- `react-dom` está em `packages/ui/package.json` e não é importado.

**Por que importa:** uma mudança de versão em outro workspace, ou um `npm install` com outra estratégia de hoisting, quebra o build do web sem nenhuma mudança no próprio web. O `check-licenses` também fica impreciso.

**Correção:** declarar `lucide-react` em `apps/web` e `@vitejs/plugin-react` na raiz; remover `tsx` e o `react-dom` do `ui`. Considerar uma regra de lint (`import-x/no-extraneous-dependencies`) para travar isso.

### REV-0-12 — `check-licenses.mjs` aceita `MIT AND GPL` (Baixa, provável)

**Local:** `scripts/check-licenses.mjs:32-33`. Expressões SPDX são divididas e avaliadas com `parts.some(...)` tanto para `OR` quanto para `AND`. Com `AND` todas as licenças se aplicam, então `MIT AND GPL-3.0` passaria. **Correção:** usar `every` para `AND` e `some` para `OR`, respeitando parênteses, ou usar `spdx-satisfies`. Adicionar teste para os dois casos.

### REV-0-13 — Encerramento não espera o job em andamento (Baixa, provável)

**Local:** `apps/server/src/main.ts:50-68`. `scheduler.stop` não aguarda o job corrente; em seguida `vault.close` zera as chaves e fecha o banco enquanto um backup ou exportação pode estar rodando. O `process.exit` após 3 s corta o que restar. **Correção:** `scheduler.stop()` deve devolver uma promessa que resolve quando o job atual termina; `main` aguarda essa promessa (com o mesmo limite de tempo) antes de `vault.close`.

### REV-0-14 — Pastas `.partial` órfãs nunca são limpas (Baixa, provável)

**Local:** `packages/domain/src/backup-folder.ts`. Um backup interrompido (ver REV-0-13) deixa `<pasta>.partial`, que a poda não considera. Se `recordBackup` falhar depois do rename, fica uma pasta de backup sem linha no banco. **Correção:** na inicialização e na poda, apagar `*.partial` e reconciliar pastas sem registro (registrar ou mover para quarentena).

### REV-0-15 — `setupFromExport` ignora arquivo sem blob em silêncio (Baixa, provável)

**Local:** `packages/domain/src/vault.ts:511-528`. Quando o blob de um arquivo listado na exportação não existe, o código faz `continue` sem avisar; o usuário termina a importação achando que tudo veio. Se a configuração falhar e `filesDir` já existia vazio (`hadFilesDir`), os blobs já gravados ficam para trás. **Correção:** coletar os arquivos ausentes e devolvê-los no resultado (ou falhar, conforme decisão de produto); na limpeza, apagar os blobs gravados por esta execução mesmo quando a pasta já existia.

### REV-0-16 — Upload grava o blob antes da linha no banco (Baixa, provável)

**Local:** `packages/domain/src/services/files.ts:88`. O blob é gravado com `put` e só depois a linha é inserida. Uma queda entre os dois deixa um blob órfão que entra nos backups para sempre. A ordem é a correta (nunca linha sem blob), mas falta a coleta. **Correção:** um job periódico que lista blobs sem linha correspondente com mais de N horas e os apaga.

### REV-0-17 — Entidade `tagging` sem registro (Baixa, provável)

**Local:** `packages/domain/src/services/tags.ts`; `apps/web/src/pages/activity.tsx:45-56`. Aplicar ou remover uma tag gera entrada de atividade com tipo `tagging`, que não está no registro de entidades do `Core`: não pode ser desfeita, e a entrada perde o tipo da entidade marcada. Apagar uma tag mantém os `taggings` (decisão comentada no código). **Correção:** registrar `tagging` no registro com before/after, guardar `target_type` e `target_id` no resumo, e documentar a regra de apagar tag no `architecture.md`.

### REV-0-18 — Corrida entre backup em execução e mudança do horário (Baixa, provável)

**Local:** `packages/domain/src/services/index.ts:73-85`; `packages/domain/src/services/settings.ts:173-191`. O handler do backup automático lê `backup.time` antes do `await` do backup e agenda o próximo com esse valor. Se o usuário mudar o horário durante o backup, o reagendamento em `settings.ts` só mexe em jobs `pending` ou `failed` (o atual está `running`), e o handler agenda o próximo no horário antigo. **Correção:** ler as configurações depois do `await`, no momento de agendar o próximo.

### REV-0-19 — `nextTimeOfDay` pula um dia na transição de horário de verão (Baixa, confirmado)

**Local:** `packages/domain/src/time.ts`. Em `America/Sao_Paulo` o cálculo está correto perto da meia-noite (testado: 02:30Z com alvo 03:00 dá 06:00Z; 06:00Z passa para o dia seguinte; 02:59Z com alvo 00:00 dá 03:00Z). Em `America/New_York`, no dia em que o relógio adianta, o horário 02:30 não existe e a função pula para o dia seguinte, perdendo um backup. Baixa porque São Paulo não tem horário de verão hoje, mas `users.timezone` é configurável. **Correção:** quando o horário local não existir, usar o primeiro instante válido depois dele; adicionar testes para os dois sentidos da transição.

### REV-0-20 — Comentário falso no `IdleLock` (Baixa, provável)

**Local:** `apps/web/src/session/session-gate.tsx:17-20`. O comentário diz que as consultas periódicas contam como uso, mas elas são requisições em segundo plano que não renovam a sessão no servidor. **Correção:** corrigir o comentário para descrever o comportamento real.

### REV-0-21 — `ENTITY_LABELS` sem `vault` e `tagging` (Baixa, confirmado)

**Local:** `apps/web/src/pages/activity.tsx:45-56`. Entradas dessas entidades mostram a string crua. **Correção:** adicionar as chaves no i18n e tipar `ENTITY_LABELS` como `Record<EntityType, MessageKey>` a partir do enum do contrato, para que o compilador acuse a falta.

### REV-0-22 — Resumos de atividade gravados em pt-BR no banco (Baixa, sugestão)

**Local:** chamadas de `mutate` em `packages/domain/src/services/*` (por exemplo `'Tag alterada'`, `'Lembrete disparado'`). O texto é gravado pronto e não pode ser traduzido nem alterado depois. **Correção:** gravar um código (`tag.updated`) e parâmetros, e traduzir no web. Melhor fazer antes de existir muito histórico.

### REV-0-23 — Duas fontes de fuso horário; `locale` sem uso (Baixa, provável)

**Local:** `packages/i18n/src/format.ts` usa `TIME_ZONE = 'America/Sao_Paulo'` fixo; o servidor usa `users.timezone`. A configuração `locale` existe no contrato e no banco, mas o web nunca a lê. **Correção:** o web deve ler fuso e locale da sessão ou das configurações e passá-los aos formatadores; ou remover a configuração `locale` do contrato até ela ser usada.

### REV-0-24 — Palavras-chave da paleta de comandos fixas em pt-BR (Baixa, sugestão)

**Local:** `apps/web/src/shell/command-menu.tsx` (`'desfazer'`, `'travar'`, `'logout'` e outras). **Correção:** mover para o dicionário i18n junto com os rótulos.

### REV-0-25 — `#lastSeen` não é limpo para sessões expiradas por job (Baixa, provável)

**Local:** `packages/domain/src/vault.ts:169`. O mapa é limpo no logout, mas não quando o job de expiração apaga a sessão. Crescimento pequeno, mas sem limite. **Correção:** remover as chaves das sessões apagadas pelo job.

### REV-0-26 — Enums duplicados sem teste de paridade (Baixa, provável)

**Local:** `ACTOR_TYPES`, `REMINDER_STATUSES`, `JOB_STATUSES` e `BACKUP_KINDS` existem em `packages/contracts` e em `packages/db`. **Correção:** um teste que compare as duas listas (ou `db` importar de `contracts`, se a direção de dependência permitir).

### REV-0-27 — `writeBackupFolder` contorna o `FileStore` (Baixa, provável)

**Local:** `packages/domain/src/backup-folder.ts:115-120`. Os blobs são lidos com `path.join(dataDir, blobRelativePath)` direto do disco, acoplando o backup ao layout local e impedindo o `FileStore` S3 previsto na ADR 0006. **Correção:** ler pelo `FileStore` (um método de cópia em stream), mantendo o hard link como otimização da implementação local.

### REV-0-28 — Nomes de pasta em UTC (Baixa, provável)

**Local:** `packages/domain/src/time.ts` (`folderStamp`). Um backup feito às 22h em São Paulo recebe o nome do dia seguinte. **Correção:** usar o fuso do usuário e incluir o deslocamento no nome, ou documentar na interface que o horário é UTC.

### REV-0-29 — Tabela da API em `architecture.md` incompleta (Baixa, confirmado)

**Local:** `docs/architecture.md`. Faltam `GET /auth/session`, `GET /taggings` e `GET /openapi.json`, que existem no código. **Correção (a documentação deve mudar):** adicionar as rotas. Para evitar novos desvios, gerar a tabela a partir do `/openapi.json`, ou um teste que compare as rotas registradas com a tabela.

### REV-0-30 — `BackupSchedule` atribui qualquer erro ao campo `dir` (Baixa, provável)

**Local:** `apps/web/src/pages/settings/backup.tsx:82-88`. Qualquer `validation_error` aparece sob o campo de pasta, mesmo quando o erro é do horário. **Correção:** usar o caminho do campo que o servidor devolve no erro de validação.

### REV-0-31 — Corrida em `freeFinalDir` (Baixa, provável)

**Local:** `packages/domain/src/backup-folder.ts:89-97,137-138`. Verifica se o nome está livre e só depois renomeia; um backup manual e um automático no mesmo segundo podem colidir. **Correção:** serializar backups numa fila (como o `#exclusive` do vault) ou tratar `EEXIST`/`ENOTEMPTY` no rename tentando o próximo sufixo.

### REV-0-32 — Restore checa só a porta configurada (Baixa, provável)

**Local:** `scripts/restore.ts:21`. Se o servidor estiver em outra porta (variável de ambiente diferente), o restore acha que está parado. No Windows o rename falha por arquivo aberto; no POSIX ele renomeia o banco aberto. **Correção:** um arquivo de trava (`data/.lock` com o PID) criado pelo servidor e verificado pelo restore.

### REV-0-33 — `POST /backups` com JSON vazio dá 400 (Baixa, confirmado)

**Local:** `apps/server/src/routes/system.ts`. Com `Content-Type: application/json` e corpo vazio, a resposta é 400 "não é um JSON válido"; sem content-type, ou com `{}`, funciona. **Correção:** tratar corpo vazio como `{}` nas rotas cujo corpo é opcional, ou declarar o corpo como obrigatório no contrato.

### REV-0-34 — CI não roda build do web nem e2e (Baixa, confirmado)

**Local:** `.github/workflows/ci.yml`. O CI roda `check` e testes, mas não `npm run build -w @cupula/web` nem `npm run e2e`. **Correção:** adicionar os dois passos (o e2e depois de resolvido o REV-0-03), e falhar o build se o aviso de tamanho de chunk aparecer (REV-0-07).

### REV-0-35 — Lacunas de teste e ausência de cobertura (Baixa, confirmado)

Faltam testes para:

- empate no cursor de paginação (o relógio de teste sempre avança, então dois itens com o mesmo `created_at` nunca são testados);
- falha parcial da exportação (REV-0-02);
- rollback do restore com falha no meio dos renames;
- desfazer com estado mais novo por cima (REV-0-01);
- `close` do vault com job em andamento (REV-0-13);
- paridade de enums (REV-0-26).

Não há ferramenta de cobertura. **Correção:** adicionar `@vitest/coverage-v8` e um limite mínimo por pacote em `domain` e `db`, e escrever os testes acima.

## 4. O que está bom e deve virar padrão

- `Core.mutate` como caminho único de escrita, com transação, snapshot antes/depois e registro de entidades. Toda entidade nova deve passar por ele.
- Erros de domínio tipados e mapeados para status HTTP num único lugar; `sanitizeError` antes de logar.
- Contratos Zod compartilhados entre servidor e web, com validação da resposta também no cliente.
- Escritas atômicas (arquivo temporário, rename ou link, fsync) em tudo que toca o disco.
- A fila `#exclusive` para derivação de chave, que também serializa o limitador de tentativas de senha e evita corridas.
- Relógio determinístico `ctx.now()` nos testes, sem `Date.now()` espalhado.
- Testes de isolamento por usuário em todos os serviços.
- Cache do TanStack Query limpo em login e logout; sinais de 401 e 423 tratados globalmente.
- Estados de carregamento, vazio e erro com "tentar de novo" em todas as listas; i18n com chaves tipadas.
- `tsconfig` estrito com `strictTypeChecked` no ESLint: nenhum `any`, nenhum cast `as` problemático e nenhum `!` encontrado.
- Índices únicos parciais `WHERE deleted_at IS NULL`.
- Paginação por cursor com UUIDv7 e `created_at`.

## 5. O que não foi revisado

- Componentes de `packages/ui` em detalhe (overlays, toast, paleta de comandos e similares), CSS e tokens.
- Páginas do web lidas só por busca, sem leitura completa: `general.tsx`, `tags.tsx`, `parts.tsx`, `about.tsx`, `settings-page.tsx`, `auth-screens.tsx` (só efeitos e `aria`), casca do app e barra lateral; o `/styleguide`.
- Acessibilidade em navegador real (leitor de tela, ordem de foco); só foi verificada por leitura.
- O dicionário `pt-BR.ts`.
- O conteúdo dos arquivos de teste além dos nomes e da execução.
- `scripts/scan-secrets.mjs`.
- Os snapshots JSON do Drizzle.
- Os protótipos em `design/`.
- Cobertura de testes (ferramenta indisponível).
- Encerramento por SIGINT no Windows (o servidor foi parado com `Stop-Process`).
