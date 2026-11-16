# Contrato da fase 3 — Integração Google Calendar

Data: 16/11/2026. Estado: proposto ao dono do produto. Complementa `docs/arquitetura.md` (fase 0), `docs/contratos/fase-1.md` e `docs/contratos/fase-2.md`, que continuam valendo: convenções de tabela, serviços com `ctx`, `Core.mutate` + `activity_log`, registro de entidades, desfazer, busca FTS, `/api/v1`, segurança HTTP, gramática fechada do `RRULE` (fase 2, 6.1), série + exceções expandidas na leitura (ADR 0009) e rotina ≠ evento ≠ hábito (ADR 0010). O que este documento acrescenta são as decisões da fase 3; o que ele contradiz está marcado como **desvio** e precisa de ADR.

Quem implementa segue o que está aqui. Dúvida que mude o resultado volta ao dono do produto (seção 11.2); ajuste pequeno se resolve no código com teste.

> **Aviso de escopo.** Esta é a primeira fase que fala com a internet. A regra do dono vale em dobro: **nenhum dado sai da máquina sem ele habilitar**. A conexão com o Google é o interruptor — desligada, nada é enviado, nada é pedido, e o app funciona como na fase 2.

## 1. Escopo e critério de pronto

Entra:

- **Conexão OAuth 2.0 com PKCE** a um projeto do Google Cloud do próprio dono: tela de conexão nas Configurações, escolha de calendários, status visível (última sincronização, erro, "sincronizar agora"), desconexão com revogação do token no Google.
- **Sincronização bidirecional de eventos** entre a Cúpula e os calendários escolhidos: criar, alterar, mover, redimensionar e apagar na Cúpula aparece no Google, e vice-versa.
- **Sincronização incremental** com `syncToken`, tratamento de `410 Gone` (sincronização completa), `googleEventId`, `etag`, polling a cada 5 minutos e ao voltar o foco da janela, sem webhooks.
- **Conflito "vence a alteração mais recente"**, com registro em tabela própria e em `activity_log`, e o que é (e o que não é) desfazível.
- **Série + exceções espelhadas**: `rrule` ⇄ `recurrence`, `event_exceptions.recurrence_at` ⇄ `originalStartTime`, `EXDATE`/`RDATE`, dia inteiro com `end` exclusivo, fuso do evento.
- **Calendários do Google escolhidos pelo dono**, com cor por calendário mapeada para as oito paletas da fase 2 e calendário-espelho local (para a barra lateral, o feed e a cor continuarem exatamente como estão).
- **Integração com as outras áreas** (decisão 10 do dono): evento importado no feed, no Início, na busca, com lembrete e com vínculo a nota — seção 2.14.
- **README** com o passo a passo de cliques do Google Cloud (conteúdo fixado na seção 10; o texto final é de uma pista).

Não entra:

- Qualquer outra API do Google: Contacts, Tasks, Gmail, Drive, People (fases 7, 11 e 12 do pedido original).
- Webhooks/canais de notificação do Google: o ADR 0006 item 9 os reserva para o cenário multiusuário; aqui é polling, porque o app é local e o processo pode estar fechado.
- Convidados, RSVP, criação de link do Meet, anexos de evento, visibilidade e "mostrar como livre/ocupado": não são modelados na fase 2 e **nunca são sobrescritos** (o `PATCH` não os envia).
- Enviar ao Google tarefas, rotinas, lembretes, hábitos, vencimentos financeiros, aniversários ou qualquer outro item (seções 2.12 e 2.13).
- Eventos dos tipos `birthday`, `holiday`, `focusTime`, `outOfOffice`, `workingLocation` e `fromGmail`: a sincronização pede só `eventTypes=default`.
- Mais de uma conta Google por usuário (a coluna `provider` deixa a porta aberta, sem tela).
- Editar no Google o nome e a cor do calendário (lá ele é do Google; aqui só escolhemos a paleta) e criar ou apagar calendário do Google pela Cúpula.
- `.ics` (importar/exportar), e qualquer sincronização com o Google enquanto o cofre está fechado.

**Critério de pronto:** conectar a conta pelo Google, escolher dois calendários, ver os eventos deles na grade com a marca de espelhado; criar um evento na Cúpula e vê-lo no Google; alterar o título de um evento no Google e vê-lo mudar na Cúpula depois de "sincronizar agora"; apagar uma ocorrência de série nos dois lados; ver o status "última sincronização há 2 minutos" e um erro de sincronização no sino abrindo as Configurações; desconectar e continuar usando o calendário local sem rede; e os testes de segurança S16–S31 (6.8) verdes, em especial os de `state`/PKCE, de token fora da exportação, de RRULE de fora e do `412`/`410`.

### Limitações que a fase aceita (declaradas desde já)

- A sincronização **não é instantânea**: até 5 minutos (polling) ou ao voltar o foco. Sem webhooks, por decisão do dono.
- O app fechado não sincroniza nada; a fila de saída fica no banco e sai na próxima abertura com login (ADR 0002).
- A **primeira sincronização** de um calendário com anos de histórico importa tudo (é o que "sincronizar" significa). O teto é 100 000 itens por calendário; passar disso é erro visível, não silêncio.
- Descrição do Google que tem HTML é **achatada em texto** na importação. Formatação só é perdida se o dono editar aquela descrição na Cúpula.
- Série com regra fora da gramática fechada é **espelhada por instância**, numa janela curta (seção 2.8): aparece na agenda, mas não se edita a regra dela na Cúpula.
- Editar "só este" e "este e os próximos" numa série que já existe no Google depende do formato de id de instância (spike P0, seção 9.7). Se o spike reprovar, esses dois escopos passam a responder `409` com mensagem clara, sem mudar o modelo.

## 2. Decisões

### 2.1 Escopo OAuth mínimo: dois escopos, e só calendários que você é dono

**Decisão.** A conexão pede **exatamente dois escopos**, nesta ordem:

| Escopo                                                           | Por que                                                                |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `https://www.googleapis.com/auth/calendar.events.owned`          | "ver, criar, alterar e apagar eventos nos calendários que você é dono" |
| `https://www.googleapis.com/auth/calendar.calendarlist.readonly` | "ver a lista de calendários aos quais você está inscrito"              |

Nada de `calendar` (que autoriza compartilhar e apagar calendário), nada de `calendar.events` (que inclui calendários de terceiros onde você é apenas escritor), nada de `openid`/`email`/`profile` (o e-mail da conta sai do `id` do calendário `primary`, que é o próprio e-mail — sem escopo novo). A lista de escopos vive em `GOOGLE_SCOPES`, no contrato, e é afirmada por teste: pedir um terceiro escopo falha.

Consequência direta: **só entram calendários em que `accessRole = 'owner'`**. Calendário compartilhado com você como `writer`/`reader` aparece na tela de escolha, desabilitado, com o motivo ("compartilhado: o escopo mínimo não dá acesso"). Isso é menos do que o Google permitiria e é a resposta certa para "escopo mínimo" (pergunta 3 ao dono).

**Descartado.** (a) `https://www.googleapis.com/auth/calendar`: dá poder de apagar calendário e mexer em compartilhamento — nada nesta fase precisa disso, e um token vazado deixaria de ser "só eventos". (b) `calendar.events` "para pegar calendário compartilhado": amplia o alcance a calendários de terceiros para cobrir um caso que o dono não pediu. (c) `calendar.app.created` (só eventos criados pelo app): não serve — a fase 3 existe justamente para sincronizar os eventos que já estão lá. (d) Pedir `openid email profile` para mostrar o e-mail na tela: escopo a mais para um dado que o `calendarList` já entrega.

**Consequência.** Token comprometido alcança eventos dos calendários do dono, e mais nada. A tela de Configurações mostra os dois escopos concedidos em texto claro ("o que está conectado", seção 8 do pedido original) e a data da conexão.

### 2.2 Fluxo OAuth num app local: cliente Desktop, loopback na porta do app, `state` no banco, PKCE S256

**Decisão.** Cliente OAuth do tipo **Desktop app** (app instalado, cliente público). O fluxo é o do código de autorização com PKCE, todo no servidor:

1. `POST /api/v1/integrations/google/connect` (sessão + CSRF) gera `state` (32 bytes aleatórios, base64url) e `code_verifier` (32 bytes, 43 caracteres em base64url, dentro do limite 43–128 do RFC 7636), calcula `code_challenge = BASE64URL(SHA256(verifier))` **sem padding**, grava uma linha em `calendar_oauth_states` com `state_hash = SHA-256(state)`, o verifier **cifrado** (2.3), o `redirect_uri` usado e `expires_at = agora + 10 min`, e devolve `{ authorizationUrl, expiresAt }`.
2. O front faz `window.location.assign(authorizationUrl)`. A URL é montada no servidor:
   `https://accounts.google.com/o/oauth2/v2/auth?client_id=…&redirect_uri=…&response_type=code&scope=<dois escopos, separados por espaço>&code_challenge=…&code_challenge_method=S256&state=…&access_type=offline&prompt=consent`.
3. O Google devolve o navegador para `http://127.0.0.1:<porta>/api/v1/integrations/google/callback?code=…&state=…` (ou `?error=access_denied`).
4. O callback **não usa cookie de sessão** (o cookie é `__Host-` de `cupula.localhost` e não viaja para `127.0.0.1`): ele acha o usuário pelo `state_hash`, confere validade, consome a linha (uso único, `consumed_at`), troca `code` + `code_verifier` + `redirect_uri` por tokens em `POST https://oauth2.googleapis.com/token` (`grant_type=authorization_code`, `client_id`, `client_secret`, `code`, `code_verifier`, `redirect_uri`; corpo `application/x-www-form-urlencoded`), cifra o `refresh_token`, lê a lista de calendários e responde com **`303` para `http://cupula.localhost:<porta>/configuracoes/integracoes?google=<resultado>`**. O `code` nunca aparece na URL de destino, no log, nem na resposta.
5. `resultado` é só um código fechado: `conectado`, `recusado`, `expirado`, `erro`, `fechado`. A tela traduz.

**Onde moram `client_id`/`client_secret`.** No `.env` da raiz (fora do git), lidos por `process.loadEnvFile` como qualquer outra variável do app; `.env.example` já lista `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` **sem valor**. Nada de tela para colar credencial (não é dado do usuário, é configuração de instalação), nada de banco (não vai para a exportação), nada de log. O servidor sobe sem eles: `GET …/status` responde `configured: false` e o botão "Conectar" explica o que falta, com link para a seção do README.

**Por que o `client_secret` de app de computador não é confidencial.** É a própria documentação do Google: aplicativos instalados são _clientes públicos_ e "não conseguem manter segredos"; o `client_secret` do Desktop app vai junto com o binário na máquina de quem instala. Quem protege o fluxo é o PKCE (o `code_verifier` nunca sai do servidor de quem começou o fluxo) mais o `state` de uso único. Guardar o secret fora do git serve para não vazá-lo em repositório e para não colar em print, **não** porque ele proteja o token de alguém com acesso ao `.env` — se o `.env` vazar, o atacante ainda precisa convencer o dono a autorizar (e a autorização é do dono, na conta dele).

**Descartado.** (a) **Porta efêmera** com um segundo listener só para o callback (o padrão dos CLIs): obriga a subir e derrubar um servidor HTTP dentro do app, com o mesmo cuidado de Host/Origin/CSRF e mais um caminho para errar; a porta fixa do app já existe, já é loopback e já tem allowlist. (b) **Redirect para `cupula.localhost`**: o Google só aceita _loopback IP_ (`127.0.0.1`, `[::1]`) ou `localhost` para app instalado; nome próprio foi reprovado por desenho. (c) **`state` em memória**: o app pode reiniciar entre a ida e a volta, e um `Map` em memória morre no restart — e o callback não tem sessão para se apoiar. (d) **`state` = hash do cookie de sessão**: não funciona justamente porque o cookie não chega em `127.0.0.1`. (e) **Fluxo no navegador (JS)**: exigiria `connect-src https://accounts.google.com` e token no front; a CSP atual (`connect-src 'self'`) é parte da defesa (2.4). (f) **`google-auth-library`**: ver seção 8.

**Consequência.** Um `state` só vale uma vez, por 10 minutos, e está amarrado ao usuário que iniciou. Linha expirada é apagada pelo job de limpeza. Duas tentativas simultâneas coexistem (cada uma com o seu `state`), mas só a primeira conexão bem-sucedida fica: a segunda substitui os tokens da mesma conta (`provider` único por usuário).

### 2.3 Tokens no cofre: refresh cifrado no banco, access só na memória

**Decisão.**

- **`refresh_token` é o único token em repouso**, e vai cifrado em `calendar_accounts.refresh_token_cipher` com **AES-256-GCM** e uma subchave nova por HKDF da chave mestra: `cupula/tokens/v1` (estende `SubkeyPurpose` em `packages/crypto`; as três existentes não mudam). Formato do blob igual ao de arquivo: `versão(1) | iv(12) | tag(16) | ciphertext`, com **AAD = `calendar_accounts.id` + `:refresh_token`**. O mesmo tratamento para o `code_verifier` em `calendar_oauth_states`, com AAD = id da linha + `:code_verifier`.
- **`access_token` nunca vai para o disco**: vive num `Map` em memória no processo (`accountId → { token, expiresAt }`), preenchido no callback ou sob demanda, e morre no `close()` do cofre. Reiniciar custa um `refresh` (uma requisição local, custo desprezível).
- Zero token em `activity_log`, em `jobs.last_error`, em notificação, em log de requisição, em mensagem de erro e na resposta da API (o schema Zod de saída não tem campo de token; teste afirma isso).
- **Exportação e importação.** A exportação é em claro por definição; com o refresh cifrado por uma subchave que **não** está no banco nem no JSON, a exportação leva só ciphertext inútil — que é exatamente o que se quer (o token não sai da máquina nem na exportação). Consequência: importar uma exportação em outra máquina deixa a conta `reconnect_required` ("conecte o Google de novo"), mesmo que o backup completo funcione (o backup leva `keystore.json`, então a chave viaja com ele e a conta volta a funcionar).
- Falha de decifra (AAD errado, chave diferente, blob corrompido) é **tratada como "precisa reconectar"**: apaga o cipher, notifica e segue. Nunca derruba a abertura do cofre.

**Descartado.** (a) **Só SQLCipher** (guardar o token em texto na coluna, confiando no banco cifrado): a exportação em claro levaria o refresh token para um `.json` que o dono pode copiar para qualquer lado — e a fase 0 promete que a exportação é dele para guardar. (b) **Guardar também o access token**: é curto, muda a cada hora e não economiza requisição nenhuma; mais segredo em disco por nada. (c) **Cofre do sistema operacional**: é a opção futura da decisão 1 do dono; não nesta fase. (d) **Cifrar o token com a própria chave do banco (subchave `db`)**: aí a exportação e um dump do banco teriam a mesma proteção, mas o `keystore.json` e o banco viajam juntos no backup — a subchave separada é o que dá um "não abra sem o processo" de graça. (e) **Não cifrar o `code_verifier`** (vida de 10 min): é segredo de uso único dentro do mesmo banco cifrado; cifrar custa uma linha e mantém a regra "segredo no cofre, sempre".

**Consequência.** `packages/crypto` ganha um `SubkeyPurpose` (`tokens`) e um par `sealSecret/openSecret` fino por cima de `encryptBlob`/`decryptBlob`, com AAD variável. Teste de vetor: dois blobs com AAD diferente não abrem um com o outro.

### 2.4 Quem fala com a rede: só o servidor, e a CSP não muda

**Decisão.** Só o processo Node fala com o Google. O navegador continua com `connect-src 'self'`, sem `img-src` do Google, sem iframe, sem SDK JS, sem `accounts.google.com` no `dist`. O front chama `POST /connect`, recebe a URL e **navega** (`location.assign`) — navegação de documento, não `fetch`; nenhuma resposta do Google chega ao front, nenhum token passa por ele. A tela de sucesso é a própria tela de Configurações lendo `GET …/status`.

O cliente HTTP é um módulo só (`google/client.ts`), com `fetch` nativo + `AbortSignal.timeout(8_000)`, `redirect: 'error'`, `cache: 'no-store'`, `credentials: 'omit'`, cabeçalho `Authorization: Bearer` (nunca token em query string — a própria documentação do Google desaconselha), e corpo de resposta limitado a 1 MiB (64 KiB no JSON de erro).

**Descartado.** (a) Chamar a API do Google do navegador: exigiria abrir a CSP e exporia o token ao front (e o front não tem onde guardá-lo). (b) Um proxy genérico (`/api/v1/proxy?url=`): é SSRF com outro nome; as rotas são específicas e montam a URL a partir de ids validados. (c) WebSocket/EventSource para o status: o polling de 5 min e o `POST /sync` já dão o que a tela precisa.

**Consequência.** CSP, `Permissions-Policy` e o resto de `security.ts` ficam **iguais**; o teste S28 falha se alguém acrescentar `accounts.google.com` ou `www.googleapis.com` a qualquer diretiva, ou se algum chunk do `apps/web/dist` contiver esses domínios.

### 2.5 Motor de sincronização: puxar por `syncToken`, empurrar por fila com `etag`

**Decisão.** Duas metades independentes, ambas idempotentes e com orçamento, rodando no mesmo job (e no botão "sincronizar agora").

**Puxar (Google → Cúpula).** Por calendário selecionado:

- **Primeira vez (sem `sync_token`)**: `GET /calendar/v3/calendars/{calendarId}/events` com um **conjunto de parâmetros congelado e idêntico em todas as chamadas** — `showDeleted=true`, `singleEvents=false`, `eventTypes=default`, `maxResults=2500` — e **sem `timeMin`/`timeMax`** (fidelidade: com filtro de data, série infinita antiga some, porque o filtro olha o início/fim da primeira ocorrência). Pagina por `pageToken` com teto de **40 páginas** e **100 000 itens** por calendário; guarda `full_sync_page_token` para **retomar na próxima rodada** em vez de recomeçar; o `nextSyncToken` só é gravado na transação da **última** página, depois de aplicá-la.
- **Depois**: `GET …/events?syncToken=…` com **os mesmos parâmetros** (o Google recusa `400` se `timeMin`, `timeMax`, `orderBy`, `updatedMin`, `q`, `iCalUID` ou as `*ExtendedProperty` vierem junto do `syncToken`, e exige que os demais sejam iguais aos da sincronização inicial).
- **`410 Gone`** (token invalidado por expiração ou mudança de ACL): descarta o token, marca o calendário para sincronização completa e executa o caminho da primeira vez **na mesma rodada**, uma única vez. O que estiver pendente na fila de saída **não** é apagado — a "limpeza completa" do guia do Google vale para o espelho, não para alteração local ainda não enviada (R5).
- **Reconciliação da completa**: ao fim de uma sincronização completa, evento local com `origin='google'` daquele calendário cujo `google_event_id` não apareceu na varredura e que **não** tem linha pendente na fila é excluído logicamente (`deleted_at`), com `actor = sync` e `undoable: false`. Sem fila pendente, sem exceção: o que o dono acabou de editar sobrevive.

**Empurrar (Cúpula → Google).** Fila persistente `calendar_outbox`, preenchida por dois caminhos que se encontram na mesma tabela:

1. **Caminho rápido**: `EventsService`/`EventsService.delete`/`CalendarsService` enfileiram `upsert`/`delete` na mesma transação da escrita.
2. **Rede de segurança**: a cada rodada, a varredura de estado lê eventos do calendário com `updated_at > last_scan_at` (marca d'água por conta, teto de 300 por rodada) e compara o **hash do conteúdo enviável** (`events.google_sync_hash`) com o hash atual; diferente → enfileira. É o que cobre o **desfazer** (que escreve direto pela tabela, sem passar pelo serviço), a restauração de backup e qualquer caminho futuro (MCP, agente).

Regras da fila:

- **Estado, não operação**: a linha diz "este evento, no seu estado atual, precisa ir" — o corpo é montado na hora do envio. Duas edições seguidas viram uma linha (índice único parcial por `event_id` enquanto `done_at is null`), e a ordem dos envios não importa.
- **Idempotência**: o `insert` manda `iCalUID = "<id local>@cupula.local"` e `extendedProperties.private.cupula_event_id`. Se o processo cair entre o `POST` e o `COMMIT`, a repetição recebe `409` (`duplicate`) do Google; a fila então lista por `iCalUID` (`events.list?iCalUID=`) e adota o `id` existente em vez de duplicar. (Comportamento do `409` a confirmar no spike P0; o teste no servidor falso cobre os dois lados.)
- **`PATCH`, nunca `PUT`**: `PUT` substitui o recurso inteiro e **apagaria convidados, Meet e anexos** que não modelamos. `PATCH` só mexe nos campos enviados (a referência diz explicitamente que campos não enviados ficam como estão; arrays enviados são substituídos — e só enviamos `recurrence`, que é nosso).
- **`If-Match`** com o `etag` guardado; `412` é conflito (2.6). Se o Google ignorar o cabeçalho (a referência não o documenta em `events.patch`; **a confirmar**), a proteção cai para a comparação de `updated` antes e depois, e o `412` continua tratado quando vier.
- **`404`/`410` no envio** significa que o evento sumiu no Google: conflito resolvido pelo mais recente (normalmente o remoto vence e a linha local é excluída), com log.
- **Retentativa** com recuo exponencial e jitter: `5 s × 2^(tentativas−1)`, teto de 15 min, em `next_attempt_at`. `403` com `reason` `rateLimitExceeded`/`userRateLimitExceeded`, `429` e `5xx` são transitórios; dois `429` na mesma rodada **abrem o disjuntor** e a rodada termina. `400` (`invalid`, `required`) e `403 insufficientPermissions` são permanentes para aquele item: linha vira `failed`, notificação única, sem retentativa.
- **Orçamento**: 25 operações por rodada, 20 s de relógio, 8 s por requisição; nunca duas rodadas sobrepostas (o agendador já serializa o `tick`, e o serviço tem trava por conta).
- **Lote**: não há `batch` do Google nesta fase (o endpoint de lote está depreciado e adicionaria um formato novo); cada operação é uma requisição.

**Gatilhos.** Job `google.sync_poll` a cada **5 minutos** (o laço do agendador é de 30 s; o job se reagenda) e `POST …/sync` pelo botão e pelo foco da janela (com trava de 10 s: dois cliques viram `429` com `details.retryAfterMs`). Ao voltar o foco, o front só chama se `document.visibilityState === 'visible'`, se o status estiver conectado e se a última sincronização tiver mais de 30 s.

**Sem webhooks.** O Google oferece canais de notificação, mas exigem URL pública (HTTPS) — impossível num app só em `127.0.0.1`. Fica registrado no ADR 0006 item 9.

**Descartado.** (a) **Sincronização por `updatedMin`** (o modo legado): o próprio guia do Google diz que é mais propenso a perder mudanças. (b) **`singleEvents=true`** (instâncias expandidas): jogaria fora a série, que é justamente o nosso modelo (ADR 0009), e multiplicaria itens. (c) **Comparar `updated_at` local com `updated` remoto para decidir o que enviar**: dá laço — toda escrita vinda do Google atualiza `updated_at` local. O hash de conteúdo não dá. (d) **Só caminho rápido (ganchos nos serviços)**: o desfazer não passa por eles e o Google ficaria desatualizado em silêncio. (e) **Só a varredura**: sem envio imediato, tudo esperaria 5 minutos, e o botão "sincronizar agora" pareceria quebrado. (f) **`batch` HTTP**: endpoint depreciado.

**Consequência.** O `events` ganha `google_sync_hash`; a fila e a varredura são as duas únicas fontes de envio e convergem para a mesma linha. Teste S23 e o teste de "duas voltas sem mudança = zero requisição de escrita" garantem que o motor não se alimenta.

### 2.6 Conflito: vence a alteração mais recente, com log

**Decisão.** Conflito é o caso em que **os dois lados mudaram** desde a última sincronização: existe linha pendente na fila (ou hash diferente) **e** o `etag`/`updated` remoto não é o que guardamos. A regra é uma só:

```
remotoMaisRecente  = Date.parse(remote.updated) >  local.updated_at + margem
margem             = 2 000 ms (relógio do Google × relógio local)
ganhador           = remotoMaisRecente ? 'remote' : 'local'
```

- **`remote` vence**: aplica o evento remoto sobre o local (só os campos que o Google manda), apaga a linha da fila, grava o novo `etag`/`external_updated_at`/`google_sync_hash`, registra o conflito e uma entrada em `activity_log` com `actor_type='sync'`, `action='update'`, `undoable: false` e `summary` genérico ("Conflito de sincronização resolvido: versão do Google"). Nada de HTML nem de texto do evento no `summary`.
- **`local` vence**: mantém o local, **atualiza o `etag`** com o do remoto (para o envio não bater em `412`), mantém a linha da fila para o envio seguinte, registra o conflito e a entrada de log.
- **Empate** (dentro da margem): `local` vence, `reason='tie'`, porque o dono acabou de digitar na Cúpula e perder o que ele digitou é o pior desfecho.
- **`412` no envio**: refaz `GET` do evento e cai na regra acima. Um `412` por item por rodada, no máximo: depois de resolver, o `etag` está novo.

O registro fica em duas camadas, com papéis diferentes:

- `calendar_sync_conflicts` (tabela nova): `event_id`, `google_event_id`, `local_updated_at`, `remote_updated_at`, `winner`, `reason`, `fields` (lista dos **nomes** dos campos que divergiram), `resolved_at`. Serve à tela de status ("3 conflitos resolvidos nesta semana") e à auditoria. **Nunca** guarda valor de campo.
- `activity_log` com `actor_type='sync'`: é o que aparece em Atividades, com o retrato antes/depois da linha local (o banco já é cifrado) — o dono consegue ver o que mudou, sem a tela inventar uma segunda linha do tempo.

**Descartado.** (a) **Google sempre vence** (ou "servidor sempre vence"): apagaria edição recém-feita na Cúpula sem aviso. (b) **Perguntar a cada conflito**: o app sincroniza sozinho a cada 5 min; uma caixa de diálogo por conflito transformaria o uso em atendimento de fila. (c) **Bloquear a escrita local enquanto houver conflito**: idem, e mata o uso offline. (d) **Campo a campo** (merge de três vias): precisa do estado-base de cada campo por sincronização; complexidade grande para um app de um usuário, e a resolução por registro é o que a fase 2 já faz no `409`. (e) **Conflito silencioso**: o dono pediu "com log".

**Consequência.** A UI de conflito da fase 2 (`409` entre abas) **não muda** — são conflitos diferentes: aquele é entre duas abas locais e continua com a barra de conflito; este é entre a Cúpula e o Google e é resolvido pelo motor. A tela mostra o resultado ("3 conflitos resolvidos, o Google venceu em 2") e o log fica em Atividades e em `GET …/conflicts`.

### 2.7 Mapeamento do evento: série, exceções, dia inteiro, fuso, lembretes

**Decisão.** Um adaptador só (`google/map.ts`), nos dois sentidos, sem `if` de Google espalhado pelo domínio. Tabela do que vai e do que volta:

| Google Calendar v3                                                                                                                               | Cúpula                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `summary` (pode ser vazio)                                                                                                                       | `events.title` (≤ 300; vazio continua vazio)                                                                                                                                                                                                                         |
| `description` (**pode conter HTML**)                                                                                                             | `events.description` em **texto puro** (achatado, ≤ 10 000)                                                                                                                                                                                                          |
| `location`                                                                                                                                       | `events.location` (≤ 300)                                                                                                                                                                                                                                            |
| `hangoutLink` (Meet), só `https://`                                                                                                              | `events.link_url` (via `safeEventLink`); nulo se ausente ou inválido                                                                                                                                                                                                 |
| `htmlLink`, `creator`, `organizer`, `attendees`, `attachments`, `conferenceData`, `visibility`, `transparency`, `colorId`, `sequence`, `iCalUID` | **não modelados**: ignorados na leitura, **nunca enviados** na escrita (o `PATCH` os preserva). Única exceção: `extendedProperties.private.cupula_exception_of`/`cupula_event_id` são **lidos** (≤ 64, id validado) para reencontrar o par que nós mesmos escrevemos |
| `status`: `confirmed` / `tentative` / `cancelled`                                                                                                | `events.status` / `event_exceptions.kind='cancelled'` / exclusão lógica (regra abaixo)                                                                                                                                                                               |
| `start.date` / `end.date` (**`end` exclusivo**)                                                                                                  | `all_day = 1`, `start_date`, `end_date = end.date − 1 dia` (nosso fim é inclusivo); `start_at`/`end_at` derivados                                                                                                                                                    |
| `start.dateTime` + `start.timeZone`                                                                                                              | `all_day = 0`, `start_at = Date.parse(dateTime)` (o offset da string manda), `time_zone` IANA                                                                                                                                                                        |
| `recurrence[0] = "RRULE:…"`                                                                                                                      | `events.rrule` canônico (2.8)                                                                                                                                                                                                                                        |
| `recurrence[]` com `EXDATE`                                                                                                                      | uma `event_exceptions` `kind='cancelled'` por data, com `recurrence_at` = o instante listado                                                                                                                                                                         |
| `recurrence[]` com `RDATE`                                                                                                                       | uma `event_exceptions` `kind='override'` com `recurrence_at = start_at` = o instante listado                                                                                                                                                                         |
| `recurringEventId` + `originalStartTime`                                                                                                         | evento **filho**: `event_exceptions` com `recurrence_at` = `originalStartTime`, `kind` conforme `status`                                                                                                                                                             |
| `updated` (RFC 3339)                                                                                                                             | `events.external_updated_at` (= base do "mais recente")                                                                                                                                                                                                              |
| `etag`                                                                                                                                           | `events.google_etag` / `event_exceptions.google_etag`                                                                                                                                                                                                                |
| `reminders.overrides` (só `method='popup'`, ≤ 3, ≤ 10 080 min)                                                                                   | `events.reminder_minutes`; `reminders.useDefault = true` ⇒ `null` (não copiamos o padrão do calendário)                                                                                                                                                              |
| `eventType` diferente de `default`                                                                                                               | item ignorado com contador no status (não deveria acontecer: pedimos `eventTypes=default`)                                                                                                                                                                           |

Regras finas, todas com teste:

- **Dia inteiro**: `end.date` é **exclusivo** no Google e nosso `end_date` é **inclusivo**. `start.date = 2026-11-16` e `end.date = 2026-11-17` no Google é o dia 16 aqui (`end_date = 2026-11-16`). `end.date == start.date` no Google (zero dias) é inválido para nós: tratamos como 1 dia e contamos no status. Na volta, `end.date = end_date + 1 dia`. O par `start_at`/`end_at` é **recalculado** com `calendar-time.ts`, e a invariante da fase 2 (derivado igual ao que a data diz) continua valendo.
- **Fuso**: `start.timeZone` pode vir ausente (evento único) ou ser um nome que o Node não conhece (`Etc/GMT+3` não está em `Intl.supportedValuesOf`, como a fase 2 já registrou). `resolveTimeZone(nome, users.timezone)` resolve com fallback e `warn` só com o id. O `time_zone` gravado é **sempre** o resolvido; o instante vem do offset da string, então o evento não "anda".
- **Série**: `rrule` nulo + `recurringEventId` nulo = evento único; `rrule` preenchido = série; `rrule` nulo + `google_recurring_event_id` preenchido = **instância espelhada** de uma série fora da gramática (2.8).
- **Cancelados**: item com `status='cancelled'` e `recurringEventId`+`originalStartTime` → exceção `cancelled` da série (o Google garante só esses três campos nesse caso, e é tudo que precisamos); item cancelado **sem** `recurringEventId` → exclusão lógica do evento local e das suas exceções, mais a remoção da fila. O guia confirma que cancelado sem `recurringEventId` é "evento apagado".
- **Lembretes**: no envio, `reminder_minutes` não nulo vira `reminders: { useDefault: false, overrides: [{ method: 'popup', minutes }] }`; nulo **não envia o campo** (o evento herda o padrão do calendário do Google, e não brigamos com ele). Offset acima de 10 080 ou a quarta entrada é descartado com contador no status (nosso teto é o do contrato da fase 2; não afrouxamos por causa do Google, cujo limite é 40 320).
- **Descrição com HTML**: `google/html.ts` achata — `<br>`, `</p>`, `</div>` e `<li>` viram quebra de linha, as cinco entidades básicas são decodificadas, o resto das tags sai, caracteres de controle saem, e o texto é truncado em 10 000. `<script>` e `<img onerror>` não sobrevivem nem como texto de tag. Teste S21.
- **`truncated` de texto**: campo que passa do teto é truncado e o evento entra; o status mostra "N eventos com texto cortado" (sem dizer qual).
- **Hash do conteúdo enviável**: `sha256` de um JSON canônico com `summary`, `description` (achatado), `location`, `start`, `end`, `status`, `recurrence` (a nossa) e `reminders` (quando não nulo). É o que decide "precisa enviar?" (2.5) e o que impede laço. O hash do lado remoto é calculado **a partir do que já achatamos**, então diferença só de formatação de HTML não gera envio.

**Descartado.** (a) **Guardar o HTML da descrição numa coluna extra** para devolver intacto: cria um segundo vocabulário de conteúdo (o app não renderiza HTML em lugar nenhum) e um campo que o editor não edita. (b) **Converter HTML em Markdown**: precisa de parser e reabre a lista de nós do editor. (c) **Ignorar a descrição**: perderia o texto da reunião. (d) **Tratar o `end` do Google como inclusivo**: some um dia em todo evento de dia inteiro — o erro clássico. (e) **Copiar `reminders.useDefault` para `reminder_minutes` com os padrões do calendário**: o padrão é do calendário do Google, não do evento, e mudaria sozinho.

**Consequência.** `link_url` passa a ser preenchido em eventos importados (o Meet), e o front **precisa** renderizá-lo como `<a rel="noreferrer noopener" target="_blank">` com o `href` canônico — o SEG-2-07 da fase 2 (o link existia e não era desenhado) é fechado aqui, com teste.

### 2.8 RRULE de fora: gramática fechada na porta, espelho por instância quando não couber

**Decisão.** A gramática fechada da fase 2 (6.1) **não abre**. Regra que vem do Google passa pelo mesmo `parseRruleGrammar` e pelo mesmo `parseAndCanonicalize`, e o que é gravado é a forma canônica; o texto cru do Google **nunca** entra em `events.rrule`.

O que não couber tem dois destinos, e nada explode:

1. **`EXDATE`/`RDATE`** são traduzidos na importação (2.7): viram exceções `cancelled`/`override`. Na exportação, as nossas exceções `cancelled` viram `EXDATE` (UTC para evento com hora, `VALUE=DATE` para dia inteiro) e as `override` vão como instância — `RDATE` não é emitido.
2. **Regra fora da gramática** (`FREQ=HOURLY|MINUTELY|SECONDLY`, `BYHOUR`, `BYYEARDAY`, `BYWEEKNO`, `COUNT` > 500, `COUNT`+`UNTIL`, `INTERVAL` > 366, mais de um `RRULE`, `EXRULE`, `UNTIL` fora da janela, ou exceções acima de 500): a série entra em **modo espelho**, registrada em `calendar_mirror_series` com o `reason` e o texto da regra (≤ 2 000, para diagnóstico, nunca em log). As ocorrências são materializadas como **eventos locais independentes** (`origin='google'`, `rrule=NULL`, `google_recurring_event_id` = id da série-mãe), obtidas por `GET …/events/{id}/instances` numa **janela curta** — de 7 dias atrás a 120 dias à frente, no máximo 50 ocorrências por série e 20 séries por conta —, atualizadas por um job diário.

Consequência do modo espelho: a ocorrência aparece na agenda, é editável e apagável (instância tem id próprio no Google e aceita `PATCH`/`DELETE`), mas **não** existe "este e os próximos" nela: o diálogo mostra "série do Google com regra fora do formato da Cúpula — edite a série no Google". O status mostra quantas séries estão nesse modo, e o log registra uma vez por série.

**Envio das exceções (o caminho completo).** Exceção de série é um **evento próprio** no Google, e é por isso que `event_exceptions` ganha `google_event_id`/`google_etag` (3.2):

- **Cancelar uma ocorrência** (`this` + apagar): o envio reescreve a `recurrence` da série **inteira** com um `EXDATE` a mais. Idempotente, uma requisição, e independe de a instância existir. (Também é o caminho da importação: `EXDATE` do Google vira `cancelled` e volta como `EXDATE`, sem mudança de conteúdo → hash igual, nenhum envio.)
- **Alterar uma ocorrência** (`this` + editar): `PATCH` na instância, cujo id é `"<masterId>_<originalStart em UTC>"` (`AAAA…THHmmssZ`). Se o Google responder `404` (instância nunca materializada) — ou se o spike P0 reprovar esse formato —, o envio cai no **modo autônomo**: um `EXDATE` na série (some a ocorrência original) **mais** um `POST` de um evento único com os dados da exceção e `extendedProperties.private.cupula_exception_of = <masterId>`; o `event_exceptions.google_event_id` guarda o id desse evento novo, e a importação reconhece o `cupula_exception_of`, religa a exceção em vez de criar um evento solto, e mantém a fila limpa. Teste dedicado no servidor falso (B4) cobre os três desfechos (`412`, `404` e sucesso).
- **"Este e os próximos"**: reescreve a série velha com `UNTIL = corte − 1 s` e cria uma série nova (`POST`) com a mesma regra a partir do corte; as exceções a partir do corte migram para a série nova (e ganham id remoto novo: o evento da instância antiga é apagado, se existir). É a operação mais delicada da fase: teste dedicado no servidor falso e spike P0; se o P0 reprovar, vira `409` com mensagem (limitação declarada em 1).

**Por que não expandir a regra em vez de materializar.** (a) Implementar `BYHOUR`/`BYYEARDAY`/`EXRULE` significa abrir a gramática, que é a defesa do SEG-2-01/R1 — e o custo é justamente o que a fase 2 fechou. (b) Materializar **tudo** (todas as ocorrências de uma regra horária num ano: 8 760) estoura qualquer teto razoável. (c) Importar só a primeira ocorrência esconde o compromisso do dono do calendário — pior que mostrar 50 certas.

**Descartado.** (a) **Guardar a regra crua numa coluna `external_rrule` e expandir com uma segunda biblioteca**: duas gramáticas, duas expansões e o custo de volta. (b) **Um provedor de feed novo** para ocorrências espelhadas: `kind` e a lista fechada de fontes ganham valor novo e o front ganha rótulo/ícone — caro para um caso raro. A materialização em `events` reaproveita tudo. (c) **Recusar a série** ("não importada"): o dono perderia um compromisso da agenda sem saber por quê. (d) **Aproximar a regra** (ex.: horária → diária): mostra ocorrência que não existe, o que é pior que mostrar de menos.

**Consequência.** O caso comum (diária, semanal com `BYDAY`, mensal com `BYDAY`/`BYSETPOS`, anual) é **bidirecional completo**. O raro é espelho de mão quase única: aparece e permite editar/apagar ocorrência, sem editar a regra. Custo: uma tabela e um job; nenhuma linha nova na lista fechada de fontes do feed.

### 2.9 Calendários do Google: escolha, cor e o calendário-espelho local

**Decisão.** Cada calendário do Google que o dono **escolhe** vira uma linha em `calendars` com `origin='google'` e `google_calendar_id` preenchido (as colunas já existem desde a `0006`, 2.15 da fase 2). Nada mais no calendário local muda: a barra lateral, o feed, a visibilidade, a ordem e a cor continuam funcionando como na fase 2, e o evento importado é só um evento daquele calendário.

- **Lista de calendários**: `GET …/calendars` faz a chamada ao Google na hora (1 requisição + paginação, `maxResults=250`), grava o resultado em `calendar_account_calendars` e devolve. Sem `syncToken` para a lista nesta fase (uma chamada por abertura de tela é barata e elimina um segundo caminho de `410`).
- **Escolha**: `PUT …/calendars` recebe a lista inteira com `isSelected`/`palette` (mesmo padrão de `PUT /calendars/order`: lista completa, validação de conjunto). Desmarcar **para de sincronizar** e esconde o calendário-espelho (`is_visible = 0`), sem apagar evento; remarcar limpa o `sync_token` e força sincronização completa.
- **Cor**: `palette` é a nossa enumeração de oito cores (2.3 da fase 2), nunca `#RRGGBB`. A cor inicial vem do `backgroundColor` que o `calendarList` devolve, convertido para a paleta mais próxima por matiz (`google/palette.ts`, função pura, tabela de matizes das oito paletas, com teste de ida e volta para as 24 cores do Google). O dono pode trocar em `PATCH /calendars/:id` (rota que já existe) ou no diálogo do calendário — a escolha manual **manda** e o Google não a sobrescreve.
- **Calendário do Google não se apaga pela Cúpula**: `DELETE /calendars/:id` com `origin='google'` responde `409` ("desmarque o calendário em Integrações") em vez de apagar evento do Google.
- **Calendário `primary`**: guardamos o id **resolvido** (o e-mail da conta), nunca a palavra `primary`, para não depender da conta atual. O `primary` também é a fonte do e-mail mostrado em Configurações.

**Descartado.** (a) **Sem calendário-espelho** (evento do Google guardado fora de `calendars`, com um campo de conta): toda consulta de faixa, a barra lateral, o `GET /events?calendarId=` e o desfazer teriam um segundo caminho; a fase 2 deixou as colunas exatamente para evitar isso. (b) **Uma cor por conta**: o dono pediu "cor por calendário". (c) **Cor em hexadecimal**: a fase 2 recusou por contraste nos dois temas, e continua valendo. (d) **Criar/apagar calendário no Google**: escopo `calendar.events.owned` não permite (e é bom que não permita).

**Consequência.** `calendars.origin` e `google_calendar_id` passam a ter conteúdo; o índice `calendars_google_idx` deixa de ser decorativo. Um calendário do Google desmarcado continua na barra lateral com a marca de "não sincronizando" quando visível.

### 2.10 O que é desfazível

**Decisão.** Vale a regra da casa: **passa por `Core.mutate` e é desfazível; foi o Google que escreveu, não é**.

São desfazíveis, agora também com o efeito no Google:

- criar, editar, mover, redimensionar e apagar evento local (o envio seguinte leva o estado desfeito ao Google, porque o desfazer muda o conteúdo e a varredura de hash pega);
- "só este" e "este e os próximos" em série local;
- escolher/desmarcar calendário e trocar a cor do calendário-espelho (é registro de atividade comum; nada disso é enviado ao Google, porque seleção e cor são preferências locais);
- excluir evento importado (é exclusão local que **vira** exclusão no Google; desfazer restaura local e reenfileira `upsert` — se o Google já apagou de vez, o envio recria o evento, o que é o comportamento coerente com "desfiz").

Não são desfazíveis (`undoable: false`):

- aplicação de mudança vinda do Google (inclusive "o Google venceu o conflito"): desfazer brigaria com o remoto e voltaria no ciclo seguinte;
- resolução de conflito em si (o registro em `calendar_sync_conflicts`);
- virada de conta para `reconnect_required`, revogação, expiração de `state`, limpeza de linhas da fila;
- criação/exclusão de calendário-espelho pela escolha (é consequência da escolha, que é desfazível);
- materialização de ocorrência espelho (2.8).

**Descartado.** (a) **Desfazer também o que veio do Google**: produziria um pingue-pongue e o próprio desfazer perderia. (b) **Desfazer "desconectar"**: reconectar é a operação inversa e tem custo (tela de consentimento); um botão "desfazer" que abre o Google seria confuso.

**Consequência.** O histórico mostra `actor_type='sync'` nas linhas do Google; a tela de Atividades já sabe exibir isso (o tipo existe desde a fase 0).

### 2.11 Desconectar: revogar, apagar o token e o destino dos espelhos

**Decisão.** `POST …/disconnect` com `{ keepEvents: boolean }` (a tela confirma, com a opção marcada por padrão):

1. Chama `POST https://oauth2.googleapis.com/revoke` com o refresh token, corpo `token=…` (formulário), timeout de 5 s, best effort. Sucesso ⇒ 200; se falhar, o app **ainda assim** apaga o token local e a tela diz "não consegui revogar no Google agora; revogue em myaccount.google.com/permissions".
2. Zera o `refresh_token_cipher` (e o cipher é descartado, não só marcado), o `token_scopes` e o `account_email`; apaga (exclusão lógica) as linhas de `calendar_oauth_states`, as pendentes de `calendar_outbox` e limpa todos os `sync_token` daquela conta. O `access_token` em memória é removido do cache.
3. A conta vira `disconnected` (não é excluída: `reconnect_required` e `disconnected` contam histórias diferentes).
4. `keepEvents = true` (recomendado): os calendários-espelho continuam com `origin='google'` e `google_calendar_id`, os eventos ficam, e a tela marca "Google desconectado" — viram cópias locais editáveis. Nada é enviado (sem conta). Ao reconectar, o vínculo é refeito **pelo `google_calendar_id`** (o índice único parcial já existe), sem duplicar calendário.
5. `keepEvents = false`: exclusão lógica dos eventos com `origin='google'` daqueles calendários, com `actor = user`, `undoable: false` e contagem na confirmação ("apagar 412 eventos importados"). Os calendários-espelho ficam vazios.

**Descartado.** (a) **Apagar tudo por padrão**: desconectar não pode parecer "destruir meu calendário". (b) **Manter os tokens "para facilitar reconectar"**: contraria o pedido e o `SECURITY.md`; reconectar é um clique a mais. (c) **Excluir os calendários-espelho**: perderia nome, cor e ordem que o dono escolheu.

**Consequência.** Pergunta 2 ao dono (11.2) confirma o padrão. Testes S27 e I19.

### 2.12 Tarefas, rotinas e outros itens: o mínimo desta fase

**Decisão.** Nesta fase **só evento vai ao Google**. Tarefa, rotina, lembrete, hábito, vencimento financeiro, aniversário e viagem continuam só na Cúpula. Não existe campo "enviar ao Google" em nenhum item nesta fase; a fila de saída só aceita `entity = event`, e o teste negativo (I20) afirma que uma rodada inteira de uso local (criar tarefa, rotina, lembrete e concluir tarefa) gera **zero** requisição ao Google.

Por que não já: cada tipo precisa de uma decisão de modelagem que não existe — tarefa não tem duração nem local; rotina não tem exceção por ocorrência (ADR 0010); lembrete é canal, não item (2.6 da fase 2). Um "enviar ao Google" genérico criaria um evento-sombra sem identidade estável, e o ciclo seguinte o traria de volta como evento novo. O caminho certo, quando o dono quiser, é um **flag por item com espelho explícito** (uma linha em `events` marcada como "representação de tarefa", com a tarefa dona do conteúdo) — desenho para a fase 12 (Automações e integrações), não para cá.

**Descartado.** (a) **Checkbox "enviar ao Google" em todo item**: sem modelo de espelho, é o mesmo problema de segunda verdade que o ADR 0009 recusou. (b) **Tarefa com data vira evento**: duplicaria a linha na grade (o feed já mostra tarefa) e a conclusão não teria onde ficar. (c) **Lembrete como evento**: idem, e o Google mandaria notificação duplicada.

**Consequência.** O texto do pedido original ("o restante fica só na Cúpula, a menos que eu marque enviar ao Google") fica **adiado por decisão explícita**, não esquecido — pergunta 6 ao dono.

### 2.13 Rotinas no Google: o conflito com o ADR 0010

**Decisão (proposta).** O pedido original diz "eventos e rotinas podem ir ao Google"; o ADR 0010 decidiu que rotina **não** vai, e a razão continua válida: rotina não é compromisso, tem passos e marcação por dia, e um evento espelho não saberia representar "marquei 2 de 3 passos". **Nesta fase a rotina fica fora**, e a publicação, se o dono quiser, entra como **mão única** numa fase curta depois:

- a rotina ganha `publish_to_google` (bool) e um calendário de destino;
- o job de publicação cria/atualiza **um** evento recorrente (`RRULE` derivada de `days_of_week` + `start_time` + `duration_minutes`, sem exceções) num calendário escolhido, com `extendedProperties.private.cupula_routine_id`;
- mudanças na rotina reescrevem o evento; apagar a rotina apaga o evento; **nada volta** do Google para a rotina (o evento é somente leitura lá e aqui);
- desligar a publicação apaga o evento no Google.

Isso respeita o pedido do dono sem quebrar o ADR: a rotina continua sendo rotina, e o Google recebe uma **cópia** dela como evento, que é exatamente o que "publicar" significa.

**Descartado.** (a) **Sincronizar rotina como evento bidirecional**: quem edita o bloco no Google mudaria a rotina e os passos ficariam órfãos; e "só este dia" numa rotina não existe. (b) **Rotina como tarefa publicada**: mistura os modelos. (c) **Fazer agora**: soma um tipo de envio, uma tela e um job a uma fase que já tem OAuth, motor, conflito e espelho — e o dono não perdeu nada ainda.

**Consequência.** Pergunta 1 ao dono. Se ele responder "quero agora", o desenho acima é o que entra, e o custo é uma pista de 1 dia (não muda nada do resto do contrato).

### 2.14 Integração com outras áreas (I12–I21)

Decisão 10 do dono. Como na 2.16 da fase 2, esta tabela fixa a ligação e o teste; esses testes fazem parte do critério de pronto.

| #   | Ligação                                                                                                  | Onde está decidido | Teste obrigatório (nome pelo número)                                                                    |
| --- | -------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------- |
| I12 | Evento importado aparece no feed da agenda, no Início e na busca, com a marca de espelhado               | 2.7, 2.9, 7.4      | `packages/domain`: feed do dia com evento `origin='google'` e `meta.origin`; busca acha o título        |
| I13 | Lembrete de evento importado dispara como o de evento local, com link para o dia certo                   | 2.7 · fase 2, 2.11 | `packages/domain`: `agenda.reminder_horizon` cria a linha e `reminders.fire` notifica com `link`        |
| I14 | Erro de sincronização aparece no sino e abre as Configurações › Integrações                              | 2.5, 7.3           | `apps/server` + e2e: notificação única por código, `link = /configuracoes/integracoes`                  |
| I15 | Nota ligada a evento importado continua ligada depois de uma atualização vinda do Google                 | 2.7 · fase 2, 2.13 | `packages/domain`: `PUT /events/:id/page`, sync remoto, `pageId` intacto e `GET /pages/:id/attached`    |
| I16 | Editar ou arrastar evento importado na Cúpula entra na fila de saída e chega ao Google no ciclo seguinte | 2.5, 2.10          | `packages/domain`: edição → outbox → push (servidor falso) e `origin` continua `google`                 |
| I17 | Apagar no Google um evento espelhado apaga na Cúpula, sem tocar nos eventos locais                       | 2.7                | `packages/domain`: cancelado sem `recurringEventId` → exclusão lógica e nada mais                       |
| I18 | "Sincronizar agora" atualiza a grade e o status na mesma tela                                            | 2.5, 7.1           | `apps/web`: `useSyncNow` invalida `['agenda']`, `['events']` e `['google']`; status muda sem recarregar |
| I19 | Desconectar mantém o calendário e os eventos (padrão) e o app segue funcionando offline                  | 2.11               | `apps/web` + `packages/domain`: feed continua com evento de calendário `origin='google'` sem conta      |
| I20 | Rotina, tarefa e lembrete nunca são enviados ao Google                                                   | 2.12               | `packages/domain` (S31): rodada inteira de uso local, zero requisição de escrita no servidor falso      |
| I21 | Calendário do Google não é apagado pela Cúpula; desmarcar esconde e para de sincronizar                  | 2.9                | `apps/server`: `DELETE /calendars/:id` de espelho → `409`; `PUT …/calendars` desmarca                   |

## 3. Esquema

Convenções da casa: `id` UUIDv7 em texto, `user_id`, `created_at`/`updated_at` em milissegundos UTC, `deleted_at` para exclusão lógica, nomes em inglês `snake_case`, índices parciais `WHERE deleted_at IS NULL`, Drizzle parametrizado, leitura por `scoped()`.

### 3.1 Tabelas novas

**`calendar_accounts`** — a conexão com um provedor (hoje, só Google).

| Coluna                 | Tipo              | Regra                                                                              |
| ---------------------- | ----------------- | ---------------------------------------------------------------------------------- |
| padrão                 |                   | `id`, `user_id`, `created_at`, `updated_at`, `deleted_at`                          |
| `provider`             | texto, não nulo   | `google` (`CHECK`), padrão `google`                                                |
| `account_email`        | texto, nulo       | o `id` do calendário `primary` do `calendarList`, até 320; nulo até conectar       |
| `status`               | texto, não nulo   | `connected`, `reconnect_required`, `disconnected` (`CHECK`), padrão `disconnected` |
| `refresh_token_cipher` | texto, nulo       | blob AES-256-GCM (2.3), base64; nunca em claro                                     |
| `token_scopes`         | texto, nulo       | escopos concedidos, separados por espaço (≤ 1 000), para detectar escopo faltando  |
| `connected_at`         | inteiro, nulo     | quando a última conexão deu certo                                                  |
| `last_sync_at`         | inteiro, nulo     | fim da última rodada bem-sucedida (ou parcial)                                     |
| `last_sync_result`     | texto, nulo       | `ok`, `partial`, `error` (`CHECK`)                                                 |
| `last_error_code`      | texto, nulo       | um de `GOOGLE_ERROR_CODES` (5.2)                                                   |
| `last_error_at`        | inteiro, nulo     | quando aconteceu                                                                   |
| `consecutive_failures` | inteiro, não nulo | começa em 0; zera no sucesso; usado no recuo e no disjuntor                        |
| `next_attempt_at`      | inteiro, nulo     | recuo entre rodadas                                                                |
| `scan_watermark`       | inteiro, não nulo | `updated_at` máximo já varrido pela rede de segurança (2.5); começa em 0           |
| `revocation_pending`   | inteiro booleano  | padrão 0; 1 quando o `revoke` falhou e a tela precisa avisar                       |

Índices: `calendar_accounts_provider_uq (user_id, provider) WHERE deleted_at IS NULL` (uma conta Google por usuário); `calendar_accounts_poll_idx (user_id, next_attempt_at) WHERE deleted_at IS NULL AND status = 'connected'`.

**`calendar_account_calendars`** — calendários remotos conhecidos, seleção, cor e estado de sincronização.

| Coluna                     | Tipo             | Regra                                                                                 |
| -------------------------- | ---------------- | ------------------------------------------------------------------------------------- |
| padrão                     |                  | colunas padrão                                                                        |
| `account_id`               | texto, não nulo  | FK `calendar_accounts(id)`                                                            |
| `google_calendar_id`       | texto, não nulo  | id real do `calendarList` (não `primary`), até 320                                    |
| `local_calendar_id`        | texto, nulo      | FK `calendars(id)`; o espelho local (2.9)                                             |
| `summary`                  | texto, não nulo  | nome vindo do Google, texto puro, até 200                                             |
| `access_role`              | texto, não nulo  | `owner`, `writer`, `reader`, `freeBusyReader`, `writerWithoutPrivateAccess` (`CHECK`) |
| `is_primary`               | inteiro booleano | padrão 0                                                                              |
| `is_selected`              | inteiro booleano | padrão 0; só `access_role='owner'` pode ser 1                                         |
| `sync_token`               | texto, nulo      | o `nextSyncToken`; **só** gravado ao fim da paginação                                 |
| `sync_token_at`            | inteiro, nulo    | quando foi obtido                                                                     |
| `full_sync_page_token`     | texto, nulo      | retomada da sincronização completa (2.5)                                              |
| `full_sync_started_at`     | inteiro, nulo    | quando a completa começou (para diagnóstico e teto de tempo)                          |
| `last_full_sync_at`        | inteiro, nulo    | última completa concluída                                                             |
| `last_incremental_sync_at` | inteiro, nulo    | última incremental concluída                                                          |
| `last_error_code`          | texto, nulo      | por calendário                                                                        |
| `last_error_at`            | inteiro, nulo    |                                                                                       |

Índices: `calendar_account_calendars_uq (user_id, account_id, google_calendar_id) WHERE deleted_at IS NULL`; `calendar_account_calendars_selected_idx (user_id, account_id) WHERE is_selected = 1 AND deleted_at IS NULL`; `calendars.google_calendar_id` continua com o índice único parcial da fase 2 (`calendars_google_idx`).

**`calendar_oauth_states`** — o `state`/PKCE pendente (2.2). Vida curta, uso único.

| Coluna                 | Tipo              | Regra                                                      |
| ---------------------- | ----------------- | ---------------------------------------------------------- |
| padrão                 |                   | colunas padrão                                             |
| `state_hash`           | texto, não nulo   | SHA-256 do `state` em hex (o `state` cru não vai ao banco) |
| `code_verifier_cipher` | texto, não nulo   | blob AES-256-GCM (2.3)                                     |
| `redirect_uri`         | texto, não nulo   | o usado no pedido; conferido de novo na troca              |
| `expires_at`           | inteiro, não nulo | agora + 10 min                                             |
| `consumed_at`          | inteiro, nulo     | uso único: preenchido na troca                             |

Índice: `calendar_oauth_states_hash_uq (user_id, state_hash) WHERE consumed_at IS NULL AND deleted_at IS NULL`; `calendar_oauth_states_expiry_idx (expires_at) WHERE deleted_at IS NULL`.

**`calendar_outbox`** — a fila de saída (2.5).

| Coluna            | Tipo              | Regra                                                                                 |
| ----------------- | ----------------- | ------------------------------------------------------------------------------------- |
| padrão            |                   | colunas padrão                                                                        |
| `account_id`      | texto, não nulo   | FK `calendar_accounts(id)`                                                            |
| `calendar_id`     | texto, não nulo   | FK `calendars(id)` (local)                                                            |
| `event_id`        | texto, não nulo   | FK `events(id)` (a linha local, mesmo excluída: tombstone)                            |
| `operation`       | texto, não nulo   | `upsert`, `delete` (`CHECK`)                                                          |
| `attempts`        | inteiro, não nulo | padrão 0                                                                              |
| `next_attempt_at` | inteiro, não nulo | padrão `created_at`                                                                   |
| `last_error_code` | texto, nulo       | `GOOGLE_ERROR_CODES`                                                                  |
| `done_at`         | inteiro, nulo     | `null` = pendente; preenchido = resolvida (fica para histórico e é podada em 30 dias) |

Índices: `calendar_outbox_pending_uq (user_id, event_id) WHERE done_at IS NULL` (coalescência: uma linha por evento); `calendar_outbox_due_idx (user_id, next_attempt_at, id) WHERE done_at IS NULL`.

**`calendar_sync_conflicts`** — o log de conflitos (2.6). Só metadados, nunca valor de campo.

| Coluna              | Tipo              | Regra                                                                     |
| ------------------- | ----------------- | ------------------------------------------------------------------------- |
| padrão              |                   | colunas padrão                                                            |
| `account_id`        | texto, não nulo   | FK `calendar_accounts(id)`                                                |
| `calendar_id`       | texto, não nulo   | FK `calendars(id)`                                                        |
| `event_id`          | texto, não nulo   | FK `events(id)`                                                           |
| `google_event_id`   | texto, nulo       | o id remoto no momento                                                    |
| `local_updated_at`  | inteiro, não nulo |                                                                           |
| `remote_updated_at` | inteiro, não nulo |                                                                           |
| `winner`            | texto, não nulo   | `local`, `remote` (`CHECK`)                                               |
| `reason`            | texto, não nulo   | `both_changed`, `precondition_failed`, `remote_deleted`, `tie` (`CHECK`)  |
| `fields`            | JSON, não nulo    | lista de nomes de campo que divergiram (≤ 24 itens, cada ≤ 40 caracteres) |
| `resolved_at`       | inteiro, não nulo |                                                                           |

Índices: `calendar_sync_conflicts_recent_idx (user_id, resolved_at DESC)`; `calendar_sync_conflicts_event_idx (user_id, event_id, resolved_at)`.

**`calendar_mirror_series`** — séries do Google com regra fora da gramática (2.8).

| Coluna             | Tipo            | Regra                                                                                                        |
| ------------------ | --------------- | ------------------------------------------------------------------------------------------------------------ |
| padrão             |                 | colunas padrão                                                                                               |
| `account_id`       | texto, não nulo | FK `calendar_accounts(id)`                                                                                   |
| `calendar_id`      | texto, não nulo | FK `calendars(id)`                                                                                           |
| `google_event_id`  | texto, não nulo | id da série-mãe                                                                                              |
| `summary`          | texto, não nulo | para a tela de status, texto puro, até 200                                                                   |
| `reason`           | texto, não nulo | `unsupported_freq`, `unsupported_parts`, `too_many`, `multi_rule`, `exrule`, `too_many_exceptions` (`CHECK`) |
| `rule_text`        | texto, não nulo | texto cru do Google, até 2 000; só diagnóstico, nunca em log                                                 |
| `expanded_from`    | inteiro, nulo   | início da janela materializada                                                                               |
| `expanded_to`      | inteiro, nulo   | fim da janela materializada                                                                                  |
| `last_expanded_at` | inteiro, nulo   |                                                                                                              |
| `last_error_code`  | texto, nulo     |                                                                                                              |

Índice: `calendar_mirror_series_uq (user_id, calendar_id, google_event_id) WHERE deleted_at IS NULL`.

### 3.2 Colunas novas em tabelas da fase 2

| Tabela             | Mudança                                                                                                                                                      | Motivo                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `events`           | `google_sync_hash` (texto, nulo)                                                                                                                             | decide "precisa enviar?" (2.5) e impede laço                  |
| `event_exceptions` | `google_event_id` (texto, nulo), `google_etag` (texto, nulo), `google_sync_hash` (texto, nulo), `origin` (texto, não nulo, `local`/`google`, padrão `local`) | exceção é um evento próprio no Google e precisa de identidade |

Nenhuma coluna existente muda de tipo ou de nulidade. `events` já tem `origin`, `google_event_id`, `google_etag`, `google_recurring_event_id` e `external_updated_at` desde a `0006` — a fase 3 **usa** o que a fase 2 deixou pronto (2.15 de lá).

### 3.3 Migração

Uma migração incremental: `packages/db/drizzle/0009_google_calendar.sql` + `meta/0009_snapshot.json` + entrada em `_journal.json` (o `idx` seguinte ao `0008`), gerada por `npm run db:generate` e revisada à mão.

Regras:

- Só `CREATE TABLE`, `CREATE INDEX` e `ALTER TABLE … ADD COLUMN` em `events` e `event_exceptions`. Adicionar coluna anulável ou com default constante não reconstrói tabela no SQLite.
- **Nenhum backfill.** Conta, fila, conflitos e espelhos nascem vazios; `event_exceptions.origin` nasce `'local'`, que é a verdade de todas as linhas existentes.
- Backup `pre_migration` continua sendo feito pelo servidor antes de aplicar (fase 0).
- Teste obrigatório em `packages/db/src/migrate.test.ts`: banco com 0000–0008 e dados de todas as áreas (páginas, conteúdo, versões, eventos com exceções, tarefas, rotinas, lembretes, atividades, jobs) recebe a 0009 e nada some; todos os índices novos existem; `event_exceptions` mantém as linhas com `origin='local'` e os três campos novos nulos; nenhuma tabela antiga reconstruída (conferir `sqlite_master` do antes e do depois).

### 3.4 Registro de entidades

| Tipo                        | Tabela                       | `linkable` | `undoable` | `searchDoc` |
| --------------------------- | ---------------------------- | ---------- | ---------- | ----------- |
| `calendar_account`          | `calendar_accounts`          | não        | **não**    | —           |
| `calendar_account_calendar` | `calendar_account_calendars` | não        | não        | —           |
| `calendar_conflict`         | `calendar_sync_conflicts`    | não        | não        | —           |
| `calendar_mirror_series`    | `calendar_mirror_series`     | não        | não        | —           |

`calendar_outbox` e `calendar_oauth_states` **não** entram no registro: são estado interno do motor, como `jobs` e `sessions`, e escrevem por `Core.transaction`, não por `mutate`. Os quatro tipos acima existem para que `activity_log` tenha `entity_type` conhecido e para que `core.mutate`/`core.record` funcionem sem retrato; `undoable: false` em todos porque desfazer conexão, escolha ou resolução de conflito não é uma linha de tabela que volta — a operação inversa é a ação da tela.

`event_exception` continua fora do registro (fase 2, 3.4): o que muda é que ela ganha identidade remota em colunas, não `id` de topo.

### 3.5 Busca

Nada novo: evento importado é linha de `events`, e o `eventEntity.searchDoc` da fase 2 (título + local + descrição) passa a valer para ele. A descrição já chega achatada (2.7), então o índice não recebe HTML. Teste I12 confirma que a busca acha um evento importado e que o `Ctrl+K` abre o dia certo (destino da fase 2, 2.14).

### 3.6 Preferências

`settings` **não ganha bloco**. A conexão em si é o interruptor (não é preferência de aparência), e `calendar.weekStartsOn`/`hiddenSources`/`defaultCalendarId`/`timeZone` continuam como na fase 2. `users.timezone` continua sendo o fallback de fuso na importação (2.7).

## 4. Serviços de domínio e jobs

Todos recebem `ctx`, filtram por `user_id` e usam os erros tipados da fase 0. Nada em `packages/domain/src/google/**` importa Hono ou `apps/*`; `apps/server` só traduz HTTP.

### 4.1 Módulos puros (sem banco, com teste próprio)

```ts
// packages/domain/src/google/endpoints.ts
export const GOOGLE_ENDPOINTS: GoogleEndpoints; // hosts fixos; ver 6.5
export interface GoogleEndpoints {
  readonly auth: string; // https://accounts.google.com/o/oauth2/v2/auth
  readonly token: string; // https://oauth2.googleapis.com/token
  readonly revoke: string; // https://oauth2.googleapis.com/revoke
  readonly api: string; // https://www.googleapis.com/calendar/v3
}

// packages/domain/src/google/pkce.ts
export function createPkcePair(random?: (n: number) => Buffer): {
  verifier: string;
  challenge: string;
};
export function newState(random?: (n: number) => Buffer): string;

// packages/domain/src/google/oauth.ts  (puro: recebe fetch e endpoints)
export function buildAuthorizationUrl(input: AuthorizationUrlInput): string;
export async function exchangeCode(input: ExchangeInput): Promise<TokenSet>;
export async function refreshAccessToken(input: RefreshInput): Promise<AccessToken>;
export async function revokeToken(input: RevokeInput): Promise<boolean>;

// packages/domain/src/google/client.ts
export interface GoogleCalendarClient {
  listCalendars(accessToken: string, signal: AbortSignal): Promise<RemoteCalendar[]>;
  listEvents(input: ListEventsInput): Promise<RemoteEventPage>;
  getEvent(calendarId: string, eventId: string, accessToken: string): Promise<RemoteEvent | null>;
  insertEvent(calendarId: string, body: RemoteEventBody, accessToken: string): Promise<RemoteEvent>;
  patchEvent(input: PatchEventInput): Promise<RemoteEvent>;
  deleteEvent(input: DeleteEventInput): Promise<void>;
  listInstances(input: ListInstancesInput): Promise<RemoteEvent[]>;
}

// packages/domain/src/google/map.ts      evento ⇄ RemoteEventBody + RemoteEvent → campos locais
// packages/domain/src/google/recurrence-map.ts  RRULE/EXDATE/RDATE: importar, exportar, decidir o espelho
// packages/domain/src/google/html.ts     flattenHtml(text, max): string
// packages/domain/src/google/palette.ts  paletteFromGoogleColor(hex): CalendarPalette
// packages/domain/src/google/hash.ts     syncHash(projection): string
// packages/domain/src/google/errors.ts   GoogleApiError + classify(status, reason) → GoogleErrorCode
```

`GoogleCalendarClient` é uma **fábrica** que recebe `{ endpoints, fetch, now, logger }` — é assim que o servidor falso entra nos testes sem tocar em produção (6.9).

### 4.2 `GoogleAccountsService` (`services/google-accounts.ts`)

```ts
interface GoogleAccountsService {
  status(ctx: Ctx): GoogleStatus;
  beginConnect(ctx: Ctx): { authorizationUrl: string; expiresAt: number };
  /** Sem `ctx` de sessão: resolve o usuário pelo `state` (2.2). */
  completeConnect(input: { code?: string; state?: string; error?: string }): ConnectResult;
  listCalendars(ctx: Ctx): GoogleCalendarList; // chamada ao vivo + persistência
  setSelection(ctx: Ctx, input: GoogleCalendarsInput): GoogleCalendarList;
  syncNow(ctx: Ctx): GoogleSyncResult;
  disconnect(ctx: Ctx, input: { keepEvents: boolean }): GoogleDisconnectResult;
  conflicts(ctx: Ctx, query: LimitQuery): GoogleConflictList;
}
```

Regras que valem teste:

- `beginConnect` sem `GOOGLE_CLIENT_ID`/`SECRET` → `409 invalid_state` com mensagem que aponta o README, sem ecoar nada. Com conta já conectada, gera um `state` novo mesmo assim (reconectar é permitido e substitui o token).
- `completeConnect`: `state` desconhecido/expirado/consumido → `ConnectResult('expirado')`, **sem** chamar o Google; `error` na query → consome o `state` e devolve `recusado`; troca de código com `redirect_uri` **da linha**; grava tokens; lê `calendarList`; marca `connected`; apaga as outras linhas de `state` do usuário.
- `listCalendars`: teto de 250; `accessRole` fora de `owner` entra com `selectable: false`; nome em texto puro (≤ 200, marcas de direção removidas — SEG-2-04); reaproveita o calendário local existente pelo `google_calendar_id` (2.11 passo 4).
- `setSelection`: só aceita `googleCalendarId` da lista viva da conta; só `owner` pode `isSelected = true`; cria/religa o calendário-espelho com `origin='google'`, `palette` (recebida ou derivada) e `position` no fim; desmarcar esconde e limpa o token de sincronização; lista completa, sem atualização parcial.
- `syncNow`: trava de 10 s (`429 rate_limited` com `details.retryAfterMs`), recusa quando desconectado (`409`), roda `GoogleSyncService.runOnce` e devolve contadores (`pulled`, `pushed`, `conflicts`, `skipped`, `errors`).
- `disconnect`: 2.11, com `revocation_pending` quando o `revoke` falha.
- `status`: nunca devolve token; `configured` reflete o `.env`; `calendars` traz `{ total, selected, readOnly }`; `unsupportedSeries`; `pendingPushes`; `nextPollAt`; `lastSyncAt`; `error` com `code` fechado.

### 4.3 `GoogleSyncService` (`services/google-sync.ts`)

```ts
interface GoogleSyncService {
  /** Uma rodada completa de uma conta: puxar, empurrar, reconciliar. */
  runOnce(ctx: Ctx, options?: { trigger: 'poll' | 'manual' | 'focus' }): Promise<GoogleSyncResult>;
  pullCalendar(ctx: Ctx, accountId: string, remote: AccountCalendarRow): CalendarSyncOutcome;
  pushOutbox(ctx: Ctx, accountId: string, budget: PushBudget): PushOutcome;
  reconcile(ctx: Ctx, accountId: string): { enqueued: number; scanned: number };
  resolveConflict(ctx: Ctx, input: ConflictInput): 'local' | 'remote';
  applyRemoteEvent(
    ctx: Ctx,
    accountId: string,
    calendar: AccountCalendarRow,
    remote: RemoteEvent,
  ): ApplyOutcome;
  refreshMirrors(ctx: Ctx, accountId: string): { series: number; occurrences: number };
  /** Renova o access token se faltar menos de 60 s; uma renovação por conta por vez. */
  accessToken(ctx: Ctx, accountId: string): Promise<string>;
}
```

Pontos que a implementação não pode errar (todos com teste):

- **Ordem por rodada**: `reconcile` (descobre o que mudou local) → `pushOutbox` (manda antes de receber, para o `etag` do envio ser o mais novo possível) → `pullCalendar` (por calendário) → `refreshMirrors` (se o job diário pediu). `resolveConflict` pode ser chamado pelo `push` e pelo `pull`.
- **Transação**: aplicar um item remoto e gravar `nextSyncToken` na última página acontecem em transações separadas por página; o token só é gravado depois da última página aplicada (2.5). Falha no meio deixa o token antigo e a próxima rodada repete as páginas — idempotente por `google_event_id`.
- **`applyRemoteEvent`** escreve **só** os campos que o Google manda (título, descrição achatada, local, link, início/fim, fuso, status, `recurrence`/exceções, lembretes quando o remoto não é `useDefault`), sobe `revision` (para a UI recarregar) e **nunca** toca em `page_id`, `travel_minutes`, `calendar_id`, `origin`, `reminder_minutes` com `useDefault` nem em `deleted_at` de evento vivo.
- **Erros**: `GoogleApiError` classificado; `auth` (`401` depois de uma renovação) → `reconnect_required` + notificação; `insufficientPermissions` idem; `sync_token_expired` (`410`) → caminho da completa; `rate_limited`/`transient` → recuo e fim da rodada; `invalid` (`400`) → item marcado `failed` + notificação única. Nenhuma mensagem do Google vai para a tela: a tela traduz `GOOGLE_ERROR_CODES`.
- **Teto de trabalho por rodada**: 90 s no total, 20 s por calendário, 25 envios; o job reencadeia o que sobrou (`next_attempt_at = agora + 30 s`), sem perder nada.

### 4.4 Ajustes em serviços existentes

| Serviço                        | Ajuste                                                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `events`                       | enfileira `upsert`/`delete` na transação da escrita; recalcula `google_sync_hash`; recusa `scope=this/following` em série importada com regra fora da gramática (`409` com mensagem) |
| `events` (delete)              | exclusão de evento `origin='google'` continua local + enfileira `delete`                                                                                                             |
| `calendars`                    | `delete` de espelho → `409`; `update` de paleta em espelho é local (não envia); `ensureDefault` ignora espelhos desmarcados                                                          |
| `agenda/providers/events`      | passa `origin` em `meta` (contrato, 5.2); nada mais muda                                                                                                                             |
| `reminders`/`reminder-horizon` | nada muda: evento importado é evento (I13)                                                                                                                                           |
| `notifications`                | nada muda de contrato; o job de sync insere a notificação de erro com `link` e `reminder_id` nulo (a coluna é anulável)                                                              |
| `search`                       | nada (3.5)                                                                                                                                                                           |
| `vault`                        | lê `GOOGLE_CLIENT_ID`/`SECRET` e passa ao `createServices`; no `close()` limpa o cache de access token; `ensureDefaultJobs` cria os jobs novos                                       |

### 4.5 Jobs novos

| Kind                    | Frequência | O que faz                                                                                                                              | Erros                                                                                |
| ----------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `google.sync_poll`      | 5 min      | uma rodada por conta `connected` cujo `next_attempt_at` venceu: reconcilia, empurra e puxa (2.5); `nextRunAt = agora + 5 min`          | grava `last_error_code` na conta e reagenda com o recuo do 2.5; sem texto do usuário |
| `google.token_refresh`  | 1 h        | renova o access token das contas `connected` para o poll seguinte já achar token válido (economiza latência)                           | `invalid_grant` → `reconnect_required` + notificação; nada mais                      |
| `google.mirror_refresh` | 1×/dia     | atualiza as instâncias das séries em `calendar_mirror_series` (janela de 7 dias atrás a 120 à frente, 50 por série, 20 séries)         | por série em `last_error_code`; segue com as outras                                  |
| `google.outbox_prune`   | 1×/dia     | apaga linhas de `calendar_outbox` com `done_at` há mais de 30 dias, conflitos com mais de 180 dias e `calendar_oauth_states` expirados | nenhum esperado                                                                      |

Nenhum é desfazível. Nenhum roda com o cofre fechado (ADR 0002). `google.sync_poll` é criado na abertura do cofre, junto com os jobs da fase 2.

## 5. API

Prefixo `/api/v1`, corpo e resposta com schema Zod em `packages/contracts/src/google.ts` (novo) e uma linha em `agenda.ts` (o `meta.origin`). OpenAPI gerado como hoje. Erros padrão de toda rota autenticada: `400 validation_error`, `401 unauthorized`, `423 locked`, `500 internal_error`; a tabela lista os específicos.

### 5.1 Rotas

| Método e rota                          | Corpo / query                                             | Resposta                                                   | Erros específicos                                           |
| -------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------- |
| `GET /integrations/google/status`      | —                                                         | `GoogleStatus`                                             | —                                                           |
| `POST /integrations/google/connect`    | —                                                         | `{ authorizationUrl, expiresAt }`                          | `409` sem credencial no `.env` (reconectar é permitido)     |
| `GET /integrations/google/callback`    | `code?`, `state?`, `error?`, `error_description?`         | `303` para `/configuracoes/integracoes?google=<resultado>` | não responde JSON nunca; erro vira `303` com código fechado |
| `GET /integrations/google/calendars`   | —                                                         | `GoogleCalendarList` (≤ 250)                               | `409` desconectado; `502` Google fora (código fechado)      |
| `PUT /integrations/google/calendars`   | `{ items: [{ googleCalendarId, isSelected, palette? }] }` | `GoogleCalendarList`                                       | `400` conjunto diferente/sem permissão; `409` desconectado  |
| `POST /integrations/google/sync`       | —                                                         | `GoogleSyncResult`                                         | `409` desconectado; `429` menos de 10 s desde a última      |
| `POST /integrations/google/disconnect` | `{ keepEvents: boolean }`                                 | `GoogleDisconnectResult` (`revoked`, `events`, `kept`)     | `409` já desconectado                                       |
| `GET /integrations/google/conflicts`   | `limit`                                                   | `GoogleConflictList` (≤ 50)                                | —                                                           |

Ordem de registro: **`/integrations/google/callback` antes de qualquer `/integrations/google/{id}`** — não há `{id}` hoje, mas a regra fica escrita para a próxima rota que houver.

Três detalhes de servidor que o contrato fixa (e que tocam `security.ts`/`session.ts`):

1. **`hostAllowlist`**: exceção **estreita** para `GET /api/v1/integrations/google/callback` com `Host` igual a `127.0.0.1:<porta>` do servidor (sem `localhost`, sem faixa, sem curinga), respondendo direto (sem `308`). Qualquer outro método ou caminho em `127.0.0.1` continua `403`. Teste S18.
2. **`sessionGuard`**: `PUBLIC_ROUTES` ganha exatamente `GET /api/v1/integrations/google/callback`. A rota **não** usa `ctxOf`; resolve o usuário pelo `state`. O `Location` do `303` é montado com `canonicalOrigin(port)` (nunca com o `Host` recebido, que é o de loopback). Se o cofre estiver `sealed`, responde `303` para `/entrar?google=fechado` (não dá para ler o `state` sem a chave).
3. **`originCheck`**: a navegação que volta do Google chega **sem `Origin`** e com `Sec-Fetch-Site: cross-site`, e o caminho é `/api` — logo a exceção genérica de navegação de documento (`isDocumentNavigation`) não o cobre. Fixado: `originCheck` também isenta **esta** rota, com a mesma estreiteza do item 1 (só `GET`, só o caminho exato, só `Host` de loopback). A defesa real do callback é o `state` de uso único: sem ele a rota não fala com o Google e não grava nada. Teste S18 cobre `Origin` ausente e hostil.

### 5.2 Schemas (`packages/contracts/src/google.ts`)

```ts
export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
] as const;

export const GOOGLE_ERROR_CODES = [
  'not_configured',
  'unauthorized',
  'insufficient_permissions',
  'not_found',
  'rate_limited',
  'quota',
  'sync_token_expired',
  'invalid_request',
  'network',
  'timeout',
  'revoked',
  'server_error',
  'full_sync_incomplete',
] as const;

export const GOOGLE_LIMITS = {
  accounts: 1,
  calendarsPerAccount: 250,
  calendarsSelected: 20,
  remotePageSize: 2_500,
  fullSyncPages: 40,
  fullSyncItems: 100_000,
  requestTimeoutMs: 8_000,
  runBudgetMs: 90_000,
  calendarBudgetMs: 20_000,
  outboxBatch: 25,
  pollIntervalMs: 300_000,
  manualSyncGapMs: 10_000,
  oauthStateTtlMs: 600_000,
  conflictsKept: 500,
  unsupportedSeries: 20,
  mirrorOccurrences: 50,
  mirrorDaysBack: 7,
  mirrorDaysAhead: 120,
  scanBatch: 300,
} as const;

// Schemas (cada um com teste de forma, de teto de texto e de `strictObject` na entrada):
// googleStatusSchema, googleConnectResultSchema, googleCalendarChoiceSchema,
// googleCalendarListSchema, googleCalendarsInputSchema, googleSyncResultSchema,
// googleDisconnectInputSchema, googleDisconnectResultSchema, googleConflictSchema,
// googleConflictListSchema, googleCallbackQuerySchema
```

`googleStatusSchema` (fechado, sem token):

```ts
{
  configured: boolean;               // .env presente
  connected: boolean;
  status: 'disconnected' | 'connected' | 'reconnect_required';
  accountEmail: string | null;
  connectedAt: number | null;
  scopes: string[];                  // os concedidos, não os pedidos
  lastSyncAt: number | null;
  lastSyncResult: 'ok' | 'partial' | 'error' | null;
  error: { code: GoogleErrorCode; at: number } | null;
  calendars: { total: number; selected: number; readOnly: number };
  pendingPushes: number;
  unsupportedSeries: number;
  nextPollAt: number | null;
}
```

Mudança mínima no contrato da fase 2: `agendaOccurrenceSchema.meta` ganha `origin: 'local' | 'google'` **opcional** (só o provedor de eventos preenche; o front trata ausente como `local`). Nada mais muda em `events.ts`, `calendar.ts` ou `agenda.ts`.

### 5.3 Cliente do front (`apps/web/src/api`)

| Arquivo           | Conteúdo                                                                                                                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `google.ts`       | `getGoogleStatus`, `startGoogleConnect`, `getGoogleCalendars`, `putGoogleCalendars`, `syncGoogleNow`, `disconnectGoogle`, `getGoogleConflicts`; uma função por rota, resposta validada por schema |
| `google-hooks.ts` | chaves `['google','status']`, `['google','calendars']`, `['google','conflicts']`; mutações invalidam `['agenda']`, `['events']` e `['google']`                                                    |

Regra de cache: "sincronizar agora" invalida `['google']` + `['agenda']` (janela visível) + `['events']`; escolher calendário invalida `['google','calendars']`, `['calendars']` e `['agenda']`. Sem invalidação global.

## 6. Segurança

O modelo de ameaça (`SECURITY.md`) não muda; o que muda é que o app agora **fala com fora** e **guarda um segredo de terceiro**. As defesas abaixo são o que sustenta "localhost, um usuário, dados cifrados" com uma porta para a internet.

### 6.1 Escopo mínimo e consentimento

Dois escopos (2.1), nada de incremental (o Google não suporta autorização incremental em app instalado), `access_type=offline` e `prompt=consent` para garantir refresh token. A tela de Configurações mostra os escopos concedidos (`token_scopes`) e avisa quando o concedido não contém os dois pedidos (usuário desmarcou uma permissão na tela do Google): a conta entra como `reconnect_required` e a funcionalidade fica desligada, em vez de falhar em cada chamada.

### 6.2 PKCE, `state` e o callback

- `code_verifier`: 32 bytes de `randomBytes`, base64url (43 caracteres), **nunca** reutilizado; `code_challenge` S256 sem padding.
- `state`: 32 bytes aleatórios; o banco guarda **só o SHA-256**. Uso único (`consumed_at`), validade de 10 minutos, amarrado ao usuário que iniciou. Comparação por igualdade de hash (não há segredo a comparar em tempo constante aqui, mas a busca é por índice único).
- Callback: aceita **só** `GET`, no caminho exato, com `Host` de loopback da porta do servidor (5.1). Não lê corpo, não segue `Location`, não chama o Google sem `state` válido. Resposta é sempre `303` com código fechado — nunca JSON, nunca HTML com dados, nunca eco do `error_description` do Google.
- `redirect_uri` é montado pelo servidor a partir da porta configurada e reconferido na troca (a linha guarda o valor usado).
- Nenhuma credencial na URL de destino, no `Referer` (a política já é `no-referrer`) nem no histórico do front além da própria página intermediária do Google.

### 6.3 Tudo que vem de fora é hostil

O Google é um serviço confiável, mas o **conteúdo** que ele devolve é escrito por terceiros (qualquer convidado de um evento, um `.ics` importado, um feed público). Tratamos como entrada não confiável, com teto e forma fechada:

| Campo remoto                                     | Tratamento                                                                                                                                     |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| corpo da resposta                                | 1 MiB (JSON de erro: 64 KiB); acima disso, `network` e a rodada acaba                                                                          |
| `summary`                                        | texto puro, ≤ 300, marcas de direção removidas (`\u202A-\u202E`, `\u2066-\u2069`), sem `\p{Cc}` (SEG-2-04)                                     |
| `description`                                    | `flattenHtml` (2.7): tags fora, entidades decodificadas, ≤ 10 000                                                                              |
| `location`                                       | texto puro, ≤ 300, mesmas regras                                                                                                               |
| `hangoutLink` / `conferenceData` / `attachments` | só `https://`, ≤ 2 048, `safeEventLink`; qualquer outra coisa é descartada                                                                     |
| `id`, `recurringEventId`, `calendarId`           | `^[A-Za-z0-9_@.+-]{1,320}$`; fora disso o item é pulado com contador (não derruba a página)                                                    |
| `start/end`                                      | `date` válido (`AAAA-MM-DD`, dia real) ou `dateTime` com offset RFC 3339 parseável; duração ≤ 365 dias (teto da fase 2); senão o item é pulado |
| `timeZone`                                       | lista IANA do processo, com fallback para `users.timezone` (2.7); nunca `new Date(texto)` para instante                                        |
| `recurrence[]`                                   | cada linha ≤ 500 e só `RRULE:`/`EXDATE`/`RDATE`/`EXRULE` reconhecidos; o resto cai no espelho (2.8)                                            |
| `updated`                                        | RFC 3339 parseável; sem isso, o item entra como "sem data remota" e **não** participa do "mais recente" (o local vence)                        |
| `etag`                                           | ≤ 128, só ASCII imprimível; senão é ignorado                                                                                                   |
| `reminders.overrides`                            | ≤ 5 lidos, ≤ 3 usados, `method='popup'`, `minutes` 0–10 080                                                                                    |
| `attendees`, `organizer`, `creator`              | lidos só para contagem no status (nunca exibidos, nunca enviados)                                                                              |
| `status`/`eventType`                             | enumeração fechada; valor desconhecido → item pulado                                                                                           |

Nada disso vira HTML na tela: o front é React e o texto é texto; o único `<a>` é o `link_url`, com `rel="noreferrer noopener"` e `target="_blank"` (fecha SEG-2-07). Testes S21 e S29.

### 6.4 Token: cifra, log, exportação, revogação

- Cifrado em repouso por subchave própria (`cupula/tokens/v1`), AAD por linha e por campo (2.3).
- `access_token` só em memória; nunca em resposta, log, `activity_log`, `jobs.last_error` ou notificação.
- Redação obrigatória: `google/redact.ts` expõe `redactToken(text)` e o logger do cliente passa **só** `{ status, code, attempt }` — nunca corpo de resposta, nunca cabeçalho.
- A exportação em claro leva ciphertext inútil; importação em outra máquina pede reconexão (2.3).
- Desconectar revoga no Google e zera o cipher (2.11). Falha de revogação é avisada na tela, não escondida.
- `revoke` invalida **todos** os escopos do projeto para aquela conta (é o comportamento documentado); como o projeto é só da Cúpula, isso é o que se quer.
- Chaves: a subchave nova é derivada e **zerada** junto com as outras em `zeroize`.

### 6.5 SSRF e cliente HTTP

- Hosts fixos em `GOOGLE_ENDPOINTS`: `accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com`. Nenhuma URL vem de parâmetro, de resposta ou de banco.
- **Sem redirecionamento**: `redirect: 'error'` — se o Google responder `302`, a chamada falha (não seguimos para host nenhum).
- `calendarId` e `eventId` entram no caminho via template depois de validados (6.3) e passam por `encodeURIComponent`; nada de `..`, `/`, `?` ou `#` em id.
- Timeout de 8 s por requisição e `AbortSignal` propagado do job (desligamento não deixa chamada pendurada).
- **Teste em produção/CI**: nenhum teste de unidade ou e2e abre socket para o Google. O servidor falso é injetado (6.9); o teste S20 afirma que uma `baseUrl` alternativa só é aceita quando é loopback e quando `CUPULA_E2E=1` — em produção, `GOOGLE_ENDPOINTS` é constante.

### 6.6 Isolamento por usuário

- Toda leitura de conta, calendário remoto, fila, conflito e espelho parte de `scoped()` (ou de `and(user_id, …)` explícito).
- `googleCalendarId` e `eventId` vindos do cliente são conferidos contra a lista viva da conta daquele usuário (`404`), nunca por igualdade solta.
- O callback resolve o usuário **do `state`**, e cada `state` pertence a um usuário; um `state` de outro usuário não existe para quem não o gerou (o hash não é adivinhável).
- O job roda com `systemCtx(userId)` do dono da conta; não há varredura "de todas as contas" fora do agendador, que já separa por `user_id`.
- Teste S22: conta, calendário, evento e conflito de outro usuário → `404`; `POST /sync` só toca a conta da sessão.

### 6.7 Cota, repetição e disjuntor

| Mecanismo           | Regra                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------------- |
| Polling             | 1 rodada por conta a cada 5 min; nunca duas sobrepostas (trava por conta + `tick` serial)     |
| Botão/foco          | 1 por 10 s (`429` com `retryAfterMs`)                                                         |
| Envio               | 25 operações por rodada; 20 s de relógio                                                      |
| Puxada              | 90 s por rodada; 20 s por calendário; 40 páginas e 100 000 itens por completa                 |
| Recuo               | `5 s × 2^(tentativas−1)`, teto 15 min, jitter ±20%                                            |
| Disjuntor           | 2 × `429` na rodada ⇒ fim da rodada; 10 falhas seguidas ⇒ poll a cada 1 h até um sucesso      |
| Escritas por evento | 1 envio por rodada por evento (a fila coalesce; o hash evita reenviar sem mudança)            |
| Cota do Google      | não depende do número publicado (a confirmar): o desenho fica muito abaixo de qualquer limite |

`403 rateLimitExceeded`, `userRateLimitExceeded`, `429` e `5xx` são transitórios; `403 insufficientPermissions` e `401` pós-renovação são de conta (reconectar); `400` é de item (permanente).

### 6.8 Testes de segurança obrigatórios

Numeração continua a da fase 2 (que parou em S15). Devem existir como teste automatizado, com o nome do item, e nenhum pode ser `it.fails`/`skip`.

| #   | Teste                                                                                                                                                                               | Onde                              |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| S16 | `state` desconhecido, expirado, consumido ou de outro usuário → sem troca de código, sem token, resultado `expirado`                                                                | `packages/domain`                 |
| S17 | Callback com `error=access_denied` → `303 recusado`, `state` consumido, conta inalterada; `error_description` hostil não aparece na resposta                                        | `apps/server`                     |
| S18 | `GET` do callback com `Host: 127.0.0.1:<porta>` → `303`; qualquer outro método, caminho ou host em `127.0.0.1` → `403`; `Origin` hostil → `403`                                     | `apps/server`                     |
| S19 | Token fora do claro: banco, exportação JSON, `activity_log`, `jobs.last_error`, log e resposta da API sem o refresh token; cipher presente                                          | `packages/domain` + `apps/server` |
| S20 | SSRF: `302` do Google não é seguido; id com `/`, `..`, `?` → `400` sem requisição; `baseUrl` alternativa só com `CUPULA_E2E=1` e loopback                                           | `packages/domain`                 |
| S21 | Carga hostil: corpo de 2 MiB → `network`; `summary` de 10 000 → 300; `description` com `<script>`/`<img onerror>` → texto puro; `timeZone` `Mars/Phobos` → fallback                 | `packages/domain`                 |
| S22 | Isolamento: conta/calendário/evento/conflito de outro usuário → `404`; `sync`/`disconnect` só na conta da sessão                                                                    | `packages/domain` + `apps/server` |
| S23 | `410` → completa; evento local com fila pendente **sobrevive**; evento não visto e sem fila é excluído logicamente                                                                  | `packages/domain`                 |
| S24 | `412` → conflito resolvido uma vez, `etag` atualizado, reenvio sem novo `412` em duas rodadas                                                                                       | `packages/domain`                 |
| S25 | `429`/`403 rateLimitExceeded` → recuo e ≤ 5 requisições na rodada; `POST /sync` em rajada → `429` com `retryAfterMs`                                                                | `apps/server`                     |
| S26 | Lembretes: 4 offsets viram 3; 20 000 min é descartado; nada disso quebra o evento e o status conta                                                                                  | `packages/domain`                 |
| S27 | Desconectar: `revoke` chamado, cipher zerado, status `disconnected`, eventos conforme `keepEvents`, token em nenhuma resposta                                                       | `packages/domain` + `apps/server` |
| S28 | CSP/`dist`: nenhuma diretiva com host do Google; nenhum chunk do `apps/web/dist` contém `accounts.google.com`/`googleapis.com`                                                      | `apps/server` + `apps/web`        |
| S29 | Campo remoto `javascript:`, `data:`, `//evil` em `hangoutLink`/`location` → nada é renderizado como link; `link_url` só `https`                                                     | `packages/contracts` + `apps/web` |
| S30 | RRULE de ida e volta: canônica ⇄ `RRULE:` do Google sem mudança; `EXDATE` gerado é UTC (com hora) ou `VALUE=DATE` (dia inteiro) e válido                                            | `packages/domain`                 |
| S31 | Idempotência do envio: queda entre `POST` e commit → `409 duplicate` do servidor falso → adota o id, sem evento duplicado; uso local de tarefa/rotina/lembrete gera zero requisição | `packages/domain`                 |

### 6.9 O servidor falso do Google (usado por testes e e2e)

**Decisão.** Um único servidor HTTP falso, `test-support/google-fake-server.ts` (fora de `src`), implementando **o subconjunto oficial** que usamos, sem rede externa, determinístico e com injeção de falha. Ele é a única forma de exercitar OAuth e Calendar nos testes; **nenhum teste chama o Google de verdade** (nem com conta de teste), e o app em produção não tem como apontar para outro host (6.5).

Superfície:

```
POST /token                       grant_type=authorization_code (confere code + code_verifier + redirect_uri) | refresh_token
POST /revoke?token=…              200 / 400
GET  /calendar/v3/users/me/calendarList
GET  /calendar/v3/calendars/:id/events              syncToken, pageToken, showDeleted, singleEvents, eventTypes, iCalUID, maxResults
POST /calendar/v3/calendars/:id/events              insert; duplicate iCalUID → 409; devolve id/etag/updated
PATCH /calendar/v3/calendars/:id/events/:eventId     If-Match; divergente → 412; mescla campos (arrays substituídos)
DELETE /calendar/v3/calendars/:id/events/:eventId    If-Match; já apagado → 410
GET  /calendar/v3/calendars/:id/events/:eventId/instances
POST /calendar/v3/calendars/:id/events/:eventId/move (opcional)
```

Regras de comportamento (contrato do falso, não do Google):

- `state` de fixture + `code` de fixture; o servidor **verifica o PKCE** e recusa `code_verifier` que não case (é o que prova que o fluxo realmente usa PKCE, e não só o parâmetro).
- Token opaco (`test-access-1`, `test-refresh-1`), expiração curta configurável, `invalid_grant` injetável.
- `syncToken` versionado internamente: cada mutação incrementa uma revisão; `410` injetável a qualquer momento (`fake.expireSyncToken(calendarId)`).
- `etag` derivado da revisão (`"r7"`); `412` quando `If-Match` não bate; `updated` = relógio injetado (nunca o relógio real), para o teste de "mais recente" ser determinístico.
- Páginas de 2 e 1 000 itens para exercitar paginação; `nextSyncToken` **só na última página**; cancelados voltam com só `id` (e com `recurringEventId`+`originalStartTime` quando a fixture pedir).
- Fixture builder (`fake.addCalendar`, `fake.addEvent`, `fake.addSeries`, `fake.addException`, `fake.deleteEvent`) e um log de requisições (`fake.requests`) para asserções — **sem** tokens reais (são fixos e falsos).
- Injeção de falha: `fake.failNext({ status: 403, reason: 'rateLimitExceeded' })`, `fake.failNext({ status: 500 })`, `fake.delay(ms)`.
- Porta `0` (escolhida pelo SO) nos testes de unidade; porta fixa 4452 no e2e; o app recebe `CUPULA_GOOGLE_TEST_ENDPOINTS=http://127.0.0.1:4452` e **recusa** se não for loopback ou se `CUPULA_E2E !== '1'`.
- Nenhum arquivo de `src` importa `test-support`; um teste de arquitetura (`import-guard.test.ts`) falha se importar.

## 7. Front

### 7.1 Rotas e seções

| Onde                         | Tela                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------- |
| `/configuracoes/integracoes` | seção nova em `SETTINGS_SECTIONS` (ícone `Link2`/`Cloud`), com o cartão do Google                 |
| `/calendario`                | marca de espelhado nos chips e no diálogo; linha de status e "sincronizar agora" na barra lateral |

`areas.ts` **não muda** (`/configuracoes/*` já é área de Configurações; `/calendario/*` já é Calendário). `packages/ui` **não muda** — nenhum token novo.

### 7.2 Componentes

| Novo                                           | Reaproveita                                                                                                 |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `pages/settings/integrations.tsx` (seção)      | `SettingsCard`, `Field`, `Button`, `Badge`, `Separator`                                                     |
| `pages/settings/google-card.tsx`               | `Card`, `CardHeader`, `CardTitle`, `Badge`, `Button`, `AlertDialog`, `Skeleton`, `ErrorState`, `EmptyState` |
| `pages/settings/google-calendar-picker.tsx`    | `Dialog`/`DrawerContent`, `Checkbox`, `Select` (paleta), `Badge` (compartilhado, somente leitura)           |
| `pages/settings/google-status-line.tsx`        | `Badge`, `Spinner` (`aria-busy`), `Tooltip`                                                                 |
| `pages/calendar/google-mirror-mark.tsx`        | ícone `Cloud` de `lucide-react` + `<bdi>`; usado no chip e no diálogo                                       |
| `pages/calendar/calendar-sidebar.tsx` (ajuste) | ícone de Google por calendário espelho, linha de status, botão "sincronizar agora"                          |
| `pages/calendar/event-dialog.tsx` (ajuste)     | linha "Este evento está no Google" + `link_url` como `<a rel>`, leitura em série espelho                    |

Nenhum componente novo em `packages/ui`; se faltar um token, **parar e perguntar**.

### 7.3 Estados

- **Sem `.env`**: cartão explica o que falta, com o trecho numerado da seção 10 e link para o README; botão desabilitado com `aria-describedby`.
- **Desconectado**: botão "Conectar Google" (chama a API e navega), texto curto do que sai da máquina e do que não sai ("só os eventos dos calendários que você escolher").
- **Conectando**: `Spinner` + "Voltando do Google…" (a tela pode ser recarregada no retorno; o estado vem de `GET …/status`, não de memória).
- **Conectado**: e-mail, data da conexão, escopos, lista de calendários com `Checkbox` e cor, "sincronizar agora", "desconectar" (`AlertDialog` com a escolha de manter/apagar), última sincronização em texto relativo ("há 2 minutos") com `title` absoluto.
- **Sincronizando**: botão em `loading` com `aria-busy`, sem bloquear a tela.
- **Erro**: `ErrorState` dentro do cartão com "tentar de novo", e o código traduzido (`rate_limited` → "o Google pediu para esperar um pouco"; `reconnect_required` → "conecte de novo"; `network` → "sem conexão com o Google"); nunca a mensagem crua do Google.
- **Precisa reconectar**: faixa de aviso (`role="status"`), botão "Reconectar" e explicação ("o acesso expirou ou foi revogado no Google").
- **`reconnect_required` + `revocation_pending`**: aviso extra com o link `myaccount.google.com/permissions`.
- **Nenhum calendário escolhido**: `EmptyState` "Escolha pelo menos um calendário para sincronizar" e o app segue local.

### 7.4 Marca de espelhado no calendário

- No chip e na lista, um **ícone de nuvem** antes do título (cor por `data-area` do calendário), com `aria-label` "do Google" e o texto sempre presente (nunca cor/ícone como único indício, regra da fase 2).
- No diálogo do evento: linha informativa "Espelhado do Google" + a data da última atualização remota; se a série estiver em modo espelho (2.8), a linha vira "Série com regra fora do formato da Cúpula — edite no Google" e os escopos "só este/este e os próximos" ficam desabilitados com explicação.
- Na barra lateral, o calendário espelho mostra a nuvem ao lado do nome; desmarcado mostra "não sincronizando" (`Badge` "off").
- `meta.origin` (5.2) alimenta a marca sem consulta extra.

### 7.5 360 px e acessibilidade

- Cartão em uma coluna; botões com 44 px de alvo; a lista de calendários rola dentro de si; o seletor vira folha inferior (`DrawerContent`) com foco preso.
- A linha de status usa `aria-live="polite"` e anuncia "Sincronizado há 2 minutos" / "Falha ao sincronizar: o Google pediu para esperar" depois da ação.
- "Sincronizar agora" é `button` (não link), desabilitado enquanto roda, com o motivo no `aria-describedby`.
- Nenhum texto só em ícone: a nuvem tem rótulo; a cor tem nome no seletor.
- Toda a tela funciona por teclado; o foco volta ao botão que abriu o diálogo; `Escape` fecha.
- Contraste pelos tokens (`--area-*`); nada de `#RRGGBB` vindo do Google na tela.

## 8. Dependências novas: nenhuma

### 8.1 O que foi avaliado (conferido com `npm view` em 16/11/2026)

| Pacote                 | Versão  | Licença    | Tamanho descompactado       | Dependências                                                                                            | Veredito                                                                                                                                                                           |
| ---------------------- | ------- | ---------- | --------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `googleapis`           | 190.0.0 | Apache-2.0 | **246 467 646 B** (~246 MB) | `googleapis-common`, `google-auth-library`                                                              | **Não entra.** Cliente gerado para todas as APIs do Google; 246 MB de tipos/JSON para as sete chamadas que fazemos (calendarList; events list/get/insert/patch/delete; instances). |
| `@googleapis/calendar` | 20.2.0  | Apache-2.0 | 845 986 B                   | `googleapis-common`                                                                                     | **Não entra.** Só a Calendar API, mas continua cliente gerado + `googleapis-common` + o transporte deles, para sete chamadas que somam ~120 linhas.                                |
| `google-auth-library`  | 11.3.4  | Apache-2.0 | 785 192 B                   | `jws`, `gaxios` (233 071 B), `base64-js`, `gcp-metadata`, `ecdsa-sig-formatter`, `google-logging-utils` | **Não entra.** Sete pacotes para montar URL, `POST` de formulário, `JSON.parse` e PKCE — sendo que PKCE aqui é `randomBytes` + `createHash`, que já temos.                         |

Licença não é o problema (Apache-2.0 está na lista de `scripts/check-licenses.mjs`); o problema é superfície: cada pacote novo é dependência que roda no processo que guarda a senha mestra, e a regra da casa é "poucas dependências, bem mantidas, sem telemetria". `gaxios`/`google-logging-utils` também trazem caminho de rede e de log que não queremos auditar.

**Descartado.** (a) `googleapis` "porque é oficial": a recomendação oficial de usar biblioteca pressupõe um servidor de aplicação com muitos endpoints e segredos de servidor; aqui são sete chamadas REST e um fluxo de cliente público que já implementamos com PKCE melhor do que o default. (b) `google-auth-library` só para o OAuth: 7 pacotes e a API dele esconde exatamente o que precisamos controlar (quais hosts, qual `redirect`, qual timeout, o que vai para log). (c) Escrever um cliente genérico à mão para toda a API: não precisamos; usamos `fetch` cru nas sete chamadas.

### 8.2 O que usamos

- `fetch` global do Node (26), `AbortSignal.timeout`, `URL`/`URLSearchParams`.
- `node:crypto` (`randomBytes`, `createHash`) para PKCE, `state` e hash de conteúdo.
- O que já existe: `packages/crypto` (AES-256-GCM + HKDF), `calendar-time.ts`, `recurrence.ts`, `rrule.ts`, `core.mutate`, `activity_log`.

### 8.3 Impacto no build

Zero no front (nenhum chunk novo além da tela de Configurações, que é a mesma do app). Zero no servidor além do código do módulo. `packages/domain/package.json` não muda. O `.env.example` já lista `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` desde a fase 0 — a pista E acrescenta o comentário de onde achar cada um.

## 9. Plano de implementação

Cinco pistas (A–E) mais o fechamento (F). Cada tarefa lista arquivos próprios; duas tarefas da mesma pista não tocam o mesmo arquivo. **Só um agente por vez roda `npm run build`/`npm run e2e`** (usam `apps/web/dist`); os outros usam build temporário.

### 9.1 Pista A — contratos e banco (bloqueia o resto)

**A1. Contrato novo + `meta.origin`** — sem dependência.
Arquivos: `packages/contracts/src/google.ts` (novo), `google.test.ts` (novo), `agenda.ts` (`meta.origin`), `index.ts`.
Aceite: `GOOGLE_SCOPES` com exatamente dois; `GOOGLE_LIMITS`; todos os schemas da 5.2; `googleStatusSchema` sem campo de token; `meta.origin` opcional sem quebrar os testes da fase 2.

**A2. Esquema e migração** — paralelo com A1.
Arquivos: `packages/db/src/schema/google.ts` (novo), `schema/index.ts`, `schema/agenda.ts` (`google_sync_hash` em `events`; quatro colunas em `event_exceptions`), `drizzle/0009_google_calendar.sql`, `meta/0009_snapshot.json`, `meta/_journal.json`, `migrate.test.ts`.
Aceite: banco novo aplica 0000–0009; banco em 0008 com dados aplica sem perder linha; índices parciais existem; `event_exceptions.origin='local'`; nenhuma tabela reconstruída.

**A3. Registro, entidades e `SubkeyPurpose`** — depende de A1 + A2.
Arquivos: `packages/domain/src/entities.ts` (quatro tipos), `packages/crypto/src/subkeys.ts` (+`tokens`), `packages/crypto/src/secrets.ts` (novo: `sealSecret`/`openSecret`), testes, `packages/domain/src/services/index.ts` (registro de serviços e jobs), `apps/server/src/app.ts` (bloco de rotas).
Aceite: `registry.get('calendar_account'|…)` funciona; `sealSecret`/`openSecret` com AAD diferente não abrem; fase 0/1/2 continua verde.

**IP1**: `npm run check` verde e migração aplicada. Libera B, C e D.

### 9.2 Pista B — domínio e motor (depende de IP1)

**B0. Servidor falso do Google** — pode começar já em paralelo com A1 (não importa contratos).
Arquivos: `test-support/google-fake-server.ts` (novo), `test-support/google-fake-server.test.ts`, `tsconfig.json` (include), `import-guard.test.ts` (novo).
Aceite: a superfície de 6.9 responde; PKCE conferido; `syncToken`/`410`/`412`/`409 duplicate` injetáveis; `updated` com relógio injetado; nenhum teste toca a rede real.

**B1. Módulos puros** — depende de A1 e B0.
Arquivos: `google/{endpoints,pkce,oauth,client,map,recurrence-map,html,palette,hash,errors,redact}.ts` + testes.
Aceite: S20, S21, S29, S30 verdes; ida e volta de evento completa (dia inteiro, hora, fuso, série, `EXDATE`/`RDATE`, lembretes) sem perda; `flattenHtml` é idempotente.

**B2. Contas e conexão** — depende de B1 + A3.
Arquivos: `services/google-accounts.ts` (novo) + teste.
Aceite: S16, S17 (parte de domínio), S19, S27 verdes; `beginConnect`/`completeConnect` sem sessão; seleção cria e religa espelho; `disconnect` com `keepEvents`.

**B3. Puxar** — depende de B2.
Arquivos: `services/google-sync-pull.ts` (novo) + teste.
Aceite: completa retomável; incremental com parâmetros congelados; `410` → completa na mesma rodada; reconciliação de ausentes só sem fila; S23.

**B4. Empurrar e conflito** — depende de B2.
Arquivos: `services/google-sync-push.ts` (novo), `services/google-conflicts.ts` (novo), testes.
Aceite: S24, S25 (parte), S31; `PATCH` sem `attendees`; `If-Match`/`412`; recuo e disjuntor; coalescência da fila.

**B5. Espelho de série fora da gramática** — depende de B3.
Arquivos: `services/google-mirror.ts` (novo) + teste.
Aceite: `reason` correto por família; janela e tetos; instância editável/apagável; `409` nos escopos de série.

**B6. Jobs, integração e ajustes** — depende de B3–B5.
Arquivos: `services/google-jobs.ts` (novo), `services/index.ts`, `services/events.ts`, `services/calendars.ts`, `agenda/providers/events.ts`, `vault.ts`, testes de integração (I12–I21).
Aceite: I12–I21 verdes; S26; jobs idempotentes; `status` completo; nenhum token em log.

**IP2**: `npm run check` verde. Libera C2 e F1.

### 9.3 Pista C — servidor (depende de IP1; rotas esperam a interface de B)

**C1. Rotas e schemas de superfície** — depende de A1; wire em B2.
Arquivos: `apps/server/src/routes/google.ts` (novo), `routes/*.test.ts`, `app.ts` (bloco), `env.ts` (deps).
Aceite: as oito rotas com OpenAPI completo; `429` com `details.retryAfterMs`; `409` de desconectado e de calendário espelho.

**C2. Callback e exceções de segurança** — depende de B2.
Arquivos: `apps/server/src/security.ts` (exceção estreita de `Host`/`Origin`), `session.ts` (`PUBLIC_ROUTES`), `security.test.ts`, `routes/google-callback.test.ts`.
Aceite: S18; callback com `303` e código fechado; cofre selado → `/entrar?google=fechado`; nenhuma outra rota ganha exceção.

### 9.4 Pista D — front (depende de A1/A2; roda contra fake-api)

**D1. Cliente, hooks e fake-api** — `apps/web/src/api/{google,google-hooks}.ts`, `test/fake-api.ts` (extensão), testes.
Aceite: uma função por rota, resposta validada; chaves de cache; I18.

**D2. Seção de Configurações** — `pages/settings/integrations.tsx`, `google-card.tsx`, `google-calendar-picker.tsx`, `google-status-line.tsx`, `settings-page.tsx` (uma linha), `packages/i18n/src/locales/pt-BR.ts`.
Aceite: estados de 7.3 completos; 360 px; teclado; `aria-live`; S29 na tela.

**D3. Calendário** — `pages/calendar/google-mirror-mark.tsx`, `calendar-sidebar.tsx`, `event-dialog.tsx`, `calendar-shell.tsx` (foco + sync), testes.
Aceite: marca de espelhado (7.4); "sincronizar agora" na barra; foco da janela; série espelho com escopos desabilitados.

**IP3**: todas as rotas do front apontando para a API real; fake-api só nos testes.

### 9.5 Pista E — documentação (independente; começa depois de IP1)

**E1. README** — `README.md` (seção "Google Calendar", com o texto da seção 10).
**E2. Arquitetura e decisões** — `docs/arquitetura.md` (seção da fase 3), `docs/adr/0011-google-calendar-escopo-e-motor.md` (escopo mínimo, motor, espelho, desconexão), `SECURITY.md` (tokens, callback, SSRF, CSP inalterada), `PROGRESSO.md`.
**E3. `.env.example`** — comentário de onde vem cada variável (sem valor).

Aceite: passo a passo executável por alguém que nunca abriu o Google Cloud; nenhum valor de credencial no repositório; `scan-secrets` verde.

### 9.6 Pista F — fechamento

**F1. Testes de segurança S16–S31** conferidos por inventário (nascem na tarefa que os torna possíveis: B0/B1 → S20/S21/S29/S30; B2 → S16/S17/S19/S27; B3 → S23; B4 → S24/S25/S31; B5 → S26; C2 → S18; D2 → S28).
**F2. e2e (Playwright)** — conectar (com o servidor falso), escolher calendário, criar evento e ver na fixture, mudar no "Google" e ver na grade, conflito, erro de sincronização no sino, desconectar e seguir offline.
**F3. Medições** (`docs/medicoes/fase-3.md`) — p95 de `GET /agenda/feed` com 50 séries importadas (meta < 80 ms, a mesma da fase 2); duração de uma rodada de sync com 1 000 eventos no servidor falso; custo da primeira completa com 5 000 itens; tempo de "sincronizar agora" sem mudança (deve ser ~0 requisição de escrita).
**F4. Segurança, revisão e QA** — `docs/seguranca/fase-3.md`, `docs/revisao/fase-3.md`, `docs/qa/fase-3.md` (Chrome real, 1280 e 360 px, com o servidor falso servindo cenários).

### 9.7 Ordem e paralelismo

| Onda | Em paralelo                       | Espera de    |
| ---- | --------------------------------- | ------------ |
| 1    | A1 · A2 · B0                      | —            |
| 2    | A3                                | A1 · A2      |
| 3    | **IP1** → B1 · D1 · E1(esqueleto) | A3           |
| 4    | B2 · D2                           | B1           |
| 5    | B3 · B4 · C1 · E2                 | B2           |
| 6    | B5 · C2 · D3 · F1(inventário)     | B3 · B4 · C1 |
| 7    | B6 · **IP3** → F1                 | B5           |
| 8    | F2 · F3 · F4 · E3                 | B6 · D3      |

**Spike P0 (1 dia, precisa da conta real)**: depois de o dono criar a credencial (seção 10), confirmar numa conta de teste quatro coisas que a documentação não fixa com certeza: (1) o id de instância `"<masterId>_<originalStart UTC>"` aceita `PATCH` direto; (2) o `409 duplicate` de `iCalUID` no `insert`; (3) `If-Match` em `PATCH`/`DELETE` devolve `412`; (4) `EXDATE` em UTC (`Z`) é aceito. O resultado entra em `docs/seguranca/fase-3.md` (ou num anexo do ADR 0011) e, se (1) reprovar, os escopos `this`/`following` em série do Google viram `409` com mensagem — decisão já prevista em 1 e 2.8, sem mudar o modelo.

Regras práticas para vários agentes ao mesmo tempo:

- `packages/contracts`, `packages/db` e a migração são de **um** agente até IP1; migração não se resolve em merge.
- `services/index.ts`, `entities.ts`, `apps/server/src/app.ts` e `vault.ts` são arquivos de encontro: avisar antes de tocar e acrescentar sempre no fim do bloco.
- `test-support/google-fake-server.ts` é de um agente só (B0) e vira contrato para todo mundo: mudança nele é avisada.
- Pista D não importa `domain` nem `server`; pista E não importa nada de código.
- `packages/ui` **não muda** nesta fase. Token que falte = parar e perguntar.
- Só um agente por vez roda `npm run build`/`npm run e2e`; os testes que precisam do servidor falso sobem a porta `0` e não colidem.

## 10. Passo que depende do dono do produto

Isto é o conteúdo do README (E1 escreve o texto final com estas palavras e cliques). Sem isso, o botão "Conectar" não funciona — e nada mais da fase 3 depende dele para ser construído e testado (o servidor falso cobre tudo).

1. Abra `https://console.cloud.google.com/` e entre com a conta Google cujo calendário você quer sincronizar.
2. Em cima, **selecione ou crie um projeto** (ex.: `Cupula`). Anote o nome; o projeto é seu e não é compartilhado.
3. Menu ☰ › **APIs e serviços** › **Biblioteca** › procure **Google Calendar API** › **Ativar**. A Calendar API não exige faturamento; se o console oferecer, pode ignorar — a Cúpula não ativa cobrança.
4. Menu ☰ › **Google Auth Platform** (antigo "Tela de consentimento OAuth") › **Get started**:
   - **App name**: `Cúpula`; **User support email**: o seu e-mail; **Next**.
   - **Audience**: **External** (é a única opção para conta pessoal); **Next**.
   - **Contact information**: o seu e-mail; **Next**.
   - Aceite a política de dados do usuário; **Continue** › **Create**.
5. **Data Access** › **Add or remove scopes** › marque exatamente dois:
   - `https://www.googleapis.com/auth/calendar.events.owned`
   - `https://www.googleapis.com/auth/calendar.calendarlist.readonly`

   Depois clique **Update** e **Save**. Não marque `.../auth/calendar` nem `openid`/`email`/`profile`.

6. **Audience** › em **Test users**, adicione o seu e-mail enquanto a publicação estiver em "Testing". (Pule se já publicou.)
7. **Audience** › **Publish app** › confirme. O status passa de "Testing" para **"In production"**. **Por quê**: em "Testing", com tipo de usuário "External", o Google expira o refresh token em **7 dias** — você reconectaria toda semana. Em produção o token dura até ser revogado (ou 6 meses sem uso). **Atenção** (a confirmar na prática): escopos sensíveis podem exigir verificação do app; enquanto não verificada, a tela de consentimento mostra "app não verificado" e há limite de 100 usuários — para uso pessoal isso não atrapalha, e o aviso é esperado.
8. Menu ☰ › **APIs e serviços** › **Credenciais** (ou Google Auth Platform › **Clients**) › **Create client** › **Application type: Desktop app** › Name `Cúpula (computador)` › **Create**.
   - Se o console pedir **Authorized redirect URIs**, adicione exatamente `http://127.0.0.1:4317/api/v1/integrations/google/callback` (troque `4317` pela sua porta, se mudou `CUPULA_PORT`).
9. Copie o **Client ID** e o **Client secret** que aparecem no diálogo.
10. **Onde colar**: no arquivo `.env` na raiz do projeto (o mesmo da pasta `my_notes`), duas linhas:
    ```
    GOOGLE_CLIENT_ID=<cole-aqui>
    GOOGLE_CLIENT_SECRET=<cole-aqui>
    ```
    O `.env` está fora do git (o `.env.example` não tem valores) e o hook de pré-commit recusa `client_secret` em arquivo versionado. **Nunca** cole isso numa nota, no chat, num print ou na tela do app — o app não pede credencial em tela.
11. Reinicie o app (`npm start`). Em **Configurações › Integrações**, o cartão deixa de dizer "não configurado". Clique **Conectar Google** › escolha a conta › a tela do Google mostra os **dois** pedidos de permissão › **Continuar/Permitir** › o navegador volta e a Cúpula mostra "conectado".
12. Escolha os calendários que quer sincronizar e a cor de cada um. A primeira sincronização pode levar alguns segundos; o status mostra o progresso.
13. Se aparecer `redirect_uri_mismatch`: copie a URL exata do erro, volte ao cliente OAuth (passo 8) e cadastre-a em **Authorized redirect URIs**.
14. Para revogar sem passar pela Cúpula: `https://myaccount.google.com/permissions` › **Cúpula** › **Remove access**. O app percebe na próxima sincronização e mostra "precisa reconectar".

**Como guardar o `client_id`/`client_secret`**: `.env` fora do git com `.env.example` sem valores (é o que a fase 0 já faz e o `SECURITY.md` já exige). Cofre do sistema operacional fica como opção futura, junto com a decisão 1 do dono (chave mestra). O secret de app de computador **não é confidencial** (2.2): guardá-lo fora do git é higiene, não é o que protege o token — o que protege é o PKCE.

## 11. Riscos e perguntas ao dono

### 11.1 Riscos

| #   | Risco                                                                               | Mitigação / gatilho                                                                                                                               |
| --- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | OAuth mal configurado (redirect, consent, verificação) trava a conexão              | seção 10 com cliques; erro por código fechado na tela; spike P0 com conta real; `status.configured` diz o que falta antes de tentar               |
| R2  | Refresh token expira (7 dias em Testing, 6 meses sem uso, senha trocada, revogação) | status + notificação + "Reconectar"; polling mantém o token em uso; publicação em produção (seção 10, passo 7)                                    |
| R3  | Evento duplicado por queda entre `POST` e commit                                    | `iCalUID` determinístico + `409 duplicate` + adoção pelo `events.list?iCalUID=`; S31 no servidor falso                                            |
| R4  | Laço de sincronização (push ↔ pull)                                                 | hash canônico do conteúdo + comparação de `etag`; teste de duas voltas sem mudança = zero escrita; `recurrence` só vai quando muda                |
| R5  | `410` apaga alteração local não enviada                                             | a completa reconcilia sem tocar em evento com fila pendente; S23                                                                                  |
| R6  | Estourar cota/limite do Google                                                      | 5 min de polling, 25 envios/rodada, 90 s de rodada, recuo + disjuntor; `429` no botão; S25                                                        |
| R7  | Série antiga importada encarece o feed (gatilho do SEG-2-01 da fase 2)              | tetos da fase 2 continuam; 50 séries importadas no F3 com meta p95 < 80 ms; espelho para o que não cabe                                           |
| R8  | HTML/URL de fora virando XSS ou link hostil                                         | `flattenHtml`, `safeEventLink`, tetos, `<bdi>`, `<a rel>`; S21 e S29                                                                              |
| R9  | Token vazando por log, exportação ou resposta                                       | subchave própria + AAD, access só em memória, redação do logger, schema sem token; S19                                                            |
| R10 | Dia inteiro errado por causa do `end` exclusivo do Google                           | adaptador único com teste de ida e volta em `America/Sao_Paulo`, `Europe/Lisbon` e DST; R4 da fase 2 continua                                     |
| R11 | Corromper série ao editar "este e os próximos" numa série do Google                 | spike P0; receita "UNTIL na velha + série nova"; se o P0 reprovar, `409` claro, sem modelo novo; S24 cobre o `412`                                |
| R12 | Escopo crescer para tarefas/rotinas e virar segunda verdade                         | 2.12 e 2.13 fecham o que não entra; I20/S31 negativos; pergunta 1 e 6 ao dono                                                                     |
| R13 | Banco crescendo com histórico importado                                             | completa sem filtro de data é decisão de fidelidade; medir no F3 (5 000 itens) e registrar o gatilho "acima de 100 MB, backup em worker" (fase 0) |

### 11.2 Perguntas (só as que mudam o resultado)

1. **Rotinas no Google.** O seu pedido diz "eventos e rotinas podem ir ao Google"; o ADR 0010 decidiu que rotina não vai, porque rotina tem passos e marcação por dia que evento não representa. Nesta fase a rotina fica fora, e a publicação (mão única: a rotina vira um evento recorrente num calendário escolhido, com os passos só na Cúpula) entra depois, se você sentir falta.
   - **Recomendação:** manter fora desta fase e publicar como mão única depois. A fase já tem OAuth, motor, conflito e espelho; rotina é o item que menos ganha com pressa.
2. **Ao desconectar, o que fazer com os eventos importados.** (a) **Manter** como cópia local, com os calendários preservados e o aviso "Google desconectado"; ou (b) **apagar** todos os eventos que vieram do Google (com confirmação e contagem).
   - **Recomendação:** (a) manter. Desconectar não pode parecer "destruir meu calendário"; apagar fica como segunda opção explícita no mesmo diálogo.
3. **Calendários compartilhados.** O escopo mínimo (`calendar.events.owned` + `calendar.calendarlist.readonly`) só dá acesso aos calendários em que você é **dono**. Calendário que alguém compartilhou com você (família, trabalho) aparece na lista, desabilitado. Para incluí-los seria preciso `calendar.events` (alcance maior).
   - **Recomendação:** ficar no escopo mínimo agora. Se um calendário compartilhado fizer falta no uso, aí sim ampliar com uma decisão sua registrada.
4. **Publicar em produção agora.** "In production" evita o refresh token de 7 dias (seção 10, passo 7), mas com escopo sensível o Google pode pedir verificação do app; em "Testing" você reconecta toda semana.
   - **Recomendação:** publicar já, aceitando a tela de "app não verificado" se aparecer. Reconectar toda semana é exatamente o atrito que você pediu para evitar.
5. **Série do Google com regra fora da gramática da Cúpula.** (a) **Espelhar por instância** numa janela de 120 dias (aparece na agenda, dá para editar e apagar ocorrência, não dá para editar a regra); ou (b) **só avisar** no status ("3 séries não importadas") e deixá-las fora da Cúpula.
   - **Recomendação:** (a). Um compromisso que existe e não aparece é pior que um compromisso que aparece com uma limitação escrita.
6. **"Enviar ao Google" de tarefas, lembretes e outros itens.** Nesta fase só evento vai (2.12); nada de checkbox "enviar ao Google" em tarefa/rotina/lembrete, porque cada um precisaria de um modelo de espelho que ainda não existe.
   - **Recomendação:** deixar para a fase 12 (Automações e integrações), com um flag explícito por item e um evento-espelho que a tarefa dona controla. Fazer agora seria segunda verdade com outro nome.

## 12. Anexo — o que foi conferido

Conferido no repositório, nesta data:

- `PROGRESSO.md` (estado, decisão 10, decisão 11, achados abertos, "Como relançar"), `docs/contratos/fase-2.md` (formato, 2.15, 2.16, seção 11), `docs/arquitetura.md` (fases 1 e 2, "Divergências", "Limitações", "Segurança HTTP", CSP), `docs/adr/0002`, `0006` (item 9), `0009`, `0010`, `SECURITY.md`, `docs/seguranca/fase-2.md` (SEG-2-01 a 10), `docs/medicoes/fase-2.md`.
- Pedido original (`spec-original.txt`): seção 1 (princípios, inclusive "nenhum dado sai da máquina sem eu habilitar"), 4.2 (linhas 32–40, incluindo "eventos e rotinas podem ir ao Google" e o pedido do README), 8 (OAuth/Google: PKCE, escopos mínimos, tokens cifrados, revogação, erro sem vazar segredo), e as regras de orquestração (linhas 168, 177).
- `packages/db/src/schema/{agenda,system,activity,base,columns}.ts` e `drizzle/0006_agenda.sql` (`google_*` em `calendars`/`events`, `events_google_uq (user_id, calendar_id, google_event_id)`), `meta/_journal.json` (próxima migração é a **0009**).
- `packages/domain/src/{recurrence,calendar-time,scheduler,core,ctx,entities,registry,vault}.ts`, `services/{events,events-occurrences,calendars,agenda,reminder-horizon,reminders,notifications,activity,index}.ts`, `agenda/providers/events.ts`: `expandSeries` (e o fallback de `override`), `parseAndCanonicalize`, `splitRule`, `resolveTimeZone`, `Core.mutate`/`mutateWithActivity`, `registry.applySnapshot` (usado pelo desfazer — e é por isso que ele não passa pelo serviço), `Scheduler` (tick de 30 s, `ensureJob`, recuo), `Vault.close()`.
- `packages/contracts/src/{events,calendar,agenda,settings,common,rrule}.ts`: `LIMITS` (rrule 500, evento 10 000/300/300, link 2 048, 400 ocorrências, 62 dias), `safeEventLink`, `timeZoneSchema`, `eventExceptionSchema`, `CALENDAR_PALETTES`, `rruleInputSchema`.
- `packages/crypto/src/{subkeys,blob,tokens,zeroize}.ts`: `deriveSubkey(purpose)`, `encryptBlob/decryptBlob` (AES-256-GCM com AAD), `generateToken`, `zeroize`.
- `apps/server/src/{app,security,session,config,env}.ts`: ordem dos middlewares, `hostAllowlist` (só `cupula.localhost`, `308` para `127.0.0.1`/`localhost` fora da API), `originCheck`/`isDocumentNavigation`, `csrfGuard`, `bodyLimits`, `contentTypeGuard`, `PUBLIC_ROUTES`/`LOCK_EXEMPT_ROUTES` do `sessionGuard`, `CONTENT_SECURITY_POLICY` (`connect-src 'self'`), `loadProjectEnv` (`.env` com `process.loadEnvFile`), `resolvePort`.
- `apps/server/src/routes/{calendars,events,core}.ts`: padrão de rota (`createRoute` + `zod-openapi`), `ctxOf`, ordem de registro.
- `apps/web/src/pages/settings/{settings-page,calendar,parts}.tsx`, `pages/calendar/{calendar-sidebar,calendar-shell,event-dialog,fullcalendar-adapter}.tsx`, `api/{calendar,agenda-hooks,client}.ts`, `test/fake-api.ts`, `e2e/{playwright.config,support,run-e2e}.ts`: onde a seção nova entra, como o cliente valida resposta por schema, como o e2e sobe o servidor.
- `packages/ui/src/{index.tsx,components/*}`: `Card`, `Badge`, `Button`, `IconButton`, `Field`, `Input`, `Select`, `Checkbox`, `Dialog`/`DrawerContent`, `AlertDialog`, `DropdownMenu`, `Skeleton`, `Spinner`, `EmptyState`, `ErrorState`, `Separator`.
- `scripts/check-licenses.mjs` (Apache-2.0 aceito, junto de MIT/ISC/BSD/0BSD/BlueOak/CC0/Unlicense/OFL/MPL/Python-2.0), `.env.example` (já lista `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` sem valor), `package.json` (Node ≥ 24; hoje 26.13.0).

Documentação oficial consultada (Google, 16/11/2026), das quais saem os fatos citados:

- `https://developers.google.com/identity/protocols/oauth2/native-app`: cliente **Desktop app**; cliente público, "não consegue manter segredo"; PKCE com `verifier` de 43–128 e `challenge` S256; `redirect_uri` de loopback `http://127.0.0.1:<porta>` (porta escolhida em tempo de execução); `state` recomendado; endpoints `accounts.google.com/o/oauth2/v2/auth`, `oauth2.googleapis.com/token`, `oauth2.googleapis.com/revoke`; `client_secret` opcional na troca; refresh token **sempre** devolvido a app instalado; revogação invalida os escopos do projeto para a conta; DPoP opcional (não entra).
- `https://developers.google.com/identity/protocols/oauth2#expiration`: app com consentimento **External + Testing** recebe refresh token que **expira em 7 dias**; refresh token sem uso por 6 meses expira; limite de 100 refresh tokens por conta por client; access ≤ 2 048 bytes e refresh ≤ 512.
- `https://developers.google.com/workspace/calendar/api/guides/sync`: `nextSyncToken` só na última página; `410` pede sincronização completa; parâmetros restritos no incremental (`400` se vier proibido); todos os outros parâmetros iguais aos da inicial.
- `https://developers.google.com/workspace/calendar/api/v3/reference/events/list`: `maxResults` padrão 250 e máximo 2 500; `singleEvents` padrão `false`; `showDeleted` com `singleEvents=false` devolve instâncias canceladas; `eventTypes` sem filtro devolve **todos** os tipos (por isso pedimos `default`); `timeMin` filtra pelo **fim** e `timeMax` pelo **início**; lista fechada de parâmetros proibidos com `syncToken`; escopos aceitos incluem `calendar.events.owned` e `calendar.calendarlist.readonly`.
- `https://developers.google.com/workspace/calendar/api/v3/reference/events/patch` e `/update`: `PATCH` mescla (campo não enviado fica; array enviado substitui) e custa **3 unidades de cota**; `PUT` substitui o recurso inteiro ("get followed by update using etags"); `sendUpdates` (`all`/`externalOnly`/`none`); `description` "can contain HTML"; `end` **exclusivo**; `recurrence[]` aceita `RRULE`/`EXRULE`/`RDATE`/`EXDATE` e proíbe `DTSTART`/`DTEND`; `originalStartTime` em `date`/`dateTime`/`timeZone`; `status='cancelled'` em exceção de série garante só `id`, `recurringEventId` e `originalStartTime`; `reminders.overrides` máximo 5, minutos 0–40 320; `attendees`/`conferenceData`/`attachments` são campos como os outros (logo, `PUT` os apagaria).
- `https://developers.google.com/workspace/calendar/api/v3/reference/calendarList/list`: `GET /calendar/v3/users/me/calendarList`, `maxResults` ≤ 250, `showDeleted`/`showHidden` com `syncToken`, `minAccessRole`, e `nextSyncToken` próprio.
- `https://developers.google.com/workspace/calendar/api/auth`: significado de cada escopo (é o que sustenta escolher `calendar.events.owned` em vez de `calendar.events`).
- `https://developers.google.com/workspace/guides/configure-oauth-consent`: consentimento por **Branding/Audience/Data Access**, tipos de usuário, escopos sensíveis × restritos, "app não verificado".

Versões e licenças com `npm view` em 16/11/2026:

```
googleapis              190.0.0  Apache-2.0  246 467 646 B descompactado
@googleapis/calendar     20.2.0  Apache-2.0      845 986 B  (dep: googleapis-common ^9)
google-auth-library      11.3.4  Apache-2.0      785 192 B  (deps: jws, gaxios ^8.3.1, base64-js, gcp-metadata, ecdsa-sig-formatter, google-logging-utils)
gaxios                   8.3.3   Apache-2.0      233 071 B
```

Não conferido, e por isso marcado **"a confirmar"** (spike P0 e primeira execução real):

- formato do id de instância (`<masterId>_<originalStart em UTC>`) aceito em `PATCH` direto, e o que acontece quando a instância ainda não existe;
- `409 duplicate` do `insert` quando o `iCalUID` já existe, e o corpo do erro;
- suporte a `If-Match` em `events.patch`/`delete` (não documentado nas referências lidas) e a resposta `412`;
- aceitação de `EXDATE` em UTC (`...Z`) pelo Google (RFC 5545 permite; o exportador do Google usa `TZID`);
- exigência prática de verificação de app para escopo sensível em "In production" e o comportamento do limite de 100 usuários;
- se o console exige cadastrar a URI de redirect para cliente **Desktop app** (a documentação fala em "must exactly match one of the authorized redirect URIs" e, ao mesmo tempo, em porta escolhida em tempo de execução);
- números exatos de cota da Calendar API por minuto/usuário (o desenho não depende deles);
- se `events.list?iCalUID=` devolve o evento duplicado na primeira página sem `timeMin`.
