# Revisão de código — Fase 7 (Pessoas)

Data: 21/11/2026. Escopo: o diff `git diff 248cf93..HEAD` (340 arquivos, 53 904 inserções, 4 974 remoções) — `300df5c` no topo —, que inclui F0, A1–A3, B1–B7, C, E1–E6, S e as limpezas de comentário NC3/NC4. Contrato de referência: `docs/contratos/fase-7.md` (9.6, linha R: contrato × código, duplicação e erro de domínio, regressão e correções). Nenhum arquivo de produto foi alterado por esta revisão além deste relatório e das sondas temporárias descritas em 1.1.

Leitura do disco: a M estava editando `packages/domain/src/services/people.ts` e `people.test.ts`, a E7 editava `apps/web/src/pages/people/circle-dialog.tsx` e criava `e2e/tests/pessoas.spec.ts`, e `scripts/bench-people.ts` estava sem commit. As linhas citadas abaixo são do **disco no instante da revisão**; o HEAD puro está indicado quando muda.

Legenda de estado: **confirmado** (sonda ou teste determinístico), **provável** (leitura de código, sem reprodução), **corrigido no disco** (já há mudança não commitada de outra pista).

## 1. Resumo

O núcleo está no lugar: campos e limites passam por schemas `strictObject`; as regras de data (29/02, idade), cadência, último contato e encontro derivado moram em módulos puros e são consumidas pelo serviço, pela agenda, pelo sino e pela busca; toda leitura/escrita de Pessoas é `scoped(user_id)` com 404 para id alheio; a menção reconcilia em `links` na mesma transação do conteúdo e da restauração, e a nota de cúpula é recusada; o vCard trata o arquivo como hostil (teto antes de decodificar, magic bytes, escape na escrita); e a importação grava blobs antes da transação e apaga no erro. Os testes da área estão verdes (13 arquivos/276 testes no domínio; 7 arquivos/74 nas rotas) e o typecheck passa.

O que impede o fechamento limpo são quatro defeitos e uma dívida de regra única:

- **O desfazer de uma edição da pessoa devolve só a linha de `people`.** E-mails, telefones, redes, datas, tags e círculos alterados no mesmo `PATCH` ficam como estavam depois da edição; o botão "Desfazer" da Atividade mente. (Alta.)
- **O teto de 5 000 pessoas não existia no HEAD.** `create` não chamava `assertBelowLimit`; a M já acrescentou a checagem no disco (não commitada), mas o commit revisado não a tem. (Alta.)
- **O contrato de interação valida "hoje" em UTC.** O schema usa o dia UTC do processo, não o dia local do usuário; num fuso a leste de UTC, a interação de hoje responde 400. (Média.)
- **Editar "esta e as seguintes" aplica `personIds` na série antiga e a série nova nasce sem pessoas.** O ramo `following` cria `newEventId` e chama `setEventPeople` com o id antigo; o split também não copia `event_people`. Arrastar um evento recorrente com pessoas perde os vínculos pelo mesmo motivo. (Média.)

Em volta disso, a mesma regra aparece escrita em vários lugares: normalização de nome/e-mail/telefone (`duplicates.ts` × `packages/db/src/person-keys.ts`), validade de data em cinco arquivos, semente dos círculos em três, consulta de último contato em dois, "notas que mencionam" em dois, magic bytes da foto em dois, e os padrões de `LIMITS` repetidos nos módulos puros. Nenhuma dessas duplicações está errada hoje, mas qualquer mudança de limite/regra só vale se for feita em todos os lugares.

| Prioridade | Quantidade |
| ---------- | ---------- |
| Alta       | 2          |
| Média      | 2          |
| Baixa      | 15         |
| **Total**  | **19**     |

Resultado dos comandos (disco descrito acima):

| Comando                                                                                                                                                                                              | Resultado                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `npx vitest run packages/domain/src/people packages/domain/src/services/{people,circles,person-import,person-mentions,reminder-horizon}.test.ts packages/domain/src/agenda/providers/people.test.ts` | ok: 13 arquivos, 276 testes, 18,05 s          |
| `npx vitest run apps/server/src/routes/{people,circles,people-import,people-integration,people-security,tasks,events}.test.ts`                                                                       | ok: 7 arquivos, 74 testes, 10,70 s            |
| `npx tsc -p tsconfig.json --noEmit`                                                                                                                                                                  | ok, sem saída                                 |
| sondas de confirmação (1.1)                                                                                                                                                                          | 3 falhas esperadas, cada uma um achado abaixo |
| `npx vitest run packages apps/server` (rodada de correções)                                                                                                                                          | ok: 225 arquivos, 3 730 testes, 108,87 s      |
| `npx vitest run packages apps/server` (rodada `people.ts`)                                                                                                                                           | ok: 226 arquivos, 3 736 testes, 110,79 s      |
| `npm run typecheck` (contratos, banco, domínio, servidor, web, e2e)                                                                                                                                  | ok, sem saída                                 |
| `node scripts/bench-people.ts detalhe` e `npm run bench:people -- detalhe` (antes/depois do overview)                                                                                                | p95 187,70 → 28,93/40,11 ms                   |

A suíte inteira, `npm run build` e o e2e não foram rodados (fora do combinado e o disco estava sendo editado por outras pistas).

### 1.1 Sondas temporárias

Arquivos criados fora deste relatório, rodados e **apagados ao fim** (o `git status` voltou ao que era): `packages/domain/src/services/_r7-probe-undo.test.ts` (domínio) e `apps/server/src/routes/_r7-probe-tz.test.ts` e `_r7-probe-event.test.ts` (rota). Os trechos completos ficam em `docs/revisao/fase-7-testes/sondas.md`.

| Caso | O que fazia                                                                                                   | Resultado esperado pelo contrato              | Resultado real                                                                        |
| ---- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------- |
| A    | Cria Helena com um e-mail e um telefone; `PATCH` troca o e-mail e apaga o telefone; `activity.undo` da edição | e-mail e telefone originais de volta          | **falhou**: `['helena@trabalho.com']` no lugar de `['helena@exemplo.com']` (REV-7-01) |
| B    | Relógio congelado em 21/11/2026 10:30 UTC, fuso `Pacific/Kiritimati` (22/11 local); `POST` interação em 22/11 | 201, porque 22/11 é o dia local               | **falhou**: 400 `validation_error` antes de chegar ao serviço (REV-7-03)              |
| C    | Evento diário com Ana; `PATCH` escopo `following` com Bia; lê a série nova                                    | a série nova (as ocorrências futuras) tem Bia | **falhou**: `people: []` na série nova; a antiga recebeu Bia (REV-7-04)               |

## 2. Tabela de achados

| Id       | Prioridade | Título                                                                                                        | Local                                                                                                                                | Estado                         |
| -------- | ---------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| REV-7-01 | Alta       | Desfazer a edição da pessoa não devolve listas (2.12/I10)                                                     | `services/people.ts:1917-2044`; `entities.ts:462-469`; `services/activity.ts:209-223`                                                | corrigido                      |
| REV-7-02 | Alta       | Teto de 5 000 pessoas não aplicado no `create` (5.7/6.6)                                                      | `services/people.ts:1843-1914` (HEAD); correção da M no disco                                                                        | corrigido (M)                  |
| REV-7-03 | Média      | Interação de hoje recusada em fuso a leste de UTC: o schema valida o dia em UTC, não no fuso do usuário (2.3) | `packages/contracts/src/people.ts:245-254`                                                                                           | corrigido                      |
| REV-7-04 | Média      | Editar "esta e as seguintes" aplica pessoas na série antiga; a nova perde os vínculos (2.8/4.6)               | `services/events.ts:360-386`; `services/events-occurrences.ts:970-1029`                                                              | corrigido                      |
| REV-7-05 | Baixa      | Normalização de nome/e-mail/telefone escrita duas vezes (2.6)                                                 | `people/duplicates.ts:30-50`; `packages/db/src/person-keys.ts:3-13`; `vcard/parse.ts:550`                                            | corrigido                      |
| REV-7-06 | Baixa      | Validade de data (mês/dia/29-02) escrita em cinco arquivos (2.5)                                              | `contracts/src/people.ts:52-60`; `services/people.ts:156,244-260`; `people/dates.ts:32-82`; `vault.ts:844`; `vcard/parse.ts:600-617` | corrigido                      |
| REV-7-07 | Baixa      | Semente dos quatro círculos em três lugares; `ensureDefaultCircles` só é usado por teste (2.2)                | `drizzle/0014_people.sql` (fim); `packages/db/src/people-seed.ts:8-53`; `services/circles.ts:32-40,102-122`                          | corrigido                      |
| REV-7-08 | Baixa      | Consulta de último contato duplicada no serviço e no horizonte (2.3/4.7)                                      | `services/people.ts:667-731`; `services/reminder-horizon.ts:1094-1130`                                                               | corrigido                      |
| REV-7-09 | Baixa      | Duas implementações de "notas que mencionam"; a rota usa a que não filtra cúpula/dono (2.7)                   | `services/people.ts:1591-1646`; `services/person-mentions.ts:265-319`                                                                | corrigido                      |
| REV-7-10 | Baixa      | Magic bytes e marcação ativa da foto do vCard reimplementados fora de `detectMime` (2.10/6.3)                 | `people/vcard/parse.ts:377-507`; `services/file-type.ts:57-74`                                                                       | corrigido                      |
| REV-7-11 | Baixa      | Padrões de `LIMITS` repetidos nos módulos puros (5.7)                                                         | `people/cadence.ts:18-19`; `people/dates.ts:56`; `people/duplicates.ts:27-28`; `vcard/parse.ts:99-112`; `vcard/write.ts:43-44`       | corrigido                      |
| REV-7-12 | Baixa      | Desfazer o lote de importação deixa interações, círculos, tags e vínculos vivos (2.9)                         | `services/person-import.ts:674-732`                                                                                                  | corrigido                      |
| REV-7-13 | Baixa      | Tipo de atividade `person_import_undo` declarado e rotulado, mas nunca produzido (2.12/3.4)                   | `contracts/src/activity.ts:89-90`; `apps/web/src/pages/activity.tsx:126`; `services/person-import.ts:693-701`                        | corrigido                      |
| REV-7-14 | Baixa      | Mensagem de menção em nota de cúpula fala em "nota de projeto" (2.7)                                          | `services/pages-content.ts` (`CUPOLA_MENTION_MESSAGE`)                                                                               | corrigido                      |
| REV-7-15 | Baixa      | Erro de linha `invalid_value` não existe na lista da 2.9                                                      | `contracts/src/people-import.ts:20-27`; `people/vcard/parse.ts:23,368`                                                               | mantido (contrato a atualizar) |
| REV-7-16 | Baixa      | Nome do vCard medido em code points; a API mede em unidades UTF-16 (2.1)                                      | `people/vcard/parse.ts:804`; `services/person-import.ts:215`; `contracts/src/common.ts:227-234`                                      | corrigido                      |
| REV-7-17 | Baixa      | `snooze` aceito sem cadência e o adiamento antigo vale quando a cadência é ligada (2.4)                       | `services/people.ts:2394-2427`                                                                                                       | corrigido                      |
| REV-7-18 | Baixa      | Apagar pessoa não ressincroniza o documento de busca (2.11)                                                   | `services/people.ts:2046-2132`; `core.ts:107-108,118-129`                                                                            | corrigido                      |
| REV-7-19 | Baixa      | Front tem dois `formatMonthDay` e dois `daysBetween`; o fake-api repete um terceiro                           | `pages/people/people-format.ts:36,47`; `pages/people/person-detail-format.ts:51`; `test/fake-api.ts:1401`                            | pendente (front)               |

Estado atualizado em 21/11/2026, em duas rodadas. A primeira (abaixo, "rodada R") não tocou em `services/people.ts` nem em `apps/web/src/pages/**`; a segunda ("rodada R/people.ts") fechou os achados daquele arquivo depois que a M o liberou. O 19 do front continua fora (E7).

**Rodada R (antes da liberação do people.ts):**

- **REV-7-03:** a checagem de futuro saiu do schema (`occurredOnSchema = daySchema`); o serviço continua recusando com o `today` local (`assertOccurredOn`). Teste de rota novo em `apps/server/src/routes/people.test.ts` (relógio congelado, `Pacific/Kiritimati`, 22/11 local) e o teste de contrato passou a afirmar que o futuro é decisão do serviço.
- **REV-7-04:** `splitSeriesForUpdate` copia `event_people` para a série nova; o ramo `following` aplica `setEventPeople` em `result.eventId`; o `duplicate` também copia e devolve as pessoas. Testes de serviço novos em `events.test.ts` (editar e mover "esta e as seguintes").
- **REV-7-05:** `people/duplicates.ts` reexporta `emailKey`/`phoneDigits`/`personNameKey` de `@cupula/db` e o parser de vCard usa `phoneDigits`. Teste de equivalência com a chave do banco em `duplicates.test.ts`.
- **REV-7-06:** `isRealMonthDay`/`isRealDayInYear` passaram a ser exportados por `packages/contracts/src/people.ts` e são usados em `people/dates.ts`, `vault.ts`, `vcard/parse.ts` e, na segunda rodada, em `services/people.ts`; não sobrou cópia local.
- **REV-7-07:** a semente vive em `packages/db/src/people-seed.ts` (`DEFAULT_CIRCLES` + `insertDefaultCircles`, com `ensureDefaultCircles` como embrulho de teste); `services/circles.ts` só reexporta e `vault.ts` continua chamando a mesma função. A migração SQL segue sendo a semente do banco existente.
- **REV-7-10:** `services/file-type.ts` passou a expor `hasActiveMarkup` e `rasterMimeFromMagic` (síncrono, porque `detectMime` é assíncrono e o parser do vCard é síncrono); `vcard/parse.ts` usa os dois e não tem mais magic bytes próprios.
- **REV-7-11:** `cadence.ts`, `dates.ts`, `duplicates.ts`, `vcard/parse.ts` e `vcard/write.ts` usam `LIMITS`/`PEOPLE_IMPORT_*`/`PEOPLE_EXPORT_*`; `personPhoneDigitsMin/Max` entraram em `LIMITS` e são usados em contratos, duplicados, vCard e `vault` (o serviço de pessoa ainda repete 8/20).
- **REV-7-12:** `undoBatch` desliga também `person_interactions`, `person_circles`, `taggings`, `event_people`, `task_people` e os `links` de menção, e limpa `page_id`/`photo_file_id` antes de excluir a pessoa; o snapshot do lote devolve tudo no redo. Teste novo em `person-import.test.ts` com as seis tabelas.
- **REV-7-13:** o desfazer do lote grava `person_import_undo`; o handler `personImportUndo` (alias de `personImportBatchUndo`) foi registrado e entrou no `assertUndoDestination`; o teste do lote passou a procurar o tipo novo.
- **REV-7-14:** a mensagem virou "Nota de cúpula não aceita menção de pessoa." e o teste de `person-mentions` confere o texto.
- **REV-7-15:** mantido `invalid_value` por decisão do dono; falta acrescentar o valor à 2.9 do contrato.
- **REV-7-16:** o nome do vCard passou a ser medido em unidades UTF-16 (como `singleLineText`), inclusive no recorte da prévia. Teste com 61 emojis (122 unidades) em `parse.test.ts`.

**Rodada R/people.ts (segunda, depois da M):**

- **REV-7-01:** `update` e `linkNote` passam a gravar um retrato agregado (`personEditUndo`: pessoa, e-mails, telefones, redes, datas, `taggings` e `person_circles`). O desfazer desliga as linhas vivas dessas tabelas e reativa o retrato pelos ids originais; `activity.undo` usa o handler quando o retrato tem `person` (entradas antigas continuam no caminho genérico) e o `resync` reindexa a busca. O snapshot também obrigou o `update` a chamar `syncSearch` explicitamente. Teste novo: "desfazer a edição devolve e-mails, telefones, redes, datas, tags e círculos".
- **REV-7-08:** a consulta de último contato virou uma só, em `services/last-contact.ts` (`loadLastContactDays`): uma instrução SQL com `UNION ALL` dos dois agregados (interações e encontros derivados), com `IN` até 1 000 ids e varredura ampla acima disso. `PeopleService` e `reminder-horizon` usam a mesma função; o horizonte agora consulta só as pessoas com cadência. Testes novos em `last-contact.test.ts` (junção, fontes ignoradas, dono, uma preparação de SQL).
- **REV-7-09:** `PeopleService.notes` passou a chamar `listPersonNotes` (`person-mentions.ts`); `notesOf` foi removido. A aba usa a implementação que filtra `source_type = 'page'`, dono e `cupola_id is null`, com cursor por `afterKeyCursor`. Testes de notas e menções continuam verdes.
- **REV-7-17:** `snooze` responde 409 quando a cadência está desligada; `setCadence` e o `PATCH` que ligam a cadência limpam `contact_snoozed_until`. Testes novos: "adiar exige a cadência ligada" e "ligar a cadência zera o adiamento antigo, por setCadence e por PATCH".
- **REV-7-18:** `remove` chama `syncSearch(..., null)` ao apagar e o `personDeleteUndo.resync` reindexa no desfazer. O teste de busca agora confere a linha de `search_docs` ausente/presente, não só a visibilidade.
- **Extra de desempenho:** `GET /people/overview` caiu de p95 **187,70 ms** para **28,93 ms** e **40,11 ms** em duas rodadas (5,8× a 6,5×) e de 7 para 5 consultas no serviço, com a janela de aniversários no SQL, o filtro de cadência no SQL e o último contato só das pessoas com cadência; círculos e tags saíram do cartão. Medição antes/depois e causa em `docs/medicoes/fase-7.md`, seção 11.

Verificação da rodada: `npx vitest run packages apps/server` → 225 arquivos, **3 730 testes** (rodada R) e **226 arquivos, 3 736 testes** na segunda rodada (os seis novos: três de `last-contact.test.ts` e três em `people.test.ts`); `npm run typecheck` (contratos, banco, domínio, servidor, web e e2e) sem erros nas duas; `npx prettier --write` e `npx eslint` nos arquivos tocados sem achados; `node scripts/bench-people.ts detalhe` mediu o cartão da Início antes (p95 187,70 ms) e depois (p95 28,93 ms). As sondas temporárias continuam removidas.

## 3. Detalhe dos achados

### REV-7-01 — Desfazer a edição da pessoa não devolve listas (Alta, confirmado)

**Local:** `packages/domain/src/services/people.ts:1917-2044` (`update` escreve `people` e, dentro do mesmo `mutate`, chama `writeEmails`, `writePhones`, `writeLinks`, `writeDates`, `writeTags` e `replacePersonCircles`, mas passa `snapshot` nenhum); `packages/domain/src/entities.ts:462-469` (`personEntity` só é `undoable: true`, sem handler próprio; o único handler é `person_delete`); `packages/domain/src/services/activity.ts:209-223` (o caminho genérico de desfazer um `update` reaplica só `entry.beforeJson` sobre a linha da entidade).

**Problema:** sonda A. Helena nasce com `helena@exemplo.com` e `11987654321`; um `PATCH` troca o e-mail e apaga o telefone (revisão 2). O desfazer da entrada de Atividade devolve a linha de `people` como era (nome, apelido, área, nota), mas **não** devolve as listas: o e-mail novo continua e o telefone continua apagado. O mesmo vale para redes, datas (uma data removida não volta), `tagIds` e `circleIds`. O snapshot de `beforeJson` é só a linha de `people`, então o desfazer nem tem de onde tirar as listas antigas.

**Por que importa:** é a operação de "Desfazer" oferecida na tela de Atividade para toda entrada `undoable`; na edição de uma pessoa — a tela que mais mexe em listas — o usuário recebe confirmação de desfazer sem recuperar o telefone que apagou. Contraria a 2.12 ("restaura ... filhos (e-mails, telefones, redes, datas, círculos)") e o I10 ("desfazer em toda escrita").

**Correção:** dar à pessoa um agregado de edição no molde do `person_delete`: um `UndoHandler` próprio (ex.: `person_edit`) cujo `snapshot` guarda pessoa + e-mails + telefones + redes + datas + `taggings` + `person_circles`, e cujo `restore` reescreve as linhas pelos ids originais (ou soft-deleta as novas e reativa as antigas), com `assertPersonDestination` antes. Alternativa menor: no `update`, gravar `snapshot` com esse agregado e resolver o handler por `entityType` novo; `activity.undo` já compara `afterJson` e chama `restore`. Um teste de serviço (como o da sonda) prende os quatro conjuntos no desfazer.

**Teste que falha** (domínio, estilo de `people.test.ts`; completo em `docs/revisao/fase-7-testes/sondas.md`, caso A):

```ts
const created = people.create(ctx, {
  name: 'Helena Prado',
  emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
  phones: [{ label: 'Celular', number: '11987654321' }],
});
people.update(ctx, created.id, 1, {
  emails: [{ label: 'Trabalho', address: 'helena@trabalho.com' }],
  phones: [],
});
const entry = activity
  .list(ctx, { limit: 20, entityType: 'person' })
  .items.find((item) => item.action === 'update' && item.entityId === created.id);
activity.undo(ctx, entry?.id ?? '');
const after = people.get(ctx, created.id);
expect(after.emails.map((email) => email.address)).toEqual(['helena@exemplo.com']);
expect(after.phones.map((phone) => phone.number)).toEqual(['11987654321']);
```

Resultado atual: `expected [ 'helena@trabalho.com' ] to deeply equal [ 'helena@exemplo.com' ]`.

### REV-7-02 — Teto de 5 000 pessoas não aplicado no `create` (Alta, confirmado no HEAD)

**Local:** `packages/domain/src/services/people.ts`, `create` (no HEAD, `:1695-1765`; no disco, `:1843-1914`, onde a M já acrescentou `assertBelowLimit`); contraste com `CirclesService.create` (`services/circles.ts:281-287`), que aplica `LIMITS.circles` dentro do `mutate`.

**Problema:** o HEAD não tem nenhuma contagem antes de inserir. `LIMITS.people` (5 000, `contracts/src/common.ts:127`) só é aplicado no `commit` da importação (`person-import.ts:489-491`); criar a pessoa 5 001 à mão responde 201. A 5.7 e a 6.6 fixam o teto e o 409 ("teto de lista/campo"). O schema não tem teto de coleção que cubra isso, então não é caso do "zod responde 400".

**Estado:** a M acrescentou `assertBelowLimit(db, people, ctx.userId, LIMITS.people, PEOPLE_LIMIT_MESSAGE)` dentro do `core.mutate` de `create` no disco (não commitado). O achado fica registrado para o commit final; o teste abaixo falha no HEAD e passa com a correção.

**Correção:** manter a checagem da M (dentro da transação, para duas criações concorrentes não passarem juntas) e cobrir com teste de serviço; a rota deve responder 409 `conflict`.

**Teste que falha** (o helper `fixture` é o de `people.test.ts`; linhas em blocos de 500 para não estourar o limite de parâmetros do SQLite):

```ts
const base = {
  userId: fixture.ctx.userId,
  createdAt: fixture.ctx.now(),
  updatedAt: fixture.ctx.now(),
  remindDaysBefore: 3,
  revision: 1,
};
const rows = Array.from({ length: LIMITS.people }, (_, index) => ({
  ...base,
  id: newId(),
  name: `Pessoa ${index}`,
  nameKey: `pessoa ${index}`,
}));
for (let offset = 0; offset < rows.length; offset += 500) {
  fixture.handle.db
    .insert(people)
    .values(rows.slice(offset, offset + 500))
    .run();
}
expect(() => fixture.people.create(fixture.ctx, { name: 'A pessoa 5 001' })).toThrow(ConflictError);
```

### REV-7-03 — Interação de hoje recusada em fuso a leste de UTC (Média, confirmado)

**Local:** `packages/contracts/src/people.ts:245-254`: `todayUtcDay()` usa `new Date().toISOString().slice(0, 10)` e `occurredOnSchema` recusa `value > todayUtcDay()`. O serviço já faz a checagem certa com o fuso do usuário (`services/people.ts:1347-1360`, `todayOf`), mas o schema roda antes.

**Problema:** sonda B. Com o relógio em 21/11/2026 10:30 UTC e o usuário em `Pacific/Kiritimati` (UTC+14), o dia local é 22/11. `POST /people/:id/interactions` com `occurredOn: '2026-11-22'` — hoje para o usuário — responde **400** `validation_error`; nenhuma interação de hoje pode ser registrada até o UTC virar. O contrário não vaza: quando o dia UTC está à frente do local (Brasil à noite), o schema deixa passar uma data futura e o serviço recusa com 400, mas a mensagem e o caminho mudam.

**Por que importa:** a 2.3 diz explicitamente que `occurred_on` é "no fuso do usuário"; o fuso é editável em Configurações e qualquer usuário a leste de UTC (Europa, África, Ásia, Oceania) é afetado todos os dias entre 00:00 e a virada do UTC. É o mesmo tipo de defeito que a fase 2 tratou ao tirar o fuso do schema e deixar a regra no serviço.

**Correção:** o schema valida só a forma e o dia real (`daySchema`) e deixa a comparação com "hoje" para `assertOccurredOn`, que já tem `ctx.now()` e `userTimeZone`; ou o schema recebe o dia local do contexto na montagem da rota. Um teste de rota com relógio fixo e fuso a leste prende o comportamento.

**Teste que falha** (rota; completo no caso B das sondas):

```ts
vi.useFakeTimers({ now: Date.UTC(2026, 10, 21, 10, 30) });
const vault = createCupula({
  dataDir: tempDir(),
  testKdf: { memoryKiB: 8, iterations: 1, parallelism: 1 },
  now: () => Date.UTC(2026, 10, 21, 10, 30),
});
const app = createApp({
  vault,
  port: PORT,
  version: '9.9.9',
  logger,
  webDist: path.join(dataDir, 'sem-front'),
});
const cookie = sessionCookie(
  await call(app, `${API}/auth/setup`, { json: { password: PASSWORD } }),
);
await call(app, `${API}/settings`, {
  method: 'PATCH',
  cookie,
  json: { calendar: { timeZone: 'Pacific/Kiritimati' } },
});
const person = await readJson(
  await call(app, `${API}/people`, { cookie, json: { name: 'Helena Prado' } }),
);
const interaction = await call(app, `${API}/people/${String(person.id)}/interactions`, {
  cookie,
  json: { kind: 'call', occurredOn: '2026-11-22', summary: 'Ligação de hoje' },
});
expect(interaction.status).toBe(201);
```

Resultado atual: 400.

### REV-7-04 — Editar "esta e as seguintes" aplica pessoas na série antiga; a nova perde os vínculos (Média, confirmado)

**Local:** `packages/domain/src/services/events.ts:360-386`: no escopo `following`, `splitSeriesForUpdate` cria `newEventId` e logo depois `setEventPeople(ctx.userId, id, personIds, ...)` usa o **id antigo**; `packages/domain/src/services/events-occurrences.ts:970-1029` (`splitSeriesForUpdate`) cria a linha nova de `events` e move as exceções, mas não copia `event_people`. O `duplicate` também devolve `people: []` e não copia os vínculos (`services/events.ts:670-681`).

**Problema:** sonda C. Evento diário ligado a Ana; `PATCH` com `scope: 'following'` e `personIds: [Bia]` responde 200 e devolve `eventId` novo. A série nova — a que recebe as ocorrências futuras editadas — tem `people: []`; a série antiga (o passado) fica com Bia. O usuário edita o evento e as pessoas aparecem na parte errada; as ocorrências futuras ficam sem ninguém. Arrastar um evento recorrente com pessoas (`move` manda `personIds: undefined`) perde as pessoas na série nova pelo mesmo motivo, e duplicar um evento perde os vínculos.

**Por que importa:** a 2.8 e a 4.6 põem `personIds` na edição de evento e a 7.9 vende o campo no diálogo de evento; o detalhe da pessoa (2.8) e o encontro derivado (2.3) dependem do vínculo estar no evento certo. É perda silenciosa de associação, não só de exibição.

**Correção:** no ramo `following`, aplicar `setEventPeople` em `result.eventId` (o id devolvido pelo split), não em `id`; e, dentro de `splitSeriesForUpdate`, copiar as linhas de `event_people` do evento antigo para o novo antes de aplicar o conjunto pedido — assim `move` e `duplicate` também preservam as pessoas. Um teste de rota (caso C) prende a série nova com Bia e a antiga com Ana.

**Teste que falha** (rota; completo no caso C das sondas):

```ts
const created = await call(app, `${API}/events`, {
  cookie,
  json: {
    calendarId,
    title: 'Série',
    allDay: false,
    startAt,
    endAt: startAt + 3_600_000,
    timeZone: 'America/Sao_Paulo',
    rrule: 'FREQ=DAILY;COUNT=5',
    personIds: [ana],
  },
});
const eventId = text((await readJson(created)).id);
const patched = await call(app, `${API}/events/${eventId}`, {
  method: 'PATCH',
  cookie,
  json: {
    baseRevision: 1,
    scope: 'following',
    occurrence: startAt + 86_400_000,
    title: 'Série nova',
    personIds: [bia],
  },
});
const write = await readJson(patched);
const detail = await readJson(await call(app, `${API}/events/${text(write.eventId)}`, { cookie }));
expect(detail.people).toMatchObject([{ id: bia }]);
```

Resultado atual: `people: []` na série nova.

## 4. Baixas e duplicações

### REV-7-05 — Normalização de nome/e-mail/telefone em dois lugares (Baixa, confirmado)

`packages/domain/src/people/duplicates.ts:30-50` define `emailKey`, `phoneDigits` e `nameKey`; `packages/db/src/person-keys.ts:3-13` define exatamente as mesmas três (`personNameKey` delega a `tagNameKey`, com o mesmo NFKC/NFD/toLocaleLowerCase) e `people/vcard/parse.ts:550` repete `digitsOf`. O import usa as de `duplicates.ts` para deduplicar e as de `@cupula/db` para gravar a chave (`person-import.ts:594,609,564`), então hoje são idênticas — mas uma mudança futura (ex.: `toLowerCase` × `toLocaleLowerCase`, telefone com DDI) pode separar a chave gravada da chave de duplicado. **Correção:** uma fonte só (exportar as três de `@cupula/db` ou mover para um módulo puro de contratos) e o parser de vCard chamando `phoneDigits`.

### REV-7-06 — Validade de data (mês/dia/29-02) em cinco arquivos (Baixa, confirmado)

A regra "mês 1–12, dia real no ano bissexto" existe em `contracts/src/people.ts:52-60` (2024 fixo), `services/people.ts:156,244-260` (por ano), `people/dates.ts:32-82`, `vault.ts:844` (2024 fixo) e `people/vcard/parse.ts:600-617` (por ano). A 4.1 diz que `dates.ts` é o módulo puro dessa regra; ninguém o usa para validar entrada. Hoje as cinco concordam; acrescentar um caso (ex.: 31/04, 29/02 em data única) exige tocar nas cinco. **Correção:** exportar `isRealMonthDay`/`isRealDayInYear` de `people/dates.ts` (ou de um módulo sem banco) e consumir em contratos, serviço, vCard e `vault`.

### REV-7-07 — Semente dos círculos em três lugares (Baixa, confirmado)

A mesma semente está no SQL da `0014` (fim do arquivo), em `packages/db/src/people-seed.ts:8-53` (`DEFAULT_CIRCLES` + `ensureDefaultCircles`) e em `services/circles.ts:32-40,102-122` (`DEFAULT_CIRCLES` + `insertDefaultCircles`). `vault.setup` usa a do domínio (`vault.ts:1365-1370`); `ensureDefaultCircles` só é chamado por `migrate.test.ts`. São duas listas de nomes/paletas e duas lógicas de "só semeia se não houver nenhum círculo". **Correção:** uma das duas (a de `@cupula/db`, mais perto da migração) e a outra vira reexport/delete; uma lista de constantes só.

### REV-7-08 — Consulta de último contato duplicada (Baixa, confirmado)

`services/people.ts:667-731` (`loadLastContact`) e `services/reminder-horizon.ts:1094-1130` montam a mesma regra em SQL: `max(occurred_on)` por pessoa + `max(start_at)` dos eventos `origin = 'local'`, `rrule is null`, `status <> 'cancelled'`, `start_at <= agora`, convertidos ao dia local. As duas chamam `lastContactDay` para juntar, mas cada uma mantém os filtros. O horizonte, por sua vez, não restringe aos que têm cadência (lê todas as interações/eventos do usuário), o que é custo para a M — mas a regra é a mesma. **Correção:** extrair uma função `lastContactDays(db, userId, personIds | 'all', today, timeZone)` em `people/contact.ts` ou num módulo de serviço, usada pelos dois, com a restrição de ids quando houver.

### REV-7-09 — Duas implementações de "notas que mencionam" (Baixa, corrigido no disco pela M)

`services/people.ts:1591-1646` (`notesOf`, usado por `GET /people/:id/notes`) e `services/person-mentions.ts:265-319` (`listPersonNotes`, usado só por teste) fazem a mesma junção `links` × `pages` com cursores diferentes. A rota usa a primeira, que no HEAD não filtra `links.source_type = 'page'`, `pages.user_id` nem `pages.cupola_id`; a M já acrescentou os três no disco. Não há vazamento hoje (os `links` são `scoped` e a menção só nasce em nota pessoal), mas são duas fontes para a aba. **Correção:** a rota/PeopleService passarem a usar `listPersonNotes` (cursor de `afterKeyCursor`, já no molde) e `notesOf` ser removido.

### REV-7-10 — Magic bytes e marcação ativa da foto reimplementados (Baixa, confirmado)

`people/vcard/parse.ts:377-507` tem `PNG_SIGNATURE`, `sniffPhotoMime`, `hasActiveMarkup` e a leitura de dimensões; `services/file-type.ts:57-74` já decide o tipo por magic bytes e rebaixa poliglota com marcação ativa para `octet-stream`, e `imageDimensions` é reaproveitado do mesmo arquivo. As duas implementações podem divergir: hoje a do vCard olha só os primeiros 64 KiB para marcação, enquanto a rota de foto usa `detectMime` inteiro. **Correção:** chamar `detectMime`/`imageDimensions` no vCard (o módulo é puro o bastante; a dependência de `services/file-type` já existe) e apagar o sniffer local.

### REV-7-11 — Padrões de `LIMITS` repetidos nos módulos puros (Baixa, confirmado)

`people/cadence.ts:18-19` fixa 1/3 650; `people/dates.ts:56` fixa 1800/2100; `people/duplicates.ts:27-28` fixa 8/20 dígitos; `vcard/parse.ts:99-112` fixa 2 000/200/10 000/5 MiB/512/120/254/40/2 048/60/120/120; `vcard/write.ts:43-44` fixa 1 000/50 MiB. Os mesmos números estão em `LIMITS` (`contracts/src/common.ts:109-146`) e nas constantes de `people-import.ts`. A 4.1 quer limites por parâmetro; os _defaults_ deveriam vir da fonte única. **Correção:** importar `LIMITS`/constantes de contrato para os defaults, mantendo a injeção por parâmetro nos testes.

### REV-7-12 — Desfazer o lote de importação deixa filhos vivos (Baixa, provável)

`services/person-import.ts:674-732` (`undoBatch`) soft-deleta `people`, e-mails, telefones, redes, datas, a foto e o lote, mas não toca em `person_interactions`, `person_circles`, `taggings`, `event_people`, `task_people` nem nos `links` de menção — coisas que o usuário pode acrescentar à pessoa importada depois. `people.remove` (`services/people.ts:2046-2132`) desliga todas. A 2.9 diz "apaga ... as pessoas criadas por ele, com as linhas filhas". Hoje não há efeito visível (toda leitura junta `people` viva), mas o estado fica parcial e uma leitura futura que não junte a pessoa o exporia. **Correção:** reusar o mesmo conjunto de soft-deletes do `remove` (ou o `personDeleteSnapshot`/`restorePersonState` com o snapshot do lote) e uma sonda que conte as linhas depois do desfazer.

### REV-7-13 — `person_import_undo` nunca é produzido (Baixa, confirmado)

`contracts/src/activity.ts:89-90` lista `person_import_undo` e `person_import_batch`; a tela rotula os dois (`apps/web/src/pages/activity.tsx:126-127`), mas o serviço grava `person_import` no commit (`person-import.ts:508-517`) e `person_import_batch` no desfazer (`:693-701`). A 2.12 cita `person_import_undo`, a 3.4 cita `person_import_batch` — o contrato está inconsistente e o código escolheu o segundo. **Correção:** decidir um nome (o 3.4 é o que descreve o handler) e remover o outro da lista, do rótulo e do teste de contratos; acrescentar a linha ao contrato.

### REV-7-14 — Mensagem de menção em cúpula fala em projeto (Baixa, confirmado)

`services/pages-content.ts` (`CUPOLA_MENTION_MESSAGE`) define `'Nota de projeto não aceita menção de pessoa.'`, mas a checagem é `access.cupolaId !== null` (nota de cúpula). A 2.7 e a 7.8 falam de nota de cúpula; a mensagem confunde as duas coisas. **Correção:** `'Nota de cúpula não aceita menção de pessoa.'` e um teste de rota conferindo o texto (o código 400 já está coberto).

### REV-7-15 — `invalid_value` não está na lista de erros do contrato (Baixa, confirmado)

`people/vcard/parse.ts:23,368` classifica valor com caractere de controle como `invalid_value`; `contracts/src/people-import.ts:20-27` inclui o valor na lista fechada `PEOPLE_IMPORT_ROW_ERRORS`, mas a 2.9 lista só `no_name`, `invalid_name`, `too_many_properties`, `invalid_photo` e `duplicate_property`. O 6.2 pede recusar valor com controle; o código escolheu um rótulo novo em vez de mapear para `invalid_name`/ignorar. **Correção:** acrescentar `invalid_value` à 2.9 (é o caminho mais simples e informativo) ou mapear para um dos códigos existentes; o teste de contrato e o de importação já usam o valor.

### REV-7-16 — Nome do vCard medido em code points (Baixa, confirmado)

`people/vcard/parse.ts:804` compara `Array.from(name).length` com 120; `services/person-import.ts:215` corta por code points; `contracts/src/common.ts:227-234` (`singleLineText`) e `services/people.ts:332-338` medem `.length` (unidades UTF-16). Um `FN` de 120 emojis passa na prévia e é gravado pelo commit direto (`person-import.ts:557-581`, sem `assertName`), mas a mesma pessoa não poderia ser criada/editada pela API. **Correção:** uma medida só (`Array.from` em todo lugar, ou `.length` em todo lugar) e o commit passando pela validação de nome do serviço.

### REV-7-17 — `snooze` sem cadência contamina a primeira cobrança (Baixa, confirmado)

`services/people.ts:2394-2427`: `snooze` não exige cadência ligada; com `contactEveryDays = null`, `base` é `null` e grava `hoje + dias`. Quando a cadência é ligada depois, `setCadence` mantém `contactSnoozedUntil` (`:2230-2242`) e o prazo vira `maior(base, adiamento antigo)`. Cenário: adiar 7 dias numa pessoa sem cadência e ligar N=1 no mesmo dia — o prazo fica para hoje+7, não hoje+1. **Correção:** recusar `snooze` com 409/400 quando a cadência está desligada (a tela de "A contatar" só mostra quem tem cadência) ou limpar o adiamento ao ligar.

### REV-7-18 — Apagar pessoa não remove o documento da busca (Baixa, confirmado)

`services/people.ts:2046-2132` (`remove`) passa `snapshot` ao `core.mutate`; `core.ts:107-108` só sincroniza a busca automaticamente quando **não** há snapshot, e `personDeleteUndo` só ressincroniza no desfazer. O documento FTS fica com o nome/e-mails/telefones da pessoa apagada; `stillVisible` (`services/search.ts:142-149`) filtra o resultado e a busca paginada (`:153-177`) cobre as rodadas, então não há vazamento — mas a 2.11 diz que apagar ressincroniza. **Correção:** chamar `core.syncSearch(ctx.userId, 'person', id, null)` no fim do `mutate` do `remove` (ou usar um handler que faça isso).

### REV-7-19 — Dois `formatMonthDay`, dois `daysBetween` no front (Baixa, confirmado)

`pages/people/people-format.ts:36,47` define `daysBetween(dayA, dayB)` e `formatMonthDay(day: 'MM-DD')`; `pages/people/person-detail-format.ts:51` define outro `formatMonthDay(month, day)`, com outra assinatura e outro resultado; `test/fake-api.ts:1401` repete `daysBetweenDays`. O fake-api fiel é aceitável, mas as duas telas podem formatar o mesmo aniversário de jeitos diferentes se uma for corrigida. **Correção:** um módulo de formato da área com uma assinatura só, importado pelas telas.

## 5. Regressão de fases anteriores

Conferido por leitura do diff e pelas suítes verdes:

- **Notas/menções:** `notes-doc` só ganha o nó inline `personMention`; `inlineToPlainText` e `inlineToMarkdown` tratam o nó (`name`), e o `personMention` não entra em `childNodes` de bloco. `saveContent` reconcilia dentro da transação e recusa cúpula; `page-versions.restore` reconcilia. `pages.ts` desliga a pessoa ao expurgar a página (`unlinkPageItems`) e o `attached` devolve `person`. `page-links.ts` não muda. Nenhum teste de notas quebrou.
- **Tarefas:** `personIds` substitui `task_people` na mesma transação; `taskDeleteSnapshot`/undo passou a devolver os vínculos; concluir não toca em contato. Suíte de `tasks` verde.
- **Eventos/agenda:** `eventDeleteUndo` devolve `event_people`; o provedor `people` entra depois de `projects`, a fonte nasce ligada (`hiddenSources` vazio) e o cursor do feed aceita `person`. O achado REV-7-04 é o único desvio do vínculo.
- **Sino:** os três tipos novos limpam o pendente em editar/apagar pessoa, data, N e cadência; o único de `reminders` inclui `due_at`, então mudar N cria ocorrência nova, e a reconciliação descarta a antiga quando o item continua na varredura.
- **Busca:** `stillVisible` confere pessoa viva do dono; o documento tem nome, apelido, empresa, cargo, e-mails, telefones (texto e dígitos) e rótulos de rede. O reindex inclui pessoa. Só o item REV-7-18 (documento após apagar) fica.
- **Exportação/backup:** o exportador despeja as tabelas novas sem lista fixa; `vault` valida as 11 tabelas, as FKs do mesmo dono, dias reais e `revision`, e semeia círculos só quando a exportação não tem `circles`; o backup é o arquivo SQLCipher + blobs. `backup.test`/`export.test` verdes.
- **Privacidade:** toda rota nova resolve por `scoped`/`eq(user_id)`; id alheio é 404; a matriz de `people-security.test.ts` passa; a nota de cúpula responde 400; a menção só resolve pessoa do dono; a foto passa por `files` (dono) e não vai ao Google (`people-integration.test.ts` verde). Não achei vazamento entre donos nem para membro de cúpula.

## 6. O que ficou de fora

- **Desempenho** (lista carregando todas as pessoas e todos os filhos antes de filtrar, `mentionTargets` em memória, horizonte lendo todas as interações): é a pista M; não abri achado para não colidir com a medição em curso.
- **`links.ts`**: a pista S está mexendo; não revisei depois do commit.
- **Telas/e2e**: E7 está escrevendo `pessoas.spec.ts` e a baseline; a revisão de tela ficou na leitura do formato e da invalidação, não em pixel.
- **Importação de nome >120 unidades UTF-16 via vCard** (REV-7-16) fica como baixa; corrigir junto com a validação de entrada da importação.
- **Undo da foto depois da limpeza de órfãos**: o job `files.orphans` apaga a linha de `files` depois da carência; desfazer a troca/exclusão da foto além desse prazo não tem o que restaurar. É o mesmo risco aceito dos anexos desde a fase 1 (R7), não um defeito novo da fase.
- **`assertUndoDestination` da nota ligada** já cobre página morta, de cúpula, de outro dono, com outra pessoa e (por `cupolaId`) nota de projeto; não achei furo ali.
