# Revisão de código — Fase 3 (Integração Google Calendar)

Data: 16/11/2026. Escopo: tudo o que entrou na fase 3 — `git log --oneline 0b9c1d0..HEAD` e `git diff 0b9c1d0..HEAD --stat`, do contrato (`0b9c1d0`) ao `3926e28` (`feat: jobs, integracao e fiacao do motor do Google (fase 3, B6)`): pacotes `contracts` (`google.ts`, `meta.origin`), `crypto` (subchave `tokens`, `sealSecret`/`openSecret`), `db` (migração `0009`, tabelas do Google, `google_sync_hash`), `domain` (módulos puros `google/*`, serviços `google-accounts`, `google-sync-pull`, `google-sync-push`, `google-conflicts`, `google-mirror`, `google-jobs`, ajustes em eventos/calendários/agenda/vault), `server` (rotas do Google, callback e exceção de `Host`/`Origin`, `env`), `web` (cliente, hooks, fake-api, Configurações › Integrações, Calendário) e `test-support` (servidor falso e guarda de rede). Contrato de referência: `docs/contratos/fase-3.md`; decisão 12 em `PROGRESSO.md`. A auditoria de segurança da fase (`docs/seguranca/fase-3.md`) e o QA não existem no intervalo; segurança só é registrada aqui quando nasce de um defeito de correção.

Base: `0b9c1d0` (contrato) até `3926e28` (`HEAD`). Nenhum arquivo do repositório foi alterado por esta revisão além deste relatório. Os testes rápidos rodaram em `packages/domain/src/__revisao-temp.test.ts`, com o servidor falso do Google (sem rede real) e pasta temporária, e o arquivo foi apagado ao fim; o diretório de trabalho ficou limpo.

Legenda de estado: **confirmado** (reproduzido em teste rápido ou verificado no plano de consulta), **provável** (verificado por leitura, sem reprodução), **sugestão** (melhoria, não defeito).

## 1. Resumo

Veredito: **a fundação da integração está sólida, mas o motor ainda tem um caminho de escrita que desfaz uma ação do dono e pontos cegos de erro.** O lado "Google é hostil" foi levado a sério: o cliente HTTP fecha redirecionamento, limite de corpo, ids e logs; o cofre ganhou subchave própria com AAD por linha; a exceção do callback em `Host`/`Origin` é a mais estreita possível; a puxada congela parâmetros, grava o `syncToken` só no fim e preserva a fila no `410`; a fila coalesce, o `PATCH` só manda os campos nossos e o hash do conteúdo é o mesmo nos dois lados (verificado: duas voltas sem mudança = zero escrita).

O problema principal é a **série que deixa de repetir**: o serviço de eventos aceita `rrule: null`, o envio monta o corpo sem `recurrence`, a opção `clearRecurrence` existe e só é usada em teste — e o Google continua com a regra. A próxima puxada traz a série de volta, então a ação do dono é desfeita em silêncio (teste rápido reproduziu). Em volta disso, há **dois caches de access token** (serviço de contas e motor) que não se invalidam na desconexão: a primeira rodada depois de reconectar manda um token já revogado, o push inteiro falha e o erro de conta do push é engolido (`PushOutcome.accountError`/`onAccountError` sem consumidor), sem aviso no sino nem `reconnect_required`. Fecham a lista de correção: `410` no `PATCH` de ocorrência vira erro permanente, `412` de ocorrência fica com "local sempre vence" sem registro, a puxada sobrescreve edição local de ocorrência com fila pendente, e o modo espelho não tem saída (regra consertada no Google duplica; série apagada deixa fantasmas).

A tela cumpriu os estados da 7.3 e a acessibilidade básica (nada só em ícone, `aria-live`, foco preso, tokens e i18n), mas a linha da 7.4 para **série em modo espelho está morta**: `googleMirrorOf` devolve sempre `kind: 'event'` e a data local, então o aviso "Série com regra fora do formato da Cúpula" e o `409` explicado nunca aparecem. O `502` usa `invalid_state` em vez de um código fechado do Google (o teste fixa esse comportamento), e `GET …/conflicts` tem rota e hook sem nenhuma tela.

| Prioridade | Quantidade |
| ---------- | ---------- |
| Alta       | 1          |
| Média      | 9          |
| Baixa      | 12         |
| **Total**  | **22**     |

Resultado dos comandos (rodados nesta revisão, na base `3926e28`):

| Comando                                                            | Resultado                                                                                                                       |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`                                                | ok (exit 0), incluindo `tsconfig.web.json` e `e2e/tsconfig.json`                                                                |
| `npx vitest run packages/domain`                                   | ok: 50 arquivos, 803 testes, 32,4 s                                                                                             |
| `npx vitest run` (suíte inteira, 1ª rodada)                        | **falhou**: 185 arquivos, 4 testes falharam / 2 688 passaram, 140,8 s (3 arquivos com falha)                                    |
| `npx vitest run` (suíte inteira, 2ª rodada)                        | **falhou**: 2 testes falharam / 2 690 passaram, 187,0 s (`integrations.test.tsx` e `calendar.test.tsx`)                         |
| `npx vitest run apps/web`                                          | **falhou**: 51/53 arquivos, 782 testes passaram, 2 falharam (`settings/integrations.test.tsx` e `settings/calendar.test.tsx`)   |
| `npx vitest run apps/web/src/pages/settings/integrations.test.tsx` | ok: 11 testes, 4,3 s — as mesmas falhas não se reproduzem isoladas                                                              |
| teste rápido fora da suíte                                         | `packages/domain/src/__revisao-temp.test.ts`, 4 sondas (3 casos + 1 complementar), arquivo temporário removido ao fim (ver 1.1) |
| `npx eslint docs/revisao/fase-3.md`                                | 0 erros; 1 aviso ("File ignored because no matching configuration"): o ESLint do projeto não cobre Markdown                     |
| `npx prettier --write docs/revisao/fase-3.md`                      | executado; `--check` no arquivo passa depois da formatação                                                                      |

### 1.1 Sondas do teste temporário

| Caso | O que fazia                                                                                                               | Resultado                                                                                                                                                                                           |
| ---- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A    | `keepEvents=false` → reconectar → rodada: a varredura não apaga o evento no Google (o tombstone não é varrido)            | passou: nenhum `DELETE`; `fake.getEvent` continua existindo. A varredura usa `scoped()`, que filtra `deleted_at`                                                                                    |
| B    | Cancelar uma ocorrência, enviar, desfazer a exceção e rodar de novo: o `EXDATE` sai do Google                             | passou: a exceção apagada não envenena o hash (o `scoped()` do `liveExceptions` filtra), e o `PATCH` seguinte remove o `EXDATE`                                                                     |
| C    | Série importada, `events.update({ rrule: null })`, rodada: remover a repetição na Cúpula limpa a `recurrence` no Google   | **falhou**: o mestre continua com `RRULE:FREQ=DAILY;COUNT=5` — REV-3-01                                                                                                                             |
| D    | Sonda complementar: enfileirar o estado de um evento e reconectar (mesmo fluxo do push) e observar o token usado no envio | O `DELETE` saiu com o access token `test-access-3` no cabeçalho `Authorization` (revogado; os válidos eram 4 e 5) e a conta continuou `connected`, com `last_error_code` nulo — REV-3-02 e REV-3-03 |

## 2. Tabela de achados

| Id       | Prioridade | Título                                                                                                       | Local                                                                                                                                                           | Estado     |
| -------- | ---------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| REV-3-01 | Alta       | Série que deixa de repetir não limpa a `recurrence` no Google (`clearRecurrence` nunca usado)                | `packages/domain/src/services/google-sync-push.ts:1128-1144`; `services/google-conflicts.ts:177-189`; `google/map.ts:170-178,889-893`; `google/map.test.ts:537` | confirmado |
| REV-3-02 | Média      | Dois caches de access token; desconectar não invalida o do motor e a rodada pós-reconexão usa token revogado | `services/google-accounts.ts:285-292,1235`; `services/google-jobs.ts:230-237,469-487,713-717`; `vault.ts:1020-1031`                                             | confirmado |
| REV-3-03 | Média      | Erro de conta no push é engolido: `accountError`/`onAccountError` sem consumidor                             | `services/google-sync-push.ts:114,149-152,596-621,1347-1361`; `services/google-jobs.ts:244-252,632-639`                                                         | confirmado |
| REV-3-04 | Média      | `410` no `PATCH` de ocorrência é classificado como `sync_token_expired` e vira falha permanente              | `services/google-sync-push.ts:1029-1036,596-621`; `google/errors.ts:100-105`                                                                                    | provável   |
| REV-3-05 | Média      | `412` de ocorrência resolve "local sempre vence", sem regra do mais recente nem registro de conflito         | `services/google-sync-push.ts:1037-1071`; `services/google-conflicts.ts:513-601`                                                                                | provável   |
| REV-3-06 | Média      | Puxada aplica instância/override da série por cima de edição local com fila pendente                         | `services/google-sync-pull.ts:1009-1057,1140-1168`                                                                                                              | provável   |
| REV-3-07 | Média      | Modo espelho não tem saída: regra consertada no Google duplica e série apagada deixa ocorrências fantasmas   | `services/google-mirror.ts:518-611,690-806,923-942`                                                                                                             | provável   |
| REV-3-08 | Média      | A linha de série em modo espelho da 7.4 nunca aparece: `kind` sempre `event` e data local em vez da remota   | `apps/web/src/pages/calendar/google-mirror-mark.tsx:26-43`; `pages/calendar/event-dialog.tsx:281,452-461,671-672,760-762`                                       | confirmado |
| REV-3-09 | Média      | `502` do Google usa `invalid_state`, perdendo o código fechado que a tela traduz                             | `apps/server/src/routes/google.ts:270-284`; `routes/google.test.ts:305-323`                                                                                     | confirmado |
| REV-3-10 | Baixa      | `GET …/conflicts` e o hook existem, mas nenhuma tela mostra os conflitos resolvidos                          | `apps/web/src/api/google-hooks.ts:70-77`                                                                                                                        | confirmado |
| REV-3-11 | Baixa      | Item com erro permanente na fila não gera aviso e some de `pendingPushes`                                    | `services/google-sync-push.ts:613-620`; `services/google-jobs.ts` (sem consumidor)                                                                              | provável   |
| REV-3-12 | Baixa      | Rodada parcial não reencadeia em 30 s: `recordSuccess` sempre empurra o poll para +5 min                     | `services/google-jobs.ts:450-459,653-660,775`                                                                                                                   | provável   |
| REV-3-13 | Baixa      | Adoção por `iCalUID` cai em `items[0]` quando o id não é encontrado                                          | `services/google-sync-push.ts:640-658`                                                                                                                          | provável   |
| REV-3-14 | Baixa      | Série recém-descoberta em modo espelho só aparece no job diário; a rodada que a descobriu não materializa    | `services/google-jobs.ts:656-659`; `services/google-mirror.ts:62-65`                                                                                            | provável   |
| REV-3-15 | Baixa      | `link_url` editado na Cúpula não vai ao Google e é sobrescrito pelo pull seguinte                            | `google/map.ts:859-900`; `services/google-sync-pull.ts:389-459,800-847`                                                                                         | provável   |
| REV-3-16 | Baixa      | Código morto: redação sem uso, docstring pendurada no fim de `google-jobs.ts`, APIs só de teste              | `google/redact.ts:1-51`; `services/google-jobs.ts:909-912`; `services/google-mirror.ts:1061`; `services/google-sync-pull.ts:1458`                               | confirmado |
| REV-3-17 | Baixa      | `fake-api` diverge do servidor na desconexão e na contagem de calendários somente leitura                    | `apps/web/src/test/fake-api.ts:1243-1245,4206`                                                                                                                  | confirmado |
| REV-3-18 | Baixa      | Cartão sem `.env` não tem link para o README (7.3); o teste fixa a ausência                                  | `apps/web/src/pages/settings/google-card.tsx:134-141`; `google-card.test.tsx:94`                                                                                | confirmado |
| REV-3-19 | Baixa      | Desconectar conta eventos já excluídos logicamente na mensagem de contagem                                   | `services/google-accounts.ts:1239-1252,1345`                                                                                                                    | provável   |
| REV-3-20 | Baixa      | Suíte instável sob carga: `integrations.test` e `calendar.test` estouram o `findBy` padrão em rodada cheia   | `apps/web/src/pages/settings/integrations.test.tsx:24-39`; `settings/calendar.test.tsx:16`                                                                      | confirmado |
| REV-3-21 | Baixa      | Barra lateral oferece "Apagar" em calendário-espelho, que sempre responde `409`                              | `apps/web/src/pages/calendar/calendar-sidebar.tsx:320-328`; `services/calendars.ts:279-290`                                                                     | confirmado |
| REV-3-22 | Baixa      | Access token da resposta do Google não tem teto nem validação de formato                                     | `google/oauth.ts:199-230`                                                                                                                                       | provável   |

## 3. Detalhe dos achados

### REV-3-01 — Série que deixa de repetir não limpa a `recurrence` no Google (`clearRecurrence` nunca usado) (Alta, confirmado)

**Local:** `packages/domain/src/services/google-sync-push.ts:1128-1144` (`processUpsert` monta `eventBody` sem `clearRecurrence`), `services/google-conflicts.ts:177-189` (`EventBodyOptions`), `google/map.ts:170-178,889-893` (a opção existe em `toRemoteEventBody`), `google/map.test.ts:537` (só o teste passa `clearRecurrence: true`). O caminho local que aceita limpar a regra: `services/events-occurrences.ts:621-625` e o diálogo em `apps/web/src/pages/calendar/calendar-shell.tsx:510`.

**Problema:** reproduzido no caso C. Uma série importada do Google, ao ser editada para "não repetir" (`events.update` com `rrule: null`), entra na fila e o envio faz `PATCH` **sem** `recurrence` — `PATCH` mescla e o Google preserva a regra antiga. O estado local fica evento único e o remoto continua série. A puxada seguinte traz `RRULE` de volta e o dono vê a repetição voltar (e continua recebendo as ocorrências no Google). O `clearRecurrence` que resolveria isso é código morto: só o teste unitário o usa. Além disso, `pushExceptions` retorna cedo quando `series.rrule === null` (`google-sync-push.ts:1083-1085`), então as exceções antigas da série ficam no banco e no Google.

**Por que importa:** é a ação inversa de criar uma série, oferecida pelo editor de recorrência; o app confirma a edição e desfaz no ciclo seguinte sem dizer nada. O hash (`recurrence: []` nos dois lados) nem percebe diferença no corpo, o que torna o defeito invisível para o teste de "duas voltas".

**Correção:** quando `event.googleEventId !== null && event.rrule === null`, mandar `clearRecurrence: true` (corpo com `recurrence: []`) no `PATCH` e limpar/encerrar as exceções locais da série na mesma transação da escrita. Teste de integração: importar série, editar para não repetir, rodar, conferir `recurrence` ausente no servidor falso e que uma segunda rodada não traz a regra de volta.

### REV-3-02 — Dois caches de access token; desconectar não invalida o do motor e a rodada pós-reconexão usa token revogado (Média, confirmado)

**Local:** `packages/domain/src/services/google-accounts.ts:285-292` (o `Map` do serviço de contas) e `:1235` (só esse `Map` é limpo na desconexão); `services/google-jobs.ts:230-237` (o `Map` do motor), `:469-487` (`accessToken`), `:713-717` (`dispose`); `vault.ts:1020-1031` (`close()` chama só `googleAccounts.dispose`, que limpa só o cache do motor).

**Problema:** há dois caches independentes e duas rotinas de refresh (`google-accounts.ts:568-614` e `google-jobs.ts:469-525`), cada um com a sua margem e o seu tratamento de erro. A desconexão limpa apenas o cache do serviço de contas; o do motor sobrevive com um access token que o `revoke` acabou de invalidar no Google. Na sonda D: depois de desconectar e reconectar, o envio saiu com o access token `test-access-3` no cabeçalho `Authorization` (token revogado; o servidor falso só conhecia 4 e 5) e falhou com `401`. O `pull` da mesma rodada, ao receber `401`, força a renovação e conserta o cache — mas o `push` já tinha abortado a rodada inteira.

**Por que importa:** o caminho normal "desconectar para arrumar, editar um evento importado offline (`keepEvents: true`), reconectar e sincronizar" atrasa todos os envios em uma rodada e, no caso de um push isolado, pode falhar sem nenhum sinal (REV-3-03). A duplicação em si já custa caro: duas regras de validade, dois tratamentos de `invalid_grant`, dois lugares para zerar no `close()`.

**Correção:** um cache só (o do motor, injetado no serviço de contas como `accessToken(ctx, accountId, forceRefresh?)`), e `disconnect`/`close` chamando o mesmo `dispose`. Enquanto forem dois, `disconnect` precisa limpar o cache do motor e o teste de reconexão deve afirmar que o primeiro envio usa o token novo.

### REV-3-03 — Erro de conta no push é engolido: `accountError`/`onAccountError` sem consumidor (Média, confirmado)

**Local:** `packages/domain/src/services/google-sync-push.ts:114` (campo), `:149-152` (opção), `:596-621` (`handleGoogleError` marca `state.accountError` e encerra a linha) e `:1347-1361` (chama `onAccountError` e devolve `accountError`); `services/google-jobs.ts:244-252` (o motor cria o push **sem** `onAccountError`) e `:632-639` (`runOnce` ignora `push.accountError`).

**Problema:** confirmado na sonda D: um `401` no `DELETE` interrompeu o push, mas a conta continuou `connected`, `last_error_code` nulo, nenhum aviso no sino e o `runOnce` seguiu como se nada tivesse acontecido. O contrato 4.3/6.7 diz que `auth` pós-renovação e `insufficient_permissions` são de conta: `reconnect_required` + notificação. O campo `accountError` existe, o gancho existe e nenhum dos dois é ligado. Um `insufficient_permissions` em item (por exemplo, permissão retirada de um calendário) vira `account`, para a rodada, mas a linha é retentada na rodada seguinte sem recuo e sem explicação na tela.

**Por que importa:** o sino é o único caminho previsto para o dono saber que a conta parou (I14), e esta é uma das falhas que mais precisam dele. O silêncio também esconde a causa do atraso do REV-3-02.

**Correção:** em `createGoogleMotor`, passar `onAccountError: (ctx, accountId, code) => reportAccountError(ctx, accountId, code)` ao push; e, como cinto, em `runOnce`, depois do push, tratar `push.accountError` do mesmo jeito (o gancho cobre o caminho síncrono, o retorno cobre o teste e o futuro chamador direto).

### REV-3-04 — `410` no `PATCH` de ocorrência é classificado como `sync_token_expired` e vira falha permanente (Média, provável)

**Local:** `packages/domain/src/services/google-sync-push.ts:1029-1036`: só `404` (ou `400` sintetizado) cai no modo autônomo; `410` desce para `handleGoogleError`. `google/errors.ts:100-105` classifica **todo** `410` como `sync_token_expired`; `google-sync-push.ts:596-621` trata isso como permanente e faz `markDone` com `last_error_code`.

**Problema:** o `410` de `events.patch`/`events.delete` significa "o evento não existe mais", não "o `syncToken` expirou" (essa é a leitura de `events.list`). Numa ocorrência cuja instância foi apagada no Google, o envio deveria cair no modo autônomo (`EXDATE` + evento próprio), como no `404`; em vez disso a linha da fila morre como erro permanente, a edição local nunca chega ao Google e o código gravado mente sobre a causa. A próxima puxada traz a ocorrência de volta do Google, então o desfecho é o pior dos dois lados: o local acha que editou e o remoto não sabe.

**Correção:** no `pushOverride`, tratar `404` e `410` igual (modo autônomo) e, no `delete`/`patch` de série, já tratados, manter; separar a classificação: `410` em `events.list` → `sync_token_expired`; em `events.get/patch/delete` → `not_found`/`remote_deleted`. Teste no servidor falso apagando a instância e relendo a fila.

### REV-3-05 — `412` de ocorrência resolve "local sempre vence", sem regra do mais recente nem registro de conflito (Média, provável)

**Local:** `packages/domain/src/services/google-sync-push.ts:1037-1071`: no `412`, refaz `GET`, adota o `etag` e reenvia o mesmo corpo; nada passa por `conflicts.resolve` (que existe em `services/google-conflicts.ts:513-601`) nem por `calendar_sync_conflicts`/`activity_log`.

**Problema:** o contrato 2.6 fixa a regra do mais recente para **todo** conflito, inclusive `412` ("Um `412` por item por rodada, no máximo: depois de resolver, o `etag` está novo"), com registro e log. Para ocorrência de série, o código decide local por definição: se o Google alterou a ocorrência depois da última sincronização, a versão remota é sobrescrita em silêncio. O dono não vê "o Google venceu" na tela nem em Atividades, e o `GET …/conflicts` não registra nada.

**Correção:** no `412` da exceção, chamar o resolvedor com `localUpdatedAt` da série/da exceção e `remoteUpdatedAt` do `GET`; se o remoto vencer, aplicar a instância remota e fechar a fila; se o local vencer, adotar o `etag` e registrar. Teste com `updated` remoto posterior ao local.

### REV-3-06 — Puxada aplica instância/override da série por cima de edição local com fila pendente (Média, provável)

**Local:** `packages/domain/src/services/google-sync-pull.ts:1009-1057` (`applyInstanceToMaster` faz `insert`/`update` da exceção e sobe a revisão, sem olhar a fila) e `:1140-1168` (`applyPage` aplica todas as instâncias depois da página).

**Problema:** a regra "o que o dono acabou de editar sobrevive" (2.5/R5, 2.6) vale para o evento e para a reconciliação (`hasPendingOutbox` em `applyToExisting`), mas não para exceções: uma ocorrência editada localmente ("só este") e ainda pendente é sobrescrita pela instância que o Google devolver, sem conflito e sem fechar/atualizar a linha da fila. Como o `push` vem antes do `pull` na rodada, o caso exige uma edição entre rodadas ou um envio que ficou para depois — mas o dano é a edição local perdida, que é justamente o que o conflito deveria proteger.

**Correção:** antes de aplicar uma instância, `hasPendingOutbox(eventId)` → pular e contar; se a exceção local tiver `googleEventId` (identidade própria), entrar na regra do mais recente (`google-conflicts`). Teste: editar a ocorrência localmente, deixar a fila pendente, aplicar o `RemoteEvent` e conferir que a exceção local sobrevive e a fila continua.

### REV-3-07 — Modo espelho não tem saída: regra consertada no Google duplica e série apagada deixa ocorrências fantasmas (Média, provável)

**Local:** `packages/domain/src/services/google-mirror.ts:518-611` (`registerSeries` só insere/atualiza), `:690-806` (`refreshSeriesRow`), `:923-942` (`removeMissingOccurrences` só mexe nas ocorrências). Não existe nenhum `softDelete`/`delete` em `calendarMirrorSeries` — a tabela só cresce (confirmado por varredura).

**Problema:** (a) se o dono conserta a regra no Google (passa a caber na gramática), a puxada importa a série como `event` normal **e** a linha de espelho continua ativa; o job diário segue materializando as mesmas ocorrências, que aparecem duplicadas na grade para sempre. (b) se a série é apagada no Google, `GET …/instances` responde `404`, `recordSeriesError` grava o código e a rodada segue, mas as ocorrências materializadas ficam vivas e o job diário repete o erro indefinidamente. Não há caminho de volta para "série suportada" nem de limpeza.

**Correção:** ao registrar uma série que a gramática agora aceita, apagar logicamente a linha de espelho e as ocorrências materializadas sem fila pendente; no `404` de `instances`, fazer o mesmo (tombstone da série e remoção das cópias), com registro em `activity_log`. Teste para os dois lados.

### REV-3-08 — A linha de série em modo espelho da 7.4 nunca aparece: `kind` sempre `event` e data local em vez da remota (Média, confirmado)

**Local:** `apps/web/src/pages/calendar/google-mirror-mark.tsx:26-43`: `googleMirrorOf` devolve `{ kind: 'event', updatedAt: event.updatedAt }` e o comentário diz que o contrato "ainda não expõe" `google_recurring_event_id` — mas ele expõe desde a B6 (`packages/contracts/src/events.ts:262-268`; o serviço preenche em `services/events.ts:264-272`). Em `pages/calendar/event-dialog.tsx:281`, `mirrorInstance = mirror?.kind === 'instance'` é sempre falso; por isso os blocos das linhas 452-461, 671-672 e 760-762 (aviso "Série com regra fora do formato da Cúpula", escopos de série e texto de exclusão próprio) são código morto na prática.

**Problema:** o contrato 7.4/2.8 promete, no diálogo de uma ocorrência materializada, o aviso e os escopos "só este/este e os próximos" desabilitados com explicação; hoje a ocorrência é apresentada como evento importado comum, o editor de repetição fica habilitado e "este e os próximos" só falha depois, no `409` do servidor (`google-mirror.ts:1050-1059`). A data mostrada como "Última alteração" é a **local**, não `externalUpdatedAt`, então a informação da 7.4 também está errada.

**Correção:** `googleMirrorOf(detail)` deve receber `Pick<EventDetail, 'origin' | 'updatedAt' | 'externalUpdatedAt' | 'googleRecurringEventId'>`, devolver `kind: detail.googleRecurringEventId === null ? 'event' : 'instance'` e `updatedAt: detail.externalUpdatedAt ?? detail.updatedAt`; atualizar o teste de `google-mirror-mark` (hoje fixa `kind: 'event'`) para os dois casos.

### REV-3-09 — `502` do Google usa `invalid_state`, perdendo o código fechado que a tela traduz (Média, confirmado)

**Local:** `apps/server/src/routes/google.ts:270-284` (`translateGoogle`): qualquer `GoogleApiError` vira `HttpError(502, 'invalid_state', error.message)`; `routes/google.test.ts:305-323` afirma exatamente `error.code === 'invalid_state'`.

**Problema:** o contrato 5.1 pede `502` "Google fora (código fechado)" para `GET …/calendars`, e a tela traduz **treze** códigos (`google-status-line.tsx:27-58`). Com `invalid_state`, um `rate_limited`, `network` ou `insufficient_permissions` do Google vira a mesma resposta genérica: o front não consegue dizer "o Google pediu para esperar" nem "conecte de novo", e a resposta perde a única informação que o contrato queria fechada. O `error.message` é a mensagem de domínio (segura), então não há vazamento — o problema é o código.

**Correção:** estender o envelope/erro HTTP com um campo `code` do Google (ou mapear para um código de `ERROR_CODES` que carregue o original em `details.googleCode`) e usar o `GoogleErrorCode` na resposta; o teste passa a afirmar `rate_limited`/`network` em vez de `invalid_state`.

### REV-3-10 — `GET …/conflicts` e o hook existem, mas nenhuma tela mostra os conflitos resolvidos (Baixa, confirmado)

**Local:** `apps/web/src/api/google-hooks.ts:70-77` (`useGoogleConflicts`) — nenhum import em `apps/web/src` fora do próprio arquivo e do teste; a seção de Configurações (`integrations.tsx`) e a linha de status (`google-status-line.tsx`) não leem conflitos.

**Problema:** a rota `GET …/conflicts`, o schema e o hook existem e são testados, mas o dono nunca vê "3 conflitos resolvidos, o Google venceu em 2" (2.6). O status só mostra o último erro e a contagem de envios pendentes. É o mesmo padrão do REV-2-17: contrato atendido na API, ausente na tela.

**Correção:** um bloco curto no cartão (ou linha de status) com a contagem da semana e o vencedor, usando o hook que já existe; invalidar em `useSyncNow`.

### REV-3-11 — Item com erro permanente na fila não gera aviso e some de `pendingPushes` (Baixa, provável)

**Local:** `packages/domain/src/services/google-sync-push.ts:613-620`: o comentário diz que "a notificação única é do job (B6)", mas `markDone` grava `done_at` + `last_error_code` e nenhum código lê essa linha depois (`google-jobs.ts` não consulta a fila por erro); `google-accounts.ts:334-341` conta só `done_at is null`.

**Problema:** um `400 invalid` num item cumpre "sem retentativa", mas o dono não é avisado (2.5 pede notificação única) e o item desaparece de qualquer contagem. O `last_error_code` fica no banco como diagnóstico sem caminho para a tela.

**Correção:** o job de poll (ou o fim da rodada) consulta linhas resolvidas com `last_error_code` recente e chama `notifyError` uma vez por código; ou o push recebe um `onItemError` que o motor liga no aviso.

### REV-3-12 — Rodada parcial não reencadeia em 30 s: `recordSuccess` sempre empurra o poll para +5 min (Baixa, provável)

**Local:** `packages/domain/src/services/google-jobs.ts:450-459` (`recordSuccess` grava `nextAttemptAt = agora + pollIntervalMs`) e `:653-660` (`runOnce` marca `partial` e chama `summarize`, que chama `recordSuccess` sem distinguir).

**Problema:** o contrato 4.3 diz "o job reencadeia o que sobrou (`next_attempt_at = agora + 30 s`), sem perder nada". Com a primeira sincronização de um calendário grande ou um orçamento estourado, a próxima rodada só acontece em 5 minutos, mesmo com `full_sync_page_token` guardado. A `partial` fica registrada no status, mas o trabalho não acelera.

**Correção:** `recordSuccess`/`summarize` recebem `partial` e, nesse caso, gravam `nextAttemptAt = agora + 30_000`; e `createGoogleSyncPollJob` devolve `nextRunAt = agora + 30_000` quando a rodada não terminou (hoje devolve sempre `+ pollIntervalMs`, `google-jobs.ts:775`). Teste: rodada que para no orçamento deixa a conta e o job vencendo em 30 s.

### REV-3-13 — Adoção por `iCalUID` cai em `items[0]` quando o id não é encontrado (Baixa, provável)

**Local:** `packages/domain/src/services/google-sync-push.ts:640-658`: `page.items.find((item) => item.iCalUID === iCalUid) ?? page.items[0]`.

**Problema:** o `409 duplicate` é tratado como "o evento já está lá com o mesmo `iCalUID`", mas a adoção aceita **qualquer** primeiro item da página. Se o Google devolver uma lista inesperada (ou um proxy/bug), o id local é ligado ao evento errado e o `PATCH` de convergência sobrescreve um evento de terceiro. O contrato fala em "adota o `id` existente"; não em adotar o primeiro da lista.

**Correção:** exigir o `iCalUID` igual; sem ele, `invalid_request`/retry e nunca `PATCH` cego. Teste no servidor falso com uma página sem o id esperado.

### REV-3-14 — Série recém-descoberta em modo espelho só aparece no job diário; a rodada que a descobriu não materializa (Baixa, provável)

**Local:** `packages/domain/src/services/google-jobs.ts:656-659` (`refreshMirrors` só quando `runOptions.mirrors === true`; `syncNow`/poll não passam) e `services/google-mirror.ts:62-65` (o comentário do B5 diz "e por uma rodada que acabou de descobrir espelho novo").

**Problema:** a primeira puxada que encontra uma série fora da gramática só registra a linha; as ocorrências só entram na agenda no `google.mirror_refresh` (1×/dia). Quem tem uma série horária no Google não a vê na Cúpula no dia da conexão, embora o contrato diga que ela "aparece na agenda" com a limitação.

**Correção:** no fim da rodada, se `stats.mirrors > 0`, chamar `mirrorService.refreshMirrors` (com o mesmo `deadline`) para as séries recém-registradas, ou materializar a série no `registerSeries` com o orçamento do job.

### REV-3-15 — `link_url` editado na Cúpula não vai ao Google e é sobrescrito pelo pull seguinte (Baixa, provável)

**Local:** `packages/domain/src/google/map.ts:859-900` (`toRemoteEventBody` não tem `link_url` no corpo), `services/google-sync-pull.ts:389-459` (`localSignature`/`remoteSignature` comparam `linkUrl`) e `:800-847` (`updateEvent` grava `linkUrl` do mapeamento).

**Problema:** o campo é editável no diálogo (`event-dialog.tsx:575-604`) e entra no hash de "mesmo conteúdo" da puxada, mas não no corpo enviado. Um link digitado num evento importado nunca chega ao Google; depois do push (que fecha a fila), a próxima incremental mapeia `hangoutLink` (nulo, se não for Meet) e sobrescreve o link local. O mesmo vale para um Meet que o dono apague localmente: o pull o traz de volta.

**Correção:** decidir explicitamente a dona do campo. Se for do Google, deixar o campo somente leitura no diálogo para evento importado e tirá-lo do `localSignature`; se for local, guardar em coluna própria (o `PATCH` não tem como enviar) e não sobrescrever na leitura. Registrar a decisão no contrato.

### REV-3-16 — Código morto: redação sem uso, docstring pendurada no fim de `google-jobs.ts`, APIs só de teste (Baixa, confirmado)

**Local:** `packages/domain/src/google/redact.ts:1-51` (`redactToken`/`redactErrorText` só aparecem no próprio teste; o logger do cliente monta `{status, code, attempt}` e não usa a função); `services/google-jobs.ts:909-912` (um `/** ... */` descrevendo "recalcula o `google_sync_hash` gravado depois de uma escrita local" sem função abaixo — o arquivo termina aí); `services/google-mirror.ts:1061-1084` (`enqueueOccurrence` só é chamado em teste; produção usa `findMirror` + `pushService.enqueue`) e `services/google-sync-pull.ts:1458-1525` (`applyRemoteEvent` só é chamado em teste).

**Problema:** o contrato 6.4 chama `redactToken` de "redação obrigatória", mas ela não está no caminho de nenhum log/erro. A docstring pendurada promete um recálculo de hash que ninguém faz (o hash só é recalculado no envio e na puxada). Os dois métodos públicos só existem para teste e divergem do caminho real, o que convida a próxima pessoa a usá-los e criar um segundo caminho.

**Correção:** ligar `redactToken` em `redactErrorText` no logger/erro do job (ou remover e ajustar o contrato); remover a docstring pendurada; decidir se `enqueueOccurrence`/`applyRemoteEvent` são API de verdade (e então usá-los nos serviços) ou apagar; um teste de "método sem consumidor" como o REV-1-14 evita a reincidência.

### REV-3-17 — `fake-api` diverge do servidor na desconexão e na contagem de calendários somente leitura (Baixa, confirmado)

**Local:** `apps/web/src/test/fake-api.ts:4206` responde sempre `{ events: 0 }` na desconexão, ignorando `keepEvents`/eventos importados; `:1243-1245` conta `readOnly` só como `reader`/`freeBusyReader`, enquanto o servidor conta `accessRole !== 'owner'` (`services/google-accounts.ts:663-666`), o que inclui `writer`/`writerWithoutPrivateAccess`.

**Problema:** a tela é testada contra uma API que não se comporta como a real: a contagem de importados no aviso de desconexão nunca é exercitada (o teste de 412 usa `api.forced` justamente para contornar), e o cartão pode mostrar "1 somente leitura" onde o servidor mostraria 2. É a mesma classe do REV-2-06: duplo de teste que aceita o que o servidor recusa ou devolve outro número.

**Correção:** fazer o fake remover/contar os eventos com `origin='google'` dos espelhos conforme `keepEvents` e alinhar o `readOnly` à regra do servidor; um teste comparando o corpo do fake com o schema/rota evita a próxima divergência.

### REV-3-18 — Cartão sem `.env` não tem link para o README (7.3); o teste fixa a ausência (Baixa, confirmado)

**Local:** `apps/web/src/pages/settings/google-card.tsx:134-141` mostra o texto `README.md` como `<code>`, sem `<a>`; `apps/web/src/pages/settings/google-card.test.tsx:94` afirma `queryByRole('link', { name: /README/ })` nulo.

**Problema:** a 7.3 pede "o trecho numerado da seção 10 e link para o README". O texto explica onde está, mas num app local o usuário não tem como clicar; o teste trava a ausência como se fosse requisito.

**Correção:** transformar `README.md` em link para a seção (`#google-calendar-opcional` ou o arquivo no projeto) e inverter a asserção do teste.

### REV-3-19 — Desconectar conta eventos já excluídos logicamente na mensagem de contagem (Baixa, provável)

**Local:** `packages/domain/src/services/google-accounts.ts:1239-1252` seleciona os eventos importados dos espelhos **sem** `isNull(events.deletedAt)` e `:1345` devolve `events: imported.length`.

**Problema:** um evento importado que já foi apagado (tombstone) entra na contagem de "412 eventos mantidos/apagados". O contrato 2.11 fala em "apagar 412 eventos importados" (os vivos); a tela mostra um número maior do que o que realmente será apagado/ficará. Não há dano de dados — os `UPDATE … deletedAt` são idempotentes — mas a confirmação mente.

**Correção:** filtrar `isNull(events.deletedAt)` na leitura e testar com um importado já excluído.

### REV-3-20 — Suíte instável sob carga: `integrations.test` e `calendar.test` estouram o `findBy` padrão em rodada cheia (Baixa, confirmado)

**Local:** `apps/web/src/pages/settings/integrations.test.tsx:24-39` (e os demais usos de `findBy*` sem timeout) e `apps/web/src/pages/settings/calendar.test.tsx:16` (teste do início da semana, da fase 2). O `renderApp` monta o roteador inteiro (`apps/web/src/test/render-app.tsx:19-30`), com os chunks lazy.

**Problema:** nas duas rodadas da suíte inteira houve falha por timeout em `findByRole('navigation', …)`/`findByText(/GOOGLE_CLIENT_ID/ )` e no teste de calendário; o mesmo arquivo, isolado, passa 11/11. O `findBy` padrão é 1 s e, com 185 arquivos em paralelo, a montagem do app + `FakeApi` passa do prazo. Não é falha de produto, mas é falha de prova: a fase 2 já registrou intermitência parecida no e2e.

**Correção:** usar um helper local (`findBy*` com `{ timeout: 3_000 }`) nos testes de tela que montam o roteador inteiro, ou `vi.setConfig({ testTimeout })` no projeto web; rodar a suíte cheia duas vezes antes de fechar a fase (como a fase 2 fez).

### REV-3-21 — Barra lateral oferece "Apagar" em calendário-espelho, que sempre responde `409` (Baixa, confirmado)

**Local:** `apps/web/src/pages/calendar/calendar-sidebar.tsx:320-328` (item "Apagar calendário" no menu de qualquer calendário) contra `packages/domain/src/services/calendars.ts:279-290` (espelho → `ConflictError`, I21).

**Problema:** o contrato 2.9 diz que calendário do Google "não se apaga pela Cúpula"; a tela oferece a ação e o usuário recebe um erro. O caminho certo (desmarcar em Configurações › Integrações) não é sugerido ali.

**Correção:** esconder/desabilitar "Apagar" quando `calendar.origin === 'google'`, com a dica "desmarque em Configurações › Integrações"; ou trocar por um atalho para a seção.

### REV-3-22 — Access token da resposta do Google não tem teto nem validação de formato (Baixa, provável)

**Local:** `packages/domain/src/google/oauth.ts:199-230`: `requiredString` aceita qualquer string não vazia e `parseTokenSet` não confere o teto (`MAX_TOKEN = 2 048`, usado só em `assertToken` para entradas).

**Problema:** o corpo do `/token` é entrada não confiável (6.3) e o token vai para o cabeçalho `Authorization` de todas as chamadas seguintes. Um valor gigante (ou com controle) é aceito, guardado na memória e pode estourar o header/tamanho do request, com erro confuso. O Google sempre manda token dentro do limite; a defesa é barata.

**Correção:** aplicar `assertToken` (ou regex + teto) ao `access_token`/`refresh_token` da resposta; sem isso, `server_error` e a conexão não grava token inválido.

## 4. Invariantes e contrato × código conferidos

- **Rotas (5.1):** as oito estão registradas, com o callback antes das demais; `POST /sync` responde `429` com `details.retryAfterMs` e `409` desconectado; `GET/PUT /calendars`, `POST /disconnect` e `GET /conflicts` com os schemas do contrato. O único desvio de código de erro é o REV-3-09 (`502`/`invalid_state`).
- **Schemas (5.2):** `GOOGLE_SCOPES`, `GOOGLE_LIMITS`, `GOOGLE_ERROR_CODES` e os schemas de resposta/entrada batem com o contrato; `googleStatusSchema` não tem campo de token (afirmado por teste) e `meta.origin` é opcional. `eventDetailSchema` ganhou `externalUpdatedAt`/`googleRecurringEventId` opcionais, sem quebrar a fase 2.
- **Puxar (2.5):** parâmetros congelados nos dois modos (teste confere a query), `nextSyncToken` só na última página, retomada por `full_sync_page_token`, `410` refaz a completa na mesma rodada e a reconciliação usa `scoped()` (tombstones ficam fora, o que protege o `keepEvents=false`). `reconcile` só exclui sem fila pendente.
- **Empurrar (2.5/2.8):** fila coalesce por evento (`calendar_outbox_pending_uq`), `PATCH` sem `attendees`/`conferenceData`/`attachments`, `If-Match` nos três caminhos, `409` adota por `iCalUID` (com a ressalva do REV-3-13), `412` e `404`/`410` de série resolvem, recuo exponencial e disjuntor de dois `429` presentes. `seriesSyncHash` é usado pelo pull, pelo push e pelo conflito — e o teste de duas voltas sem escrita comprova a convenção.
- **Hash igual nos dois lados:** conferido na importação com lembretes, dia inteiro e `EXDATE`; a exceção apagada não muda o hash porque `scoped()` filtra `deleted_at` (sonda B). O ponto em que a convenção diverge do "conteúdo" é o `link_url` (REV-3-15).
- **Série, exceção, dia inteiro, fuso/DST e `EXDATE`:** `map.ts` trata `end` exclusivo, zero dias, fuso desconhecido com fallback e `originalStartTime`; `recurrence-map.ts` traduz `EXDATE`/`RDATE`, gera `EXDATE` em UTC com hora e `VALUE=DATE` em dia inteiro; a ida e volta tem teste. O que não fecha é a série → única (REV-3-01) e a saída do modo espelho (REV-3-07).
- **Desconectar com `keepEvents`:** texto, confirmação e retorno corretos; o padrão mantém os eventos; a contagem inclui tombstones (REV-3-19).
- **Cofre trancado:** `Vault.close()` chama `dispose` antes de fechar o banco e zera a subchave `tokens`; jobs não rodam com o cofre fechado (agendador para). O cache do serviço de contas não é zerado explicitamente (parte do REV-3-02), mas o objeto é descartado.
- **Acoplamento:** nenhum arquivo de `apps/web` importa `domain`/`db`/`server`; nenhum arquivo de `packages/domain/src/google/**` importa Hono ou `apps/*`; nenhum `src` importa `test-support` (o `import-guard.test.ts` cobre). i18n só via `t`, tokens de cor e nenhum `<style>`/cor fixa nas telas novas (varredura do diff).
- **I12–I21:** I12, I13, I14, I15, I16, I17, I19, I20 e I21 têm teste no domínio/servidor; I18 tem teste de hooks/tela. A metade e2e de I14/I18 (contrato 2.14 pede "apps/server + e2e" e "apps/web") não existe no intervalo; e a tela de conflitos de I14/2.6 falta (REV-3-10).

## 5. O que está bom e deve virar padrão

- **Cliente HTTP do Google** (`google/client.ts`): `redirect: 'error'`, `cache: 'no-store'`, `credentials: 'omit'`, timeout combinado com `AbortSignal`, corpo lido por `ReadableStream` com teto de 1 MiB/64 KiB, ids validados antes do caminho e ainda `encodeURIComponent`, log só com `{status, code, attempt}`. É a defesa de SSRF e de log feita num lugar só.
- **Cofre de tokens** (`crypto/secrets.ts` + `subkeys.ts`): subchave própria `cupula/tokens/v1`, AAD `"<id>:<campo>"`, base64 canônico recusando blob truncado/adulterado, `zeroize` no fechamento e teste de que AAD/subchave diferentes não abrem. A conta fica `reconnect_required` quando o cipher não abre, sem derrubar o cofre.
- **Exceção do callback** (`security.ts`): `GET` + caminho exato + `Host` de loopback da porta, `Location` montado com `canonicalOrigin`, nunca o `Host` recebido; `PUBLIC_ROUTES` só com essa rota; S18 cobre método, caminho, host e `Origin` hostil. A exceção não vaza para nenhuma outra rota.
- **Puxada retomável**: página guardada antes de continuar, token só no fim, reconciliação com `scoped`, teto de buscas de mestre, `410` sem tocar na fila e o teste de "duas completas sem mudança = zero escrita". É o desenho que impede o motor de se alimentar.
- **Fila como estado**: coalescência por `event_id`, operação derivada do `deleted_at` na hora do envio, hash do conteúdo enviável como única pergunta, e `enqueue` retornando `false` sem mudança. O `seriesSyncHash` exportado, usado pelo pull e pelo push, é a peça que faz isso funcionar.
- **Senha de teste e servidor falso**: `google-fake-server.ts` confere PKCE de verdade, `syncToken` versionado, `412`/`409`/`410` injetáveis, relógio determinístico e log de requisições; a guarda de rede (`network-guard.setup.ts` + `import-guard.test.ts`) barra host real antes do socket. Nenhum teste abre rede para o Google.
- **Migração 0009**: só `CREATE TABLE/INDEX` e `ALTER TABLE … ADD COLUMN`, sem backfill, com os índices parciais do contrato e `event_exceptions.origin` nascendo `local`.
- **Telas**: estados da 7.3 completos, `aria-live` no status, foco preso e devolvido no seletor, 44 px no celular, nada só em ícone, tudo em tokens, nomes acessíveis montados com período/título/fonte e a nuvem com texto. `i18n` cobriu todos os textos novos.
- **Cuidado de contrato no código**: `map.ts` recusa em vez de adivinhar (id, data, duração, status), `html.ts` é idempotente e `dt`/`dd` de fuso não reinterpretam texto; o servidor falso e os testes de S20/S21/S29/S30 dão suporte real.

## 6. O que não foi revisado

- **e2e (F2), medições (F3) e QA/F4** não existem no intervalo `0b9c1d0..3926e28`; não houve execução no Chrome real nem medição de p95 do feed com séries importadas. As metas da fase continuam sem número.
- **`test-support/google-fake-server.ts`** foi lido na superfície (fixtures, `events.list/get/patch/delete/instances`, falhas e etag), não linha a linha; os comportamentos que sustentam os achados foram conferidos na execução dos testes.
- **`google-sync-pull.test.ts`/`google-sync-push.test.ts`** foram lidos por amostragem (nomes, asserções dos casos ligados aos achados); não revi cada uma das ~1 950 linhas de teste de serviços do Google.
- **Telas**: `google-card.tsx`, `google-calendar-picker.tsx`, `google-status-line.tsx` e `integrations.tsx` foram lidos inteiros; `calendar-shell.tsx`, `calendar-sidebar.tsx`, `event-dialog.tsx` e `agenda-item.tsx` foram lidos nas partes de Google, foco, escopo e acessibilidade. O desenho visual (360 px, folha inferior por CSS em vez de `DrawerContent`) não foi medido no navegador.
- **`apps/server/src/env.test.ts`, `security.test.ts` e `google-callback.test.ts`** foram conferidos por inventário/asserções principais, não exaustivamente.
- **Desempenho**: sem F3, os achados de custo (varredura de 300 por rodada, 40 páginas/90 s) são de leitura, não de tempo.
- **Acessibilidade com leitor de tela real** não foi testada (NVDA/VoiceOver), como nas fases anteriores.

## 7. Correções aplicadas

Nenhuma. Esta revisão só lê e relata: o único arquivo escrito foi este relatório. O teste temporário `packages/domain/src/__revisao-temp.test.ts` foi apagado ao fim e não faz parte da entrega.
