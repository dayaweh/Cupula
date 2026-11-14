# Revisão de código — Fase 1 (Anotações)

Data: 14/11/2026. Escopo: todo o código da fase 1 — pacotes `contracts` (notas e arquivos), `db` (esquema e migração 0004), `domain` (páginas, conteúdo, versões, banco do bloco, modelos, vínculos, arquivos e jobs), `server` (rotas novas e segurança), `editor` (pacote inteiro) e `web` (`api/notes*`, `pages/notes/*`) —, além do contrato `docs/contratos/fase-1.md` como referência. A auditoria de segurança da fase está em `docs/seguranca/fase-1.md`; aqui o foco é correção, contrato, acoplamento e desempenho, e só se registram problemas de segurança novos.

Base: comecei em `5617496` (`feat(web): celular e acessibilidade de Anotações…`). Durante a revisão, a pista de celular do editor foi commitada como `5ba0225` (`feat(editor): editor no celular`) e o e2e como `fda1cce` (`test(e2e): fluxos de Anotações`); o código do editor lido é exatamente o de `5ba0225`, e as citações feitas antes do commit continuam válidas. Depois da execução final, outra pista começou trabalho não commitado em `nodes/wikilink.ts`, `nodes/file-block.ts`, `nodes/image-block.ts` e `nodes/live-options.ts`, que não faz parte desta leitura. Nenhum arquivo do repositório foi alterado por esta revisão além deste relatório.

Legenda de estado: **confirmado** (reproduzido em teste rápido ou verificado em execução), **provável** (verificado por leitura, sem reprodução), **sugestão** (melhoria, não defeito).

## 1. Resumo

Veredito: **não atende ao critério de pronto da fase 1 enquanto o REV-1-01 estiver aberto**. O caminho de dados dos vínculos `[[ ]]` está completo — extração, reconciliação, pendências por título, backlinks, grafo, exportação —, mas **não existe no app como criar um `wikilink`**: nenhuma regra de digitação, comando do menu `/`, autocomplete ou botão insere o nó. Sem isso, `links`, backlinks e grafo ficam sempre vazios no uso real, embora os testes de serviço passem.

Fora isso, a fase tem um bom padrão de transação e revisão otimista, e os problemas encontrados são de correção em casos de borda (desfazer da lixeira ressuscitando filhas, busca guardando página apagada, purga deixando arquivo vivo, restauração de versão contra o próprio autosave) e de contrato (teto do FTS, versão de fim de sessão, link de lembrete de bloco). Não há achado novo de segurança.

| Prioridade | Quantidade |
| ---------- | ---------- |
| Alta       | 1          |
| Média      | 8          |
| Baixa      | 14         |
| **Total**  | **23**     |

Resultado dos comandos (rodados nesta revisão, na base acima):

| Comando                                         | Resultado                                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run typecheck`                             | ok (exit 0), incluindo `tsconfig.web.json` e `e2e/tsconfig.json`                                                                                 |
| `npx eslint docs/revisao/fase-1.md`             | 0 erros; 1 aviso ("File ignored because no matching configuration"): o ESLint do projeto não cobre Markdown                                      |
| `npx prettier --write docs/revisao/fase-1.md`   | executado; `--check` no arquivo passa depois da formatação                                                                                       |
| `npx vitest run packages/domain`                | ok: 18 arquivos, 338 testes, 13,5 s                                                                                                              |
| `npx vitest run` (1ª execução limpa)            | **1 falha** em 1 378 testes (85 arquivos): `notes.test.tsx > usa um modelo` estourou o tempo sob carga; o arquivo isolado passa 13/13 (REV-1-13) |
| `npx vitest run` (execução final, em `fda1cce`) | ok: 85 arquivos, 1 378 testes, 42,5 s, exit 0 — confirma que a falha anterior era instabilidade, não defeito reproduzível                        |
| primeira tentativa de suíte                     | descartada: rodou em paralelo com outro `vitest` e teve falhas em cascata por workers abortados (exit 134), sem valor de diagnóstico             |
| teste rápido fora da suíte                      | usado para confirmar REV-1-02, 03, 04, 06 e 11; arquivo temporário removido ao fim, sem tocar `data/`                                            |

## 2. Tabela de achados

| Id       | Prioridade | Título                                                                    | Local                                                                                                          | Estado     |
| -------- | ---------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------- |
| REV-1-01 | Alta       | `[[ ]]` não tem caminho de criação no editor                              | `packages/editor/src/input-rules.ts`, `slash-menu.tsx`, `nodes/wikilink.ts`; `apps/web/src/api/notes-hooks.ts` | confirmado |
| REV-1-02 | Média      | Desfazer a lixeira ressuscita filhas que já estavam na lixeira            | `packages/domain/src/services/pages.ts:442-452,559-578`                                                        | confirmado |
| REV-1-03 | Média      | Página na lixeira continua no índice de busca                             | `packages/domain/src/services/pages.ts:1018-1093`; `core.ts:115-117`                                           | confirmado |
| REV-1-04 | Média      | Dois `[[Título]]` para páginas homônimas viram um vínculo só              | `packages/domain/src/services/page-links.ts:144-183,371-380`                                                   | confirmado |
| REV-1-05 | Média      | FTS recebe até 100 000 caracteres, não os 20 000 do contrato              | `packages/domain/src/entities.ts:29-49,105-113`; `contracts/src/notes-doc.ts:98-99`                            | provável   |
| REV-1-06 | Média      | Purga deixa arquivo vivo por causa de anexo excluído de outra página      | `packages/domain/src/services/pages-content.ts:567-604`; `services/files.ts:134-171`                           | confirmado |
| REV-1-07 | Média      | Restaurar versão concorre com o autosave aberto                           | `apps/web/src/pages/notes/version-panel.tsx:85-106`; `page-view.tsx:607`; `use-note-autosave.ts:269-288`       | provável   |
| REV-1-08 | Média      | O link da notificação de lembrete de bloco não é usado em lugar nenhum    | `packages/domain/src/services/reminders.ts:38-43`; `apps/web/src/shell/notifications.tsx:26-78`                | confirmado |
| REV-1-09 | Média      | Versão automática de "fim de sessão" nunca é criada no app                | `packages/domain/src/services/page-versions.ts:733-765`; `services/index.ts:82-85`                             | confirmado |
| REV-1-10 | Baixa      | O documento é validado duas vezes por gravação (rota + serviço)           | `apps/server/src/routes/pages.ts:137-147`; `packages/domain/src/services/pages-content.ts:1070-1080`           | confirmado |
| REV-1-11 | Baixa      | `GET /pages/recent` ordena com B-tree temporária                          | `packages/db/src/schema/notes.ts:62`; `packages/domain/src/services/pages.ts:776-793`                          | confirmado |
| REV-1-12 | Baixa      | Trechos "nota na lixeira" de `NotePage` são inalcançáveis                 | `apps/web/src/pages/notes/page-view.tsx:335,517,567-647`; `pages.ts:822-824`                                   | confirmado |
| REV-1-13 | Baixa      | Teste "usa um modelo" instável sob carga                                  | `apps/web/src/pages/notes/notes.test.tsx:109`                                                                  | confirmado |
| REV-1-14 | Baixa      | Métodos de serviço sem rota nem tela (além do contrato)                   | `page-links.ts:94,533`; `note-templates.ts:65,289`; `note-databases.ts:585-607`; `page-versions.ts:520,767`    | confirmado |
| REV-1-15 | Baixa      | Ajudantes de árvore e de arquivos duplicados entre serviços               | `pages.ts:148-252` × `pages-content.ts:257-333`; `files.ts:122-171` × `pages-content.ts:558-604`               | confirmado |
| REV-1-16 | Baixa      | Linhas de `files` órfãs nunca são recolhidas                              | `packages/domain/src/services/files.ts:363-403`; `files-jobs.ts:100-121`                                       | provável   |
| REV-1-17 | Baixa      | O cliente descarta o `details` do 409 e refaz um `GET`                    | `apps/web/src/api/notes.ts:205-233`                                                                            | provável   |
| REV-1-18 | Baixa      | "Soltar na raiz" posiciona no item 50, não no fim                         | `apps/web/src/pages/notes/page-tree.tsx:300-309,493-499`                                                       | provável   |
| REV-1-19 | Baixa      | Restauração de versão pode deixar `pre_restore` de operação que falhou    | `packages/domain/src/services/page-versions.ts:689-731`                                                        | provável   |
| REV-1-20 | Baixa      | Renomear/criar página não invalida backlinks                              | `apps/web/src/api/notes-hooks.ts:306-364`                                                                      | provável   |
| REV-1-21 | Baixa      | Opções de `select` gravadas em `{options: []}`, fora do vetor do contrato | `packages/db/src/schema/notes.ts:128-129`; `note-databases.ts:138-148`                                         | confirmado |
| REV-1-22 | Baixa      | Apagar a nota aberta perde a última digitação                             | `apps/web/src/pages/notes/page-tree.tsx:315-328`; `use-note-autosave.ts:296-318`; `pages.ts:1082-1083`         | provável   |
| REV-1-23 | Baixa      | "Salvar cópia e usar a do servidor" não é atômico                         | `apps/web/src/pages/notes/use-note-autosave.ts:232-267`                                                        | provável   |

## 3. Detalhe dos achados

### REV-1-01 — `[[ ]]` não tem caminho de criação no editor (Alta, confirmado)

**Local:** `packages/editor/src/nodes/wikilink.ts:30-166` (o nó existe e renderiza), `packages/editor/src/input-rules.ts:21-29` (só `#`, lista, checklist, citação, código e divisor), `packages/editor/src/slash-menu.tsx` (`SLASH_COMMANDS` não tem comando de vínculo), `apps/web/src/api/notes-hooks.ts:258-266` (`useLinkTargets` existe).

**Problema:** nenhuma extensão, regra de digitação ou comando insere o nó `wikilink`. A busca por `useLinkTargets` só encontra o diálogo "Mover para…" (`page-tree.tsx:330`) e o filtro do grafo (`graph-view.tsx:167`) — não o editor. Colar também não resolve: `packages/editor/src/paste.ts:129-141` remove `data-*`, então um `a[data-type="wikilink"]` colado vira marca de link comum, não vínculo. Como consequência, `links` com `relation = 'mentions'` nunca são criados no uso real; backlinks, grafo e `[[ ]]` na exportação ficam sempre vazios, embora todo o caminho de dados (B5, B2, rotas e telas) esteja implementado e testado. `onCreateFromWikilink`/`onOpenPage`, ligados em `page-view.tsx:548-563`, são código inalcançável.

**Nota de estado:** no fim desta sessão havia trabalho **não commitado** em `packages/editor/src/nodes/wikilink.ts` (regra de entrada de `[[título]]` e autocomplete por `searchLinkTargets`) e em `file-block.ts`/`image-block.ts`/`live-options.ts`, de outra pista. A revisão e o achado valem para `fda1cce`; quando esse trabalho entrar, este item deve ser reconferido no app real.

**Cenário:** abrir uma nota e digitar `[[Reunião]]` → vira texto literal. O menu `/` não oferece "Nota". `Ctrl+K` cria link externo. A nota "Reunião" nunca recebe backlink; o grafo não tem aresta.

**Correção:** input rule de `[[…]]` (criando `wikilink` com `pageId: null`), autocomplete com `GET /pages/link-targets` preenchendo `pageId` ao escolher (a rota já existe para isso) e/ou comando no menu `/`; teste de digitação até o backlink aparecer na outra nota. O critério de pronto da seção 1 do contrato exige `[[ ]]` com backlinks "funcionando no app real".

### REV-1-02 — Desfazer a lixeira ressuscita filhas que já estavam na lixeira (Média, confirmado)

**Local:** `packages/domain/src/services/pages.ts:442-452` (retrato `page_trash` com `ids` de toda a subárvore, inclusive as já excluídas) e `559-578` (o desfazer aplica `deletedAt: trashed ? now : null` a todos os ids).

**Problema:** o retrato não guarda o estado por id, só a lista. Reproduzido em teste rápido: criar A e B (filha de A); mandar **B** para a lixeira; depois mandar **A** para a lixeira; desfazer a entrada de A. A lixeira fica vazia — B volta a viver, embora tivesse sido apagada antes da operação desfeita. O desfazer faz mais do que desfazer; a entrada de lixeira de B continua no histórico e desfazê-la depois vira conflito.

**Por que importa:** é perda do estado de exclusão sem aviso, no mesmo mecanismo genérico de desfazer que a fase 0 corrigiu para renomeações. O caso de uma subárvore com itens já na lixeira é comum (apagar uma filha e depois a mãe).

**Correção:** guardar `ids: [{ id, deletedAt }]` no retrato e restaurar campo a campo (o `trashed` continua ordenando o sentido); teste com filha previamente na lixeira, tanto no desfazer da lixeira quanto no desfazer da restauração.

### REV-1-03 — Página na lixeira continua no índice de busca (Média, confirmado)

**Local:** `packages/domain/src/services/pages.ts:1018-1093` (`trash` e `restore` usam `PAGE_TRASH_TYPE`, com retrato próprio) e `packages/domain/src/core.ts:115-117` (só sincroniza busca quando `spec.snapshot === undefined`).

**Problema:** lixeira e restauração mudam `pages.deleted_at` sem passar pelo `searchDoc` da página. Reproduzido: criar "Relatório secreto", confirmar que a busca acha, mandar para a lixeira e buscar de novo — a página continua nos resultados. Abrir o resultado leva a um `404`, porque `get` usa `findLive`. O índice só é limpo na purga (que chama `syncSearch(..., null)`).

**Por que importa:** busca mostrando item que não abre; e o texto de uma nota que o usuário apagou continua pesquisável até a purga (30 dias), o que também contraria a expectativa de "foi para a lixeira".

**Correção:** ao final de `trash`, chamar `core.syncSearch(userId, 'page', id, null)` para cada id afetado; em `restore`, reindexar cada id restaurado com a linha atual; teste de FTS nos dois sentidos (o teste S12 atual não verifica o índice, como a própria auditoria registra).

### REV-1-04 — Dois `[[Título]]` para páginas homônimas viram um vínculo só (Média, confirmado)

**Local:** `packages/domain/src/services/page-links.ts:144-183` (`desiredRefs` é um `Map<titleKey, DesiredRef>`) e `371-380` (a reconciliação agrupa por título).

**Problema:** o contrato permite título repetido (5.1) e o editor preenche `pageId` no `wikilink` quando a pessoa escolhe o alvo. Com dois nós `[[Projeto]]` apontando para duas páginas homônimas diferentes, o `Map` mantém só um e a reconciliação grava um único `links`. Reproduzido: P1 e P2 com título "Projeto", nota com dois `wikilink` (`pageId` de cada uma) → `outgoing` devolve 1 item, só de P1; P2 perde o backlink e a aresta do grafo. O comentário do código chama isso de "pista mais forte", mas a escolha descarta a outra referência em silêncio.

**Correção:** a unidade da reconciliação deve ser o par `(titleKey, pageIdHint)` (e, depois de resolvido, o `targetId`), mantendo um vínculo por destino; título ambíguo **sem** `pageId` continua pendente, como hoje. Teste com dois alvos homônimos explícitos.

### REV-1-05 — FTS recebe até 100 000 caracteres, não os 20 000 do contrato (Média, provável)

**Local:** `packages/domain/src/entities.ts:29-49` (página indexa `page_contents.content_text` inteiro) e `105-113` (arquivo indexa `files.extracted_text` inteiro); `packages/contracts/src/notes-doc.ts:98-99` declara `NOTE_LIMITS.indexedTextLength = LIMITS.body` (20 000), que **nenhum código usa**; `packages/db/src/search.ts:110-150` grava `doc.body` sem corte.

**Problema:** o contrato 2.1/2.13/6.4 diz que o texto entra no FTS até 20 000 caracteres; `content_text` é gravado até 100 000 e `extracted_text` até 100 000, e os dois vão inteiros para o índice. A medição `docs/medicoes/fase-1.md:78-81` afirma que "o índice FTS só recebe até `NOTE_LIMITS.indexedTextLength` (20 000)", o que não corresponde ao código. O efeito é índice e backup até 5× maiores, mais custo por gravação e uma promessa de limite que não existe.

**Correção:** cortar em `pageSearchDoc` e no `searchDoc` de arquivo (ou dentro de `syncSearch`, num único ponto) com `NOTE_LIMITS.indexedTextLength`; com isso a constante deixa de ser morta. Atualizar a medição e adicionar teste de que o corpo indexado não passa do teto.

### REV-1-06 — Purga deixa arquivo vivo por causa de anexo excluído de outra página (Média, confirmado)

**Local:** `packages/domain/src/services/pages-content.ts:567-604` (`fileStillReferenced` conta `attachments` sem filtrar `deleted_at`) e `packages/domain/src/services/files.ts:134-171` (`isReferenced` repete a mesma regra no job).

**Problema:** reproduzido em teste rápido: a nota A recebe uma imagem e depois a retira do documento (a linha de `attachments` fica excluída, o arquivo vivo); a mesma imagem é usada na nota B; B vai para a lixeira e é purgada. Resultado: `{ pages: 1, files: 0, blobs: 0, links: 0 }` e `GET /files/:id/meta` continua respondendo 200. O contrato 2.9 manda apagar o blob quando não há **nenhum `attachments` vivo** e nenhuma capa; aqui há só uma linha excluída em outra página. O job `files.orphans` também nunca recolhe: existe linha em `files` e a referência excluída conta como referência.

**Por que importa:** "excluir de vez" não apaga o arquivo, que continua acessível por id e nos backups; e o lixo fica para sempre, porque nem a purga nem o job o olham.

**Correção:** na trava, contar `attachments` com `deleted_at IS NULL` (e decidir/documentar o caso de documentos e versões de outras páginas); teste de purga com anexo excluído em outra nota, verificando `files` e blob.

### REV-1-07 — Restaurar versão concorre com o autosave aberto (Média, provável)

**Local:** `apps/web/src/pages/notes/version-panel.tsx:85-106` (envia `baseRevision: revision` recebido por prop), `apps/web/src/pages/notes/page-view.tsx:607` (passa `page.revision`), `apps/web/src/pages/notes/use-note-autosave.ts:269-288` (só adota o documento do servidor quando `dirty` é falso).

**Problema:** se a pessoa digitou e o debounce de 800 ms ainda não rodou, `page.revision` é a revisão do servidor. A restauração aplica a versão antiga no servidor; o autosave pendente envia o texto local com `baseRevision` velho e recebe `409` contra a própria restauração. A barra de conflito abre e "Manter a minha" reescreve a versão restaurada com o texto que a pessoa quis substituir; o resultado só fica se ela escolher "Usar a do servidor", o oposto do que pediu. O painel de versões não faz `flush` nem olha o estado do autosave.

**Correção:** `flush` do autosave antes de restaurar e usar a revisão devolvida por ele como `baseRevision`; ou desabilitar "Restaurar" enquanto o estado não for `saved`. Depois da restauração, adotar o documento do servidor mesmo com `dirty` (a versão anterior já está em `pre_restore`). Teste com edição pendente seguida de restaurar.

### REV-1-08 — O link da notificação de lembrete de bloco não é usado em lugar nenhum (Média, confirmado)

**Local:** `packages/domain/src/services/reminders.ts:38-43` monta `/anotacoes/<id>#b-<blockId>`; `apps/web/src/shell/notifications.tsx:26-78` mostra título, corpo e data, mas não usa `notification.link`; nenhum componente lê `location.hash` e o editor não dá `id="b-…"` aos blocos (só `nodes/database-block.tsx:56` tem `data-block-id`).

**Problema:** o contrato 2.11 cria o link para o lembrete de bloco, mas a notificação não navega e a nota não reconhece o hash; o `link` é dado morto. Na prática o lembrete avisa, mas a pessoa tem que procurar o bloco à mão — metade do valor do recurso e um teste de segurança/integração que não cobre o uso real.

**Correção:** a linha da notificação deve navegar para `link` quando existir; a nota deve ler `#b-<blockId>`, rolar até o bloco e realçá-lo (respeitando `prefers-reduced-motion`); teste de ponta a ponta do lembrete de bloco.

### REV-1-09 — Versão automática de "fim de sessão" nunca é criada no app (Média, confirmado)

**Local:** `packages/domain/src/services/page-versions.ts:733-765` (`session_end` implementado e coberto por teste) e `packages/domain/src/services/index.ts:82-85` (o gancho do autosave chama só `{ trigger: 'interval' }`).

**Problema:** o contrato 2.6 promete "mais uma ao sair da tela com alteração não versionada". Não há rota nem chamada do web; a busca por `maybeSnapshot`/`session_end` só encontra testes e o gancho de intervalo. Quem edita por menos de 10 minutos e sai não tem nenhum retrato automático, exatamente o caso que a regra existia para cobrir.

**Correção:** expor a criação de `session_end` (rota própria ou parâmetro no `saveContent`) e chamá-la no flush de saída da rota e em `visibilitychange`/`pagehide`; ou retirar a promessa do contrato e registrar a decisão. Teste no fluxo de saída.

### REV-1-10 — O documento é validado duas vezes por gravação (Baixa, confirmado)

**Local:** `apps/server/src/routes/pages.ts:137-147` (o schema da rota `pageContentInputSchema` contém `editorDocSchema`, `packages/contracts/src/notes.ts:177-181`) e `packages/domain/src/services/pages-content.ts:1070-1080` (`pageDocumentBytes` + `validatePageContentDoc`). No create acontece o mesmo: `notes.ts:152` e `pages.ts:649-651`.

**Problema:** depois da otimização R5, a medição afirma que o documento do cliente é validado "uma vez" por gravação (`docs/medicoes/fase-1.md:233-235`), mas a rota valida inteiro e o serviço valida de novo (o create valida duas vezes também). Hoje o custo é pequeno (o `discriminatedUnion` resolveu a tabela), mas é trabalho repetido e duas mensagens de erro diferentes para o mesmo problema (a da rota, genérica, vence).

**Correção:** uma fronteira só — a rota valida e entrega o tipo ao serviço, ou o serviço recebe `unknown` e valida (mantendo o guard de bytes antes do Zod para o `413`); atualizar a medição.

### REV-1-11 — `GET /pages/recent` ordena com B-tree temporária (Baixa, confirmado)

**Local:** `packages/db/src/schema/notes.ts:62` (há índice em `updated_at`, não em `content_updated_at`) e `packages/domain/src/services/pages.ts:776-793` (ordena por `content_updated_at DESC, id DESC`).

**Problema:** `EXPLAIN QUERY PLAN` executado em teste rápido devolve `SEARCH pages USING INDEX pages_updated_idx (user_id=?)` seguido de `USE TEMP B-TREE FOR ORDER BY`. A tela inicial de Anotações abre com essa consulta e ordena todas as páginas vivas do usuário (até 20 000) para devolver 20. Não é gargalo hoje, mas cresce linearmente e é justamente a lista chamada ao entrar na área.

**Correção:** índice parcial `pages_content_updated_idx (user_id, content_updated_at) WHERE content_updated_at IS NOT NULL AND deleted_at IS NULL`, em migração nova; teste de plano como o da busca (REV-0-04).

### REV-1-12 — Trechos "nota na lixeira" de `NotePage` são inalcançáveis (Baixa, confirmado)

**Local:** `apps/web/src/pages/notes/page-view.tsx:335` (`readOnly = page.deletedAt !== null`), `517` (`TrashBanner`) e `567-647` (bloqueios de edição); no domínio, `pages.ts:822-824` (`get` usa `findLive`, que exclui lixeira).

**Problema:** `GET /pages/:id` nunca devolve página com `deletedAt`, então `readOnly` é sempre falso e esses ramos não renderizam; a lixeira real cai em `TrashedLookupPage` (rota 404 → lista da lixeira). O teste `page-view.test.tsx:164-178` passa por esse caminho 404 do fake, não pelo código de `NotePage`. São dois desenhos para a mesma tela e um deles é morto.

**Correção:** remover os ramos mortos (ou fazer `GET` devolver a nota da lixeira e apagar `TrashedLookupPage`, escolhendo um caminho); teste que deixe explícito qual é o caminho suportado.

### REV-1-13 — Teste "usa um modelo" instável sob carga (Baixa, confirmado)

**Local:** `apps/web/src/pages/notes/notes.test.tsx:109` usa `findByRole` com o timeout padrão (1 000 ms) depois de carregar a rota lazy; `page-view.test.tsx:174` usa `LAZY_TIMEOUT` no mesmo tipo de espera.

**Problema:** na execução completa, o teste falhou por timeout (o arquivo levou 13,8 s); isolado, o arquivo passa 13/13 em 6,7 s. É falso negativo que aparece sob carga e ensina a equipe a ignorar falha de suíte.

**Correção:** usar `LAZY_TIMEOUT` no `findByRole`/`waitFor` de navegação, como no outro teste.

### REV-1-14 — Métodos de serviço sem rota nem tela (Baixa, confirmado)

**Local:** `page-links.ts:94,533` (`outgoing`), `note-templates.ts:65,289` (`createPage`), `note-databases.ts:585-607,815-843` (`createField`, `updateField`, `renameField`, `deleteField`, `reorderFields`), `page-versions.ts:520,767` (`prune`).

**Problema:** a busca por chamadas só encontra testes; nenhuma rota ou tela usa esses métodos, e o contrato 5.2–5.4 não tem essas rotas. `createPage` duplica o caminho de "usar modelo" que a rota `POST /pages` já faz com `templateRef`. É superfície para manter, testar e evoluir sem uso real.

**Correção:** remover, ou expor com decisão de contrato e teste HTTP; se ficam para a fase seguinte, marcar como tal e não contá-los como cobertura da fase 1.

### REV-1-15 — Ajudantes de árvore e de arquivos duplicados entre serviços (Baixa, confirmado)

**Local:** `pages.ts:148-252` e `pages-content.ts:257-333` repetem `pageRowById`, `findLive`, `findAny` e `subtreeRows`; `files.ts:122-171` e `pages-content.ts:558-604` repetem `jsonMentions` e a trava de "arquivo referenciado" (`isReferenced` × `fileStillReferenced`).

**Problema:** duas cópias da mesma regra de subárvore e de referência de arquivo. O ajuste do REV-1-06 teria de ser feito nos dois lugares, e a divergência entre eles é exatamente o tipo de erro que já apareceu na revisão da fase 0.

**Correção:** extrair um módulo de árvore (`pages-tree.ts`) e outro de referências (`file-refs.ts`) no domínio, com um teste único por regra.

### REV-1-16 — Linhas de `files` órfãs nunca são recolhidas (Baixa, provável)

**Local:** `packages/domain/src/services/files.ts:363-403` (o job só apaga blob **sem linha** em `files`) e `files-jobs.ts:100-121`.

**Problema:** upload colado ou arrastado que não termina em bloco (aba fechada, falha do editor ao inserir, usuário desiste) grava blob + linha em `files`, sem `attachments` nem documento apontando. O job vê a linha e pula para sempre; a purga não olha porque não há página envolvida. O REV-0-16 cobria o blob sem linha; este é o caso simétrico e ficou fora.

**Correção:** no job de órfãos, coletar linhas de `files` sem referência (anexo, capa, documento, versão, modelo ou valor de campo) com mais de 24 h; reusar a trava do REV-1-06 e apagar o blob junto.

### REV-1-17 — O cliente descarta o `details` do 409 e refaz um `GET` (Baixa, provável)

**Local:** `apps/web/src/api/notes.ts:205-233`; `apps/web/src/api/client.ts` não guarda `details` (já registrado no REV-0-30).

**Problema:** o servidor manda `{ currentRevision, updatedAt }` no 409 (`apps/server/src/errors.ts:128-137`), mas o cliente faz `GET /pages/:id` para descobrir a revisão. Se esse GET falhar (rede ou 500), o erro que sobe é o `ApiError` 409 original; `isPageContentConflict` dá falso, a barra de três saídas não abre e "tentar de novo" repete o 409 indefinidamente. Além disso a revisão pode mudar entre o 409 e o GET, e o `updatedAt` mostrado é o da segunda leitura, não o do conflito.

**Correção:** carregar `details` no `ApiError` (como o REV-0-30 já previa) e montar o `PageContentConflictError` direto do 409; teste com 409 e leitura da página falhando.

### REV-1-18 — "Soltar na raiz" posiciona no item 50, não no fim (Baixa, provável)

**Local:** `apps/web/src/pages/notes/page-tree.tsx:300-309` (`moveTo(page, null, pages.length)`) e `493-499` (diálogo idem), com `pages` sendo só as raízes já carregadas (primeira página de 50, `NOTES_PAGE_SIZE` em `notes-hooks.ts:43`).

**Problema:** com mais de 50 raízes, o `position` enviado é 50 e o servidor insere ali (o `clampPosition` só limita ao total real), no meio da lista; a nota não vai para o fim. Arrastar para dentro de uma página usa `target.childCount` (correto) — só a raiz usa a contagem carregada.

**Correção:** para a raiz, enviar um `position` acima do total (o servidor faz clamp ao fim) ou obter o total; teste com mais de uma página de raízes.

### REV-1-19 — Restauração de versão pode deixar `pre_restore` de operação que falhou (Baixa, provável)

**Local:** `packages/domain/src/services/page-versions.ts:689-731` (revisão conferida fora da transação; `pre_restore` numa transação; `saveContent` em outra; `restoreBlockData` numa terceira).

**Problema:** se outra aba gravar entre a conferência e o `saveContent`, o `saveContent` responde 409 mas a `pre_restore` já foi gravada — a lista ganha um retrato de um estado que não foi restaurado. Se `restoreBlockData` falhar (I/O, `data_json` corrompido), o documento já foi restaurado e os dados do bloco não: estado misto, sem rollback e com a resposta 500.

**Correção:** conferir a revisão e gravar a `pre_restore` dentro da transação do `saveContent` (ou criar um caminho único de restauração que receba a versão); testar a corrida e a falha no meio dos dados.

### REV-1-20 — Renomear/criar página não invalida backlinks (Baixa, provável)

**Local:** `apps/web/src/api/notes-hooks.ts:306-364` (`useCreatePage` e `useUpdatePage` invalidam árvores, favoritos, recentes, grafo, link-targets e busca, mas não `backlinksAll`).

**Problema:** renomear uma das duas páginas homônimas resolve `[[Título]]` pendente em outra nota (`resolvePendingLinks`) e o painel de backlinks aberto continua mostrando "pendente"; criar uma página resolve pendências do título novo e também não invalida backlinks. O usuário precisa recarregar para ver o vínculo resolvido.

**Correção:** invalidar `notesKeys.backlinksAll` nos dois hooks; teste com o painel aberto e a página renomeada/criada em outra tela.

### REV-1-21 — Opções de `select` gravadas em `{options: []}`, fora do vetor do contrato (Baixa, confirmado)

**Local:** `packages/db/src/schema/notes.ts:128-129` (o comentário diz `[{ id, label, color }]`); `packages/domain/src/services/note-databases.ts:138-148` (`storeOptions` embrulha em `{ options: [...] }`); contrato 3.1 define `options_json` como o vetor.

**Problema:** a leitura aceita os dois formatos (`readOptions`), mas a gravação usa um que o contrato não descreve. Quem for implementar a fase 2 pelo contrato, ou exportar/importar olhando o JSON do banco, lê o formato errado. O serviço diz que foi uma decisão do coordenador, mas ela não está no contrato nem tem teste de formato.

**Correção:** alinhar o contrato ao código (ou o contrário, preferindo o vetor de 3.1) e fixar o formato com teste de ida e volta.

### REV-1-22 — Apagar a nota aberta perde a última digitação (Baixa, provável)

**Local:** `apps/web/src/pages/notes/page-tree.tsx:315-328` (lixeira pelo menu da árvore, que fica na casca e convive com a nota aberta); `use-note-autosave.ts:296-318` (flush no desmonte); `pages.ts:1082-1083` (`saveContent` exige `findLive`).

**Problema:** digitar e, antes dos 800 ms, mandar a nota para a lixeira pelo menu da árvore. O `DELETE` chega primeiro; o flush do desmonte chama o `PATCH` e recebe 404 (a página já está na lixeira). A nota na lixeira fica sem esse trecho, e restaurar não o traz de volta; ninguém avisa.

**Correção:** ao acionar a lixeira de uma nota que está aberta, aguardar o `flush` antes do `DELETE` (ou permitir salvar conteúdo de página na lixeira por um instante, o que muda o contrato); teste com edição pendente.

### REV-1-23 — "Salvar cópia e usar a do servidor" não é atômico (Baixa, provável)

**Local:** `apps/web/src/pages/notes/use-note-autosave.ts:232-267`.

**Problema:** a sequência é (1) gravar o meu com a revisão atual, (2) criar a versão manual (que passa a ser a minha) e (3) regravar o documento do servidor por cima. Se (3) falhar (rede, 500 ou novo 409), o servidor fica com o meu texto e o texto da outra aba — que era o "do servidor" que a opção prometia manter — não foi versionado em lugar nenhum. A barra de conflito continua na tela, então dá para tentar de novo, mas o estado prometido por 2.7 não é o estado real enquanto isso.

**Correção:** versionar o documento do servidor antes de qualquer gravação (rota que aceite um documento para versionar) ou fazer a troca numa única transação do servidor; teste com falha na terceira chamada.

## 4. O que está bom e deve virar padrão

- **Revisão otimista bem colocada:** a conferência de `baseRevision` e a gravação ficam na mesma transação (`pages-content.ts:1082-1097`), então duas abas não intercalam; o hash evita revisão, busca e versão quando nada mudou.
- **Conteúdo fora do `mutate`:** a exceção do ADR 0008 está isolada em `saveContent`, com atividade agrupada por 10 minutos e sem documento no `activity_log` — o log de metadados continua barato.
- **Purga em transações separadas, na ordem do contrato**, apagando histórico de página, versão, vínculo e lembrete e limpando a busca (`pages-content.ts:717-894`).
- **Validação do documento como fronteira de confiança:** `editorDocSchema` com `discriminatedUnion`, limites de nós/profundidade/texto/bytes e `safeHref`; o editor recusa entregar documento que o servidor recusaria (`note-editor.tsx:200-213`).
- **Colagem em duas barreiras:** DOMPurify restrito + schema do ProseMirror, com `img` proibido e atributos normalizados (`paste.ts`); imagem só entra por upload com MIME dos magic bytes.
- **Arquivos:** tipo por assinatura, poliglota vira `attachment`, CSP `sandbox` e `nosniff`, `SAMEORIGIN` só no conteúdo de PDF; o cache LRU de `blob:` revoga URLs no desmonte (`blob-cache.ts`).
- **Migração 0004 reconstruindo `links` com `defer_foreign_keys`** e teste com banco 0003 populado (linhas, índices e a nova nulidade), no ponto mais delicado da fase.
- **Contratos `strictObject` de entrada e validação de resposta no cliente**, com uma função por rota e chaves de cache separadas por recurso (`notes.ts`, `notes-hooks.ts`).
- **Editor:** `injectCSS: false` com a folha em `editor.css` (CSP `style-src 'self'`), `blockId` via `UniqueID`, testes de paridade nó × extensão e acessibilidade (menu `/` sem tirar o foco, `aria-live` do salvamento).
- **Acessibilidade e celular:** árvore com `role="tree"`, foco itinerante e caminho de teclado para mover; gaveta no celular; alvos de 44/48 px.
- **Medição honesta do R5** (`docs/medicoes/fase-1.md`): o gargalo foi diagnosticado e corrigido com números antes/depois, e o que ficou fora está declarado.

## 5. O que não foi revisado

- O **e2e da fase** (`e2e/tests/notes.spec.ts` e fixtures, commit `fda1cce`) e a regressão visual: entraram depois da leitura do código e não foram executados nem revisados aqui.
- Os **componentes de `packages/ui`** em detalhe e o CSS/tokens além de conferir que não há cor fixa nem `<style>`/script inline nos arquivos novos.
- **Cada nó do editor** isoladamente (callout, colunas, toggle, tabela, banco, imagem, arquivo): li o schema, os testes de mapa e os caminhos de colagem/upload, não a implementação de todos os `renderHTML`/`addNodeView`.
- **`apps/web/src/test/fake-api.ts`** linha a linha: é um servidor de mentira grande (1 161 linhas) e pode divergir do real; usei-o só para localizar os fluxos.
- **`templates-page.tsx`, `template-editor.tsx`, `graph-view.tsx` e `capture-box.tsx`** por leitura parcial (busca e trechos), não integral.
- **Acessibilidade em navegador real** (leitor de tela, ordem de foco, teclado virtual): só leitura e os testes de jsdom.
- **Desempenho medido**: não repeti `scripts/bench-notes.ts`; os números de R5 citados são os do documento da fase.
- **A pista de celular do editor** (`block-handle`, `note-editor`, `slash-menu`, `editor.css`, `pt-BR.ts`, commit `5ba0225`): li os arquivos para saber se mudavam algo dos achados, mas não revisei o comportamento de toque/teclado em dispositivo.
- **O trabalho não commitado em `nodes/wikilink.ts` e `nodes/live-options.ts`** que apareceu depois da execução final (autocomplete de `[[ ]]` e opções vivas dos node views): fora da base revisada; o REV-1-01 deve ser reconferido quando entrar.
- **`packages/db/drizzle/meta/0004_snapshot.json`**, os snapshots de imagem e os protótipos em `design/`.
- **Cobertura de testes**: a ferramenta continua indisponível, então a avaliação de lacunas é por leitura (não por percentual).

## 6. Correções aplicadas

Nenhuma. Esta tarefa é de revisão independente: o único arquivo criado é este relatório. Os achados acima ficam para a pista responsável, e o REV-1-01 precisa ser reconferido contra o trabalho não commitado que estava em andamento em `nodes/wikilink.ts` no fim da sessão.

## 7. Correções aplicadas (REVFIX-D)

Data: 14/11/2026. Esta seção registra só o que mudou depois da revisão (tarefa REVFIX-D, parte de back-end); as partes acima são o texto original do revisor. Tudo está no working tree, sem commit. A frente de front-end/editor (`apps/web`, `packages/editor`, `e2e`) não foi tocada aqui.

Decisões de contrato alteradas em `docs/contratos/fase-1.md`: (a) a seção 2.6 e a tabela 5.2 ganharam a rota `POST /pages/:id/versions/session-end`, que expõe o retrato automático de fim de sessão; (b) a seção 3.1 passou a descrever `options_json` como `{ "options": [{ id, label, color }] }`, o formato que o código já grava (o vetor cru continua aceito na leitura, para dado antigo); (c) a seção 5.6 lista os schemas de corpo de rota com `doc` cru (`pageCreateRequestSchema`, `pageContentRequestSchema`) e o resultado do fim de sessão (`pageVersionSessionEndResultSchema`).

| Id       | Estado                   | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Onde                                                                                                                   | Como foi verificado                                                                                                                                               |
| -------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REV-1-02 | corrigido                | O retrato da lixeira passou a guardar `{ id, deletedAt }` de cada página da subárvore. O desfazer restaura campo a campo, então filha que já estava na lixeira continua lá, com o carimbo antigo. O restaurador ainda aceita o formato antigo (`ids: string[]`), mas o desfazer genérico compara o `after_json` novo; não há dado de produção nesta fase.                                                                                                             | `packages/domain/src/services/pages.ts`                                                                                | testes "desfazer a lixeira não ressuscita filha..." e "desfazer a restauração devolve cada página..." em `pages.test.ts`                                          |
| REV-1-03 | corrigido                | `trash` remove cada id afetado do índice de busca (`core.syncSearch(..., null)`); `restore` reindexa cada página restaurada com a linha atual. O texto de uma nota apagada deixa de ser pesquisável durante a retenção de 30 dias.                                                                                                                                                                                                                                    | `packages/domain/src/services/pages.ts`                                                                                | teste "página na lixeira sai da busca e volta ao restaurar" em `pages.test.ts`                                                                                    |
| REV-1-04 | corrigido                | A unidade da reconciliação passou a ser o par `(titleKey, pageIdHint)`: dois `[[Projeto]]` com `pageId` de homônimas geram dois vínculos, um por destino. Regra determinística documentada: um vínculo por destino; o pendente do mesmo título só é criado quando nenhuma ocorrência daquele título resolveu; `resolvePendingLinks` apaga pendência duplicada em vez de violar o índice único.                                                                        | `packages/domain/src/services/page-links.ts`                                                                           | teste "dois `[[Título]]` com pageId de homônimas..." em `page-links.test.ts` (dois backlinks, idempotente)                                                        |
| REV-1-05 | corrigido                | `pageSearchDoc` e o `searchDoc` de arquivo cortam o corpo em `NOTE_LIMITS.indexedTextLength` (20 000). `content_text` continua guardando até 100 000 e `extracted_text` até 100 000; só o FTS recebe o teto do contrato.                                                                                                                                                                                                                                              | `packages/domain/src/entities.ts`                                                                                      | testes "o índice FTS recebe no máximo..." em `pages-content.test.ts` e "o índice FTS do arquivo..." em `files.test.ts`                                            |
| REV-1-06 | corrigido                | A trava de arquivo virou uma só (`fileHasLiveReference`) e conta apenas referência viva: anexo com `deleted_at IS NULL`, capa, documento, versão, linha de banco, modelo e valor de campo não excluídos. A purga e o job limpam as linhas de `attachments` excluídas antes de apagar a linha de `files` (a FK ainda as referencia).                                                                                                                                   | `packages/domain/src/services/file-refs.ts`, `pages-content.ts`, `files.ts`                                            | teste "purga não deixa arquivo vivo por anexo excluído de outra página" em `pages-content.test.ts`                                                                |
| REV-1-08 | confirmado no domínio    | O link já é montado pelo servidor no formato do contrato 2.11 (`/anotacoes/<pageId>#b-<blockId>`), coberto pelo teste existente. **O que o front precisa fazer:** a linha da notificação deve navegar para `notification.link` quando existir; a tela da nota deve ler `location.hash`, achar o bloco por `id="b-<blockId>"`, rolar até ele e realçar (respeitando `prefers-reduced-motion`). Nada disso foi alterado aqui (fora do escopo de arquivos desta tarefa). | `packages/domain/src/services/reminders.ts`                                                                            | teste existente "lembrete de bloco guarda blockId, filtra por ele e dispara com link para o bloco" em `services.test.ts`                                          |
| REV-1-09 | corrigido                | Nova rota `POST /api/v1/pages/{id}/versions/session-end`, que chama `maybeSnapshot(..., { trigger: 'session_end' })` e responde `{ version: PageVersionSummary \| null }`. **O que o front precisa chamar:** essa rota no `flush` de saída da nota e em `pagehide`/`visibilitychange`; `version: null` significa que o documento não mudou e nada foi criado.                                                                                                         | `apps/server/src/routes/page-versions.ts`, `packages/contracts/src/notes.ts`, `docs/contratos/fase-1.md`               | teste HTTP "fim de sessão cria versão automática só quando o documento mudou" em `apps/server/src/routes/pages.test.ts`                                           |
| REV-1-10 | corrigido                | A validação do documento ficou num lugar só: a rota usa `pageCreateRequestSchema`/`pageContentRequestSchema`, que conferem a forma externa e entregam `doc` cru ao serviço; o serviço valida o vocabulário uma vez (`validatePageContentDoc`/`parseDoc`). O guard de bytes antes do Zod continua na rota, para o `413`.                                                                                                                                               | `packages/contracts/src/notes.ts`, `apps/server/src/routes/pages.ts`, `pages-content.ts`, `pages.ts`                   | teste de contrato "o corpo da rota entrega o documento cru..." em `notes.test.ts` e os testes HTTP de S3/S4, que continuam respondendo `400`/`413`                |
| REV-1-11 | corrigido                | Índice parcial novo `pages_content_updated_idx (user_id, content_updated_at, id) WHERE content_updated_at IS NOT NULL AND deleted_at IS NULL`, na migração `0005_pages_content_updated_idx.sql` (journal e snapshot coerentes). O id entra no índice para o desempate não cair em B-tree temporária.                                                                                                                                                                  | `packages/db/src/schema/notes.ts`, `packages/db/drizzle/0005_pages_content_updated_idx.sql`, `meta/0005_snapshot.json` | teste "o índice de recentes atende a ordenação sem B-tree temporária" em `notes-schema.test.ts` (`EXPLAIN QUERY PLAN` contém o índice e não contém `TEMP B-TREE`) |
| REV-1-14 | não alterado (instrução) | Nenhum método foi removido. Uso atual: `pageLinks.outgoing` só por `page-links.test.ts` e `notes-integration.test.ts`; `noteTemplates.createPage` só por `note-templates.test.ts`; `noteDatabases.createField/updateField/renameField/deleteField/reorderFields` só por `note-databases.test.ts` (a rota usa `replaceFields`); `pageVersions.prune` só por `page-versions.test.ts`. Todos ficam para a fase seguinte, sem cobertura de rota/tela nesta fase.          | vários                                                                                                                 | busca por chamadas em `apps/` e `packages/`                                                                                                                       |
| REV-1-15 | corrigido                | Extraídos `pages-tree.ts` (`pageRowById`, `findLive`, `findAny`, `subtreeRows`) e `file-refs.ts` (`jsonMentions`, `fileHasLiveReference`); `pages.ts`, `pages-content.ts` e `files.ts` passaram a usar as versões únicas.                                                                                                                                                                                                                                             | `packages/domain/src/services/pages-tree.ts`, `file-refs.ts`                                                           | suítes de páginas, conteúdo, vínculos e arquivos verdes; a regra de referência ganhou teste próprio pelo REV-1-06                                                 |
| REV-1-16 | corrigido                | O job `files.orphans` passou a recolher linhas de `files` do usuário sem referência viva e com `updated_at` além da carência de 24 h; apaga o blob, a linha, o histórico de `file` e os anexos excluídos que a FK ainda segurava.                                                                                                                                                                                                                                     | `packages/domain/src/services/files.ts`                                                                                | testes "recolhe linha de `files` sem referência viva..." e "não recolhe linha de `files` com anexo vivo..." em `files.test.ts`                                    |
| REV-1-19 | corrigido                | `saveContent` ganhou o gancho `withinTransaction`, que roda dentro da mesma transação depois da conferência de revisão. A restauração de versão cria a `pre_restore` e repõe os dados do bloco por esse gancho: revisão velha, documento ou dado inválido desfazem tudo junto, sem `pre_restore` órfão nem estado misto.                                                                                                                                              | `packages/domain/src/services/pages-content.ts`, `page-versions.ts`                                                    | teste "falha ao aplicar os dados do bloco desfaz documento e pre_restore juntos" em `page-versions.test.ts`                                                       |
| REV-1-21 | corrigido (contrato)     | O contrato 3.1 passou a descrever o formato que o código grava: `{ "options": [{ id, label, color }] }`. Não houve migração de dado porque a leitura continua aceitando o vetor cru antigo; o teste trava o formato gravado e a ida e volta pelo serviço.                                                                                                                                                                                                             | `docs/contratos/fase-1.md`, `packages/db/src/schema/notes.ts`, `note-databases.ts`                                     | teste "grava options_json no formato do contrato..." em `note-databases.test.ts`                                                                                  |

Fora do escopo desta tarefa, por instrução: `REV-1-01`, `REV-1-07`, `REV-1-12`, `REV-1-13`, `REV-1-17`, `REV-1-18`, `REV-1-20`, `REV-1-22` e `REV-1-23` são de front/editor/e2e. O REV-1-14 ficou como registro, sem remoção de método. A atualização da medição do REV-1-05 em `docs/medicoes/fase-1.md` não entrou porque o arquivo não está na lista de arquivos desta tarefa.

Verificação final (comandos rodados na raiz, com o working tree desta tarefa):

| Comando                           | Resultado                                                   |
| --------------------------------- | ----------------------------------------------------------- |
| `npm run typecheck`               | exit 0, incluindo `tsconfig.web.json` e `e2e/tsconfig.json` |
| `npx eslint <arquivos>`           | exit 0, sem avisos nos arquivos alterados                   |
| `npx prettier --write <arquivos>` | executado; arquivos no padrão                               |
| `npx vitest run --maxWorkers=4`   | ok: **87 arquivos, 1 403 testes**, 73,6 s, exit 0           |
