# Auditoria de segurança: fase 6 (Projetos)

Data: 19/11/2026. Escopo: os 22 commits de `ab53473` a `c3b7fb4` (HEAD na hora da auditoria), na
base `2986e7a`, com a superfície nova de contratos, banco, domínio, servidor e front. A árvore
estava limpa; nenhuma pista estava no disco sem commit. A superfície principal é
`packages/contracts/src/{projects,cupolas}.ts` e os acréscimos em
`{tasks,events,goals,agenda,reminders,notes,pages,settings,common}.ts`,
`packages/db/drizzle/0013_projects.sql` e `packages/db/src/schema/{projects,cupolas}.ts`,
`packages/domain/src/projects/**`, `services/{projects,project-statuses,cupolas,page-access,tasks,task-blocks,events,pages,pages-content,page-versions,page-links,files,tags,search,reminder-horizon,reminders,goals,life-areas,exporter}.ts`,
`entities.ts`, `apps/server/src/routes/{projects,cupolas,note-databases,page-links}.ts` e
`apps/web/src/pages/{projects,notes,calendar,home}/**`.

Referências: `docs/contratos/fase-6.md` (seções 2, 4.4 a 4.7, 5, 6 e 9 inteiras),
`docs/seguranca/fase-5.md` (formato e régua), `SECURITY.md`, `docs/arquitetura.md`, OWASP ASVS
nível 2 e OWASP Top 10 adaptados a um app local de um usuário com papéis preparados para
multiusuário.

Método: leitura do código sem confiar em comentários e ataque pelos serviços públicos, que é a
porta que as rotas chamam (`apps/server/src/routes/projects.ts` e `cupolas.ts` não falam com o
banco). O cofre real ficou em pasta temporária (`os.tmpdir()`), com usuário sintético no mesmo
banco, como as auditorias anteriores. As sondas são `*.probe.test.ts` em
`test-support/seg6/` — pasta descartável, fora de `data/`, apagada no fim — e todos os cofres
foram criados por `openVault()` em `os.tmpdir()`. Nenhuma sonda abriu socket; o `network-guard`
do `test-support` vale para a suíte. A pasta `data/` do repositório **não** foi tocada.

## 1. Resumo

| Severidade  | Quantidade |
| ----------- | ---------- |
| Crítica     | 0          |
| Alta        | 2          |
| Média       | 3          |
| Baixa       | 1          |
| Informativo | 1          |

Veredito de segurança: **não pode avançar de fase ainda**. O núcleo de papéis de
projeto/status/marco/tarefa e a maior parte da nota compartilhada resistiram, mas duas portas
autorizam escrita sem o papel exigido e uma delas chega à nota inteira. Os dois altos são de
autorização:

- **SEG-6-01**: os blocos de banco de dados da nota (`/pages/:id/databases/...`) continuam
  usando `scoped(userId)`, não `resolvePageAccess`. O `viewer` que é dono dos dados escreve; o
  membro removido lê e escreve; o `editor` que não é dono dos dados recebe 404.
- **SEG-6-05**: o desfazer confere só `activity_log.user_id`. Um membro removido desfaz a
  exclusão de um marco e o marco volta para a cúpula; o desfazer da exclusão de projeto reata
  por id uma tarefa que já estava em **outra cúpula**; e, se a cúpula foi apagada, o desfazer
  devolve projeto e nota para uma cúpula morta e tranca a nota até para o dono dos dados.

As médias são de nota e de índice: `links` genéricos (`/links`) escrevem vínculo de nota sem
papel (SEG-6-02); arquivo citado por nota de cúpula continua acessível e apagável pelo dono dos
dados sem o papel (SEG-6-03); o índice de busca guarda a nota e o projeto depois da remoção do
membro e depois da exclusão do projeto (SEG-6-04). A baixa é o sino: projeto ou marco apagado,
ou membro removido, deixa pendências com o nome do projeto para quem não é mais membro
(SEG-6-06). O informativo é funcional, não vazamento: `[[ ]]` pendente e backlinks de nota de
cúpula só atravessam o **dono dos dados**, não a cúpula (SEG-6-07).

Recomendação: fechar SEG-6-01 e SEG-6-05 antes do fim da fase; SEG-6-02, SEG-6-03 e SEG-6-04 na
mesma rodada de correção, porque são a mesma classe (filho da nota e índice sem revalidação de
acesso). SEG-6-06 é uma limpeza pequena e SEG-6-07 pode ficar para a rodada de ajuste de links,
mas deve ser corrigido para a nota de cúpula cumprir a 4.5.

## 2. Tabela de achados

| Id       | Severidade  | Título                                                                                                                                          | Onde                                                                                                                                                                            | Estado                 |
| -------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| SEG-6-01 | Alta        | Blocos de banco de dados da nota de cúpula ignoram o papel: `viewer` dono dos dados escreve, removido lê e escreve e editor não dono recebe 404 | `packages/domain/src/services/note-databases.ts:236-258,280-318,666-670,805-811,844-958`; `apps/server/src/routes/note-databases.ts:109-156`                                    | confirmado por sonda   |
| SEG-6-02 | Média       | `GET/POST/DELETE /links` escrevem e leem vínculo de nota de cúpula sem o papel; `viewer` dono dos dados cria e removido lista e apaga           | `packages/domain/src/services/links.ts:59-83,85-140,142-155`; `packages/domain/src/registry.ts:279-288`; `apps/server/src/routes/core.ts:184-206,343-352`                       | confirmado por sonda   |
| SEG-6-03 | Média       | Arquivo citado por nota de cúpula mantém o atalho do próprio dono: `viewer` dono dos dados apaga o anexo e removido baixa o arquivo             | `packages/domain/src/services/files.ts:166-191,371-405`                                                                                                                         | confirmado por sonda   |
| SEG-6-04 | Média       | Busca não revalida acesso: membro removido continua achando a nota (com trecho do corpo) e o projeto; projeto apagado fica no índice do criador | `packages/domain/src/services/search.ts:119-127`; `pages-content.ts:1128`; `entities.ts:86-92`; `projects.ts:1218-1263`; `cupolas.ts:657-718`; `core.ts:132-134`                | confirmado por sonda   |
| SEG-6-05 | Alta        | Desfazer não revalida o papel nem o destino: removido desfaz marco, projeto reata tarefa de outra cúpula e cúpula apagada tranca a nota         | `packages/domain/src/services/activity.ts:120-170`; `packages/domain/src/entities.ts:505-520,584-612,784-815`; `packages/domain/src/services/tasks.ts:1424,614-630`             | confirmado por sonda   |
| SEG-6-06 | Baixa       | Apagar projeto/marco ou remover membro não limpa o sino dos outros: pendência com o nome do projeto fica para sempre e pode disparar            | `packages/domain/src/services/projects.ts:470-479,1232,1744`; `packages/domain/src/services/cupolas.ts:657-718`; `reminder-horizon.ts:908-930,981-1013`; `reminders.ts:362-394` | confirmado por sonda   |
| SEG-6-07 | Informativo | `[[ ]]` pendente e backlinks de nota de cúpula só atravessam o dono dos dados, não a cúpula; a 4.5 promete a cúpula                             | `packages/domain/src/services/page-links.ts:55-59,218-305,594-625`                                                                                                              | confirmado por leitura |

## 3. Achados

### SEG-6-01 (Alta): os blocos de banco de dados da nota de cúpula ignoram o papel

**Descrição.** O bloco `databaseBlock` grava campos e linhas em `note_db_fields` e
`note_db_rows`, filhos de `pages` listados na 3.2. A pista B4 passou `page_contents`,
`page_versions`, `attachments`, `taggings` e `links` por `resolvePageAccess`, mas
`NoteDatabasesService` ficou no desenho da fase 1: toda consulta usa `scoped(..., ctx.userId)`
e `requireDatabaseBlock` procura a página com `scoped(pages, userId)`
(`note-databases.ts:236-258,280-318`). O resultado tem os dois sentidos errados:

- **`viewer` dono dos dados escreve.** O papel da cúpula existe, mas nunca é consultado:
  `listFields` e `replaceFields` usam `ctx.userId` (`:666-670,805-811`) e as linhas também
  (`:844-958`). Um membro que o dono rebaixou a `viewer` continua substituindo campos e
  criando/alterando/apagando linhas do bloco.
- **Membro removido continua lendo e escrevendo.** `removeMember` tira a linha de
  `cupola_members`, mas `scoped(pages, userId)` acha a nota porque `pages.user_id` é o dono
  dos dados. `GET .../fields` responde `200 []` (não 404) e `POST .../rows` grava.
- **`editor` que não é dono dos dados recebe 404.** A consulta filtra `pages.user_id =
ctx.userId`; um editor que não criou a nota não acha a página e não consegue usar o bloco,
  embora a 4.5 mande `editor`/`owner` escrever conteúdo.

As rotas apenas repassam o `ctx` ao serviço (`apps/server/src/routes/note-databases.ts:109-156`),
então o defeito é 100% de autorização no domínio. Ele não depende de HTML nem do front: o papel
na tela pode esconder o painel, mas a rota aceita.

**Como reproduzir.** Sonda `nota-cupola.probe.test.ts`, com um usuário sintético que cria a
página, liga a nota a um projeto da cúpula e depois é rebaixado:

```
viewer dono dos dados -> PUT /pages/{nota}/databases/{bloco}/fields  -> 200 (esperado 403)
membro removido       -> GET /pages/{nota}/databases/{bloco}/fields -> 200 [] (esperado 404)
membro removido       -> POST /pages/{nota}/databases/{bloco}/rows  -> 201 (esperado 404)
editor não dono       -> GET /pages/{nota}/databases/{bloco}/fields -> 404 (esperado 200)
```

`npx vitest run test-support/seg6/nota-cupola.probe.test.ts --project node`: **8 de 8 falham**
(quatro de bloco de banco de dados, SEG-6-01; duas de vínculo, SEG-6-02; duas de arquivo,
SEG-6-03).

**Impacto.** É a matriz de papéis da 6.7 furada na nota inteira: quem só pode ler escreve, e
quem foi removido continua escrevendo. Em multiusuário, um membro removido altera o conteúdo
compartilhado depois de perder o acesso; hoje, o efeito já é o editor perder o bloco e o
`viewer`/removido ganhar escrita que a tela não oferece.

**Recomendação.** Trocar `requireDatabaseBlock`, `liveFields` e `liveRows` para receber o
`dataOwnerId` de `resolveLivePageAccess(db, ctx.userId, pageId, minimum)` — `read` nas leituras,
`write` em `replaceFields`/`createRow`/`updateRow`/`deleteRow`/`createField`/`deleteField`/
`reorderFields`. As linhas continuam com `note_db_fields.user_id = dataOwnerId`, como os outros
filhos; o ator não entra nessas tabelas. Teste de rota: `viewer` 403, removido 404 e editor não
dono 200 no `PATCH`/`PUT` do bloco.

### SEG-6-02 (Média): `/links` genérico escreve vínculo de nota sem o papel

**Descrição.** `LinksService.list/create/delete` (`links.ts:59-83,85-140,142-155`) usa
`scoped(links, ctx.userId)` e `registry.assertLinkable(db, ctx.userId, ...)`
(`registry.ts:279-288`), que só confere que a linha é do próprio usuário. `links` é um dos
filhos de `pages` da 3.2 e a 4.5 manda resolver o papel da cúpula. O `POST /links` aceita
`sourceType: 'page'` e `targetType: 'page'`; como a nota de cúpula pertence ao dono dos dados,
um `viewer` que é esse dono cria e apaga vínculo nela, e um membro removido lista e apaga os
vínculos que ficaram sob o `user_id` dele. O `GET /links?entityType=page&entityId=<nota>`
responde `200` ao removido, em vez de `404`. As rotas estão em `routes/core.ts:184-206,343-352`.

O caminho de `page-links` (`GET /pages/:id/backlinks`, `/outgoing`) está correto; o buraco é só
a rota genérica, que não passou pela pista B4.

**Como reproduzir.** Sonda `nota-cupola.probe.test.ts`:

```
viewer dono dos dados -> POST /links {sourceType:"page",sourceId:<nota>,targetType:"page",targetId:<outra>}
                       -> 201 (esperado 403)
membro removido       -> GET /links?entityType=page&entityId=<nota>
                       -> 200 com os vínculos (esperado 404)
membro removido       -> DELETE /links/{id} -> 200 (esperado 404)
```

**Impacto.** Escrita de conteúdo derivado da nota sem papel; em multiusuário, um removido altera
vínculos que os demais leem. O vínculo também pode guardar `meta` arbitrário (texto do usuário)
e aparece no histórico; não há execução nem leitura de nota de outra cúpula por aqui.

**Recomendação.** Em `LinksService`, quando a origem ou o destino for `page`, resolver
`resolvePageAccess` (leitura para listar, escrita para criar/apagar) e gravar/ler a linha com o
`dataOwnerId`, não com `ctx.userId`. A checagem de escrita deve valer também no `DELETE`, que
hoje só acha a linha pelo ator. Teste de rota com `viewer` e removido.

### SEG-6-03 (Média): arquivo da nota mantém o atalho do dono dos dados

**Descrição.** `authorizeFile` começa com `if (row.userId === ctx.userId) return`
(`files.ts:166-169`), antes de olhar as páginas que citam o arquivo. A 4.5 diz que
`GET /files/:id` e `/meta` de arquivo **citado por nota de cúpula** exigem leitura da página, e
`DELETE` exige escrita; o arquivo da nota nasce com `user_id = dataOwnerId`, então o atalho
devolve justamente o dono dos dados:

- `viewer` que é o dono dos dados apaga o anexo (o `DELETE` chega a `requireFile(..., 'write')`,
  mas `authorizeFile` retorna antes da checagem de papel);
- membro removido continua baixando `GET /files/{id}` e `/meta` porque a linha é dele,
  embora `GET /pages/{nota}` responda 404.

O `GET` de um membro que não é dono do arquivo funciona pela citação da página e está correto;
o `DELETE` de um `viewer` que não é dono também é 403 (o teste existente
`pages-cupola.test.ts:551` cobre esse caso, mas o arquivo é do editor, não do `viewer`).

**Como reproduzir.** Sonda `nota-cupola.probe.test.ts`:

```
dono dos dados envia anexo com pageId = nota
dono dos dados é rebaixado a viewer
DELETE /files/{id} -> 200 (esperado 403)
membro removido -> GET /files/{id} -> 200 com bytes (esperado 404)
```

**Impacto.** O `viewer` apaga conteúdo da nota; o removido baixa anexo (e capa) de uma nota que
não pode mais abrir. É o mesmo bypass de papel do SEG-6-01, no filho `files`.

**Recomendação.** Em `authorizeFile`, calcular primeiro `citingPageIds(row.id)`. Se houver
página citante, exigir `resolvePageAccess` com o mínimo pedido e **não** usar o atalho do
próprio dono; o atalho fica só para arquivo sem página citante. A capa entra pela mesma via
(`pages.cover_file_id` já está em `citingPageIds`). Teste com um arquivo enviado pelo dono dos
dados e o dono rebaixado a `viewer`.

### SEG-6-04 (Média): a busca guarda nota e projeto depois de perder o acesso

**Descrição.** `SearchService.query` só filtra `user_id` (`search.ts:119-127`); não pergunta
cúpula nem papel. O índice da nota é gravado com `dataOwnerId` (`pages-content.ts:1128`,
`entities.ts:86-92`), e o do projeto com o criador. Quando `CupolasService.removeMember`
(`cupolas.ts:657-718`) tira a linha de `cupola_members`, nada é tirado do índice. O membro
removido continua achando:

- a **nota** pelo título e pelo **trecho do corpo** (`snippet`), porque o documento da página
  está no índice do dono dos dados;
- o **projeto** pelo nome e descrição, porque o documento do projeto está no índice do criador.

O caso oposto também falha: `ProjectsService.remove` (`projects.ts:1218-1263`) usa retrato
explícito (`core.mutateWithActivity` só sincroniza quando `spec.snapshot` é nulo,
`core.ts:132-134`) e não chama `syncSearch`; apagar um projeto deixa o nome no Ctrl+K do
criador para sempre. `projectDeleteUndo.resync` (`entities.ts:614-622`) mostra que o caminho de
volta foi lembrado, mas o de ida não.

**Como reproduzir.** Sonda `busca-sino.probe.test.ts`:

```
membro cria nota "Nota da reforma" com corpo "segredo confidencial" e projeto "Reforma secreta"
dono remove o membro
GET /pages/{nota} -> 404 (correto)
GET /search?q=confidencial -> página com snippet "segredo confidencial" (esperado vazio)
GET /search?q=Reforma     -> projeto "Reforma secreta" e a nota (esperado vazio)

projeto criado por editor; dono apaga o projeto
GET /search?q=apagada -> projeto apagado (esperado vazio)
```

**Impacto.** Vazamento de conteúdo da nota (trecho do corpo) e do projeto para quem deixou de
ser membro, e resultado morto para o criador depois da exclusão. É a violação literal do foco
"o índice de busca não pode expor o conteúdo a quem não é membro".

**Recomendação.** (a) No `removeMember`, remover do índice do removido os documentos de páginas
de cúpula e projetos de cúpula de que ele não é mais membro — ou reindexar o usuário aplicando a
regra de acesso; (b) no `projects.remove`, chamar
`core.syncSearch(project.userId, 'project', id, null)` na mesma transação; (c) opcionalmente,
filtrar `search.query` por acesso para o índice nunca ser a única barreira. Teste de remoção e
de exclusão com o criador diferente do dono da cúpula.

### SEG-6-05 (Alta): o desfazer não revalida o papel nem o destino do retrato

**Descrição.** `ActivityService.undo` procura a entrada com `scoped(activityLog, ctx.userId)`
(`activity.ts:120-170`) e entrega o `beforeJson` ao manipulador. Nenhum manipulador novo
revalida o acesso atual: `writeRow` regrava pelo id sem `user_id` e sem cúpula
(`entities.ts:505-520`), o marco restaura por id (`:784-815`), o projeto restaura projeto,
nota, marcos, áreas e tarefas por id (`:584-612`). Três consequências confirmadas:

1. **Papel revogado.** Um editor exclui um marco, o dono o remove da cúpula e ele desfaz. O
   `sameSnapshot` do marco continua igual (o marco está apagado do mesmo jeito), então o
   manipulador regrava o marco e as tarefas; o marco volta para uma cúpula que ele não lê mais.
   `projects.get(removed)` já responde 404, mas `projects.get(owner)` passa a listar o marco de
   novo. O mesmo vale para tarefa (`taskDeleteUndo`), bloco (`eventDeleteUndo`), ordem de status,
   área e nota: todos usam retrato por id e a atividade é do ator.
2. **Tarefa de outra cúpula.** O dono da cúpula apaga um projeto; as tarefas vão para
   "Avulsas". Outro membro move uma dessas tarefas para um projeto de **outra** cúpula. O
   `projectDeleteSnapshot` atual lê as tarefas **do projeto apagado** (vazio), e o `afterJson`
   gravado na exclusão também era vazio; `sameSnapshot` passa. O `restore` então usa o
   `beforeJson` e faz `UPDATE tasks SET project_id = <projeto antigo>, milestone_id = ... WHERE
id = <tarefa>` (`entities.ts:602-612`), arrancando a tarefa da cúpula nova e devolvendo-a à
   antiga.
3. **Cúpula apagada.** O dono apaga o projeto (a nota volta a pessoal), apaga a cúpula (não há
   projeto vivo) e desfaz a exclusão do projeto. O retrato não guarda a cúpula, então o
   `restore` grava `projects.cupola_id` e `pages.cupola_id` apontando para a cúpula já
   apagada; `resolvePageAccess` não acha membro e a nota responde 404 até para o dono dos dados.

O roteiro de nota religada a outra cúpula **está protegido**: o retrato da página muda
`cupola_id` e o `sameSnapshot` responde 409 (sonda passou). O problema é o resto.

**Como reproduzir.** Sonda `undo.probe.test.ts`:

```
editor exclui marco; dono remove o editor; editor desfaz
  -> marco reaparece em projects.get(owner) (esperado 404/409 e marco ausente)

projeto P1 apagado; tarefa movida para projeto P2 de outra cúpula; dono desfaz P1
  -> tasks.get(tarefa).projectId volta a P1 (esperado P2 e 409)

projeto apagado; cúpula apagada; dono desfaz o projeto
  -> pages.get(dono) responde 404 "Página não encontrada" (esperado 409 e nota pessoal)
```

**Impacto.** Escrita em cúpula de que não se é mais membro; movimento de tarefa entre cúpulas
com o conteúdo indo para membros que não o viam; e nota inacessível por uma sequência de
desfazer. É exatamente o foco "o desfazer dos retratos novos não pode restaurar dados de outra
cúpula nem passar por cima do papel".

**Recomendação.** Antes de restaurar, revalidar o ator e o estado atual:
`resolveAccess` para projeto/status/marco/tarefa e `resolvePageAccess` para página/nota;
`projectDeleteUndo` só reata uma tarefa se ela ainda estiver em "Avulsas" (ou no mesmo projeto) e
com a revisão do retrato — qualquer divergência vira `409`, como no retrato da nota; e a
restauração do projeto exige cúpula e status vivos, com o mesmo 409. `cupolaMemberRemoveUndo`
tem o mesmo problema de reatar tarefas por id e deve compartilhar a checagem. O teste de
`transaction-guard` deve cobrir os três casos.

**Estado: corrigido.** O desfazer revalida o papel atual e o destino num ponto só, antes de
qualquer restauração: o caminho comum de `services/activity.ts` (`undo`) chama
`assertUndoDestination` (`entities.ts`) tanto para os retratos próprios da fase 6 quanto para as
linhas genéricas de projeto, status, marco, área e cúpula. Cada retrato resolve a cúpula de
destino e exige o papel da operação original (`owner` em projeto, status, cúpula e remoção de
membro; `editor` em marco e nota; `viewer` na área própria), recusa cúpula apagada e só reata a
tarefa que continua em "Avulsas" ou no projeto do retrato; o marco só recebe de volta a tarefa
que está em "Sem marco" (ou já no marco) do mesmo projeto. Qualquer divergência responde o 409
do desfazer e a transação não restaura nada. Testes em `projects.test.ts`: "membro removido não
desfaz o marco que apagou", "não reata a tarefa que foi para um projeto de outra cúpula" e "não
devolve o projeto para uma cúpula já apagada".

### SEG-6-06 (Baixa): o sino não é limpo para os outros membros

**Descrição.** `clearProjectReminders` usa `ctx` do ator (`projects.ts:470-479`), e
`projects.remove`/`removeMilestone` só chamam essa limpeza para quem executou a exclusão
(`:1232`, `:1744`). `CupolasService.removeMember` (`cupolas.ts:657-718`) não limpa nada do
removido. O horizonte só reconcilia item **lido** (`reminder-horizon.ts:1134-1173`) e lê apenas
projetos vivos de cúpulas de que a pessoa participa (`:908-930`), e marcos vivos de projetos
vivos (`:981-1013`). Logo:

- projeto apagado: as pendências dos **outros** membros não são lidas, não entram em `scanned`
  e nunca saem;
- marco apagado: as pendências dos outros membros ficam pelo mesmo motivo;
- membro removido: as pendências dele para o projeto/marco também não são lidas (ele não é mais
  membro) e ficam.

`reminders.list` filtra só `user_id` (`reminders.ts:362-394`), então o título continua na
lista e pode até disparar `reminders.fireDue` depois da remoção.

**Como reproduzir.** Sonda `busca-sino.probe.test.ts`:

```
editor na cúpula; projeto com dueDay 2027-01-20; horizonte cria 1 pendente "Reforma confidencial"
dono apaga o projeto
horizonte do editor -> 0 removidos; GET /reminders ainda devolve a pendente com o nome

o mesmo com membro removido -> "Reforma reservada" continua pendente
```

**Impacto.** Nome de projeto/marco apagado e de cúpula da qual a pessoa saiu continua visível no
sino e pode virar notificação. É integridade/limpeza, sem leitura de tarefa ou nota.

**Recomendação.** Criar uma limpeza por item que percorra todos os usuários (ou apagar as
pendências de `entity_type/entity_id` direto na transação da exclusão), chamar em
`projects.remove`, `removeMilestone` e `removeMember` (para as pendências do removido), e
incluir itens apagados no `scanned` do horizonte para a reconciliação não deixar lixo. Teste com
dois membros e com o removido.

**Estado: corrigido.** `RemindersService` ganhou `clearPendingForItemEverywhere` e
`clearPendingForUserItem` (`reminders.ts`), que apagam as pendentes do item para todos os
usuários — inclusive as já vencidas, porque projeto apagado ou fechado não dispara — na mesma
transação da escrita. `projects.remove`, o `update` que fecha, desliga o sino ou muda o prazo e
`removeMilestone`/`updateMilestone` limpam prazo e marcos de todos os membros; e
`cupolas.removeMember` limpa as pendências do removido nos projetos e marcos da cúpula. O
horizonte segue sem ler item apagado, mas já não sobra pendência para reconciliar. Testes em
`projects.test.ts`: "apagar o projeto limpa o aviso pendente dos outros membros (SEG-6-06)",
"fechar o projeto e apagar o marco limpam o aviso dos outros membros (SEG-6-06)" e "remover o
membro limpa o sino dele nos projetos da cúpula (SEG-6-06)".

### SEG-6-07 (Informativo): `[[ ]]` pendente e backlinks só atravessam o dono dos dados

**Descrição.** `sameClassPages` está correto (`page-links.ts:55-59`): nota pessoal só acha
pessoal e nota de cúpula só acha a mesma cúpula. Mas `resolvePendingLinks` procura candidatos
com `and(scoped(pages, userId), sameClassPages(access), ...)` (`:218-250`): `userId` é o dono dos
dados da origem, então uma pendência de `[[Nota da Carla]]` não resolve a nota da Carla, ainda
que ela seja da mesma cúpula. O `reconcile` do documento resolve por `pageId`/título sem esse
filtro (`:395-420`), por isso o autocomplete funciona; o que fica preso é a pendência digitada
antes de a nota existir. Do outro lado, `backlinks` filtra `mentionLink(userId)` com o
`dataOwnerId` da página de destino (`:594-625`); o vínculo escrito pela nota de outro membro
fica sob outro `user_id` e não aparece. Não há vazamento: a checagem de classe impede atravessar
pessoal/cúpula. É restrição a mais, contra a 4.5 ("`[[ ]]` de uma nota de cúpula resolve só
outras notas da mesma cúpula").

**Como reproduzir.** Por leitura: criar duas notas na mesma cúpula com donos de dados
diferentes, escrever `[[Título da outra]]` sem `pageId` e criar a outra nota depois; a
pendência fica pendente; os backlinks não aparecem na nota de destino.

**Impacto.** Funcional: links e backlinks entre membros da mesma cúpula não fecham. Nenhum
conteúdo é exposto por isso.

**Recomendação.** Na busca de candidatos de `resolvePendingLinks`, usar só
`sameClassPages(access)` (o `dataOwnerId` já está na classe pessoal); em `backlinks`, ler os
vínculos por `targetId` sem o filtro de `user_id` e filtrar as origens pela classe da página,
como já se faz com `pagesByIds`. Teste com dois donos de dados na mesma cúpula.

## 4. Testes obrigatórios da 6.7 e do foco da tarefa

| Item                                                                                              | Status           | Cobertura                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Não-membro em cúpula/projeto/status/marco/tarefa/página responde 404 em toda rota com id          | Parcial          | `cupolas.test.ts`, `projects.test.ts`, `project-statuses.test.ts`, `pages-cupola.test.ts` e as rotas `projects-security.test.ts:75` (5 arquivos, 56 testes) passam. As exceções estão em SEG-6-01/02/03 (filhos da nota) e no desfazer (SEG-6-05).                                     |
| `viewer` escrevendo projeto/tarefa/marco/status/bloco responde 403                                | Parcial          | Serviços: `projects.test.ts`, `tasks.test.ts`, `task-blocks.test.ts`, `project-statuses.test.ts`; rota: `task-blocks` recusa. Furado em SEG-6-01 (`viewer` dono dos dados escreve o bloco), SEG-6-02 (`links`) e SEG-6-03 (apaga anexo).                                               |
| `editor` apagando projeto/status ou mexendo em membros responde 403                               | Coberto          | `projects.test.ts`, `project-statuses.test.ts`, `cupolas.test.ts`; `projects-security.test.ts` cobre a matriz por serviço com usuário sintético.                                                                                                                                       |
| `owner` não pode ser removido nem rebaixado; pessoal não aceita membro nem exclusão               | Coberto          | `cupolas.test.ts` (removeMember/setRole/personal); sonda não encontrou caminho alternativo.                                                                                                                                                                                            |
| Nota: `viewer` lê e `editor`/`owner` escrevem conteúdo, versões, anexos, capa e export            | Parcial          | `pages-cupola.test.ts` (14 blocos, 17 testes) cobre página, conteúdo, versões, anexos, capa, tags,                                                                                                                                                                                     |
| export, lixeira e purga. O bloco de banco de dados (SEG-6-01), o `/links` genérico (SEG-6-02) e o |
| arquivo próprio do dono (SEG-6-03) ficam fora.                                                    |
| Lixeira/restauração/purga da nota só pelo `owner`                                                 | Coberto          | `pages-cupola.test.ts:321`; `pages.trash/restore/purge` usam `resolvePageAccess(...,'own')` (`pages.ts:1459-1579`) e `pages-content.ts:1138-1153`.                                                                                                                                     |
| Listas pessoais não mostram nota de cúpula                                                        | Coberto          | `pages.ts:1082-1216` filtra `isNull(pages.cupolaId)` em árvore, favoritos, recentes, caixa, lixeira e grafo; `pages-cupola.test.ts:419`; `graph` também recusa nota de cúpula (`page-links.ts:710-715`).                                                                               |
| Busca e atividade não expõem conteúdo a não-membro                                                | Falhou / Parcial | Atividade filtra `user_id` (`activity.ts:99-117`) e os retratos de nota são só metadados. A busca **não** revalida acesso: SEG-6-04, testado por sonda.                                                                                                                                |
| `pageId` de outra cúpula, com filhas, na lixeira ou já ligado é recusado                          | Coberto          | `projects.ts:867-897`; `projects.test.ts:278`, `projects-pages.test.ts:108,252`; `projects_page_uq` na 0013.                                                                                                                                                                           |
| `trash`/`purge` não apaga o projeto; `purge` desliga `projects.page_id`                           | Coberto          | `pages-cupola.test.ts:614`; `pages.ts:696-711` desliga inclusive projeto excluído logicamente; `pages-content.ts:638-759` purga filhos e histórico.                                                                                                                                    |
| Área da vida por membro; `PUT /projects/:id/area` não muda a do outro                             | Coberto          | `projects.test.ts` (área/filtro), `life-areas.test.ts` (apagar área do usuário), `projects.ts:925-980,1197-1216` grava só a linha do requester.                                                                                                                                        |
| `projectId`/`milestoneId` de outra cúpula responde 404                                            | Coberto          | `tasks.ts:810-825`, `task-blocks.ts:88-108`; `projects-security.test.ts:104`; testes de tarefa.                                                                                                                                                                                        |
| Bloco: calendário Google, `rrule`, dia inteiro, 600 min e 5 min recusados                         | Coberto          | `task-blocks.test.ts:169`; `events.ts:390-394` aplica `assertBlockShape` em toda edição; `task-blocks.ts:110-125,189-209`.                                                                                                                                                             |
| Bloco nunca vai ao Google (zero requisição)                                                       | Coberto          | `task-blocks.test.ts:301` (projeto, tarefa, bloco e edição; `pushed = 0`, `pendingOutbox = 0`, nenhum `POST/PATCH/DELETE` no Calendar); `events.ts:241-245` ignora `taskId` na fila e `tasks.ts:1551-1576` grava `origin: 'local'`.                                                    |
| Apagar tarefa apaga blocos e o desfazer devolve os dois                                           | Coberto          | `tasks.ts:1446-1461`; `task-blocks.test.ts` e `entities.ts:548-630`.                                                                                                                                                                                                                   |
| Status: último recusado, `moveTo` de outra cúpula 404 e `closed_at` recalculado                   | Coberto          | `project-statuses.test.ts`; `project-statuses.ts:357-415`; `run`/`reorder` com a lista inteira (`:417-444`).                                                                                                                                                                           |
| Exclusão de projeto: tarefas para Avulsas, nota pessoal e desfazer                                | Coberto / falha  | `projects.test.ts`/`projects-pages.test.ts` cobrem o caminho feliz; a sonda de SEG-6-05 mostra o desfazer reatando tarefa de outra cúpula e devolvendo nota para cúpula morta.                                                                                                         |
| Tetos e custo (20/20/50/200/100/50/1 000/62 dias/100 por página)                                  | Coberto          | `projects-security.test.ts:129-239` (100 → 400, 51º marco → 409, 1 001ª tarefa → 409); `projects.ts:1052-1059,1667,1345`; `project-statuses.ts:284`; `tasks.ts:832-841`; `LIMITS` em `common.ts:158-180`.                                                                              |
| Entrada estrita: datas, progresso, prioridade, papel, bloco 5–480 e `moveTo`                      | Coberto          | `projects.ts` (contratos), `tasks.ts`, `common.ts`; `projects-security.test.ts:191-239`; `projects.test.ts:915`; `tasks.test.ts`.                                                                                                                                                      |
| Nenhum nome de projeto/tarefa/nota/membro ou caminho em log                                       | Coberto          | Varredura de `logger.*` em projetos/cúpulas/nota/tarefa: nenhum; o horizonte loga só id em `reminder-horizon.ts:958-961,1037-1041`; `files` loga só evento.                                                                                                                            |
| Migração 0013 preserva dados e FKs; cúpula pessoal nasce uma vez                                  | Coberto          | `packages/db/src/migrate.test.ts:2348` (0013 sobre 0012 com dados de todas as áreas) e `:2901` (únicos parciais, semeadura idempotente, FKs); 56 testes de `migrate` + `export` + contratos verdes.                                                                                    |
| Front: sem `innerHTML`/`eval`, texto como texto, CSP igual, sem dependência nova                  | Coberto          | Varredura de `apps/web/src`, `packages/ui/src`, `packages/editor/src`: nenhum `innerHTML`/`dangerouslySetInnerHTML`/`eval` de produção (só asserts de teste); `git diff -- "*package.json" "*package-lock.json"` vazio; `security.ts` e CSP sem diff; `no-fixed-colors.test.ts` verde. |
| Papel na tela não substitui a checagem no servidor                                                | Falhou           | O front esconde ações por `myRole` (`page-view.tsx`, `detail-note.tsx`, board/detail), mas SEG-6-01/02/03 mostram que a rota aceita quando o serviço não revalida. O papel visual está correto; a barreira de servidor é que falta nesses filhos.                                      |

## 5. CSP

Texto exato, inalterado em `apps/server/src/security.ts:44-49` (e afirmado por
`apps/server/src/security.test.ts`):

```
default-src 'self'; script-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

**Continua idêntica à da fase 5.** `git diff 2986e7a..HEAD -- apps/server/src/security.ts` vem
vazio; `Permissions-Policy` também. A fase 6 não injeta `<style>`: os arquivos de
`apps/web/src/pages/projects` não têm `style=`, `<style>`, `#RRGGBB`, `rgb(` ou `hsl(`, e o
`no-fixed-colors.test.ts` varre `apps/web`/`packages/ui`. O único `style` que aparece em nota é
a cor da capa da fase 1 (`page-view.tsx:1103,1292`), já coberta por `style-src-attr`; o diff da
fase não acrescentou nenhum. A grade do FullCalendar continua com o hash do elemento vazio. O
download de anexo de nota usa a CSP de conteúdo do usuário (`sandbox`), como na fase 1, e
`connect-src 'self'` continua fechado. Nenhuma dependência entrou (`package.json` e
`package-lock.json` sem diff em toda a fase).

## 6. O que foi atacado e resistiu

### 6.1 Entrada (6.1)

- **Contratos**: `projectCreateInputSchema`/`projectUpdateInputSchema` são `strictObject`;
  `#RRGGBB` não entra (paleta fechada), ícone é emoji único ou nome `[a-z0-9-]+`, prioridade e
  tipo de status em lista fechada, `manualProgress` inteiro 0–100, `due_day < start_day` recusado,
  nome/descrição sem `\p{Cc}`, dia com regex **e** calendário (2026-02-30 → 400). O serviço
  repete a conferência (`projects.ts:566-599`).
- **Campos calculados** não entram: `progress`, `tasksOpen`, `isOverdue`, `closedAt`, `status`
  objeto, `lifeAreaId` de outra pessoa e papel não existem nos schemas de escrita; a revisão só
  vem em `baseRevision` (409 com `details.currentRevision`).
- **Tarefas e blocos**: subtarefa com projeto/marco é recusada no contrato e no serviço; marco
  sem projeto é recusado; `milestoneId` de outro projeto 404; bloco fora de 5–480 min, `endAt`
  antes do início, dia atravessado, calendário Google, `rrule`, dia inteiro e 600 min recusados
  (`tasks.ts`, `task-blocks.ts`, `events.ts:390-394`); `taskId` não existe no `POST /events`
  genérico (só na saída de detalhe).
- **Cúpulas e status**: nome 1–80/1–40 sem controle, papel em lista fechada, `kind` fixo e
  recusado no `PATCH`; `moveTo` id válido; `PUT /projects/statuses/order` exige a lista exata.

### 6.2 Isolamento e papéis (6.2)

- **Projeto, status, marco, tarefa, agenda e overview**: `resolveAccess` (`projects.ts:508-523`)
  e `requireCupola` (`:482-502`) são o único caminho. Não-membro recebe 404; `viewer` lê;
  `editor` cria/edita; `owner` apaga projeto/status e mexe em membros. `create` exige `editor`,
  `remove` exige `owner`, marcos exigem `editor` (`:1024,1103,1198,1219,1639,1687,1730`).
  `get/tasks/agenda/progress` usam `viewer`; `overview` varre só as cúpulas em
  `cupola_members`.
- **Cúpulas**: `requireCupola` devolve 404 para não-membro e a cúpula pessoal do dono sempre
  `owner`; `rename/remove/setRole/removeMember/addMember` exigem `owner`, recusam a pessoal e o
  rebaixamento/remoção do dono (`cupolas.ts:538-752`). `addMember` é só domínio/teste, como a
  2.1 manda.
- **Tarefas de projeto**: `loadLive` confere `editor` para escrever e `viewer` para ler, e a
  tarefa avulsa de outro usuário é 404 (`tasks.ts:715-737`); `move` usa o grupo
  `(parent, projeto, marco)` e confere `beforeId` no grupo (`:1467-1536`); tarefa de projeto de
  outro membro aparece para o membro, mas "Hoje" e calendário continuam `scoped(userId)`.
- **Ids de outra cúpula**: status, projeto, marco, `areaId`, `cupolaId` e `projectId` de outro
  dono respondem 404; `projects-security.test.ts:75` cobre sete rotas e o contraste do marco de
  outro projeto; as sondas de papel não acharam caminho de id alheio nos serviços de projeto.
- **Área da vida**: `setArea` grava só a linha de `(project, ctx.userId)`; `assertOwnArea` 404
  para área alheia; `life-areas` apaga só as linhas do dono da área; a sonda não encontrou
  leitura da área do outro.

### 6.3 Nota, conteúdo, anexos, links e lixeira (4.5/6.3)

O resolvedor único `resolvePageAccess` (`page-access.ts:79-105`) está no lugar certo em:

- **Página e conteúdo**: `pages.get`, `update`, `move`, `trash`, `restore`, `purge`,
  `attached`, `exportMarkdown` (`pages.ts:1218-1579`); `saveContent` usa `write` e `dataOwnerId`
  (`pages-content.ts:1055-1057`); `purge` exige `own` e usa `crossOwner` para desligar itens de
  qualquer membro (`pages.ts:1552-1573`).
- **Versões**: list/get `read`, create/restore/session-end `write`, linhas em `dataOwnerId`
  (`page-versions.ts:633,654,660,686,732,768`).
- **Tags**: `taggingOwner` usa `resolvePageAccess` (leitura/escrita) e grava no dono dos dados
  (`tags.ts:91-102,196-210`).
- **Anexo/capa**: upload com `pageId` exige `write`, arquivo e anexo nascem com `dataOwnerId`
  (`files.ts:221-224,266-293`); a leitura de arquivo de outro dono passa pela página, e a
  exclusão exige `write` — **ressalva** no atalho do próprio dono, SEG-6-03.
- **Links de página**: `reconcile`/`outgoing`/`backlinks`/`link-targets` usam a classe da nota
  (pessoal × cúpula) e nunca atravessam; `link-targets` com `cupolaId` exige membro
  (`page-links.ts:55-59,423-425,594-625,838-868`). O `/links` genérico é o furo (SEG-6-02).
- **Lixeira**: `resolveLivePageAccess` faz leitura de página na lixeira 404; o projeto mostra
  "nota na lixeira" por `noteOf`; `trash/restore/purge` exigem `own`; `emptyTrash` filtra
  `cupola_id is null` e não toca nota de cúpula (`pages.ts:1459-1573`).
- **Listas pessoais**: árvore, favoritos, recentes, caixa, lixeira e grafo filtram
  `isNull(pages.cupolaId)`; `attached` usa `ctx.userId` nos itens pessoais e só acrescenta o
  projeto ligado (`pages.ts:1076-1216,1575-1580`).
- **Busca**: a nota é indexada no dono dos dados (`pages-content.ts:1128`); a falha é não
  revalidar na remoção (SEG-6-04). A atividade filtra ator e não guarda documento
  (`activity.ts:99-117`, `pages-content.ts:419-461`).

### 6.4 Google e blocos (6.4)

- **Bloco sempre local**: `tasks.createTimeBlock` exige `editor`, escolhe calendário local
  (`task-blocks.ts:110-170`), grava `origin: 'local'`, `task_id` e `task_occurrence_at`
  (`tasks.ts:1539-1580`); `assertBlockShape` em toda edição recusa Google, dia inteiro,
  `rrule` e janela fora de 5–480 (`task-blocks.ts:189-209`; `events.ts:390-394`).
- **Fila do Google**: `events.ts:241-245` retorna antes de enfileirar quando `row.taskId !==
null`, mesmo que o calendário vire espelho depois; `POST /events` não aceita `taskId`.
- **Prova**: `task-blocks.test.ts:301` conecta o fake do Google, roda a jornada (projeto,
  tarefa, bloco, edição), verifica `pushed = 0`, nenhum `pendingOutbox` e nenhum
  `POST/PATCH/DELETE` no caminho de Calendar. O teste passou.
- **Recorrência no bloco**: recusada por `assertBlockShape`; o bloco nasce sem `rrule`.

### 6.5 Tetos, consultas e custo (6.5)

- **Tetos**: 20 cúpulas, 20 membros, 50 status, 200 projetos, 100 por cúpula, 50 marcos, 1 000
  tarefas de primeiro nível, uma área por membro/projeto, uma nota por projeto, um projeto por
  nota, agenda de 62 dias, 100 itens por página; estourar responde 409
  (`projects.ts:1052-1059,1667`; `project-statuses.ts:284`; `tasks.ts:832-841`;
  `common.ts:158-180`). `projects-security.test.ts:129-239` cobre 100/101, 50/51 e 1 000/1 001.
- **Consultas**: quadro/lista leem agregados com `GROUP BY` e índice de projeto
  (`projects.ts:247-320`), sem carregar tarefas; `overview` faz poucas consultas por cúpula,
  não por projeto; `allTasks` pagina por cursor estável (`:1375-1488`); `agenda` corta em 1 000
  itens e 62 dias; `readMany` de metas de projeto usa consultas em lote
  (`goals/sources.ts:970-1039`).
- **Listas sem paginação**: quadro/list/arquivo/status/membros são curtos por teto (200/200/50/20);
  a visão Tarefas é a única lista grande e pagina.
- **Nada de conteúdo em log**: nenhum `logger` em projetos/cúpulas/tarefas/nota; o horizonte
  loga id e o job de arquivos loga só evento.

### 6.6 CSRF, Origin, sessão e conteúdo (6.1)

- As rotas novas ficam na pilha global: Host allowlist, `Origin`, `Sec-Fetch-Site`, CSRF
  (`X-Cupula-Request`), `content-type` JSON, teto de corpo, sessão e `423` de cofre bloqueado.
  `projects-security.test.ts:242-306` prova sessão, CSRF e Origin no bloco e na leitura; o teste
  global `security.test.ts` (1087) cobre as escritas da fase e passou com as novas rotas.
- **Sem multipart novo**: a fase 6 não lê arquivo; o upload existente continua restrito a
  `/api/v1/files` com o teto da fase 1/5. Nenhuma exceção de caminho foi acrescentada.

### 6.7 Front, CSP e XSS (6.6/7)

- **Sem `innerHTML`/`dangerouslySetInnerHTML`/`eval`/`new Function`** de produção em
  `apps/web`, `packages/ui` e `packages/editor`: a varredura só encontra `innerHTML` em asserts
  de teste. Nome de projeto, tarefa, marco, cúpula e nota vão como nó de texto; os cartões,
  listas e detalhes usam `<bdi>` (`project-card.tsx:55,100`, `tasks-row.tsx:65`, etc.).
- **Sem `<style>` e sem cor fixa** nos arquivos novos: `grep` por `style=`, `#RRGGBB`, `rgb(` e
  `hsl(` em `pages/projects` vem vazio; `no-fixed-colors.test.ts` cobre `apps/web` e
  `packages/ui`. O `style` da capa é da fase 1 e usa `coverColor`, não hex livre.
- **Papel na tela**: a nota usa `page.myRole` para esconder título/editor/versão/anexo/capa/
  lixeira (`page-view.tsx`, `detail-note.tsx`), e o board/detalhe escondem ações de `viewer`.
  Isso **não** substitui o servidor; as falhas SEG-6-01/02/03 mostram onde a tela esconde e a
  rota aceita.
- **CSP**: idêntica, sem diretiva ou host novo; `connect-src 'self'` fechado.
- **Dependências**: nenhuma nova (`package.json`/`package-lock.json` sem diff).

### 6.8 Migração 0013 e backup (3.3/I10)

- **Dados preservados**: `migrate.test.ts:2348` aplica 0013 sobre 0012 com tarefa/subtarefa,
  recorrente, conclusões, eventos locais/Google, rotinas, notas com conteúdo, versões, anexos,
  capa, tags e `[[ ]]`, metas `manual`/`habit`/`finance` com check-ins/marcos/contas e finanças;
  confere contagem, ids, `revision`, FKs, `pages.cupola_id` nulo nas antigas e `tasks.project_id`
  nulo.
- **Cúpula pessoal uma vez**: backfill `not exists` + `cupolas_personal_uq`; `seedPersonalCupola`
  é idempotente (`projects-seed.ts:20-67`), chamado no `setup`/abertura (`vault.ts:1159-1163`);
  `migrate.test.ts:2901` confere a semeadura repetida e os únicos parciais (pessoal, dono,
  membro, projeto-por-nota, área por membro).
- **FKs coerentes**: `tasks.project_id`/`milestone_id`, `events.task_id`, `pages.cupola_id`,
  `goals.project_id`, `project_member_areas`; a reconstrução de `tasks` usa
  `defer_foreign_keys` e a de `goals` faz o vaivém de `goal_checkins`, `goal_milestones` e
  `goal_finance_accounts` (0013:196-335).
- **Exportação/importação**: as tabelas novas entram no dump genérico; `export.test.ts` cobre
  as linhas e os filhos da página; a importação restaura e reindexa. Não há tabela operacional
  nova na exportação.

## 7. Herdados e riscos aceitos

- **SEG-2-01** (custo agregado do feed) continua; a fonte `projects` e o horizonte de projeto
  consomem o mesmo orçamento de candidatos.
- **Retrato da atividade**: `project_delete` e `cupola_member_remove` guardam projeto, nota
  (metadados), marcos, áreas e vínculos de tarefa; o `activity_log` fica no banco cifrado e sai
  na exportação a pedido, como fases 1–5. O conteúdo da nota não entra no retrato (só a linha de
  `pages`), e a edição de conteúdo é a tabela de versões.
- **Multiusuário**: o app é de um usuário; o isolamento é exercitado com usuário sintético no
  mesmo banco, sem sessão. SEG-6-01/02/03/05 só aparecem nesse cenário hoje; com um usuário, o
  efeito visível é o `viewer`/removido sintético e o desfazer que não revalida.
- **Bidi**: a nota e o projeto usam `<bdi>` nas listas e cartões; não há achado novo de bidi.
  O único `style` de nota é a cor da capa da fase 1.
- **`SECURITY.md` não foi atualizado** com a linha da fase 6 na tabela de relatórios nem com os
  riscos novos. É pendência de quem fecha a fase, não achado de código; esta auditoria só podia
  criar `docs/seguranca/fase-6.md`.
- **`docs/medicoes/fase-6.md`** foi citado no contrato (F3), mas não existe nesta árvore; os
  números de custo não foram medidos por esta auditoria. Não entra como achado de segurança.

## 8. Fora do escopo de segurança (pendências de implementação)

Não entram na contagem nem na régua; ficam registrados porque afetam o critério de pronto.

1. **`[[ ]]` de nota de cúpula**: a pendência e os backlinks só atravessam o dono dos dados
   (SEG-6-07). É funcional, mas a 4.5 promete a cúpula; corrigir junto do SEG-6-02, que mexe no
   mesmo serviço.
2. **Testes da nota não cobrem os blocos de banco de dados**: `note-databases.test.ts` é da fase
   1 e não exercita `cupola_id`; `pages-cupola.test.ts` cobre conteúdo/versões/anexos/tags, mas
   não `note_db_fields`/`note_db_rows`. Os testes de `/links` genérico também não têm caso de
   cúpula. As sondas mostram o buraco; os testes de regressão devem entrar na correção.
3. **Nenhum `npm run build`, `npm run e2e` ou suíte inteira** foi rodado, como a tarefa pediu.
   O typecheck dos dois lados passou; a árvore não foi compilada para `dist`.
4. **`test-support/seg6/`** era uma pasta descartável de sondas, apagada no fim. Os cofres
   ficaram em `os.tmpdir()` e foram fechados; nenhuma sonda usou a pasta `data/` nem a porta 4317.

## 9. Sondas exploratórias

Ficaram em `test-support/seg6/` durante a auditoria e foram **apagadas** no fim (a opção
escolhida foi apagar; os casos valem como teste de regressão, mas não podem ficar vermelhos no
repositório antes da correção). A pasta das sondas é a única dentro do repositório, porque a
`include` do Vitest não alcança `%TEMP%`; **todos os dados** — cofre, banco, blobs e arquivos de
importação — ficaram em `os.tmpdir()`, via `openVault()`/`rawHandle()`, e a pasta foi apagada no
`afterEach`. Cada teste abriu um cofre com usuário sintético no mesmo banco.

| Sonda                       | O que cobre                                                                                                                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nota-cupola.probe.test.ts` | Bloco de banco de dados: `viewer` dono escreve, removido lê/escreve, editor não dono 404; `/links` genérico: `viewer` cria e removido lista/apaga; arquivo: `viewer` apaga e removido baixa |
| `undo.probe.test.ts`        | Removido desfaz exclusão de marco; desfazer projeto reata tarefa de outra cúpula; desfazer projeto depois de apagar a cúpula tranca a nota; nota religada em outra cúpula → 409             |
| `busca-sino.probe.test.ts`  | Ctrl+K depois da remoção (nota com trecho do corpo e projeto); projeto apagado no índice do criador; sino depois de apagar projeto e depois de remover membro                               |

Resultado: **3 arquivos, 16 testes, 15 falham** (reproduzindo os achados) e **1 passa** (o 409
da nota religada a outra cúpula, que já está correto). Os testes de bloco/Google e de migração
não foram repetidos nas sondas porque a suíte existente já os cobre e passou.

## 10. Verificações

Execução em 19/11/2026, na árvore limpa em `c3b7fb4`:

- `npx vitest run packages/domain/src/services/cupolas.test.ts packages/domain/src/services/projects.test.ts packages/domain/src/services/project-statuses.test.ts packages/domain/src/services/pages-cupola.test.ts packages/domain/src/services/page-access.test.ts --project node`:
  **5 arquivos, 56 testes, verdes** (7,2 s).
- `npx vitest run packages/domain/src/services/task-blocks.test.ts packages/domain/src/services/note-databases.test.ts packages/domain/src/services/files.test.ts packages/domain/src/services/page-versions.test.ts packages/domain/src/services/pages-content.test.ts packages/domain/src/services/search.test.ts --project node`:
  **6 arquivos, 139 testes, verdes** (11,9 s).
- `npx vitest run packages/domain/src/services/reminder-horizon.test.ts packages/domain/src/services/tasks.test.ts --project node`:
  **2 arquivos, 79 testes, verdes** (10,9 s).
- `npx vitest run packages/db/src/migrate.test.ts packages/db/src/export.test.ts packages/contracts/src/projects.test.ts packages/contracts/src/cupolas.test.ts --project node`:
  **4 arquivos, 56 testes, verdes** (2,6 s), incluindo 0013 e exportação.
- `npx vitest run apps/server/src/routes/projects.test.ts apps/server/src/routes/projects-security.test.ts apps/server/src/routes/projects-pages.test.ts apps/server/src/routes/projects-integration.test.ts apps/server/src/routes/cupolas.test.ts --project node`:
  **5 arquivos, 35 testes, verdes** (10,3 s).
- `npx vitest run apps/server/src/routes/pages.test.ts apps/server/src/routes/page-links.test.ts apps/server/src/routes/page-export.test.ts apps/server/src/routes/note-databases.test.ts apps/server/src/routes/tasks.test.ts apps/server/src/security.test.ts --project node`:
  **6 arquivos, 158 testes, verdes** (13,4 s).
- `npx vitest run apps/web/src/pages/notes/cupola-note.test.tsx apps/web/src/pages/projects/detail-note.test.tsx apps/web/src/pages/projects/board.test.tsx apps/web/src/pages/projects/tasks.test.tsx apps/web/src/router.test.tsx apps/web/src/no-fixed-colors.test.ts --project web`:
  **6 arquivos, 412 testes, verdes** (8,3 s).
- `npx vitest run test-support/seg6/... --project node`: **3 arquivos, 16 testes, 15 falham**,
  conforme SEG-6-01 a SEG-6-06; a sonda passou no 409 da nota religada.
- `npx tsc -p tsconfig.json --noEmit`: **passou** (depois de apagar as sondas).
- `npx tsc -p tsconfig.web.json --noEmit`: **passou**.
- `npx prettier --write docs/seguranca/fase-6.md`: aplicado depois deste texto.
- `npx eslint docs/seguranca/fase-6.md`: não há regra para Markdown no `eslint.config.js`;
  responde "File ignored because no matching configuration was supplied", como nas fases 2–5.
- As sondas e os cofres foram apagados; nenhum arquivo do repositório foi alterado além deste
  relatório e das sondas descartáveis; nenhum `git add`/`commit`/`checkout` foi executado.

## 11. Arquivos lidos

Integralmente: `docs/contratos/fase-6.md`; `docs/seguranca/fase-5.md`;
`packages/contracts/src/{projects,cupolas}.ts`; `packages/domain/src/services/{page-access,cupolas,projects,project-statuses,task-blocks,note-databases,links,page-links,files,tags,search,activity,reminders,reminder-horizon}.ts`;
`packages/domain/src/{entities,core,registry}.ts`; `packages/db/drizzle/0013_projects.sql`;
`packages/db/src/projects-seed.ts`; `apps/server/src/routes/{projects,cupolas,note-databases,core}.ts`;
`apps/web/src/pages/notes/page-view.tsx` (diff e pontos de papel); `apps/web/src/pages/projects/project-card.tsx`;
`apps/web/src/pages/calendar/task-schedule.tsx` e `calendar-shell.tsx` (bloco local).

Consultados por trechos, assinaturas ou busca: `packages/contracts/src/{tasks,events,goals,agenda,reminders,notes,pages,common,settings}.ts`;
`packages/db/src/schema/{projects,cupolas,notes,agenda,goals}.ts`; `packages/db/src/{export,migrate}.ts`;
`packages/domain/src/services/{pages,pages-content,page-versions,events,events-occurrences,tasks,goals,life-areas,exporter,vault,index}.ts`;
`packages/domain/src/goals/sources.ts`, `projects/{progress,roles,status,blocks,goal-source}.ts`;
`packages/domain/src/agenda/providers/{projects,tasks}.ts`; `packages/domain/src/backup.test.ts`,
`security-fixes.test.ts`, `migrate.test.ts`, `pages-cupola.test.ts`, `projects.test.ts`,
`cupolas.test.ts`, `task-blocks.test.ts`, `note-databases.test.ts`, `files.test.ts`;
`apps/server/src/{app,security,http,env,test-helpers}.ts`;
`apps/server/src/routes/{pages,page-links,page-export,page-versions,files,tasks,events,agenda,goals,*.test}.ts`;
`apps/web/src/pages/{projects,notes,calendar,home}/**` (nomes e asserções);
`apps/web/src/api/{projects,cupolas,notes}*.ts`; `apps/web/src/fake-api.ts`; `vitest.config.ts`.

## 12. Status depois das correções

No fechamento da auditoria ainda **não havia** rodada de correção; este relatório é a linha de
base. O estado de cada achado depois das correções fica nas subseções abaixo (12.1 é a pista
FX1), no molde da seção 12 de `docs/seguranca/fase-5.md`, com o teste que reproduzia o defeito.

### 12.1 Pista FX1: páginas da nota de cúpula (SEG-6-01 a SEG-6-04 e SEG-6-07)

Data: 19/11/2026. Os quatro achados de nota foram corrigidos **pela causa**, usando o resolvedor
único `services/page-access.ts`; nenhuma segunda checagem de página foi criada. A tabela de
status da linha de base continua acima como registro; o estado de agora é o desta tabela.

| Id       | Estado    | Correção / teste                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEG-6-01 | Corrigido | `NoteDatabasesService` resolve a página por `resolveLivePageAccess` em `requireDatabaseBlock`: leitura em `listFields`/`listRows`, escrita em `replaceFields`/`createField`/`updateField`/`renameField`/`deleteField`/`reorderFields`/`createRow`/`updateRow`/`deleteRow`. Campos e linhas leem e gravam com o `dataOwnerId` de `pages.user_id`; as rotas não mudaram (já repassam o `ctx`). `viewer` dono dos dados recebe 403, removido 404 e `editor` não dono usa o bloco. Teste `note-databases-cupola.test.ts`.                                                                                                                 |
| SEG-6-02 | Corrigido | `LinksService.list/create/delete` resolvem a ponta de página por `resolveLivePageAccess` (leitura na lista, escrita em criar/apagar) e gravam a linha no dono dos dados — da origem ou, sem origem página, do destino. Removido lista e apaga com 404 e `viewer` dono dos dados recebe 403. Teste `links-cupola.test.ts`.                                                                                                                                                                                                                                                                                                             |
| SEG-6-03 | Corrigido | `authorizeFile` calcula primeiro as páginas que citam o arquivo; havendo citação, o papel da página manda e o atalho do próprio dono vale só para arquivo sem página citante. `viewer` dono dos dados não apaga e removido não baixa nem lê o metadado. Teste `files-cupola.test.ts`.                                                                                                                                                                                                                                                                                                                                                 |
| SEG-6-04 | Corrigido | `SearchService.query` filtra o resultado pela mesma porta de acesso: nota por `resolveLivePageAccess`, projeto pela cúpula viva de `cupolaRoleOf`. Membro removido deixa de achar a nota (com trecho do corpo) e o projeto, e o projeto apagado sai do Ctrl+K do criador sem depender de `syncSearch` na exclusão. Teste `search-cupola.test.ts`.                                                                                                                                                                                                                                                                                     |
| SEG-6-07 | Corrigido | `backlinks` lê os vínculos por `targetId` sem o filtro de `user_id` e filtra as origens pela classe da página; `resolvePendingLinks` procura candidatos só por `sameClassPages`, resolve a pendência pelo dono dos dados da origem e confere a classe da origem; `attachNote` chama `resolvePendingLinks` ao converter a página em nota de cúpula, então a nota ligada ao projeto já fecha as pendências do título, sem depender de rename ou de nova gravação da origem. Backlink entre membros (resolvido, pendente e nota criada depois) e pendência resolvida no vínculo do projeto funcionam. Teste `page-links-cupola.test.ts`. |

**Verificação da pista.** `npx vitest run` nos testes novos e nos existentes da área:
`note-databases-cupola`, `links-cupola`, `files-cupola`, `search-cupola`, `page-links-cupola`,
`note-databases`, `files`, `search`, `page-links` — **9 arquivos, 111 testes, verdes**. Regressão
de domínio (`pages`, `pages-content`, `pages-cupola`, `pages-attached`, `page-access`,
`page-versions`, `tags`, `notes-integration`, `cupolas`, `projects`, `exporter`) — **10 arquivos,
129 testes, verdes**. Rotas (`core`, `pages`, `page-links`, `note-databases`, `pages-attached`,
`page-export`, `projects`, `projects-pages`, `projects-security`, `cupolas`) — **10 arquivos, 79
testes, verdes**. `npx tsc -p tsconfig.json --noEmit` passou; `prettier` e `eslint` aplicados nos
arquivos alterados. Nenhuma rota de servidor mudou: `/links` e `note-databases` já chamavam o
serviço com o `ctx`, então a matriz de papéis fica nos testes de serviço, como em
`projects-security.test.ts` (o usuário sintético não tem sessão de navegador). O único ponto em
`services/projects.ts` (fora da posse inicial, liberado depois de a FX2 fechar) é a chamada de
`resolvePendingLinks` no fim de `attachNote`.
