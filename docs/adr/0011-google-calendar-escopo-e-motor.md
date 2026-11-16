# ADR 0011: Google Calendar — escopo mínimo, motor por fila e espelho por instância

Data: 16/11/2026. Estado: aceito.

## Contexto

A fase 3 é a primeira que fala com a internet. O app é local, de um usuário, com o banco cifrado e a promessa de que **nenhum dado sai da máquina sem o dono habilitar**. Ao mesmo tempo, o pedido original quer sincronização bidirecional de eventos com o Google Calendar: criar, alterar, mover, redimensionar e apagar na Cúpula aparece no Google, e vice-versa, incluindo série com exceções.

Quatro forças disputam o desenho:

- **Superfície.** O processo que guarda a senha mestra passa a rodar código de terceiro se entrar um SDK. `googleapis` descompacta ~246 MB, `@googleapis/calendar` ~846 kB mais `googleapis-common`, e `google-auth-library` traz sete pacotes com transporte e log próprios — para sete chamadas REST e um fluxo de cliente público.
- **Permissão.** Cada escopo a mais é dado a mais que um token comprometido alcança. `calendar` autoriza apagar calendário e mexer em compartilhamento; `calendar.events` alcança calendários de terceiros onde o dono é apenas escritor.
- **Recorrência.** A fase 2 fechou a gramática do `RRULE` (ADR 0009) justamente para uma regra hostil não travar o feed. O Google exporta regras que essa gramática não aceita (`FREQ=HOURLY`, `BYHOUR`, `EXRULE`, `COUNT` grande).
- **Custo e verdade.** Sincronizar a cada cinco minutos, sem webhooks, obriga a decidir o que enviar sem reenviar o que veio, e a resolver conflito sem transformar o uso em atendimento de fila.

O contrato da fase 3 fixa o resultado nas seções 2.1 a 2.11 e 6; este ADR registra as cinco decisões estruturais e o que elas custam.

## Decisão

### 1. Escopo mínimo: dois escopos, e só calendários que o dono possui

A conexão pede exatamente `https://www.googleapis.com/auth/calendar.events.owned` e `https://www.googleapis.com/auth/calendar.calendarlist.readonly`, nesta ordem, em `GOOGLE_SCOPES` (`packages/domain/src/google/scopes.ts`). `buildAuthorizationUrl` recusa qualquer terceiro escopo, e o teste afirma a lista.

Consequência direta: só entram calendários com `accessRole = 'owner'`. Calendário compartilhado aparece na tela de escolha, desabilitado, com o motivo escrito. O e-mail da conta sai do `id` do calendário `primary`, que é o próprio e-mail — sem `openid`/`email`/`profile`.

### 2. Zero dependência nova: `fetch` nativo no lugar do `googleapis`

O cliente é um módulo só (`packages/domain/src/google/client.ts`), com `fetch` global do Node, `AbortSignal.timeout`, `URL`/`URLSearchParams` e `node:crypto`. O que o SDK daria de graça — montar URL, formulário, `JSON.parse` — são poucas linhas; o que ele esconderia é exatamente o que precisa ficar sob controle: **quais hosts**, **qual `redirect`**, **qual timeout**, **o que vai para o log** e **qual o teto do corpo**.

O cliente fecha o SSRF no mesmo lugar: hosts constantes em `GOOGLE_ENDPOINTS`, `redirect: 'error'`, `cache: 'no-store'`, `credentials: 'omit'`, corpo lido por stream com teto de 1 MiB (64 KiB no erro), ids validados antes de entrar no caminho e ainda `encodeURIComponent`, `Authorization` em cabeçalho e log só com `{ status, code, attempt }`. A alternativa de teste (`CUPULA_GOOGLE_TEST_ENDPOINTS`) só é aceita com `CUPULA_E2E=1` **e** host loopback; em produção, a constante.

### 3. Motor por fila de estado + `syncToken`, em vez de comparar relógios

**Puxar** é por `syncToken`, com um conjunto de parâmetros congelado e idêntico em todas as chamadas (`showDeleted=true`, `singleEvents=false`, `eventTypes=default`, `maxResults=2500`, mais `fields`), sem `timeMin`/`timeMax`; a completa é retomável por página (`full_sync_page_token`), o `nextSyncToken` só é gravado depois da última página aplicada, e `410 Gone` refaz a completa na mesma rodada sem tocar na fila de saída (`packages/domain/src/services/google-sync-pull.ts`).

**Empurrar** é por uma fila persistente, `calendar_outbox`, que guarda **estado, não operação**: a linha diz "este evento, no seu estado atual, precisa ir", e o corpo é montado na hora (`services/google-sync-push.ts`). Duas edições seguidas coalescem numa linha (índice único parcial por evento enquanto `done_at is null`), a ordem dos envios não importa e `enqueue` devolve `false` quando o hash do conteúdo enviável já é o guardado.

A fila tem dois caminhos que convergem para a mesma tabela: o **caminho rápido** (o serviço de eventos enfileira na transação da escrita) e a **rede de segurança** (a cada rodada, uma varredura lê eventos com `updated_at > scan_watermark`, teto de 300, e enfileira o que o hash diz que mudou). A rede de segurança é o que cobre o desfazer — que escreve direto pela tabela, sem passar pelo serviço —, a restauração de backup e qualquer caminho futuro (MCP, agente).

O que decide "precisa enviar?" é um **hash canônico do conteúdo enviável** calculado a partir do mesmo corpo que seria enviado, e a puxada grava exatamente esse número em `events.google_sync_hash`. É isso que impede o laço push ↔ pull: duas voltas sem mudança produzem zero requisição de escrita. Comparar `updated_at` local com `updated` remoto, como alternativa, daria laço — toda escrita vinda do Google atualiza o local.

Conflito é resolvido por **uma regra só**: o remoto vence se o `updated` dele for mais novo que o `updated_at` local mais 2 000 ms de margem; empate é do local (o dono acabou de digitar), e remoto sem data legível não participa. O registro fica em duas camadas: `calendar_sync_conflicts` (só metadados e nomes de campo) e `activity_log` com `actor_type='sync'` e `undoable: false`.

### 4. Espelho por instância quando a regra não couber na gramática da Cúpula

A gramática fechada da fase 2 **não abre**. Regra que vem do Google passa pelo mesmo `parseAndCanonicalize`; o que não couber entra em `calendar_mirror_series` com motivo fechado e as ocorrências são materializadas como **eventos locais independentes** (`origin='google'`, `rrule = null`, `google_recurring_event_id` = id da série-mãe), obtidas por `GET …/events/{id}/instances` numa janela de 7 dias atrás a 120 à frente, com teto de 50 ocorrências por série e 20 séries por conta (`services/google-mirror.ts`).

A ocorrência aparece na agenda, é editável e apagável (tem id próprio no Google e aceita `PATCH`/`DELETE`); **não** existe "este e os próximos" sobre ela — `following`/`all` respondem `409` com "edite a série no Google". O modo espelho tem saída: a série volta a ser suportada (a regra foi consertada no Google) ou some (o `instances` responde `404`/`410`), e a linha e as cópias sem envio pendente são apagadas logicamente.

### 5. Desconectar mantém os eventos por padrão

`POST …/disconnect` recebe `{ keepEvents: boolean }`. Revoga no Google (best effort), apaga o refresh token cifrado, fecha a fila pendente, limpa os `sync_token` e deixa a conta `disconnected`. `keepEvents = true` (padrão da tela) mantém os calendários-espelho e os eventos como cópia local editável; `false` apaga só os eventos vivos que vieram do Google, com contagem na confirmação. Ao reconectar, o vínculo é refeito pelo `google_calendar_id`, sem duplicar calendário.

## Alternativas consideradas

- **`googleapis` ou `@googleapis/calendar` "porque é oficial"**: descartada. A recomendação de usar a biblioteca pressupõe um servidor de aplicação com muitos endpoints e segredos de servidor; aqui são sete chamadas REST e um fluxo de cliente público que o app implementa com PKCE melhor do que o default. Custo: centenas de MB e uma superfície de rede/log que não se quer auditar no processo que guarda a chave mestra.
- **`google-auth-library` só para o OAuth**: descartada. Sete pacotes para montar URL, `POST` de formulário e PKCE (`randomBytes` + `createHash`), escondendo exatamente o que precisa ser controlado.
- **Escopo `calendar` ou `calendar.events`**: descartada. `calendar` autoriza apagar calendário e compartilhar; `calendar.events` amplia o alcance a calendários de terceiros para um caso que o dono não pediu. `calendar.app.created` não serve: a fase existe para sincronizar o que já está lá.
- **Pedir `openid email profile` para mostrar o e-mail**: descartada. O `calendarList` já entrega o `primary`, cujo `id` é o e-mail.
- **Sincronização por `updatedMin`** (o modo legado): descartada. A própria documentação do Google diz que é mais propensa a perder mudanças.
- **`singleEvents=true`** (instâncias expandidas): descartada. Jogaria fora a série, que é o modelo do ADR 0009, e multiplicaria itens.
- **Só caminho rápido (ganchos nos serviços)**: descartada. O desfazer não passa pelos serviços e o Google ficaria desatualizado em silêncio.
- **Só a varredura**: descartada. Sem envio imediato, tudo esperaria 5 minutos e o botão "sincronizar agora" pareceria quebrado.
- **Comparar `updated_at` local com `updated` remoto para decidir o que enviar**: descartada. Dá laço; o hash de conteúdo não dá.
- **Google sempre vence (ou "servidor sempre vence")**: descartada. Apagaria edição recém-feita na Cúpula sem aviso.
- **Perguntar a cada conflito**: descartada. O app sincroniza sozinho a cada 5 minutos; uma caixa de diálogo por conflito viraria fila de atendimento.
- **Merge campo a campo (três vias)**: descartada. Precisa do estado-base por campo por sincronização; complexidade grande para um app de um usuário.
- **Abrir a gramática do `RRULE` para `FREQ=HOURLY`/`BYHOUR`/`EXRULE`**: descartada. É a defesa do SEG-2-01/R1 da fase 2, e o custo é justamente o que ela fechou.
- **Materializar todas as ocorrências de uma regra**: descartada. Uma regra horária num ano são 8 760 linhas, e qualquer teto razoável estoura.
- **Importar só a primeira ocorrência da série rara**: descartada. Esconde um compromisso do dono — pior que mostrar 50 ocorrências certas.
- **Recusar a série** ("não importada"): descartada. O dono perderia um compromisso sem saber por quê.
- **Aproximar a regra** (horária → diária): descartada. Mostra ocorrência que não existe, o que é pior que mostrar de menos.
- **Apagar tudo ao desconectar**: descartada. Desconectar não pode parecer "destruir meu calendário".
- **Manter os tokens "para facilitar reconectar"**: descartada. Contraria o pedido e o `SECURITY.md`; reconectar é um clique a mais.
- **Excluir os calendários-espelho ao desconectar**: descartada. Perderia nome, cor e ordem que o dono escolheu.

## Consequências

- **Sem SDK, o app carrega o próprio cliente.** Toda mudança na API do Google é uma linha no `client.ts`, e o teste do servidor falso é o contrato executável. Em troca, os hosts, o `redirect`, o timeout, o teto de corpo e o formato do log ficam num arquivo só, cobertos por S20/S21.
- **O token vale só para os eventos dos calendários do dono.** Um refresh token comprometido não apaga calendário, não mexe em compartilhamento e não lê calendário de terceiros. O preço é o calendário compartilhado aparecer desabilitado.
- **O refresh token vive cifrado por subchave própria (`cupula/tokens/v1`)**, com AAD por linha e por campo (`packages/crypto/src/secrets.ts`); o access token só existe na memória do processo. A exportação em claro leva ciphertext inútil, e importar em outra máquina termina em `reconnect_required` na primeira tentativa de renovação. Sem a subchave, o blob não abre; a falha de decifra nunca derruba a abertura do cofre.
- **A fila é estado, não intenção.** Editar duas vezes antes do envio custa uma requisição; desfazer, restaurar backup ou escrever por um caminho novo não fica de fora, porque a varredura de hash reenfileira. O custo é uma tabela de estado interna, podada a cada dia, e a convenção de que o hash é calculado num lugar só.
- **O motor não se alimenta.** O hash é o mesmo dos dois lados; o teste de duas voltas sem mudança = zero escrito é o que sustenta R4. O ponto em que a convenção diverge do "conteúdo" é o `link_url`, que o código trata como campo do Google.
- **Conflito é silencioso na tela, mas não no dado.** A resolução fica em `calendar_sync_conflicts` e em Atividades; a contagem na tela é pendência registrada em `docs/arquitetura.md` ("Limitações conhecidas da fase 3").
- **Série rara aparece com limitação escrita.** O caso comum (diária, semanal com `BYDAY`, mensal com `BYDAY`/`BYSETPOS`, anual) é bidirecional completo; o raro é espelho quase de mão única, com uma tabela e um job a mais, e nenhuma linha nova na lista fechada de fontes do feed.
- **Desconectar é reversível.** Os eventos ficam como cópia local, os calendários mantêm nome, cor e ordem, e reconectar religa pelo `google_calendar_id`. Quem apaga os importados e reconecta vê os eventos voltarem quando o Google ainda os tem.
- **O que depende da conta real.** O formato do id de instância (`<masterId>_<originalStart em UTC>`) aceito em `PATCH`, o `409 duplicate` de `iCalUID`, o `If-Match`/`412` e o `EXDATE` em UTC só se confirmam no spike P0, na conta do dono e num calendário de teste. Se o id de instância reprovar, `this`/`following` em série do Google passam a responder `409` com mensagem, sem mudar o modelo; o modo autônomo (`EXDATE` + evento próprio) já cobre a ocorrência alterada.
- **A fase 3 não mediu o próprio custo.** O desenho fica muito abaixo de qualquer limite de cota, mas p95 do feed com séries importadas, duração de rodada e custo da primeira completa só existem quando a medição da fase 3 for escrita (`docs/medicoes/`).
