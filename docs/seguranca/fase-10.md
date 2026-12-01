# Auditoria de segurança: fase 10 (Início, busca, diário e revisão)

Data: 30/11/2026. Escopo: o código da fase 10 commitado até `e47223c` (HEAD na hora do fechamento), com a superfície de contratos, banco, domínio, servidor e a inspeção das telas. A árvore tinha alterações em andamento de outras pistas de fechamento; nenhuma delas foi tocada nem contou como superfície desta auditoria. A superfície principal é:

- `packages/domain/src/today/**` (`week.ts`, `journal-title.ts`, `home-cards.ts`, `quotes.ts`, `quote-of-day.ts`, `weather-codes.ts`, `review-doc.ts`);
- `packages/domain/src/services/{journal,weekly-reviews,task-focus,year-summary,life-area-panel,home,quotes,weather,special-pages,special-page-guard,search,pages,projects,reminder-horizon,reminders,settings,exporter}.ts`;
- `packages/domain/src/external/{open-meteo,http}.ts` e `test-support/weather-fake.ts`;
- `packages/contracts/src/{today,settings,search,tasks,reminders,activity,common,notes}.ts`;
- `packages/db/src/{schema/today,export}.ts`, `packages/db/drizzle/0017_today.sql` e `packages/domain/src/{vault,entities}.ts`;
- `apps/server/src/routes/{journal,reviews,focus,year,life-area-panel,home,quotes,weather,search,pages}.ts` e `apps/server/src/security.ts`;
- as telas em `apps/web/src/pages/{home,journal,review,year,areas,search}` e a paleta (inspeção, sem edição).

Referências: `docs/contratos/fase-10.md` (seções 2.10 a 2.15, 3.1 a 3.3, 5, 6.1 a 6.7 e 9.6 inteiras), `SECURITY.md`, `docs/seguranca/fase-9.md` (formato e régua), `docs/adr/0014-cupulas-e-projetos.md`, `docs/adr/0016-viagens-recursos-online-e-repasse.md` e o relatório de revisão `C:\Users\Dã Yaweh\AppData\Local\Temp\sr-fase10.md` (achados A1, A2, M1, M2 e B1–B19). O "sempre pessoal" do diário e da revisão (2.10, 2.15 e 6.2), o repasse do Open-Meteo (6.3) e a privacidade (6.4) foram tratados como requisitos de segurança, não só de produto.

Método: leitura do código sem confiar em comentários e ataque pela porta que as rotas chamam (Hono + serviço de domínio + banco temporário real), no molde das auditorias anteriores. As provas vivem nos arquivos de teste da própria camada: `apps/server/src/routes/today-security.test.ts`, `today-integration.test.ts`, `journal.test.ts`, `reviews.test.ts`, `focus.test.ts`, `year.test.ts`, `life-area-panel.test.ts`, `home.test.ts`, `quotes.test.ts`, `weather.test.ts`, `search-today.test.ts`; `packages/domain/src/services/{journal,weekly-reviews,task-focus,year-summary,life-area-panel,quotes,weather,search,exporter,pages-special,reminder-today}.test.ts`; `packages/db/src/{export,migrate}.test.ts`. Nenhuma sonda abriu socket para a internet; o Open-Meteo é o fake injetável (`test-support/weather-fake.ts`), o `fetch` do Vitest continua bloqueado fora de loopback, a pasta `data/` do repositório **não** foi tocada e a porta 4317 não foi usada.

## 1. Resumo

| Severidade  | Quantidade |
| ----------- | ---------- |
| Crítica     | 0          |
| Alta        | 1          |
| Média       | 1          |
| Baixa       | 1          |
| Informativo | 1          |

Veredito de segurança: **pode avançar de fase**. O achado alto (o diário e a nota de revisão podiam ser levados para uma cúpula pelo único caminho real que move nota — o vínculo com projeto) foi corrigido pela causa, com um guarda único compartilhado entre páginas e projetos, e ganhou prova de rota pelo caminho real. O médio (a prova da 6.7.2 passava por rejeição de schema, e o contrato descrevia um `PATCH /pages/:id` com `cupolaId` que não existe) foi fechado reescrevendo a prova e o texto do contrato. A baixa (`weather_cache` entrava por importação forjada) foi corrigida na lista de tabelas ignoradas. O informativo (o cache das 50 buscas de cidade é do processo e global, não por usuário) fica aceito: é cache, não vaza dado e o pior efeito é uma busca refeita.

O que os testes provam, em resumo: nenhum membro de cúpula, em nenhum papel, lê a nota de diário ou de revisão por `/pages/:id`, `/search`, backlinks, `attached`, `/year` ou `/life-areas/:id/panel`, nem depois de tentar ligá-la a um projeto; `POST /projects` e `PATCH /projects/:id` com `pageId` de diário, de revisão ou da página-mãe respondem 400 `special_page_personal` e `pages.cupola_id` continua nulo; a importação recusa página especial em cúpula e anula ligação órfã com aviso; `journal_days`, `weekly_reviews`, `task_focus`, `search_recents` e `quotes` de outro usuário respondem 404; o clima desligado não faz requisição; o repasse usa hosts fixos, sem redirect, recusa resposta inválida e manda as coordenadas arredondadas a 2 casas; as buscas recentes são apagadas de fato (linha removida); o foco é do membro; os tetos (foco 50, frases 500, perguntas 8, respostas 10 000) respondem fechados; a exportação leva as tabelas pessoais e não leva `weather_cache`.

## 2. Tabela de achados

| Id        | Severidade  | Título                                                                                                                        | Onde                                                                               | Estado    |
| --------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------- |
| SEG-10-01 | Alta        | Diário e revisão vazavam para a cúpula ao ligar a nota a um projeto; o guarda existia só no serviço de páginas                | `packages/domain/src/services/projects.ts` (`assertLinkablePage`/`attachNote`)     | corrigido |
| SEG-10-02 | Média       | A 6.7.2 era provada por rejeição de schema, e o mecanismo descrito no contrato (`PATCH /pages/:id` com `cupolaId`) não existe | `packages/contracts/src/notes.ts`, `apps/server/src/routes/today-security.test.ts` | corrigido |
| SEG-10-03 | Baixa       | `weather_cache` entrava por importação forjada, embora fique fora da exportação                                               | `packages/domain/src/services/exporter.ts` (`IMPORT_EXCLUDED_TABLES`)              | corrigido |
| SEG-10-04 | Informativo | O cache de 50 buscas de cidade é do processo e global, não por usuário                                                        | `packages/domain/src/services/weather.ts`                                          | aceito    |

## 3. Achados

### SEG-10-01 (Alta): a nota de diário e a de revisão vazavam para a cúpula pelo vínculo de projeto

**Descrição.** O contrato 2.10 e 6.7.2 proíbem que a nota de diário, a nota de revisão e a página-mãe virem nota de cúpula. O guarda foi implementado no serviço de páginas (`pages.update`/`pages.move`, via `isSpecialPage`), mas o único caminho real que move uma nota para uma cúpula desde a fase 6 é **ligá-la a um projeto** (`POST /projects` e `PATCH /projects/:id` com `pageId`). `assertLinkablePage` conferia dono, lixeira, cúpula, projeto único e subpáginas, e `attachNote` gravava `pages.cupola_id = project.cupolaId` direto no banco, sem passar pelo guarda de páginas. A nota do dia tem `parentId` (a coleção "Diário"), mas nenhuma subpágina, então passava em todas as checagens. O seletor de nota do projeto (`link-targets`) listava a nota de diário porque ela é pessoal e tem `childCount = 0`. O resultado: qualquer membro da cúpula, inclusive `viewer`, abria `/pages/:id` e lia o diário; `editor`/`owner` podiam editar, e `journal_days.page_id` continuava ligado.

**Como reproduzir (antes da correção).** Abrir o diário de um dia; criar ou editar um projeto de cúpula pelo diálogo; escolher "Diário: <data>" no seletor de nota; salvar. A sonda com `openVault()` mostrou `pages.cupola_id` passando de `null` para o id da cúpula com `journal_days.page_id` ainda ligado. O relatório registra a sonda em `sr-fase10.md`, seção 1 (A1).

**Impacto.** Vazamento do conteúdo mais íntimo do app (diário e reflexão semanal) para os membros de uma cúpula, com escrita possível por `editor`. É exatamente o risco R2 do contrato ("diário vazar para cúpula"). Por isso a severidade é alta.

**Correção.** O predicado "é página especial" saiu de `pages.ts` e virou o módulo único `packages/domain/src/services/special-page-guard.ts` (`specialPageKindOf`, `assertPageIsNotSpecial`, `SpecialPagePersonalError` com código `special_page_personal` e a mensagem "Diário e revisões são sempre pessoais."). O `pages.update`/`pages.move` passou a usá-lo, e `assertLinkablePage` (o vínculo de projeto) passou a chamar `assertPageIsNotSpecial` **antes** de qualquer checagem de vínculo, então `POST /projects` e `PATCH /projects/:id` respondem 400 `special_page_personal` para nota de dia, de revisão e página-mãe. A busca e a importação usam o mesmo módulo/SQL, para não existirem duas regras. Correção em `a96ef8e` (FX3), com TDD: os testes ficaram vermelhos antes do guarda.

**Evidência.** `today-security.test.ts`: `POST e PATCH /projects com pageId respondem 400 special_page_personal e a nota continua pessoal` (os três tipos de página, `POST` e `PATCH`, com `pages.cupola_id` conferido nulo depois de cada recusa) e `a nota especial recusada continua legível só pelo dono, nunca pelos membros da cúpula` (dono 200 com o título; `editor`, `viewer` e não membro 404 e sem o texto). `projects.test.ts` cobre o serviço, `pages-special.test.ts` o `pages.update`/`pages.move`.

### SEG-10-02 (Média): a prova da 6.7.2 era vácua e o mecanismo do contrato não existia

**Descrição.** `PATCH /api/v1/pages/:id` com `{ cupolaId }` é recusado pelo `strictObject` de `pageUpdateInputSchema` **antes** de chegar ao serviço, com erro genérico de validação. O teste da 6.7.2 só esperava `status === 400`; se `assertScopeChangeAllowed` fosse removido, o teste continuaria verde. Além disso, o contrato descrevia "mover para cúpula por `PATCH /pages/:id` com `cupolaId`", mecanismo que não existe desde a fase 6 (a nota vira nota de cúpula ao ser ligada a um projeto, e `POST /pages` com `cupolaId` é proibido). Era uma prova de segurança que não provava a regra e um contrato que apontava para o caminho errado.

**Impacto.** O item 2 da 6.7 parecia coberto sem estar, e o caminho real (o vínculo de projeto, SEG-10-01) não tinha teste. O risco concreto era o de SEG-10-01; este achado é o da prova e do texto.

**Correção.** A prova foi reescrita pelo caminho real: `POST` com as três páginas e `PATCH` com a de diário, esperando 400 e o **código** `special_page_personal`, além de `pages.cupola_id` nulo. O contrato foi alinhado em `a96ef8e`: a 2.10 e a 6.7.2 passaram a citar `POST /projects`/`PATCH /projects/:id { pageId }`, e a 6.7.2 a exigir o código, não só o 400. O `PageUpdateServiceInput.cupolaId`/`PageMoveServiceInput.cupolaId` continua alcançável só pelo serviço (não pela rota), o que ficou registrado como código sem consumidor na revisão (R10-22).

**Evidência.** O teste citado em SEG-10-01; e a prova de que o teste falha sem o guarda foi feita por mutação na pista FX3 (remover a chamada de `assertLinkablePage` deixa o teste vermelho).

### SEG-10-03 (Baixa): `weather_cache` entrava por importação forjada

**Descrição.** A exportação normal já excluía `weather_cache` (tabela derivada, `NOT_EXPORTED_TABLES` em `packages/db/src/export.ts`), mas a importação só ignorava `sessions`, `backups`, `jobs` e `search_docs`. Um `data.json` forjado com `weather_cache` era carregado. O conteúdo é cache autoconfigurado (previsão de cidade com coordenadas a 2 casas, dona pela FK de usuário), então não havia vazamento entre usuários nem execução; o efeito era gravar cache sem passar pela validação do serviço.

**Correção.** `weather_cache` entrou em `IMPORT_EXCLUDED_TABLES` (`a96ef8e`), e o teste `ignora weather_cache forjado na importação` (`exporter.test.ts`) prova que a linha forjada não chega ao banco.

**Evidência.** `exporter.test.ts`: `ignora weather_cache forjado na importação`; `today-security.test.ts`: `o arquivo exportado tem as tabelas pessoais e não tem weather_cache`; `packages/db/src/export.test.ts` cobre a lista de tabelas.

### SEG-10-04 (Informativo): o cache de 50 buscas de cidade é do processo e global

**Descrição.** A fila do Open-Meteo é de 1 pedido por segundo **por usuário na busca de cidade** (`queues` por `userId`), como o contrato 6.3 pede. O cache das buscas de cidade é um `Map` único do processo, com chave `(userId, termo normalizado)` e teto de 50, que despeja a entrada mais antiga **globalmente**. Com dois usuários, as buscas de um podem despejar as do outro. Não há vazamento: a chave inclui o usuário, o valor é a lista de lugares públicos e a leitura é sempre por usuário; o pior efeito é repetir a busca externa. O cache some ao reiniciar, como o do Openverse.

**Recomendação.** Se a fase 13.5 abrir o clima para várias pessoas ao mesmo tempo, trocar o teto global por um teto por usuário (ou uma LRU com chave composta e contagem por dono). Hoje é aceito.

## 4. Testes obrigatórios da 6.7, item por item

| #   | Vetor do contrato                                                                                                                                 | Status  | Evidência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Membro de cúpula (qualquer papel) não lê diário nem revisão por `/pages/:id`, `/search`, backlinks, `attached`, `/year` e `/life-areas/:id/panel` | Coberto | `today-security.test.ts`: `não abre a nota do diário nem a da revisão por /pages/:id`, `não encontra a nota do diário nem a da revisão pela busca`, `não lê a nota por backlinks nem por attached`, `o "Meu ano" do membro não traz o destaque nem conta o diário do dono`, `o painel por área não mostra a nota pessoal de outro usuário`; e, pelo caminho real do vínculo, `a nota especial recusada continua legível só pelo dono, nunca pelos membros da cúpula` com `editor`, `viewer` e não membro. |
| 2   | Ligar a nota de diário, de revisão ou a página-mãe a um projeto responde 400 `special_page_personal`                                              | Coberto | `today-security.test.ts`: `POST e PATCH /projects com pageId respondem 400 special_page_personal e a nota continua pessoal` (três páginas no `POST`, a de diário também no `PATCH`, `cupola_id` nulo). Prova reescrita (SEG-10-02); falha sem o guarda.                                                                                                                                                                                                                                                   |
| 3   | Importação com nota de diário marcada em cúpula é corrigida para pessoal ou recusada                                                              | Coberto | `today-security.test.ts`: `a nota viaja sem cúpula e volta pessoal na importação`; `exporter.test.ts`: `recusa nota de diário marcada em cúpula na importação`, `recusa nota de revisão marcada em cúpula na importação`, `recusa página-mãe em cúpula na importação`, `anula a página do diário que não veio e avisa`, `descarta o foco de tarefa que não veio e avisa`.                                                                                                                                 |
| 4   | `journal_days`, `weekly_reviews`, `task_focus`, `search_recents` e `quotes` de outro usuário respondem 404                                        | Coberto | `today-security.test.ts`: `o diário de outro dia é vazio, não o do dono`, `a revisão de outro usuário responde 404`, `a busca recente de outro usuário responde 404`, `a frase de outro usuário responde 404 e não aparece na lista`, `o foco em tarefa pessoal de outro usuário responde 404`; `journal.test.ts`: `não vaza o diário de outro usuário`.                                                                                                                                                  |
| 5   | `GET /weather` com "Recursos online" desligado não faz requisição                                                                                 | Coberto | `today-security.test.ts`: `desligado não faz requisição (o cliente falso conta zero)`; `weather.test.ts`: `sem cache e desligado devolve nada, sem nenhum pedido externo` e `com cache e desligado devolve o cache marcado stale sem pedir de novo`.                                                                                                                                                                                                                                                      |
| 6   | Repasse do clima: host fixo, sem redirect, resposta inválida recusada, coordenadas arredondadas, fila de 1/s na busca de cidade e cache de 50     | Coberto | `today-security.test.ts`: `o cliente usa o host fixo, não segue redirect e recusa resposta inválida`; `weather.test.ts`: `busca a previsão com as coordenadas arredondadas a 2 casas e o fuso da cidade`, `fila de 1 pedido por segundo por usuário`, `a fila de um usuário não segura o pedido de outro`, `pedidos simultâneos saem em série, um por segundo`, `o cache não passa pela fila nem espera`, `guarda no máximo 50 buscas por usuário e despeja a mais antiga`.                               |
| 7   | Buscas recentes: limpar apaga de fato (linha removida, não `deleted_at`)                                                                          | Coberto | `today-security.test.ts`: `depois de limpar, a lista fica vazia e só a próxima busca aparece`. O serviço usa `db.delete` em `clear` e `remove`, sem exclusão lógica (`search.ts`, `recents`).                                                                                                                                                                                                                                                                                                             |
| 8   | Foco em tarefa de cúpula não aparece para outro membro                                                                                            | Coberto | `today-security.test.ts`: `o foco do dono não aparece para o editor da mesma cúpula`.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 9   | Tetos (foco 50, frases 500, perguntas 8, respostas 10 000)                                                                                        | Coberto | `today-security.test.ts`: `a 51ª tarefa em foco responde focus_limit`, `a 501ª frase própria é recusada`, `aceita oito perguntas de revisão e recusa a nona`, `aceita resposta de 10 000 caracteres e recusa 10 001`; `weekly-reviews.test.ts`: `a união do foco com a semana seguinte respeita o teto de 50`.                                                                                                                                                                                            |
| 10  | Exportação/backup incluem as tabelas pessoais e excluem `weather_cache`                                                                           | Coberto | `today-security.test.ts`: `o arquivo exportado tem as tabelas pessoais e não tem weather_cache` (as seis tabelas pessoais presentes, `weather_cache` ausente), `o backup manual é criado e verificado`; `packages/db/src/export.test.ts` cobre `NOT_EXPORTED_TABLES`; `exporter.test.ts` cobre a importação forjada (SEG-10-03).                                                                                                                                                                          |

## 5. O repasse do Open-Meteo

O clima é a segunda superfície que busca dados de terceiros pelo servidor, atrás do mesmo molde do ADR 0016 e do ADR 0017: host fixo, parâmetros fechados, leitura validada e nenhum proxy aberto.

- **Hosts fixos.** `EXTERNAL_HOSTS` ganhou `openmeteo: 'api.open-meteo.com'` e `openmeteoGeo: 'geocoding-api.open-meteo.com'` (`packages/domain/src/external/http.ts`). Nenhuma URL, host, porta ou esquema vem de parâmetro, banco ou resposta; o navegador manda só `q` na busca de cidade ou nada na previsão.
- **Busca de cidade** (`GET /weather/places?q=`): o servidor chama `geocoding-api.open-meteo.com/v1/search` com `name`, `count=8`, `language=pt` e `format=json`. O termo é aparado, de 2 a 80 caracteres, sem controle e sem HTML; resposta inválida é recusada.
- **Previsão** (`GET /weather`): o servidor chama `api.open-meteo.com/v1/forecast` com `latitude`/`longitude` **arredondadas a 2 casas** (≈1 km), `current=temperature_2m,weather_code`, `daily=weather_code,temperature_2m_max,temperature_2m_min`, `forecast_days=4` e `timezone=<fuso da cidade>`. O arredondamento acontece no serviço e de novo no cliente; o banco guarda os centésimos (`latitude`/`longitude` inteiros).
- **Cliente fechado.** `external/open-meteo.ts` usa o `http.ts` (host fixo, `redirect: 'error'`, `credentials: 'omit'`, timeout de 8 s, leitura limitada a 256 KiB, `User-Agent` `Cupula/0.0 (app local)`); a resposta é validada por zod antes de gravar, e nada do corpo externo vai cru ao navegador — o servidor traduz o `weather_code` (WMO) para as 9 condições fechadas (`clear`, `partly_cloudy`, `cloudy`, `fog`, `drizzle`, `rain`, `snow`, `showers`, `thunderstorm`) com rótulo pt-BR e ícone.
- **Fila e cache.** A fila é de **1 pedido por segundo por usuário na busca de cidade** (`GET /weather/places`; não é global, para um usuário não travar o outro), e o cache de cidades é de 50 buscas por 24 h no processo (SEG-10-04). A previsão não passa por fila: é protegida pelo cache de 1 hora. Ela fica em `weather_cache` por `(user_id, latitude, longitude)` a 2 casas por **1 hora**: passada a hora, a leitura tenta atualizar e, se falhar, devolve o último com `stale: true` e `fetchedAt`; sem cache e sem rede, `204`; com "Recursos online" desligado, devolve o cache se houver (marcado `stale`) e nunca chama fora.
- **"Recursos online" desligado.** `GET /weather/places` responde **503 `online_disabled`** e o cliente externo fica em zero chamadas; `GET /weather` responde o cache ou `204`. O clima é a única parte da Início que depende da rede, e o cartão some quando não há dado.
- **Fora da importação.** `weather_cache` é cache: fica fora da exportação (`NOT_EXPORTED_TABLES`) e da importação (`IMPORT_EXCLUDED_TABLES`, SEG-10-03), e continua no banco cifrado como as demais tabelas.

## 6. Privacidade: o que sai da máquina

- **Clima.** Só com "Recursos online" ligado saem o **texto digitado** na busca de cidade e a **latitude/longitude arredondadas a 2 casas** com o fuso da cidade. Não saem id de usuário, sessão, cookie, `Referer`, `Authorization`, título, conteúdo de nota, humor, foco ou buscas — o pedido sai do processo local, com `User-Agent` fixo. Não há geolocalização do navegador: a cidade é escolhida à mão pela busca do próprio Open-Meteo.
- **Diário, revisão, humor, foco e buscas recentes não saem da máquina.** Nada disso é enviado ao Google nem à IA: nenhum módulo `journal`, `weekly-review`, `task-focus`, `search` ou `quotes` importa `google`, `googleAccounts` ou cliente de IA; não há cliente de IA nesta fase.
- **Log.** O log de requisição guarda método, template de rota, status, duração e `requestId`; não guarda query, corpo, texto de diário, resposta de revisão, humor, destaque, termo de busca ou cidade. O log de erro usa a mensagem fechada de `DomainError` ou só nome/código de erro inesperado.
- **Exportação.** A exportação em claro leva as tabelas pessoais (inclusive diário e revisões) a pedido, com a senha mestra, o mesmo risco aceito das fases 1–9; `weather_cache` fica fora.

## 7. "Sempre pessoal": diário e revisão

O diário e a revisão semanal são reflexão e preferência individuais (2.15, decisão 9): **não há papel de cúpula que leia ou escreva**, e a fase 13.5 herda a regra.

- **Guard único.** `special-page-guard.ts` é a única porta que responde "esta página é de diário ou de revisão?"; `pages.update`/`pages.move`, o vínculo de projeto (`projects.ts`) e a marca `special` da busca usam o mesmo módulo. A importação confere por SQL (`assertPersonalTodayPages`) porque roda antes dos serviços, mas com a mesma lista de tabelas e a mesma mensagem.
- **Escrita.** A nota do dia nasce sob a coleção "Diário" com `cupola_id` nulo, e a da revisão sob "Revisões", também pessoal. Mover a nota especial para cúpula é recusado em `pages.update`/`pages.move` e no vínculo de projeto; a página-mãe é recusada do mesmo jeito.
- **Leituras.** `journal_days`, `weekly_reviews`, `task_focus`, `search_recents` e `quotes` são sempre lidos por `scoped(..., ctx.userId)`; `weather_cache` é lida e gravada pelo `user_id` da sessão (a tabela não tem `deleted_at`). Id de outro usuário responde 404. O `/year` e o painel por área filtram pelo usuário e pelo papel nas outras áreas, mas nunca incluem diário ou revisão de outro membro.
- **Importação.** Um arquivo com nota de diário, de revisão ou página-mãe em cúpula é **recusado** (`ValidationError` fechado, sem citar o dado); um dia cuja nota não veio é corrigido (`page_id` nulo) com aviso no logger, e o foco de tarefa órfão é descartado também com aviso, na mesma transação.
- **Busca.** A nota de diário e a de revisão entram na busca normal como páginas pessoais, com a marca `special: 'journal' | 'review'`; como nunca são de cúpula, outro membro não as encontra. A menção de uma nota de cúpula a uma de diário segue a regra de páginas pessoais (o outro membro não vê título nem conteúdo).

## 8. A prova reescrita da 6.7.2 (SEG-10-02)

Antes: `PATCH /pages/:id` com `{ cupolaId }` recebia 400 do `strictObject`, e o teste só conferia o status. Depois: o teste cria diário, revisão e página-mãe, chama `POST /projects` e `PATCH /projects/:id` com o `pageId` de cada uma, espera **400 com `code: 'special_page_personal'`** e confere `pages.cupola_id` nulo. Em seguida repete a leitura da nota com `editor`, `viewer` e não membro, esperando 404 e a ausência do texto. A mutação que remove o guarda deixa o teste vermelho; a que remove só o `strictObject` do schema não o altera, porque o caminho testado é o real. O contrato 2.10/6.7.2 foi alinhado no mesmo commit, e a decisão ficou registrada no ADR 0018.

## 9. CSP

**Sem mudança.** O clima é repassado pelo servidor (`/api/v1/weather`), o PNG do "Meu ano" é desenhado no canvas da mesma origem e os ícones são locais. A política entregue continua:

```
default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

`img-src` e `connect-src` seguem fechados; a política não cita `api.open-meteo.com` nem `geocoding-api.open-meteo.com`. O texto exato continua afirmado por `security.test.ts` (`a CSP é exatamente a do contrato`), então a fase não precisou de teste novo de host: o clima é da própria origem e nenhum host externo entrou na política.

## 10. Herdados e riscos aceitos

- **SEG-10-04 (cache de 50 buscas global):** aceito; é cache, sem vazamento, e o pior efeito é repetir a busca externa. Fica a recomendação para a 13.5.
- **Coordenadas arredondadas:** a cidade escolhida sai com ~1 km de precisão; é o mínimo para a previsão e o contrato 6.4 fixa o arredondamento. Não há geolocalização automática.
- **Cache de clima em repouso:** `weather_cache` fica no banco cifrado e fora do backup/importação; não é dado do usuário, é previsão pública da cidade escolhida.
- **Sempre pessoal:** a nota de diário e a de revisão continuam no banco cifrado e na exportação a pedido; a proteção contra cúpula é do domínio (guarda único) e da importação, provada com usuário sintético no mesmo banco.
- **Multiusuário:** o app é de um usuário; a matriz de cúpula é provada com usuário sintético no mesmo banco (linha em `users` + `cupola_members`, sessão própria no teste). A 13.5 troca autenticação, chave e transporte, não a regra do diário e da revisão.
- **Sino:** o diário e a revisão usam o horizonte de lembretes existente, com a mesma janela das outras fontes e o fuso do usuário; não há job novo. O QA não observou a entrega no horário exato (ver a QA), o mesmo limite de relógio das fases anteriores.

## 11. Fora do escopo de segurança (pendências de implementação)

1. **`apps/web` e `e2e`** são das pistas F e Q; a inspeção cobriu o uso do clima pelo fake, o "sempre pessoal" nas telas, a ausência de host externo e o canvas do PNG, sem editar as telas.
2. **`docs/revisao/fase-10.md`** é da R; esta auditoria não reabre contrato nem mede duplicação.
3. **`docs/medicoes/fase-10.md`** é da M; nenhum número de Início, dia, semana, ano, área ou busca foi medido aqui.
4. **`SECURITY.md`, `PROGRESSO.md` e o ADR 0018** são da D; a linha da fase 10, o Open-Meteo e as limitações (SEG-10-04 e o cache) devem ser atualizados lá.
5. **Achados de código que não são de segurança** (M1, M2, B1–B19) estão em `docs/revisao/fase-10.md`, com o commit de cada correção; esta auditoria só trata o que cruza o modelo de ameaça.

## 12. Verificações

Execução em 30/11/2026, com a árvore contendo alterações de outras pistas de fechamento (não tocadas):

- `npx vitest run apps/server/src/routes/today-security.test.ts apps/server/src/routes/today-integration.test.ts apps/server/src/routes/weather.test.ts packages/domain/src/services/weather.test.ts packages/domain/src/services/journal.test.ts packages/domain/src/services/weekly-reviews.test.ts packages/domain/src/services/exporter.test.ts`: **7 arquivos, 141 testes, verdes**.
- `npx tsc -p tsconfig.json --noEmit`: **passou** (nenhum erro em `packages/domain`, `packages/contracts`, `packages/db` ou `apps/server`).
- `npx prettier --write docs/seguranca/fase-10.md`: aplicado.
- Nenhum `git add`, `commit`, `stash`, `checkout` ou `reset` foi executado; `data/` não foi tocada e a porta 4317 não foi usada como servidor. Nenhum teste abriu socket fora de loopback; o Open-Meteo é fake e o `network-guard` do Vitest continua valendo.

## 13. Arquivos lidos

Integralmente ou por trechos relevantes: `docs/contratos/fase-10.md`; `SECURITY.md`; `docs/seguranca/fase-9.md`; `docs/revisao/fase-9.md`; `packages/contracts/src/{today,settings,search,tasks,reminders,activity,notes,common}.ts`; `packages/db/drizzle/0017_today.sql` e `packages/db/src/{export,index}.ts`; `packages/domain/src/today/**`; `packages/domain/src/services/{journal,weekly-reviews,task-focus,year-summary,life-area-panel,home,quotes,weather,special-pages,special-page-guard,search,pages,projects,reminder-horizon,reminders,settings,exporter}.ts`; `packages/domain/src/external/{open-meteo,http}.ts` e `test-support/weather-fake.ts`; `packages/domain/src/{vault,entities,core}.ts`; `apps/server/src/routes/{journal,reviews,focus,year,life-area-panel,home,quotes,weather,search,pages}.ts`; `apps/server/src/{app,security}.ts`; as telas em `apps/web/src/pages/{home,journal,review,year,areas,search}` e a paleta (nomes e asserções, sem edição).

## 14. Status depois das correções

| Id        | Estado    | Correção / teste                                                                                                                                                                  |
| --------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEG-10-01 | Corrigido | `special-page-guard.ts` como guarda único; `pages.update`/`pages.move` e `assertLinkablePage` chamam `assertPageIsNotSpecial`; teste de rota pelo vínculo de projeto (`a96ef8e`). |
| SEG-10-02 | Corrigido | Prova reescrita para `POST`/`PATCH /projects` com `pageId` e código `special_page_personal`; contrato 2.10/6.7.2 alinhado (`a96ef8e`).                                            |
| SEG-10-03 | Corrigido | `weather_cache` em `IMPORT_EXCLUDED_TABLES`; teste de importação forjada (`a96ef8e`).                                                                                             |
| SEG-10-04 | Aceito    | Cache de 50 buscas global, sem vazamento; recomendação de teto por usuário para a 13.5.                                                                                           |

Arquivos alterados nesta pista: `docs/seguranca/fase-10.md`. Nenhum arquivo de código ou de outra pista foi alterado.
