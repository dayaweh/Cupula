# Auditoria de segurança: fase 3 (Google Calendar)

Data: 16/11/2026. Escopo: o código da fase 3 entre `0b9c1d0` (contrato) e `3926e28`
(`feat: jobs, integracao e fiacao do motor do Google`), na árvore de trabalho limpa. A superfície
nova é `packages/contracts/src/google.ts` (+ `meta.origin` em `agenda.ts` e `origin`/campos
Google em `events.ts`), `packages/db/drizzle/0009_google_calendar.sql` e
`packages/db/src/schema/google.ts`, `packages/crypto/src/{secrets,subkeys}.ts`,
`packages/domain/src/google/**` (client, endpoints, errors, hash, html, map, oauth, palette,
pkce, recurrence-map, redact), `packages/domain/src/services/google-*.ts`,
`packages/domain/src/vault.ts`, `apps/server/src/{security,session,env,main,app}.ts`, as rotas
`apps/server/src/routes/google.ts`, `apps/web/src/api/google*.ts`,
`apps/web/src/pages/settings/{integrations,google-card,google-calendar-picker,google-status-line}.tsx`,
`apps/web/src/pages/calendar/**` (marca de espelhado, casca, diálogo e itens) e
`test-support/{google-fake-server,network-guard.setup}.ts`.

Referências: `SECURITY.md`, contrato da fase 3 (`docs/contratos/fase-3.md`, seções 2.x, 6 inteira
com S16–S31, 2.14), decisão 12 do `PROGRESSO.md`, `docs/seguranca/fase-1.md` (régua),
`docs/seguranca/fase-2.md` (formato e régua), OWASP ASVS nível 2 e OWASP Top 10 adaptados a um app
local de um usuário.

Método: leitura do código sem confiar em comentários e ataque ao servidor montado com
`createApp` + `app.request`, passando pela pilha real (Host, Origin, `Sec-Fetch-Site`, CSRF,
cabeçalho próprio, limite de corpo, tipo de conteúdo, sessão, Zod, serviço, SQLite). Cofre real em
pasta temporária (`os.tmpdir()`), servidor falso do Google para OAuth e Calendar, e um cliente de
mentira só para forçar paginação. A pasta `data/` do repositório **não** foi tocada; nenhuma sonda
abriu socket para fora do loopback. As sondas ficaram em `%TEMP%\opencode\seg3\` (fora do
repositório) e estão listadas na seção 8.

## 1. Resumo

| Severidade  | Quantidade |
| ----------- | ---------- |
| Crítica     | 0          |
| Alta        | 0          |
| Média       | 1          |
| Baixa       | 4          |
| Informativo | 3          |

Veredito de segurança: **pode avançar de fase** pela mesma régua da fase 1 e 2 (nenhum achado
crítico ou alto aberto). As defesas centrais resistiram: PKCE S256 com `state` de uso único
consumido antes da troca, callback com exceção realmente estreita de método/caminho/Host/Origin,
refresh token cifrado por subchave própria com AAD por linha e por campo, nenhum token em claro em
banco, exportação, `activity_log`, `jobs.last_error`, log, notificação ou resposta, SSRF fechado
(hosts constantes, `redirect: 'error'`, `baseUrl` alternativa só com `CUPULA_E2E=1` e loopback),
conteúdo do Google tratado como hostil (texto achatado, link só `https`, gramática fechada do
`RRULE`, fuso da lista IANA), isolamento por usuário em toda leitura nova, CSRF/Origin/cabeçalho
próprio em toda escrita, escopos exatamente os dois do contrato, só evento de calendário-espelho
indo para o Google e CSP idêntica à da fase 2.

Recomendação: corrigir **SEG-3-01** antes de liberar o uso com calendários compartilhados,
convidados ou `.ics` importado, porque o custo não é limitado pelo orçamento do SEG-2-01 — ele
trava o thread único do processo. **SEG-3-02** e **SEG-3-03** são de disponibilidade e atingem
calendário grande de verdade (vale corrigir nesta fase, mas não bloqueiam o gate). **SEG-3-04** e
**SEG-3-05** são endurecimento/conformidade do 6.8; os informativos não bloqueiam.

## 2. Tabela de achados

| Id       | Severidade  | Título                                                                                                                                              | Onde                                                                                                                                              | Estado                    |
| -------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| SEG-3-01 | Média       | `flattenHtml` é quadrático em `<` sem `>`: uma descrição hostil trava o thread do processo por minutos                                              | `packages/domain/src/google/html.ts:27,50-60,89-112`; chamado de `google/map.ts:222-225`                                                          | confirmado por medição    |
| SEG-3-02 | Baixa       | `maxResults=2500` com teto de 1 MiB por resposta: calendário com ~1 500 eventos ricos nunca sincroniza e o erro é `network`                         | `packages/domain/src/google/client.ts:28,291-319,385-397`; `services/google-sync-pull.ts:1325-1349`                                               | confirmado por exploração |
| SEG-3-03 | Baixa       | Puxada **incremental** acima de 40 páginas reinicia em `pageToken=null` a cada rodada e nunca grava o novo `syncToken`                              | `packages/domain/src/services/google-sync-pull.ts:1310-1311,1395-1414,1441-1450`                                                                  | confirmado por exploração |
| SEG-3-04 | Baixa       | `warn` do espelho grava o id do calendário remoto, que no `primary` é o e-mail da conta (dado pessoal em log)                                       | `packages/domain/src/services/google-sync-pull.ts:1105-1109`                                                                                      | confirmado por exploração |
| SEG-3-05 | Baixa       | S28 não existe como teste: ninguém afirma "CSP sem host do Google" nem varre `apps/web/dist`                                                        | `docs/contratos/fase-3.md:813`; `apps/server/src/security.test.ts`; `apps/web/src`                                                                | confirmado por inventário |
| SEG-3-06 | Informativo | Com a conta desconectada, editar evento do espelho cria linha pendente na fila; `status.pendingPushes` fica fantasma e o envio só sai ao reconectar | `packages/domain/src/services/google-sync-push.ts:533-590`; `services/index.ts:257-263` (gancho da fila); `services/google-accounts.ts:1204-1346` | confirmado por exploração |
| SEG-3-07 | Informativo | `redactToken`/`redactErrorText` existem e são testados, mas nenhum caminho de produção os chama                                                     | `packages/domain/src/google/redact.ts:33-50`; `google/client.ts:329-336`; `scheduler.ts:222`                                                      | confirmado por leitura    |
| SEG-3-08 | Informativo | Bloquear a sessão (`lock`) não descarta o access token do Google em memória; só `close()` zera                                                      | `packages/domain/src/vault.ts:831-855,1015-1034`; `services/google-jobs.ts:469-525,713-717`                                                       | confirmado por leitura    |

## 3. Achados

### SEG-3-01 (Média): `flattenHtml` é quadrático em `<` sem `>` e uma descrição hostil trava o processo

**Descrição.** O achatamento de HTML de fora usa `ANY_TAG = /<[^>]*>/gu`
(`html.ts:27`) dentro de `stripTags`, até 8 passadas por chamada, e `flattenHtml` repete o ciclo
até a forma estável (`html.ts:95-102`). Quando o texto tem muitos `<` **sem** `>` de fechamento,
cada tentativa de casar a tag percorre o resto da string: o custo é quadrático no tamanho da
descrição. O `description` do Google pode conter HTML (contrato 6.3) e é conteúdo de terceiros
(qualquer convidado com permissão de alterar evento, `.ics` importado). O pior caso é limitado
apenas pelo teto de 1 MiB de corpo da resposta (`client.ts:28`), **não** pelo orçamento de 8 s por
requisição nem pelos orçamentos de rodada do SEG-2-01: a varredura acontece depois da resposta, no
thread único do processo.

Duas ressalvas de exploração, para não superestimar o achado: (a) o Google não documenta o teto do
campo `description`; se ele cortar em ~8 KiB (o que a interface web sugere), o pior caso cai para
~46 ms e o achado vira teórico — mas o app não pode depender disso, porque o teto dele é 1 MiB e
o campo chega do lado remoto; (b) é preciso que um evento com essa descrição esteja num calendário
`owner` do usuário (convite com permissão de alterar, `.ics` importado ou descrição escrita pelo
próprio dono). O impacto quando acontece é o processo inteiro parado, não uma requisição lenta.

**Como reproduzir.** Sonda `probe7b.ts` (chamada direta de `flattenHtml(text, 10_000)`):

```
"<" x  2 000     4,0 ms
"<" x  4 000    13,5 ms
"<" x  8 000    46,4 ms
"<" x 16 000   176,5 ms
"<" x 32 000   687,6 ms
"<" x 64 000  2 769,5 ms        → dobra o tamanho, ~4x o tempo
"<a" x 64 000 5 930,2 ms
"<a" x 128 000 24 239,7 ms
"<div>" x 128 000 3,3 ms         (tag fechada é linear: o problema é o "<" sem ">")
```

A extrapolação para o teto de 1 MiB é ~256× o caso de 64 KiB: **~12 minutos por item**. Como a
puxada reaplica a página inteira em cada rodada (falha ou não), o bloqueio se repete a cada 5 min.
O texto final é truncado em 10 000 caracteres de qualquer forma — o custo é todo desperdiçado.

**Recomendação.** Duas mudanças pequenas, ambas com teste: (a) capar a entrada antes de achatar
(por exemplo, 64 KiB, cortando em ponto de código) e (b) trocar `ANY_TAG` por `/<[^<>]*>/gu` ou por
uma varredura linear explícita, que não retrocede até o fim da string quando não há `>`. Manter a
idempotência e o teste S21 existentes; acrescentar um caso de tempo com 64 KiB de `<`.

### SEG-3-02 (Baixa): `maxResults=2500` com teto de 1 MiB por resposta deixa calendário grande sem sincronizar

**Descrição.** O cliente pede `maxResults=2500` (o máximo do Google) e recusa qualquer resposta
acima de 1 MiB (`client.ts:28,385-397`). A resposta do `events.list` **não** pede lista de campos
(`fields`), então vem o recurso inteiro do evento (convidados, `conferenceData`, lembretes,
descrição). Com eventos ricos, 2 500 itens passam de 1 MiB com facilidade; o cliente classifica
como `network`, a rodada termina e a página seguinte nunca é gravada — a rodada seguinte tenta a
mesma página e falha de novo. O calendário fica **permanentemente** sem sincronizar, com o aviso
enganoso "Sem conexão com o Google" (`google-jobs.ts:101-113`).

**Como reproduzir.** Sonda `probe8.ts` (servidor falso, 1 500 eventos com `description` de 400
caracteres e o resto mínimo):

```
página: status=200 bytes=1 337 131 itens=1 500 nextPageToken=undefined
cliente: recusou a página — GoogleApiError/network
```

Um calendário pessoal de vários anos com descrições, convidados e Meet chega a esse tamanho antes
dos 2 500 itens. O teto do contrato (6.3) é 1 MiB; o que não combina com ele é o tamanho da
página.

**Recomendação.** Pedir só os campos modelados (`fields=items(id,etag,updated,status,eventType,
summary,description,location,hangoutLink,start,end,recurrence,recurringEventId,
originalStartTime,reminders,iCalUID,extendedProperties),nextPageToken,nextSyncToken`), ou reduzir
`maxResults` (1 000 já corta a maioria dos casos), ou trocar o código do erro para um
`invalid_request`/`full_sync_incomplete` que não minta sobre a rede. Qualquer uma das três resolve;
a primeira também reduz o custo de tráfego.

### SEG-3-03 (Baixa): a puxada incremental acima de 40 páginas reinicia e nunca converge

**Descrição.** Para a sincronização **completa**, a página seguinte é gravada em
`full_sync_page_token` e a rodada retoma dela (`google-sync-pull.ts:1398-1404`). Para a
**incremental**, `pageToken` nasce nulo em toda rodada (`:1311`) e o token só é gravado quando a
última página chega (`:1417-1450`). Se a lista incremental passar de `fullSyncPages = 40`, o laço
sai com `stopped: 'pages'`, não grava nada e a rodada seguinte recomeça da página 1, reaplicando os
mesmos eventos indefinidamente — 40 requisições e até 100 000 itens reaplicados a cada 5 minutos, e
o `syncToken` nunca avança.

**Como reproduzir.** Sonda `probe4.ts` (cliente de mentira que devolve `nextPageToken` sempre):

```
completa rodada 1: full_sync_page_token=p40 sync_token=null
completa rodada 2: primeira chamada -> pageToken=p40 (retoma em p40)
incremental rodada 1: stopped=pages páginas=40 sync_token no banco=tok-1
incremental rodada 2: primeira chamada -> pageToken=null (reinicia em p1, não em p40);
                      stopped=pages páginas=40 sync_token no banco=tok-1
```

O gatilho é um calendário com mais de 40 × 2 500 = 100 000 mudanças desde o último `syncToken`
(possível depois de ficar semanas sem abrir o app, com calendário grande). Não há perda de dado: o
que já foi aplicado fica, e o que falta só não chega.

**Recomendação.** Persistir a página do incremental (uma coluna `incremental_page_token` ou o mesmo
`full_sync_page_token` com um modo explícito em `calendar_account_calendars`), como já se faz na
completa. Alternativa mínima: devolver `full_sync_incomplete` e forçar a completa na rodada
seguinte, que **é** retomável.

### SEG-3-04 (Baixa): o `warn` do espelho grava o e-mail da conta no log

**Descrição.** `registerMirror` loga `calendar: run.calendar.googleCalendarId`. No calendário
`primary` do Google, o id **é** o e-mail da conta (o próprio contrato 2.1 usa isso para preencher
`accountEmail`). O log do servidor vai para o stdout (`logger.ts`), fora do banco cifrado, e
`SECURITY.md` promete "logs sem conteúdo sensível". Todo o resto da fase 3 loga só código, id
opaco ou motivo.

**Como reproduzir.** Sonda `probe9.ts` (série com `RRULE:FREQ=DAILY;BYHOUR=8,9,10` no calendário
`ana@example.com`, uma rodada de `/sync`):

```
{"level":"warn","message":"Série do Google fora da gramática encaminhada ao espelho.",
 "fields":{"calendar":"ana@example.com","event":"evt_1","reason":"unsupported_parts"}}
```

**Recomendação.** Trocar o campo por algo que não seja o id remoto do calendário primário: o id
local do calendário-espelho (`run.localCalendarId`) ou só `{ event, reason }`. A linha seguinte do
mesmo fluxo (`google-mirror.ts:577`) já faz o certo.

### SEG-3-05 (Baixa): S28 não existe como teste automatizado

**Descrição.** O contrato (6.8) exige S28 nomeado, em `apps/server` + `apps/web`: nenhuma diretiva
da CSP com host do Google e nenhum chunk de `apps/web/dist` com `accounts.google.com` /
`googleapis.com`. Não há teste com esse nome nem essa asserção: fora do contrato
(`docs/contratos/fase-3.md`), `S28` só aparece em comentários de
`apps/web/src/pages/settings/{integrations,google-card}.test.tsx`, que afirmam "nada de endereço do
Google **no DOM**" — outra coisa. A metade da CSP é coberta de forma transitiva pelo S14 (texto
exato), mas a varredura do `dist` não existe.

**Como reproduzir.** Inventário dos nomes (`grep "it('S\|describe('S"`): S16, S17, S18, S19, S20,
S21, S22, S23, S24, S25, S26, S27, S29, S30 e S31 aparecem; S28 não. Varredura desta auditoria no
build atual:

```
apps/web/dist: 46 arquivos, 2 918 385 bytes
ocorrências de accounts.google.com / googleapis.com: 0
```

Hoje o risco **não** está materializado; o que falta é a rede de proteção contra regressão (um SDK
JS do Google, uma imagem remota ou um `connect-src` novo passariam sem teste).

**Recomendação.** Criar `it('S28 - ...')` em `apps/server/src/security.test.ts` afirmando que
nenhuma diretiva contém `google.com`/`googleapis.com` (o S14 já falharia, mas o nome do item é
requisito) e um teste em `apps/web` (ou no servidor, lendo `apps/web/dist`) que percorra os chunks
e falhe ao encontrar os domínios; pular com mensagem clara quando `dist` não existir (build não
rodado), como os testes de estáticos já fazem.

### SEG-3-06 (Informativo): fila fantasma com a conta desconectada

**Descrição.** `disconnect` fecha as linhas pendentes (`done_at`) e limpa os `sync_token`
(`google-accounts.ts:1237-1342`), mas o calendário-espelho continua `origin='google'` com
`isSelected` verdadeiro; `createMirrorLookup` continua devolvendo o espelho e
`pushService.enqueue` continua criando linha nova quando o dono edita um evento do espelho. Sem
conta conectada, `runOnce` recusa (`409`) e a linha nunca é processada: fica pendente para sempre,
aparece em `status.pendingPushes` e seria enviada ao Google se o dono reconectar.

**Como reproduzir.** Sonda `probe10.ts`: conectar → escolher calendário → criar evento →
`disconnect { keepEvents: true }` → `PATCH` no evento →

```
pendingPushes depois de desconectar: 1 status=disconnected
linhas vivas na fila: 1
  op=upsert done=null attempts=0 next=...
POST /sync desconectado -> 409 {"error":{"code":"conflict",...}}
```

**Recomendação.** Não enfileirar quando a conta da sessão não está `connected`, ou marcar
`done_at` na hora e documentar que a edição feita offline não volta ao Google. Se a decisão for
enviar ao reconectar, isso precisa estar escrito no contrato 2.11 (hoje ele diz "nada é enviado").
Não é falha de segurança: nenhum dado sai enquanto não há conta.

### SEG-3-07 (Informativo): `redactToken` não é usada por nenhum caminho de produção

**Descrição.** `google/redact.ts` é o que o contrato 6.4 chama de "redação obrigatória" (segunda
linha de defesa). `redactToken` e `redactErrorText` só aparecem em `redact.test.ts`: o logger do
cliente recebe `{ status, code, attempt }` (`client.ts:329-336`), o `last_error` do agendador usa
`sanitizeError` (`scheduler.ts:222`) e as mensagens de `GoogleApiError` são fechadas. A defesa
efetiva hoje é o **formato** do log, não a redação — o que funciona (sondas `probe2.ts`/`probe3.ts`
não acharam token em log nenhum), mas a rede de baixo está desligada.

**Recomendação.** Usar `redactErrorText` em `jobs.last_error`/logger de jobs (é uma troca de uma
linha em `scheduler.ts`) e num wrapper do logger do motor, para o dia em que alguém logar uma
mensagem de exceção de biblioteca. Mantém a defesa em profundidade que o contrato pediu.

### SEG-3-08 (Informativo): bloquear a sessão não zera o access token do Google

**Descrição.** `Vault.close()` chama `googleAccounts.dispose()`, que limpa o `Map` de access token,
e depois zera `tokensKey` (`vault.ts:1015-1034`) — verificado com `testTokensKey` (sonda
`probe5.ts`: 32 bytes `0x07` → todos zero depois do `close`). Já `lock()` (`vault.ts:831-855`) só
marca `locked_at`: o access token (e a subchave `tokens`, e o banco aberto) continuam na memória.
É coerente com o desenho — o job de polling continua rodando com o cofre aberto e precisa do token
—, mas a tarefa pediu para conferir "zerado no close/lock" e o `lock` não zera.

**Recomendação.** Registrar como risco aceito no `SECURITY.md` (a sessão bloqueada não é o cofre
fechado; o que protege é a senha para desbloquear) ou, se o dono quiser "bloquear = esquecer o
Google", limpar o cache de access token no `lock` e deixar o próximo poll renovar (custa um
`refresh` por rodada enquanto bloqueado).

## 4. S16–S31

Todos os itens aparecem como teste automatizado com o nome do item, exceto **S28**
(SEG-3-05). Nenhum é `it.fails`/`skip` (conferido por busca). A coluna "Cobertura" aponta o teste
principal; as sondas desta auditoria confirmaram o comportamento por fora.

| #   | Status    | Cobertura                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S16 | Coberto   | `packages/domain/src/services/google-accounts.test.ts:394` (desconhecido, vazio, expirado com relógio adiantado, consumido, corrida de consumo) e rota `apps/server/src/routes/google-callback.test.ts:191`. Sondas `probe1.ts`/`probe2.ts`: state ausente/longo → `expirado`; replay do callback verdadeiro → `expirado`; `code` de um fluxo com `state` de outro → `erro` (PKCE). **Ressalva:** "de outro usuário" não é exercitado explicitamente (o hash de 256 bits é global por desenho; o caso é equivalente a "desconhecido"). A busca é por `state_hash` sem `user_id` — o índice único é `(user_id, state_hash)`, então a consulta não usa o índice; sem impacto com poucas linhas. |
| S17 | Coberto   | Domínio `google-accounts.test.ts:442` (consome o `state`, não fala com o Google, conta inalterada) e rota `google-callback.test.ts:160` (`error_description` com `<script>` não aparece na resposta). Sonda `probe1.ts`/`probe2.ts`: `?error=access_denied` + state válido → `303 ...?google=recusado`; state reusado depois → `expirado`.                                                                                                                                                                                                                                                                                                                                                    |
| S18 | Coberto   | `apps/server/src/security.test.ts:842` (`describe('S18: ...')`) e `routes/google-callback.test.ts:121-236`. Sondas `probe1.ts` e `probe11.ts` (matriz completa): Host `127.0.0.1:9999`, `localhost:4317`, `127.0.0.1` sem porta, `127.0.0.1.:4317`, `X-Forwarded-Host` externo → `403`/ignorado; `POST` e `HEAD` → `403`; barra final, `%2F`, `%2F..%2F`, maiúsculas em `/API` → `403`/`308`; `Origin` hostil e `null` → `403`; só `GET` + caminho exato (após normalização de URL) + `Host` de loopback → `303`.                                                                                                                                                                             |
| S19 | Coberto   | `google-accounts.test.ts:894` (banco, exportação, `activity_log`, `state`, log e status sem `test-refresh-1`/`test-access`), `packages/contracts/src/google.test.ts:238` (schema sem campo de token) e `apps/server/src/routes/google.test.ts:211`. Sondas `probe2.ts` e `probe3.ts` ampliaram: dump das 35 tabelas, `data.json` da exportação, logs do harness, `jobs.last_error`, `activity_log`, notificações, resposta de `/status`, `/connect`, `/calendars` e `/sync` → nenhum token; `refresh_token_cipher` presente (60 chars base64) nos dois lugares.                                                                                                                               |
| S20 | Coberto   | `packages/domain/src/google/client.test.ts:322` (302 não seguido; ids com `/`, `..`, `?` → `400`) e `endpoints.test.ts:26` (base alternativa só com `CUPULA_E2E=1` + loopback). Sonda `probe5.ts`: 6 variantes recusadas (sem E2E, E2E=0, host externo, userinfo, `127.0.0.1.evil.example`, `file://`); com `CUPULA_GOOGLE_TEST_ENDPOINTS` e sem `CUPULA_E2E` o **setup do cofre falha** (falha fechada); 302 de um servidor local → `GoogleApiError/network` com 1 requisição no redirecionador e **0** no alvo; 8 ids hostis → `ValidationError` com 0 requisições ao socket.                                                                                                               |
| S21 | Coberto   | `client.test.ts:358` (2 MiB → `network`), `html.test.ts:28` (script/img viram texto), `map.test.ts:167,180,187,227` (fuso `Mars/Phobos` → fallback, `summary` 10 000 → 300, bidi/controle, `location`). Sondas `probe7.ts`/`probe7b.ts`/`probe8.ts` repetiram os casos e acharam o custo (SEG-3-01) e o teto de página (SEG-3-02). **Parcial:** a forma é fechada, o custo do achatamento não.                                                                                                                                                                                                                                                                                                |
| S22 | Coberto   | `google-conflicts.test.ts:363` (lista escopada), `google-sync-pull.test.ts:1011` (calendário de outro usuário → `404`) e `apps/server/src/routes/google.test.ts:384` (sem sessão `401`, bloqueada `423`). Sondas `probe6.ts`/`probe6d.ts`: `/status`, `/connect`, `/sync` e `/conflicts` sem cookie → `401`; `sync`/`disconnect` só na conta da sessão. **Ressalva:** a API é de um usuário; o caso "conta de outro usuário" existe só no domínio (segundo usuário sintético nos testes).                                                                                                                                                                                                     |
| S23 | Coberto   | `google-sync-pull.test.ts:642` (`410` → completa na mesma rodada, fila intacta) e `:721` (reconciliação só sem fila), `google-mirror.test.ts:472`. Sonda `probe4.ts` mostrou a completa retomando de `p40`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| S24 | Coberto   | `google-sync-push.test.ts:447` (empate → local vence, `etag` novo, reenvio passa) e `:480` (remoto vence, log de sincronização).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| S25 | Coberto   | `google-sync-push.test.ts:520` (dois `429` abrem o disjuntor, recuo com jitter, ≤ 5 requisições) e `apps/server/src/routes/google.test.ts:540` (`429` com `details.retryAfterMs`). Sonda `probe3.ts`: rajada de `POST /sync` → `429 {"details":{"retryAfterMs":9985}}` com `Retry-After`.                                                                                                                                                                                                                                                                                                                                                                                                     |
| S26 | Coberto   | `google-integration.test.ts:507` (4 offsets viram 3, 20 000 min descartado, status conta). Sonda `probe7.ts`: `useDefault` e método ≠ `popup` descartados, duplicados colapsados.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| S27 | Coberto   | `google-accounts.test.ts:774` (`describe('desconectar (2.11 e S27)')`) e `routes/google.test.ts:327` (revoga, zera estado, mantém eventos, segundo clique `409`). Sonda `probe5.ts`: `POST /revoke` recebe o refresh token, `refresh_token_cipher`/`token_scopes`/`account_email` nulos, `status='disconnected'`, `revoked:true`, eventos mantidos.                                                                                                                                                                                                                                                                                                                                           |
| S28 | **Falta** | Nenhum teste nomeado. CSP coberta de forma transitiva por S14 (`security.test.ts:745`); `dist` verificado manualmente nesta auditoria (46 arquivos, 0 ocorrências). Achado **SEG-3-05**.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| S29 | Coberto   | `packages/domain/src/google/map.test.ts:233,250` (só `https` vira `link_url`; `javascript:`, `data:`, `//evil`, `http:` → `null`) e `apps/web/src/pages/calendar/event-dialog.test.tsx` + `settings/integrations.test.tsx:78` (nada hostil no DOM). Sonda `probe7.ts`: 6 esquemas testados, só `https` sobrevive; o diálogo passa por `safeEventLink` antes do `href` (`event-dialog.tsx:284,595-604`).                                                                                                                                                                                                                                                                                       |
| S30 | Coberto   | `packages/domain/src/google/recurrence-map.test.ts:39` (canônica ⇄ `RRULE:` sem mudança; `EXDATE` UTC com hora / `VALUE=DATE` de dia inteiro; `RDATE` nunca emitido). Sonda `probe7.ts`: 10 regras hostis → espelho com motivo fechado, nunca exceção.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| S31 | Coberto   | `google-sync-push.test.ts:383` (`409 duplicate` adota o id), `client.test.ts:209` (falso devolve `409`) e `google-integration.test.ts` (I20: rodada de uso local sem requisição). Sonda `probe6d.ts`: evento em espelho → 1 `POST`; tarefa, rotina, lembrete e evento em calendário local → **zero** requisição.                                                                                                                                                                                                                                                                                                                                                                              |

## 5. CSP

Texto exato, em `apps/server/src/security.ts:39-44` (afirmado pelo S14):

```
default-src 'self'; script-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

**Continua idêntica à da fase 2.** A fase 3 não acrescentou diretiva, host nem exceção: o fluxo
OAuth é navegação de documento (`window.location.assign`), não `fetch`, então `connect-src 'self'`
fica fechado; nenhuma resposta do Google chega ao front e nenhum token passa por ele (2.4). A
`Permissions-Policy` também não mudou (`security.ts:46-68`). Confirmado por sonda `probe1.ts` e
`probe9.ts` (cabeçalho presente no documento, na API, no erro, no 404 e no `303` do callback) e pelo
S14. O `dist` atual não contém `accounts.google.com` nem `googleapis.com` (46 arquivos), mas o teste
S28 que garantiria isso não existe (SEG-3-05).

## 6. O que foi atacado e resistiu

### 6.1 OAuth e callback

- **PKCE S256 de verdade**: `code_verifier` = 32 bytes em base64url (43 caracteres, sem padding),
  `code_challenge = BASE64URL(SHA256(verifier))`; `code_challenge_method=S256` na URL
  (`pkce.ts:18-45`, `oauth.ts:164-186`). O servidor falso **confere** o PKCE: `code` do fluxo A com
  `state` do fluxo B → `303 ...?google=erro` (sonda `probe1.ts`), o que prova que o `code` está
  preso ao verifier e não só ao parâmetro.
- **`state`**: 32 bytes base64url, só o SHA-256 no banco, TTL de 10 min, uso único consumido
  **antes** de qualquer chamada ao Google (`google-accounts.ts:721-762`). Replay do callback → `?google=expirado`
  e **nenhuma** requisição ao Google (sonda `probe2.ts`; teste S16). `state` ausente, gigante
  (> 200 no schema) ou desconhecido → `expirado`/`erro`, nunca JSON e nunca eco.
- **Amarração ao usuário**: a linha de `state` tem `user_id`, e `completeConnect` monta o `ctx` com
  esse dono (`userCtx(userId, ...)`) — a conta criada pertence a quem iniciou; não há como outro
  usuário "herdar" um `state` (o hash não é adivinhável) e um `state` de outro usuário se comporta
  como desconhecido (S16).
- **`error=` do Google**: `?error=access_denied` com `state` válido → `303 recusado`, `state`
  consumido, conta inalterada; `error_description` hostil (`<script>`) não aparece na resposta nem
  no `Location` (S17, sondas `probe1.ts`/`probe2.ts`).
- **`code` reutilizado**: o `state` é consumido na primeira volta, então a segunda não troca código
  (teste S16). O próprio falso também recusa o segundo `exchange` (`invalid_grant`).
- **`redirect_uri`**: vem da linha gravada no `beginConnect`, não do cliente
  (`google-accounts.ts:791-793`); é validado como loopback (`oauth.ts:96-117`). Nenhuma credencial
  na URL de destino: o `Location` do `303` é `http://cupula.localhost:<porta>/configuracoes/integracoes?google=<código fechado>`,
  montado com `canonicalOrigin`, sem `code`, `state` ou `Host` recebido (S18; sonda `probe10.ts`
  confirma que o `Location` não contém `code`/`state`).
- **A exceção de Host/Origin é estreita**: Host exato `127.0.0.1:<porta do servidor>` (sem
  `localhost`, sem outra porta, sem ponto final, sem `::1`), método `GET`, caminho exato
  (`isGoogleCallbackRequest`, `security.ts:180-186`). Toda variação testada → `403` (sonda
  `probe11.ts`): `POST`/`HEAD`, barra final, `%2F`, maiúsculas, `Host` com outra porta/nome/ponto,
  `X-Forwarded-Host`, `Origin` hostil ou `null`. Codificações e segmentos `..`/`.` que normalizam
  para o caminho exato caem na mesma rota e na mesma exceção — não há divergência entre a rota
  servida e o caminho conferido (porcentagem `%63allback` e `x/../callback` → `303`;
  `callback/../status` → `403`).
- **Resposta do callback**: sempre `303`, sem corpo, sem `Set-Cookie`, com
  `Cache-Control: no-store`, `Referrer-Policy: no-referrer` e `X-Frame-Options: DENY` (sondas
  `probe1.ts` e `probe9.ts`); cofre selado/não configurado → `303 /entrar?google=fechado` sem ler o
  `state`.
- `client_secret` **não** aparece na URL de autorização (só `client_id`), nem em `status`, nem em
  log (sondas `probe2.ts`/`probe3.ts`; variável é só nome em `env.ts`/`vault.ts`).

### 6.2 Token

- **Cifra com subchave própria**: `cupula/tokens/v1` por HKDF-SHA256 (`subkeys.ts:8-15`), AES-256-GCM
  com AAD `"<id da linha>:<campo>"` (`secrets.ts:23-77`, `blob.ts:15-52`). Verificado: o cipher de
  60 caracteres base64 aparece no banco e na exportação; dois AAD diferentes não abrem um com o
  outro (teste `secrets.test.ts`). `decodeSealed` recusa base64 não canônico, então blob truncado é
  `DecryptionError`, não lixo decifrado.
- **Nunca em claro**: varredura com o token de fixture (`test-refresh-1`, `test-access-1`) sobre
  resposta de `/connect`, `/status`, `/calendars`, `/sync`; logs do harness; dump das 35 tabelas;
  `data.json` da exportação em claro; `jobs.last_error`; `activity_log`; notificações — **nenhuma**
  ocorrência (sondas `probe2.ts`/`probe3.ts`; S19 no domínio e nos contratos). O aviso de erro usa
  texto fixo por código (`google-jobs.ts:97-113`), nunca a mensagem do Google.
- **Access token só em memória**: `Map` no motor e no serviço de contas; nunca no disco; `dispose()`
  limpa no `close()` (verificado). Reiniciar custa um `refresh`.
- **Cipher descartado quando não abre**: chave de outra máquina/blob corrompido → `unauthorized`,
  cipher apagado, aviso "reconecte" — nunca derruba a abertura do cofre
  (`google-accounts.ts:579-590`, `google-jobs.ts:500-511`).
- **Revogação ao desconectar**: `POST /revoke` recebe o refresh token; mesmo com falha o token local
  é apagado e a tela avisa (`probe5.ts`: `revoked:true`, cipher nulo, `status=disconnected`). A
  linha fica `revocation_pending` quando o Google recusa — visível, não escondido.
- **`tokensKey` zerada no `close()`**: com `testTokensKey` de 32 bytes `0x07`, depois do `close` todos
  os bytes são `0x00` (`probe5.ts`). `#unseal` também zera em caso de falha (`vault.ts`).

### 6.3 SSRF e cliente HTTP

- **Hosts constantes** em `GOOGLE_ENDPOINTS` (auth/token/revoke/api). Nenhuma URL vem de parâmetro,
  resposta ou banco (`endpoints.ts:23-28`).
- **Alternativa de teste recusada fora do e2e**: `googleEndpointsFromEnv` recusa sem
  `CUPULA_E2E === '1'`, com host não loopback, com `userinfo`, com `file:` e com nome que só
  _parece_ loopback. Em produção, `GOOGLE_ENDPOINTS` é a constante. Sonda `probe5.ts`: as 6
  variantes → `ValidationError`; e, com `CUPULA_GOOGLE_TEST_ENDPOINTS` no ambiente e **sem**
  `CUPULA_E2E`, o **setup do cofre falha** ("Endereço de teste do Google só é aceito em e2e") — a
  configuração hostil derruba a abertura, não abre a porta.
- **Sem redirecionamento**: `redirect: 'error'`, `cache: 'no-store'`, `credentials: 'omit'`
  (`client.ts:362-369`). Sonda: 302 de um servidor local → `GoogleApiError/network`, 1 requisição no
  redirecionador, **0** no alvo.
- **Ids no caminho**: `requireId` valida com `googleCalendarIdSchema` antes de `encodeURIComponent`
  (`client.ts:424-429,598-610`). Sonda: `../admin`, `a/b`, `a?x=1`, `a#frag`, `a b`, `%2e%2e`,
  `a\b` e vazio → `ValidationError` com **0** requisições chegando ao socket.
- **Timeout e cancelamento**: `AbortSignal.timeout(8 s)` combinado com o `signal` do job
  (`AbortSignal.any`), e a leitura do corpo cancela ao passar do teto.
- **Corpo limitado**: 1 MiB (resposta normal), 64 KiB (JSON de erro), com `reader.cancel()`
  (`client.ts:291-319`). Acima do teto → `network`, sem confiar no conteúdo. Ressalva em SEG-3-02.

### 6.4 Conteúdo hostil vindo do Google

- **Texto**: `summary` 10 000 → 300, marcas de direção (`\u202A-\u202E`, `\u2066-\u2069`) e
  `\p{Cc}` removidos; `location` 10 000 → 300; `description` achatada em texto puro (tags fora,
  entidades decodificadas, `<script>`/`<img onerror>` viram texto) e ≤ 10 000. Nada vira HTML nas
  telas: `apps/web/src` não tem `dangerouslySetInnerHTML` (busca) e o nome do calendário/título
  aparecem em `<bdi>` (sondas `probe7.ts`, testes S21/S29).
- **Link**: só `hangoutLink` `https://` validado por `safeEventLink` vira `link_url`; `javascript:`,
  `data:`, `//evil`, `http:` e `user:pass@` → `null`. O diálogo renderiza `<a rel="noopener noreferrer"
target="_blank">` com o valor canônico, nunca `iframe`/`img` (`event-dialog.tsx:284,595-604`).
  `meta.link` do feed só aceita caminho do próprio app (`agenda-item.tsx:166-171`).
- **Ids**: `^[A-Za-z0-9_@.+-]{1,320}$` para evento, série, instância e calendário; fora disso o item é
  pulado com contador (não derruba a página).
- **Datas/duração**: `date` real ou `dateTime` RFC 3339 **com offset** (sem `new Date(texto)`);
  duração ≤ 365 dias; `end <= start` recusado; `dateTime` sem offset recusado; extremo do `Date`
  recusado (sonda `probe7.ts`).
- **Fuso**: lista IANA do processo com fallback para `users.timezone`; `Mars/Phobos`, `not a zone` e
  vazio caem no fuso do usuário sem mover o instante (S21 + sonda `probe7.ts`).
- **RRULE**: a mesma gramática fechada da fase 2 (`parseAndCanonicalize`); `FREQ=SECONDLY/MINUTELY/
HOURLY`, `BYHOUR`, `COUNT` > 500, `INTERVAL` > 366, `UNTIL` antigo, duas regras, `EXRULE`, prefixo
  `RRULE:` e `X-EVIL=` viram **modo espelho** com motivo fechado, nunca exceção nem laço
  (`recurrence-map.ts:261-323`; sonda `probe7.ts`, S30). 3 000 linhas de `EXDATE` → espelho
  `too_many_exceptions` (sonda).
- **Volume**: 40 páginas × 2 500 itens e 100 000 itens por completa, 250 calendários, 20 escolhidos,
  50 ocorrências por série espelho e 20 séries por conta. `nextPageToken` em laço é cortado em 40
  (sonda `probe4.ts`); a lacuna é a retomada do incremental (SEG-3-03).
- **Espelho**: série fora da gramática não derruba a rodada; teto de 20 séries e 50 ocorrências por
  série, janela de 7 dias atrás a 120 à frente, erro por série em `last_error_code` e a rodada
  segue (`google-mirror.ts:629-806`).
- **Custo**: o achatamento não resistiu a `<` sem `>` (SEG-3-01) e o tamanho de página não resistiu
  a eventos ricos (SEG-3-02). O resto do custo por item é linear e limitado pelo contrato.

### 6.5 Isolamento por usuário

- Toda leitura nova parte de `scoped()` ou de `and(eq(userId), …)`: conta, calendários da conta,
  eventos por `google_event_id`, exceções, fila, conflitos, séries espelho, notificações e
  watermark (`google-accounts.ts:298-350`, `google-jobs.ts:289-310`, `google-sync-pull.ts:495-611`,
  `google-sync-push.ts:343-393`, `google-conflicts.ts:272-301`, `google-mirror.ts`).
- `googleCalendarId`/`eventId`/`calendarId` vindos do cliente são conferidos contra a lista viva da
  conta daquele usuário (nunca igualdade solta): `requireAccountCalendar` (`pull`), `findCalendar` +
  `findAccountCalendar` (`push`), `setSelection` compara o conjunto inteiro. Conta, calendário,
  evento e conflito de outro usuário → `404` (testes S22/S6 e sonda de IDOR do domínio).
- O callback resolve o usuário **do `state`**; o job roda com `systemCtx(userId)` do dono da conta;
  `sync`/`disconnect`/`conflicts` usam `ctxOf` da sessão (`routes/google.ts:330-380`).
- `scope`/`occurrence` e a edição de série espelho são recusados por `assertScopeEditable` (409),
  então não há caminho para "editar a série" de um espelho por id de outra linha.
- **Ressalva** (herdada): o app é de um usuário; o caso multiusuário é exercitado com usuário
  sintético no mesmo banco (testes de domínio), não pela API.

### 6.6 CSRF, Origin e cota

- `POST /connect`, `PUT /calendars`, `POST /sync`, `POST /disconnect`: sem `X-Cupula-Request`,
  sem `Origin`, `Origin` hostil ou `Sec-Fetch-Site: cross-site` → `403` (sonda `probe6.ts`, 6 casos);
  `text/plain` → `415` (guard da fase 2, vale para todo método com corpo).
- Sem sessão → `401` em `/status`, `/connect`, `/calendars`, `/sync`, `/conflicts`; sessão bloqueada
  → `423` (S22 e sonda).
- `POST /sync` em rajada → `429` com `details.retryAfterMs` (sonda: 9 985 ms) e `Retry-After`.
  `/connect` não tem trava de taxa — não é explorável por outro site (CSRF) e um programa local com
  a sessão não ganha nada além de linhas de `state` que o job diário apaga.
- Recuo do motor: `5 s × 2^(tentativas−1)`, teto 15 min, jitter ±20%; dois `429` na rodada abrem o
  disjuntor; 10 falhas seguidas levam o poll a 1 h (`errors.ts:134-146`, `google-jobs.ts:407-425`,
  `google-sync-push.ts:307-317`).

### 6.7 O que vai ao Google e escopos

- **Escopos**: exatamente `calendar.events.owned` + `calendar.calendarlist.readonly`, nesta ordem,
  em `GOOGLE_SCOPES`; `chosenScopes` recusa qualquer terceiro escopo e a URL sai com
  `access_type=offline`, `prompt=consent`, `response_type=code` (S-2.1, teste de `oauth.test.ts:64`).
- **Só evento de calendário-espelho**: sonda `probe6d.ts` — evento em espelho → 1 `POST`; tarefa,
  rotina, lembrete e evento em calendário local → **zero** requisição (decisão 12, I20, S31).
- **Campos enviados**: `summary`, `description`, `location`, `start`, `end`, `status`, `iCalUID`,
  `extendedProperties` (+ `recurrence` e `reminders` quando existem). Nenhum `attendees`,
  `conferenceData`, `attachments`, nem marcador de tarefa/rotina/lembrete (sonda `probe6.ts`/`probe6d.ts`).
  `PATCH`, nunca `PUT`; `If-Match` com o `etag` guardado.
- **Escopos concedidos** aparecem em texto na tela; concedido incompleto → conta em
  `reconnect_required` com aviso, em vez de falhar em cada chamada (`google-accounts.ts:830-912`).

### 6.8 Front, CSP e XSS

- Nenhum `dangerouslySetInnerHTML`, `innerHTML`, `eval` ou `new Function` em `apps/web/src` (busca);
  texto vindo do Google é nó de texto React, com `<bdi>` nos nomes/títulos e `aria-label` na marca de
  espelhado. A paleta do Google vira a paleta da Cúpula (`palette.ts`), nunca `#RRGGBB` do Google.
- `status` sem token e o `authorizationUrl` validado como `https` no schema do front antes do
  `window.location.assign` (o front não navega para `http` nem para host fora do Google, mesmo se o
  servidor devolvesse outra coisa).
- A CSP é a mesma da fase 2 (seção 5) e o `dist` atual não tem host do Google (falta o teste S28).

## 7. Herdados e riscos aceitos

- **SEG-2-01 (custo agregado do feed)** continua valendo; a fase 3 acrescenta custo **por item**
  (SEG-3-01) e por página (SEG-3-02), que os orçamentos de rodada não cortam.
- **Multiusuário**: app de um usuário; isolamento exercitado com usuário sintético no banco.
- **Token em memória com o cofre aberto**: inclui sessão bloqueada (SEG-3-08). É o mesmo risco aceito
  da chave do banco em memória; o cofre fechado zera.
- **`?google=<código fechado>`** fica no histórico do navegador depois do `303`; é um código de cinco
  valores, não um token nem um `state`.
- **Conteúdo de terceiros**: convidados, `.ics` e feeds públicos escrevem no calendário; o que chega
  é tratado como hostil, com os resíduos de custo/tamanho acima.
- **Reconectar com fila**: edições feitas com a conta desconectada podem ir ao Google no próximo
  `sync` depois de reconectar (SEG-3-06); o contrato 2.11 não decide esse caso.
- **`SECURITY.md` não foi atualizado** com a linha da fase 3 na tabela de relatórios nem com os riscos
  novos (token em memória, custo do achatamento). Não é achado de código; fica como pendência de
  documentação para quem fecha a fase.
- **Riscos aceitos da fase 0/1/2** (processo local lê memória, exportação em claro, PDF sem
  `sandbox`, hash do `<style>` vazio, CSSOM) continuam e não mudam com a fase 3.

## 8. Sondas exploratórias

Ficaram em `%TEMP%\opencode\seg3\` (fora do repositório), com cofre em `os.tmpdir()` e limpeza no
fim. Rodaram com `node <sonda>.ts` (Node 26 executa `.ts` direto), importando o repositório por
`file://`; nenhuma usou a pasta `data/` nem abriu socket fora do loopback.

| Sonda        | O que cobre                                                                                                                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `probe1.ts`  | Matriz do callback: método, caminho, codificação, Host (porta/nome/ponto/ausente), `Origin` hostil/`null`, cross-site, `error_description`, replay |
| `probe2.ts`  | Fluxo completo e replay; token em resposta, log, banco (35 tabelas), exportação e `status`; `Set-Cookie` e `Location` do callback                  |
| `probe3.ts`  | Falha 500 do Google: `jobs.last_error`, `activity_log`, notificação, `last_error_code`; formato do cipher na exportação                            |
| `probe4.ts`  | Paginação: completa retoma de `p40`; incremental reinicia em `p1` e não grava `syncToken` (SEG-3-03)                                               |
| `probe5.ts`  | Endpoints (6 variantes), setup sem `CUPULA_E2E`, 302 não seguido, 8 ids hostis, `tokensKey` zerada no `close`, desconexão/revogação                |
| `probe6.ts`  | CSRF/Origin/cabeçalho nas 4 rotas que alteram, sem sessão, sem `.env`; corpo enviado ao Google                                                     |
| `probe6c.ts` | Lembrete avulso criado em cada ponto do fluxo (201)                                                                                                |
| `probe6d.ts` | Só evento de espelho vai ao Google; tarefa/rotina/lembrete/evento local → zero requisição; chaves do corpo                                         |
| `probe7.ts`  | Conteúdo hostil: campos, 6 esquemas de link, 10 RRULEs, 3 000 exceções, fusos, datas extremas, volume de 2 000 eventos                             |
| `probe7b.ts` | Custo do `flattenHtml` com `<` sem `>` (SEG-3-01)                                                                                                  |
| `probe8.ts`  | Página de 1 337 131 bytes do servidor falso recusada pelo cliente como `network` (SEG-3-02)                                                        |
| `probe9.ts`  | Callback com cofre não configurado, cabeçalhos do `303`, série espelho e o e-mail no log (SEG-3-04)                                                |
| `probe10.ts` | `Location` sem `code`/`state`; fila fantasma e `pendingPushes` depois de desconectar (SEG-3-06)                                                    |
| `probe11.ts` | Variantes de caminho/codificação na exceção do callback e `Sec-Fetch-Site` em rota comum                                                           |

## 9. Verificações

Execução em 16/11/2026, na árvore limpa sobre `3926e28`:

- `npm run typecheck`: passou (três projetos: raiz, web e e2e).
- `npx vitest run --maxWorkers=4` (suíte inteira): **185 arquivos, 2 692 testes, todos verdes**
  (183,9 s). `--project web` isolado com `--maxWorkers=4`: 80 arquivos, 1 026 testes, verdes.
- `npx vitest run` do escopo da fase 3 (contratos, `packages/domain/src/google`, os cinco
  `services/google-*`, rotas do Google, `security.test.ts`, cliente/hooks e telas do Google, falso
  do Google): **29 arquivos, 480 testes, todos verdes** (16,7 s).
- Sem `--maxWorkers`, esta máquina abre 185 workers e a rodada completa teve **3–6 falhas
  intermitentes** em testes de tela com jsdom (`integrations`, `features`, `command-menu`,
  `session`, `settings/calendar`, `calendar-drag-undo`) por timeout de `findByRole` sob carga; os
  seis arquivos passam juntos com `--maxWorkers=2` (73 testes) e cada um passa sozinho. Não é
  falha de código da fase 3: é a máquina saturada pelo runner.
- `npx prettier --write docs/seguranca/fase-3.md`: aplicado.
- `npx eslint docs/seguranca/fase-3.md`: não há regra para Markdown no `eslint.config.js` (as
  regras são de TypeScript/JS); o comando responde "File ignored because no matching configuration
  was supplied", como na fase 2.
- Nenhum teste foi `it.fails`/`skip` (busca em `packages`, `apps` e `test-support`).
- Nenhum arquivo do repositório foi alterado por esta auditoria além deste relatório; nenhum
  `git add`/`commit`/`checkout` foi executado.

## 10. Arquivos lidos

Integralmente: `SECURITY.md`; `PROGRESSO.md`; `docs/contratos/fase-3.md` (seções 1, 2.x, 2.14, 5,
6 e 9); `docs/seguranca/fase-2.md`; `packages/contracts/src/google.ts`;
`packages/db/drizzle/0009_google_calendar.sql`; `packages/crypto/src/{secrets,subkeys,blob}.ts`;
`packages/domain/src/google/{client,endpoints,errors,html,map,oauth,pkce,recurrence-map,redact}.ts`;
`packages/domain/src/services/{google-accounts,google-sync-pull,google-sync-push,google-conflicts,google-jobs,index}.ts`;
`packages/domain/src/{vault,ctx,errors,scheduler}.ts`;
`apps/server/src/{security,session,env,main,app,errors,config,test-helpers,static}.ts`;
`apps/server/src/routes/google.ts`; `apps/web/src/api/{google,google-hooks}.ts`;
`apps/web/src/pages/settings/{integrations,google-card,google-calendar-picker,google-status-line}.tsx`;
`apps/web/src/pages/calendar/{google-mirror-mark,event-dialog,agenda-item}.tsx`;
`test-support/{google-fake-server,network-guard.setup}.ts`; `vitest.config.ts`.

Consultados por trechos, assinaturas ou busca: `packages/contracts/src/{agenda,events,calendar,tasks,routines,reminders}.ts`
(schemas citados na auditoria); `packages/db/src/{index,export}.ts`;
`packages/crypto/src/index.ts`; `packages/domain/src/{core,paths,registry,entities}.ts`;
`packages/domain/src/google/{hash,palette}.ts` e `packages/domain/src/services/{events,calendars,exporter,google-mirror}.ts`
(nomes de função, filtros e ganchos); `packages/domain/src/services/*.test.ts`,
`packages/contracts/src/google.test.ts`, `apps/server/src/{security,routes/google,routes/google-callback}.test.ts`,
`apps/web/src/pages/settings/*.test.tsx` e `apps/web/src/pages/calendar/*.test.tsx` (nomes e
asserções dos S16–S31); `apps/web/src/pages/calendar/{calendar-shell,calendar-sidebar}.tsx` e
`apps/web/src/api/client.ts` (gates de foco/visibilidade e validação de resposta).
