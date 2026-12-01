# QA — Fase 3 (Integração Google Calendar)

Data: 16/11/2026. Escopo: QA manual exploratório de **Configurações › Integrações (Google Calendar)**, da **escolha de calendários** e do **evento espelhado no calendário, na agenda, no Início e na busca**, com o app real (servidor de `apps/server` + build de `apps/web`) no Chrome instalado, dirigido por Playwright, como uma pessoa usaria. Nenhum arquivo de `apps/` ou `packages/` foi alterado; o único arquivo do repositório criado é este.

Base da rodada: commit `3926e28` (`feat: jobs, integracao e fiacao do motor do Google (fase 3, B6)`), árvore limpa às 14:26 (horário local), build em `%TEMP%\opencode\qa3\web-dist`. Durante a rodada outros agentes commitaram (`1dcf9ed`) e deixaram 15 arquivos modificados na árvore em trabalho — inclusive `google-mirror-mark.tsx` e `apps/server/src/routes/google.ts`. **Nada disso foi retestado aqui**; os achados valem para o commit `3926e28`.

Regra que esta rodada respeitou: **nenhuma conta real do Google e nenhuma rede real**. Todo o "Google" desta rodada foi o `test-support/google-fake-server.ts` em loopback, com `CUPULA_E2E=1` e `CUPULA_GOOGLE_TEST_ENDPOINTS` apontando para ele.

## Como rodar

Pré-requisitos: Node 26.13.0, Google Chrome em `C:\Program Files\Google\Chrome\Application\chrome.exe` e as dependências já instaladas. Nada foi baixado (sem `npm install`, sem `npx playwright install`).

1. Build temporário, **nunca** em `apps/web/dist` (outro agente usa):

   ```powershell
   cd apps/web
   npx vite build --outDir "$env:TEMP\opencode\qa3\web-dist" --emptyOutDir
   ```

   Build em 1,56 s; aviso de chunk de 828 kB em Anotações (o mesmo da fase 2).

2. **Um supervisor** (`…\qa3\scripts\supervisor.mjs`) sobe, num processo só, o servidor falso do Google e **dois** servidores da Cúpula:

   - porta **4474**, com `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` fictícios do falso, `CUPULA_E2E=1` e `CUPULA_GOOGLE_TEST_ENDPOINTS=http://127.0.0.1:<porta do falso>` — é o app "configurado";
   - porta **4475**, **sem** as duas variáveis — é o estado "não configurado" da seção 7.3 do contrato.

   O supervisor também expõe um canal de controle em `127.0.0.1:4463` (`/state`, `/requests`, `/op`) para manipular o falso de fora (fixtures, `failNext`, `setConsent`, `setNow`, revogação). O servidor da Cúpula é `…\qa3\scripts\servidor.mjs`, um lançador de 50 linhas que chama `createCupula` + `createApp` com `webDist` temporário; o `main.ts` não aceita `webDist` por ambiente, então é instrumentação de QA — nada disso existe no app entregue.

   ```powershell
   $env:CUPULA_PORT='4474'
   $env:CUPULA_DATA_DIR="$env:TEMP\opencode\qa3\data"
   $env:CUPULA_WEB_DIST="$env:TEMP\opencode\qa3\web-dist"
   $env:CUPULA_E2E='1'
   $env:CUPULA_GOOGLE_TEST_ENDPOINTS='http://127.0.0.1:<porta do falso>'
   $env:GOOGLE_CLIENT_ID='test-client-id'
   $env:GOOGLE_CLIENT_SECRET='test-client-secret'  # scan-secrets: allow (valor fictício do servidor falso)
   node scripts/supervisor.mjs
   ```

   O app abre em `http://cupula.localhost:4474` (e `:4475`). Pastas de dados exclusivas da QA (`…\qa3\data`, `…\qa3\data-sem-credencial`); nada da pasta `data/` do repositório.

3. Chrome real via `@playwright/test` do workspace `e2e`, importado por caminho absoluto da raiz em scripts temporários (`…\qa3\scripts\*.mjs`). Cada script abre o Chrome com `channel: 'chrome'`, `locale: 'pt-BR'`, `timezoneId: 'America/Sao_Paulo'` e captura console, `pageerror`, respostas ≥ 400 e requisições falhas.

4. Senha mestra dos cofres de QA: `cúpula de teste qa3 2026` (4474) e `cúpula de teste qa3 sem credencial` (4475). O cadastro leva ~0,5–2 s de Argon2; com a máquina ocupada o login chegou a 1,9 s (ver "Observações de instrumentação").

5. Capturas em `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa3\shots\`; passos em `…\qa3\passos.jsonl`. A pasta inteira é descartável.

**Desvio obrigatório por causa do QA-3-01.** Com o servidor falso, o botão "Conectar Google" (e "Reconectar") **não funciona**: o front recusa a URL `http` do authorize no schema e mostra um toast genérico. Para conseguir exercitar o resto do roteiro, os scripts pegaram a URL em `POST /api/v1/integrations/google/connect` (mesma rota que o botão usa) e navegaram a ela à mão. O restante do fluxo — authorize do falso, `code`, callback em `127.0.0.1`, `state`/PKCE, troca de token, `calendarList`, volta para `?google=conectado` — foi o de verdade.

## O que foi coberto

|   # | Fluxo                                                                           | Como terminou                                                                                                       |
| --: | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
|   1 | Configurações › Integrações sem credencial (`:4475`)                            | ok: "Faltam GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET…", botão desabilitado com `aria-describedby` (QA-3-10 no texto) |
|   2 | Conectar com credencial, pelo botão da tela                                     | **falha com o falso** (QA-3-01); fluxo completo só por navegação manual                                             |
|   3 | Recusar o consentimento no authorize                                            | ok: `?google=recusado` e "Você não autorizou o acesso. Nada foi alterado."                                          |
|   4 | Conectar de verdade (authorize → callback → troca de token → `calendarList`)    | ok: "Google conectado.", conta, data, escopos, "Ainda não sincronizou"                                              |
|   5 | `state` reusado (já consumido)                                                  | ok: `?google=expirado` e "A tentativa de conexão expirou. Tente de novo."; a conta continuou conectada              |
|   6 | Escolher dois calendários com cores; compartilhado desabilitado                 | ok: Pessoal QA (azul) e Trabalho QA (âmbar) escolhidos; "Equipe (compartilhado)" com selo e motivo                  |
|   7 | Calendário-espelho na barra lateral, com nuvem e "do Google"                    | ok: os dois aparecem; sem conexão, "não sincronizando"                                                              |
|   8 | Eventos do falso na grade (mês, semana, dia), na agenda e no Início             | grade e dia ok, **sem marca visível** (QA-3-04); agenda com nuvem + "do Google"                                     |
|   9 | Criar evento na Cúpula e ver no falso                                           | ok **com desvio**: o evento só vai para o Google se o calendário padrão for o espelho (QA-3-05)                     |
|  10 | Mudar o título no falso e ver na Cúpula com "sincronizar agora"                 | ok: título novo na agenda e no diálogo                                                                              |
|  11 | Mudar no falso e ver ao voltar o foco (~35 s depois)                            | ok: o foco disparou a rodada e trouxe o título novo                                                                 |
|  12 | Apagar uma ocorrência na Cúpula ("só este")                                     | ok: o falso recebeu `EXDATE:20261124T120000Z` na série                                                              |
|  13 | Cancelar uma ocorrência no falso                                                | ok: a ocorrência de 1/12 sumiu da agenda depois de sincronizar                                                      |
|  14 | Série com regra fora da gramática (`FREQ=DAILY;BYHOUR=7`)                       | **só o status**: "1 série com regra fora do formato da Cúpula"; nenhuma ocorrência na agenda (QA-3-03)              |
|  15 | Conflito: mudar dos dois lados                                                  | ok no motor (`winner: remote`, `fields: [title]`, log em Atividades), **sem indício na tela** (QA-3-07)             |
|  16 | Erro 500 do Google na puxada                                                    | ok: `error.code = server_error`, "Falha ao sincronizar: O Google teve um problema…" e aviso no sino                 |
|  17 | Erro 429 do Google na puxada                                                    | ok: `rate_limited`, "O Google pediu para esperar um pouco" e aviso no sino                                          |
|  18 | Aviso do sino abrindo Configurações › Integrações                               | ok: `/configuracoes/integracoes`; contador desatualizado até recarregar (QA-3-08)                                   |
|  19 | Token revogado no falso (`reconnect_required`)                                  | ok: faixa "Precisa reconectar", botão "Reconectar", link do `myaccount`, escopos e selo "Precisa reconectar"        |
|  20 | Desconectar mantendo os eventos e seguir usando                                 | ok: "4 eventos mantidos como cópia local", revogação no falso, eventos na agenda com a marca                        |
|  21 | Desconectar apagando os importados                                              | ok: "4 eventos importados apagados"; calendários, nomes e cores ficaram                                             |
|  22 | Seguir sem conta (criar evento local, abrir calendário, buscar)                 | ok: nada foi pedido ao falso                                                                                        |
|  23 | Reconectar depois de apagar                                                     | **os eventos do Google não voltaram** (QA-3-06)                                                                     |
|  24 | Evento importado na busca global                                                | ok: resultado "Consulta médica (versão do Google) · evento" abriu `?evento=…&data=2026-11-18`                       |
|  25 | Nota vinculada a evento importado, sobrevivendo a mudança vinda do Google       | ok: `pageId` intacto e o evento aparece em `GET /pages/:id/attached`                                                |
|  26 | Teclado só: gatilho do seletor, `Enter`, foco preso, `Escape` e foco de volta   | ok nos dois diálogos (seletor de calendários e evento)                                                              |
|  27 | 360 px: calendário, agenda, cartão das Integrações (conectado e sem credencial) | ok, sem transbordo (`scrollWidth = 360`, cartão 345)                                                                |
|  28 | Tema escuro em 1280 e 360, pelo ajuste de Aparência                             | ok, `color-scheme: dark`, legível                                                                                   |
|  29 | Console e rede                                                                  | **erro de CSP em toda abertura do calendário** (QA-3-02); 409 ao desconectar (QA-3-09); nenhum outro erro           |

Total: 29 fluxos em 29 scripts de roteiro (mais 11 de diagnóstico, o supervisor, o lançador do servidor e a `lib.mjs`), **67 capturas** em `shots/` (68 arquivos, um de diagnóstico) e 167 linhas em `passos.jsonl`. Vários passos foram refeitos por seletor do próprio roteiro (por exemplo `getByRole('button', { name: 'Semana' })` quando o seletor de visão é `role="tab"`, ou `getByRole('option')` no seletor de nota, que só busca depois de digitar). Esses foram refeitos e não entram como achado.

## Achados

Legenda de severidade: Bloqueante, Alta, Média, Baixa, Cosmética. Nada foi corrigido por esta tarefa. Nos achados sem menção a console ou rede, não houve erro de console nem requisição falha no momento da reprodução (os `net::ERR_ABORTED` de navegação entre telas não contam).

### QA-3-01 — "Conectar Google" recusa a URL do servidor falso e o fluxo não anda (Alta)

**Onde provavelmente está:** `packages/contracts/src/google.ts:238` — `googleConnectResultSchema.authorizationUrl` tem `refine(isHttpsUrl)`, e `isHttpsUrl` (linha 182) só aceita `https:`. O servidor falso é `http://127.0.0.1:<porta>/o/oauth2/v2/auth` (contrato 6.9), então a resposta passa no servidor e **falha no schema do front** (`apps/web/src/api/google.ts:45`), dentro do `useMutation`.

**Reproduzir:**

1. Servidor com credenciais fictícias e `CUPULA_E2E=1` + `CUPULA_GOOGLE_TEST_ENDPOINTS` apontando para o falso.
2. Configurações › Integrações › **Conectar Google** (ou **Reconectar**, no estado `reconnect_required`).
3. Olhe o toast e o log de requisições do falso.

**Esperado (contrato 6.9, 2.2 e 7.3):** o botão chama `POST …/connect` e navega para o authorize do falso; o e2e da fase inteira é possível pelo servidor falso.

**Obtido:** toast "Não deu para começar a conexão — Algo não saiu como esperado. Tente de novo." (genérico, sem pista do que falhou), **uma** requisição `POST /api/v1/integrations/google/connect` 200 e **nenhuma** requisição ao falso (`countRequests() = 0`). O `POST` devolve a URL correta; quem a rejeita é o parse do front. A mesma recusa acontece em "Reconectar".

**Evidência:** `…\qa3\shots\qa3-05-conectar-falha-com-falso.png`; `passos.jsonl` com `"passo":"conectar pelo botão"` e `"passo":"POST /connect cru"` (200 com `authorizationUrl` http); contadores do falso zerados naquele momento.

**Por que importa:** é o único caminho para exercitar a integração sem a conta real e sem rede. Enquanto o schema do front recusar `http://127.0.0.1`, **nenhum e2e do fluxo de conexão consegue passar** pelo botão, e o app esconde a causa num toast genérico. A correção é de contrato: aceitar `http` **só** para loopback e **só** em modo de teste (por exemplo, o schema recebendo esse contexto), ou o falso servir https; e o toast poderia distinguir "resposta inesperada" de "falha de rede".

### QA-3-02 — Erro de CSP no console a cada abertura do calendário (Média)

**Onde provavelmente está:** `apps/web/src/pages/calendar/fullcalendar-adapter.tsx` (`stripInjectedIconFont`, chamado em `useLayoutEffect` com `[view]`). O `@font-face` dos ícones é apagado por CSSOM no mesmo tick, mas o Chrome já pediu a fonte antes; a CSP do app tem `font-src 'self'`, então o `data:` é bloqueado.

**Reproduzir:**

1. Abra `/calendario` (mês, semana, dia ou agenda).
2. Olhe o console.

**Esperado (regra da fase e critério desta tarefa):** console sem erro de CSP — o QA-2-13 foi justamente "corrigido" na fase 2.

**Obtido:** um erro por abertura de página, nas quatro visões (e só no calendário; Início, Anotações e Configurações não têm):

```
Loading the font 'data:application/x-font-ttf;charset=utf-8;base64,AAEAAAALAIAAAwAwT1MvMg8…'
violates the following Content Security Policy directive: "font-src 'self'". The action has been blocked.
```

O `<style data-fullcalendar>` fica com 248 regras e **sem** `@font-face` no fim (a remoção funciona), o que confirma que é corrida entre a inserção e a remoção, não regra que sobrou.

**Evidência:** `…\qa3\shots\qa3-57-calendario-360.png` (a captura é só de contexto; o erro é de console); `passos.jsonl` com `"passo":"csp mes|semana|dia|agenda"`; e a varredura por rota (`"passo":"csp por rota"`: só `/calendario` e `/calendario?view=agenda` acusam).

**Por que importa:** é ruído em toda visita ao calendário, some com qualquer bloqueio estrito da CSP e mostra que a remoção por CSSOM não resolve o carregamento. Já era baixa na fase 2; aqui vale como média porque o requisito "console sem erro de CSP" está explícito nesta tarefa.

### QA-3-03 — Série com regra fora da gramática entra em modo espelho, mas não aparece na agenda (Alta)

**Onde provavelmente está:** `packages/domain/src/services/google-jobs.ts` — `syncNow` chama `runOnce(ctx, { trigger: 'manual' })` e o job de polling chama `runOnce(ctx, { trigger: 'poll' })`; **nenhum dos dois** passa `mirrors: true` (só o job diário `google.mirror_refresh`, e o comentário do serviço de espelho fala em "uma rodada que acabou de descobrir espelho novo"). A série é registrada (`calendar_mirror_series`) e as ocorrências ficam para o job diário, até 24 h depois.

**Reproduzir:**

1. Conectado, com um calendário escolhido, crie no falso uma série `RRULE:FREQ=DAILY;BYHOUR=7` começando hoje.
2. "Sincronizar agora".
3. Veja a barra lateral e a agenda.

**Esperado (contrato 2.8, decisão 12 do `PROGRESSO.md`):** a série é espelhada por instância numa janela de 7 dias atrás a 120 à frente; "a ocorrência aparece na agenda, é editável e apagável".

**Obtido:** a barra lateral mostra **"1 série com regra fora do formato da Cúpula"** e o `GET …/status` responde `unsupportedSeries: 1`, mas **nenhuma** ocorrência da série existe no feed/`GET /events` (a janela de 14 a 30/11 tinha 5 itens: só as Standups, a reunião, a consulta e o aniversário). Depois de reconectar e de uma puxada completa, o status continuou `unsupportedSeries: 1` e a agenda continuou sem a série.

**Evidência:** `…\qa3\shots\qa3-11-mes-com-eventos-1280.png` (a série não aparece; o selo do status aparece) e `qa3-31-reconnect-required-1280.png` (selo); `passos.jsonl` com `"passo":"status e feed"` (`unsupportedSeries: 1` e a lista de itens sem a série) e `"passo":"grade do mês"` (9 eventos, nenhum "Plantão"); o falso tinha o mestre `evt_5` "Plantão (regra estranha)" confirmado.

**Por que importa:** o caminho declarado no contrato para a série rara fica invisível justamente na primeira sincronização — o dono vê o aviso de que há uma série especial e não vê evento nenhum. E, como não há ocorrência, **o diálogo da 7.4 com os escopos desabilitados não pôde ser testado**. Pelo código (`apps/web/src/pages/calendar/google-mirror-mark.tsx`, commit `3926e28`), `googleMirrorOf` sempre devolve `kind: 'event'` porque o contrato ainda não expunha `google_recurring_event_id`; a árvore em trabalho já muda isso (não retestado). O caminho "espelho" precisa materializar na mesma rodada que descobre a série.

### QA-3-04 — A marca de espelhado não existe na grade (mês, semana e dia) (Alta)

**Onde provavelmente está:** `apps/web/src/pages/calendar/views/month-view.tsx` e `week-view.tsx` não passam `eventContent` ao `CalendarSurface`; o chip do FullCalendar fica com o conteúdo padrão (hora + título). A nuvem só entra no `AgendaItem` (`agenda-item.tsx:322`, agenda e Início) e na barra lateral.

**Reproduzir:**

1. Conectado, com eventos importados, abra `/calendario` no mês e na semana.
2. Compare com a visão de Agenda e a Início.
3. Confira o `aria-label` de cada `.fc-event`.

**Esperado (contrato 1, critério de pronto, e 7.4):** "ver os eventos deles na grade com a marca de espelhado"; "No chip e na lista, um ícone de nuvem antes do título… o texto sempre presente".

**Obtido:** na grade, **0 de 9** eventos do mês e **0 de 4** da semana têm `[data-google-mark]`; o chip mostra só "09:00 Stan…", "10:00 Cons…" e o título truncado. A única pista é o nome acessível, que termina em ", do Google" ("09:00–09:15, Standup semanal, evento do calendário Trabalho QA, do Google"). Na **agenda** e na **Início** a nuvem + "do Google" aparecem corretamente antes do título. Um evento local e um importado ficam indistinguíveis a olho nu no mês e na semana.

**Evidência:** `…\qa3\shots\qa3-11-mes-com-eventos-1280.png`, `qa3-12-semana-com-eventos-1280.png`, `qa3-13-dia-com-eventos-1280.png` (grade sem nuvem) e `qa3-14-agenda-com-eventos-1280.png` (agenda com "☁ do Google"); `passos.jsonl` com `"passo":"grade do mês"` (`total: 9, comMarcador: 0`), `"passo":"grade da semana"` (`total: 4, comMarcador: 0`) e `"passo":"visão do dia"` (`total: 1, comMarcador: 0`).

**Sobre a pergunta do roteiro ("a marca só por nome acessível faz falta visível?"):** faz. Numa agenda com eventos próprios e importados no mesmo dia, quem enxerga não tem como saber o que veio do Google sem abrir cada chip; e a regra da fase 2 ("ícone e cor nunca são o único indício") é o contrário do que ficou — aqui o texto existe, mas só para quem usa leitor de tela. O lugar certo é o chip (ícone de nuvem de 12–14 px antes da hora) e, na visão de dia/semana, o mesmo.

### QA-3-05 — Não há como criar evento num calendário do Google pela interface (Média)

**Onde provavelmente está:** `apps/web/src/pages/calendar/event-dialog.tsx` não tem seletor de calendário; `calendar-shell.tsx:1161` usa `defaultCalendarId ?? calendars[0]?.id`; e `apps/web/src/pages/settings/calendar.tsx` edita só `weekStartsOn` e `timeZone` (o `defaultCalendarId` existe na API desde a fase 2, sem tela).

**Reproduzir:**

1. Conectado, com "Pessoal QA" e "Trabalho QA" escolhidos.
2. Abra `/calendario` e clique em "Novo evento".
3. Procure onde escolher o calendário de destino; depois procure "calendário padrão" nas Configurações.

**Esperado (contrato 1: "criar um evento na Cúpula e vê-lo no Google"):** o evento novo pode ir para o calendário espelho (escolha no diálogo ou um padrão configurável).

**Obtido:** o diálogo não tem campo de calendário e o padrão é o primeiro da lista ("Pessoal", local). Eventos criados assim **não** vão ao Google. Para fazer o roteiro, o `defaultCalendarId` foi apontado para o espelho via `PATCH /api/v1/settings` — e aí sim o evento foi criado e chegou ao falso (id `evt_6`, `09:30–10:15`, `America/Sao_Paulo`, `etag r4`). Hoje, pela tela, calendário do Google só recebe evento que veio dele.

**Evidência:** `…\qa3\shots\qa3-16-novo-evento-1280.png` (diálogo sem calendário) e `qa3-17-evento-criado-1280.png`; `passos.jsonl` com `"passo":"calendário padrão apontado para o espelho"` e `"passo":"eventos no falso depois do push"`; e o `POST /calendar/v3/calendars/qa.cupula%40example.com/events` no log do falso.

**Por que importa:** sem isso, metade do critério de pronto (Cúpula → Google) depende de uma preferência que não existe na interface. É decisão de tela: um `Select` de calendário no diálogo (com "Padrão" no topo) resolve, ou uma seção "Calendário padrão" nas Configurações.

### QA-3-06 — Reconectar depois de "desconectar apagando os eventos" não reimporta nada (Alta)

**Onde provavelmente está:** `packages/domain/src/services/google-sync-pull.ts` — a busca por `google_event_id` devolve a linha mesmo com `deletedAt` preenchido (`findEventByGoogleId`, linhas 545–552) e a aplicação usa `local.deletedAt === null ? local.id : null` (linha 1071); com o tombstone da desconexão, a puxada seguinte não recria o evento.

**Reproduzir:**

1. Conectado, com eventos importados (4 no cofre de QA).
2. Configurações › Integrações › Desconectar, marcando **"Apagar também os eventos importados"**.
3. Reconecte (a conta é a mesma, os calendários continuam escolhidos) e clique em "Sincronizar agora".

**Esperado (2.11: "ao reconectar, o vínculo é refeito pelo `google_calendar_id`, sem duplicar calendário"; e 1, "ver os eventos deles na grade"):** os eventos do Google voltam para a agenda dos espelhos.

**Obtido:** a rodada foi **ok** (`lastSyncResult: ok`, sem erro), o log do falso mostra puxada **completa** (sem `syncToken`) dos dois calendários, com os 6 eventos no falso (`evt_1`, `evt_2`, `evt_6`, `evt_3`, `evt_4`, `evt_5`), e a agenda ficou **só com os eventos locais** ("Evento local sem Google" e o "Dentista QA3", que perdeu a origem e virou `origin: local`). Nada foi importado.

**Evidência:** `…\qa3\shots\qa3-45-desconectado-apagando-1280.png` ("4 eventos importados apagados") e `qa3-46-agenda-sem-importados-1280.png`; `passos.jsonl` com `"passo":"agenda depois de apagar"` (`consulta: false`); e, do script de diagnóstico `10-diag-dados2.mjs` (saída no console, não no `passos.jsonl`): `GET /agenda/feed` e `GET /events` de 14 a 30/11 devolvendo **só os dois locais**, `GET …/status` com `lastSyncResult: "ok"` e `listEvents` do falso com os 6 eventos — mais o log do falso com `GET …/events` **sem** `syncToken` para os dois calendários.

**Por que importa:** desconectar é reversível por desenho; apagar os importados é uma escolha explícita que não deveria queimar o vínculo para sempre. Do jeito que está, quem apaga uma vez nunca mais vê os eventos daquele calendário na Cúpula — só criando outro calendário local ou outro cofre.

### QA-3-07 — Conflito de sincronização é resolvido e registrado, mas a tela não mostra nada (Média)

**Onde provavelmente está:** `useGoogleConflicts` (`apps/web/src/api/google-hooks.ts`) não é usado por nenhuma tela; não há chave de i18n de conflito na integração (só a `calendar.conflict` da fase 2, que é o 409 entre abas), e `google-status-line.tsx`/`google-card.tsx` não trazem a contagem.

**Reproduzir:**

1. Com um evento importado sincronizado, mude o título na Cúpula e salve.
2. Mude o mesmo evento no Google (no falso: `PATCH` com o relógio do falso 10 min à frente).
3. "Sincronizar agora" e abra Configurações › Integrações, o calendário e Atividades.

**Esperado (2.6: "A tela mostra o resultado ('3 conflitos resolvidos, o Google venceu em 2') e o log fica em Atividades e em `GET …/conflicts`"):** a resolução aparece em algum lugar além do histórico.

**Obtido:** o motor acertou — `GET …/conflicts` devolve `winner: "remote"`, `reason: "precondition_failed"`, `fields: ["title"]` —, o título do Google venceu e o `activity_log` tem "Conflito de sincronização resolvido: versão do Google" (Atividades, com o ator "Sincronização"). **Nenhuma tela** fala de conflito: o cartão das Integrações, a barra lateral e o diálogo ficam iguais; só a Atividades mostra o resultado.

**Evidência:** `…\qa3\shots\qa3-24-depois-do-conflito-1280.png` (tela sem indício) e `qa3-25-atividades-conflito-1280.png` (linha do conflito); `passos.jsonl` com `"passo":"conflito"`.

**Por que importa:** o dono pediu "com log", e o log está lá; mas o desfecho "o Google sobrescreveu o seu título" é uma surpresa que a tela deveria contar — é o que o contrato chama de "a tela mostra o resultado". Um número ao lado do status (e o detalhe em "Conflitos" no cartão) fecha isso sem inventar segunda linha do tempo.

### QA-3-08 — O contador do sino não se atualiza quando chega erro novo de sincronização (Baixa)

**Onde provavelmente está:** `apps/web/src/shell/notifications.tsx` — `useUnreadNotifications` é consultado no mount/intervalo e **não** é invalidado por `useSyncNow` (`google-hooks.ts` invalida `['google']`, `['agenda']` e `['events']`, não a lista de avisos).

**Reproduzir:**

1. Conectado, com o sino zerado (ou com 1 aviso já lido).
2. Faça o falso falhar (`failNext` 500 e depois 429) e clique em "Sincronizar agora".
3. Compare o rótulo do sino com `GET /api/v1/notifications`.

**Esperado (I14 e 7.3):** o aviso "aparece no sino" logo depois da rodada.

**Obtido:** a API tinha 3 avisos não lidos (revogado, `server_error`, `rate_limited`) e o sino continuava anunciando **"Notificações, 1 não lida"** até recarregar a página, quando passou a "3 não lidas" e a lista mostrou os três. O aviso existia e o clique nele abria as Configurações — só o contador não acompanhava.

**Evidência:** `…\qa3\shots\qa3-31-reconnect-required-1280.png` (sino com "1" e três selos de problema no cartão) e `qa3-61-sino-lista-1280.png` (depois do reload, com os três avisos); `passos.jsonl` com `"passo":"sino x api"` (`api: 3, sino: "Notificações, 1 não lida"`).

**Por que importa:** o sino é o canal combinado para o erro chegar até a pessoa; com o contador atrasado, a falha pode passar despercebida por quem está com o app aberto.

### QA-3-09 — 409 no console ao desconectar: a lista remota de calendários é consultada depois da desconexão (Baixa)

**Onde provavelmente está:** `apps/web/src/pages/settings/integrations.tsx` + `useGoogleCalendars(connected)` — a consulta é invalidada no `onSuccess` do `useDisconnectGoogle` enquanto `connected` ainda é verdadeiro no ciclo que dispara a requisição; a rota responde `409` (conta desconectada).

**Reproduzir:**

1. Configurações › Integrações, conectado, com o cartão já carregado.
2. "Desconectar" (com qualquer uma das duas opções).
3. Olhe o console e a aba de rede.

**Esperado:** nenhuma requisição depois da desconexão (a tela já não precisa da lista remota).

**Obtido:** `Failed to load resource: the server responded with a status of 409` e `GET /api/v1/integrations/google/calendars` 409 no console, uma vez por desconexão. A tela final está correta (estado desconectado, sem erro visível).

**Evidência:** `…\qa3\shots\qa3-41-desconectado-mantendo-1280.png` e `qa3-45-desconectado-apagando-1280.png`; `passos.jsonl` com as entradas de desconexão; a resposta 409 registrada pelo coletor de rede.

**Por que importa:** é baixa (nada quebra), mas é erro no console em um fluxo normal e fácil de evitar (invalidar a lista remota só quando a conta continuar conectada, ou desabilitar a consulta antes).

### QA-3-10 — Sem credencial: falta o link para o README e o trecho numerado (Baixa)

**Onde provavelmente está:** `apps/web/src/pages/settings/google-card.tsx` (`NotConfiguredCard`) usa as chaves `settings.integrations.notConfigured.*`; não há `<a>` para o README nem passos numerados.

**Reproduzir:**

1. Servidor sem `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (`:4475`), Configurações › Integrações.

**Esperado (7.3: "cartão explica o que falta, com o trecho numerado da seção 10 e link para o README"):** o texto do README, clicável, com os passos.

**Obtido:** explica bem o que falta ("Faltam GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no arquivo `.env`, na raiz do projeto"), onde está ("O passo a passo está em README.md, na seção 'Google Calendar (opcional)', na pasta do projeto") e por que o botão está desligado (ligado por `aria-describedby`) — mas **sem link** e **sem os passos**.

**Evidência:** `…\qa3\shots\qa3-49-sem-credencial-1280.png`, `qa3-50-sem-credencial-360.png` e `qa3-51-sem-credencial-360-escuro.png`; `passos.jsonl` com `"passo":"sem credencial"` (`botaoDesabilitado: true`, `aria-describedby` preenchido).

**Por que importa:** é o primeiro contato de quem vai configurar a integração; mandar procurar um arquivo no disco é o único caminho hoje.

### QA-3-11 — "Última alteração" no diálogo é a data local, não a do Google (Cosmética)

**Onde provavelmente está:** `apps/web/src/pages/calendar/google-mirror-mark.tsx` (`googleMirrorOf`), no commit `3926e28` — o próprio comentário dizia que o contrato ainda não devolvia o `updated` do Google e que a data mostrada era a do registro local. A árvore em trabalho já corrige (`externalUpdatedAt`), não retestado.

**Reproduzir:**

1. Abra um evento importado cuja última alteração no Google é anterior à Cúpula (por exemplo, depois de editar o vínculo de nota aqui).

**Esperado (7.4: "a data da última atualização remota"):** a data do Google.

**Obtido:** "Espelhado do Google · Última alteração: 16/11/2026, 15:02" com o carimbo local (15:02 era a hora do meu salvamento, enquanto o `updated` do falso era 18:02 UTC). A linha "Espelhado do Google" e o conteúdo estão certos; só a data tem procedência diferente da prometida.

**Evidência:** `…\qa3\shots\qa3-20-dialogo-serie-google-1280.png` e o texto lido no diálogo ("Espelhado do Google / Última alteração: 16/11/2026, 15:02").

**Por que importa:** é o único dado da 7.4 que promete "do Google"; ao lado de um evento que muda dos dois lados, a data errada pode esconder que a última mudança foi remota.

## O que funcionou bem

- **Sem credencial (7.3):** mensagem fechada, nome das duas variáveis, onde fica o `.env`, botão desabilitado com o motivo em `aria-describedby` — o estado é compreensível e não engana.
- **Conexão:** authorize do falso → `code` → callback em `127.0.0.1` (com a exceção de `Host`/`Origin` funcionando) → troca de token → `calendarList` → volta para `/configuracoes/integracoes?google=conectado` e "Google conectado." O `state`/PKCE do servidor estão certos (o falso só aceita `S256`, recusa `state` desconhecido e reusa falha).
- **Recusa e expiração:** `?google=recusado` com "Você não autorizou o acesso. Nada foi alterado." e `?google=expirado` com "A tentativa de conexão expirou. Tente de novo."; o `state` reusado não derrubou a conta já conectada.
- **Escolha de calendários:** diálogo com selo "Compartilhado" e o motivo escrito ("o escopo mínimo não dá acesso"), seletor de paleta por calendário, contador "2 de 3 escolhido", `Salvar escolha` criando os dois espelhos; a barra lateral ganhou "do Google" com nuvem nos dois.
- **Sincronização de ida:** evento criado na Cúpula (com o padrão apontado ao espelho) chegou ao falso com hora, fuso e `etag`; `POST …/events` no log do falso.
- **Sincronização de volta:** mudança de título no Google apareceu com "Sincronizar agora" e **também** ao voltar o foco (~35 s depois, com a janela de 30 s respeitada); a descrição com HTML do falso foi achatada em texto.
- **Conflito (motor):** "vence a mais recente" com `winner: remote`, `reason: precondition_failed`, `fields: ["title"]`, e a linha "Conflito de sincronização resolvido: versão do Google" na Atividades — o registro é limpo e não vaza valor de campo.
- **Série:** "só este" na Cúpula gerou `EXDATE:20261124T120000Z` na `recurrence` do mestre no falso; cancelar uma instância no falso fez a ocorrência de 1/12 sumir da agenda. O diálogo do evento mostra "Espelhado do Google".
- **Erros:** `500` e `429` viram `server_error`/`rate_limited` no status, com texto fechado na barra lateral ("Falha ao sincronizar: O Google teve um problema…" / "…pediu para esperar um pouco") e aviso no sino **uma vez por código** (`GET /notifications` com três avisos, sem repetição do mesmo corpo). O aviso abre `/configuracoes/integracoes`.
- **Token revogado:** faixa "Precisa reconectar" com explicação, link do `myaccount.google.com/permissions` e o botão; os selos "Precisa reconectar", "1 alteração a enviar" e "1 série com regra fora do formato da Cúpula" contam a história na barra lateral.
- **Desconectar mantendo:** "4 eventos mantidos como cópia local", revogação no falso (`/revoke`), eventos na agenda com a marca e "não sincronizando" nos espelhos; a agenda abriu e criou evento local sem conta.
- **Desconectar apagando:** "4 eventos importados apagados", calendários/nomes/cores mantidos (QA-3-06 é só a volta).
- **Busca e nota:** o evento importado aparece como resultado ("… · evento") e abre `?evento=…&data=2026-11-18`; a nota ligada ao evento sobreviveu a uma mudança vinda do Google (`pageId` intacto e `GET /pages/:id/attached` com o evento).
- **Teclado e foco:** `Enter` no gatilho abre o seletor com o foco dentro ("Calendários disponíveis"), `Escape` devolve o foco ao botão; na agenda, `Enter` no evento abre "Editar evento" e `Escape` fecha devolvendo o foco ao evento.
- **Leitor de tela (por papéis e nomes):** a nuvem é `role="img"` com nome "do Google", o item da agenda tem o nome completo ("10:00–11:00, Consulta médica, evento do calendário Pessoal QA, do Google"), a lista de escolhidos tem `aria-label` e a linha de status é `role="status"` + `aria-live="polite"` ("Sincronizado · Última sincronização agora mesmo · 1 alteração a enviar · 1 série com regra fora do formato da Cúpula").
- **360 px:** calendário, agenda, cartão conectado e cartão sem credencial sem transbordo (`scrollWidth = 360`; cartão 345) e botões do cartão com ~44 px de altura.
- **Tema escuro:** alternou pelo ajuste de Aparência (não só pela preferência do sistema), `color-scheme: dark`, legível em 1280 e 360.

Capturas de apoio dos fluxos que funcionaram, na mesma pasta `…\qa3\shots\`: `qa3-06-conectado-1280.png`, `qa3-09-calendarios-escolhidos-1280.png`, `qa3-10-calendario-com-espelhos-1280.png`, `qa3-14-agenda-com-eventos-1280.png`, `qa3-15-inicio-com-eventos-1280.png`, `qa3-17-evento-criado-1280.png`, `qa3-18-titulo-vindo-do-google-1280.png`, `qa3-19-foco-atualizou-1280.png`, `qa3-20-dialogo-serie-google-1280.png`, `qa3-21-escopo-apagar-1280.png`, `qa3-23-agenda-sem-a-cancelada-1280.png`, `qa3-35-busca-evento-importado-1280.png`, `qa3-36-evento-aberto-pela-busca-1280.png`, `qa3-38-evento-com-nota-1280.png`, `qa3-39-depois-do-sync-no-evento-com-nota-1280.png`, `qa3-40-desconectar-dialogo-1280.png`, `qa3-42-agenda-desconectada-1280.png`, `qa3-44-desconectar-apagando-1280.png`, `qa3-53-consentimento-recusado-1280.png`, `qa3-54-conectado-depois-de-recusar-1280.png`, `qa3-55-state-expirado-1280.png`, `qa3-57-calendario-360.png`, `qa3-58-integracoes-360.png`, `qa3-59-integracoes-1280-escuro.png`, `qa3-61-sino-lista-1280.png`, `qa3-62-aviso-abriu-configuracoes-1280.png`, `qa3-64-agenda-1280-escuro-ajuste.png`, `qa3-65-agenda-360-escuro.png`, `qa3-66-integracoes-360-escuro.png`.

## Problemas visuais observados nas capturas

- **Grade sem a marca** (QA-3-04): no mês, os chips ficam "09:00 Stan…", "10:00 Cons…", "Reunião…", truncados pela coluna; sem a nuvem, todos parecem locais.
- **Selo de série fora da gramática**: é um `Badge` âmbar no meio da coluna de status ("1 série com regra fora do formato da Cúpula"), que ocupa duas linhas na largura de 224 px da barra; em 360 px ele fica no meio do cartão do status, não junto do número de eventos.
- **Calendário compartilhado no seletor**: o `Checkbox` desabilitado não muda de aparência o suficiente para se ver "desligado" na captura; quem informa é o selo + a frase do motivo. Funciona, mas o estado visual do controle é fraco para um item que **não pode** ser marcado.
- **Contador do sino** (QA-3-08): o "1" ao lado do sino no mesmo instante em que o cartão mostra três problemas é a imagem que denuncia o atraso.

## O que não foi possível testar

- **Ocorrência de série em modo espelho e o diálogo da 7.4 com os escopos desabilitados:** a série não materializou nenhuma ocorrência (QA-3-03). O caminho de código estava morto no commit testado (`googleMirrorOf` sempre `kind: 'event'`); a árvore em trabalho já muda isso.
- **"Este e os próximos" numa série que já existe no Google:** depende do spike P0 e é território dos testes de domínio; não foi exercitado aqui.
- **e2e (`npm run e2e`):** não rodei — usa `apps/web/dist`, que outro agente estava usando, e o fluxo de conexão pelo botão não passaria com o falso (QA-3-01). A rodada inteira usou build e scripts próprios.
- **Conta real do Google e rede real:** proibido nesta tarefa; tudo passou pelo falso em loopback.
- **Leitor de tela real (NVDA/VoiceOver):** a acessibilidade foi conferida por papéis, nomes, teclado, foco e `aria-live`.
- **Firefox, Edge e Safari:** só o Chrome instalado.
- **Larguras intermediárias (768–1024 px):** a rodada cobriu 1280 e 360.
- **Cota e disjuntor (`quota`, recuo por falhas, 60 min de disjuntor):** não exercitados; só os erros pontuais 500/429.
- **`410 Gone` e sincronização completa por token vencido:** não exercitados na tela (o falso tem `expireSyncToken`, mas o roteiro não pediu).
- **Primeira sincronização de um calendário grande (100 000 itens, teto e erro visível):** fora do roteiro.
- **Job diário do espelho (`google.mirror_refresh`):** não esperei 24 h; por isso o QA-3-03 é sobre a primeira sincronização, não sobre a renovação da janela.
- **"1 alteração a enviar" que persistiu num ciclo:** num momento o selo ficou com 1 alteração depois de uma rodada `ok`, e o `POST …/events` seguinte não criou evento no falso (o cofre estava com a conta apontando para um falso que já tinha sido reiniciado, sem os calendários). Não fecha diagnóstico; fica para a próxima rodada.

## Observações de instrumentação

- **Login lento em máquina ocupada:** com vários Chrome abertos, o `POST /auth/login` chegou a 1,9 s de Argon2 e o script de login voltava antes de a casca aparecer (a URL já era `/`, então a espera por "não é `/entrar`" passava). O `entrar()` passou a esperar o botão "Buscar ou comandar" e o problema sumiu. Não é defeito do app.
- **Servidor falso em processo separado:** o supervisor mantém o falso e os dois servidores vivos quando um terminal de teste fecha; um `Start-Process` do PowerShell não segurava os filhos.
- **Reinício do supervisor no meio da rodada** (o servidor reiniciou às 18:0x UTC): o cofre, o app e o banco continuaram; o falso perdeu fixtures e tokens, o que gerou rodadas com `not_found`/`502` **de propósito de QA**, não do app. Nenhum achado se apoia nelas.
- **`clearRequests`** do canal de controle só passou a funcionar depois de virar `op` (`/op` com `clearRequests`); antes disso os contadores de "requisições depois da desconexão" contavam o total. Nada do relatório depende deles.

## Situação das verificações do repositório

Na hora de fechar esta rodada, na árvore em trabalho (`1dcf9ed` mais 15 arquivos modificados de outros agentes):

- `npm run typecheck`: **exit 0** (inclui `tsconfig.web.json` e `e2e/tsconfig.json`).
- `npx vitest run`: **185 arquivos, 2 701 testes passando, 1 falhando** (`apps/web/src/pages/settings/integrations.test.tsx`, 84,3 s). A falha é da árvore em trabalho de outro agente: o teste que ele está mudando (`+54` linhas no `git status`) procura a navegação "Seções das configurações" e não a encontra; não toquei em código nem em teste, e a árvore não foi medida com essa alteração na base desta QA (`3926e28`).
- `npx prettier --write docs/qa/fase-3.md` e `--check`: limpos.
- `npx eslint`: **não se aplica** — o único arquivo criado é este `.md`.
- **Não rodei `npm run e2e`** (ver "O que não foi possível testar").
- A build de `apps/web/dist` não foi tocada; `package.json` e `package-lock.json` intocados; nenhum `npm install`/`npx playwright install`; nenhum comando git que altere o repositório.

## Arquivos criados ou alterados

- `docs/qa/fase-3.md` (este arquivo), único arquivo do repositório.
- Fora do repositório, em `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa3\`: `web-dist/` (build), `data/` e `data-sem-credencial/` (cofres de QA), `scripts/` (supervisor, lançador do servidor, `lib.mjs`, 29 scripts de roteiro e 11 de diagnóstico), `shots/` (67 capturas), `passos.jsonl` e os logs do supervisor.
- Nada em `apps/` ou `packages/` foi alterado por esta tarefa.

## Sugestões para a próxima rodada

1. **QA-3-01 antes de tudo:** aceitar `http` de loopback no schema de `authorizationUrl` **só** em modo de teste (ou servir o falso por https), e fazer o toast dizer o que falhou. Sem isso não existe e2e da conexão e nenhuma rodada seguinte consegue usar o botão.
2. **QA-3-03:** materializar a janela do espelho na mesma rodada que descobre a série (ou enfileirar o `google.mirror_refresh` na hora), não só no job diário; depois disso, testar o diálogo da 7.4 com os escopos desabilitados.
3. **QA-3-04:** passar um `eventContent` (ou `eventClassNames` + um ícone) para o chip do mês/semana/dia, com a nuvem e o texto como na agenda.
4. **QA-3-05:** decidir o calendário do evento novo na interface (seletor no diálogo com "Padrão" no topo, ou seção "Calendário padrão" nas Configurações) e lembrar dos 44 px no celular.
5. **QA-3-06:** reviver o evento com `deleted_at` quando a puxada trouxer o mesmo `google_event_id` (ou apagar o tombstone na desconexão com `keepEvents: false`), e cobrir com teste de domínio "apaga, reconecta, puxa, volta".
6. **QA-3-07 e QA-3-08:** mostrar a contagem de conflitos ao lado do status (com "o Google venceu em N") e invalidar a lista de avisos no `useSyncNow`.
7. **QA-3-02:** resolver a corrida da fonte de ícones (remover o `@font-face` antes de a folha ser anexada, ou substituir a fonte por ícones SVG) e acrescentar ao e2e uma conferência de console por tela.
8. **QA-3-09, QA-3-10, QA-3-11:** desabilitar a consulta remota antes de invalidar na desconexão, linkar o README (e o trecho numerado) no cartão sem credencial e usar o `updated` do Google como data da linha "Espelhado do Google" (a árvore em trabalho já caminha nessa última).
