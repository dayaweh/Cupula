# Revisão de código — Fase 8 (Viagens)

Data: 22/11/2026. Escopo: o diff `git diff 85e1f3a..HEAD` (250 arquivos, 77 885 inserções, 5 536 remoções), com o contrato `docs/contratos/fase-8.md` como fonte da verdade. Ordem da linha R (9.8): contrato × código → duplicação e erro de domínio → regressão de fases anteriores → correções.

Nenhum arquivo de produto foi alterado por esta revisão. Os achados altos e médios foram confirmados com sondas temporárias fora da árvore versionada (a pasta foi apagada; o `git status` não tem resíduo desta pista). As linhas citadas são do **disco no instante da revisão**: a S estava com `entities.ts`, `search.ts` e `map-proxy.ts` modificados sem commit, e a F7 com `router.test.tsx`, `app-shell.test.tsx` e `fake-api.ts`. Onde o HEAD puro difere, o achado diz isso.

## 1. Resumo

O desenho central está no lugar: contratos `strictObject`, tabelas com `CHECK` e índices parciais, autorização por `travel/access.ts` (404/403), reserva derivada na leitura (`:r`, sem linha espelho), status em `travel/status.ts`, dinheiro em centavos e taxa escalada, cotações e mapas com cliente injetável, e o Finanças com lançamento ligado por `travel_expense_id` único e 409 na edição genérica. Os testes da área estão verdes e o typecheck passa (seção 9).

O que impede o fechamento limpo são nove defeitos de dinheiro/dados e um bloco grande de telas que o contrato exige e o front não entrega:

- **Gastar em moeda e trocar para BRL mantém a taxa estrangeira.** `€ 45,00` a `6,12` editado para BRL vira `R$ 275,40` em vez de `R$ 45,00` (REV-8-01).
- **Reserva em BRL não entra no previsto do orçamento e o `nextReservation` fica sem valor em reais**, porque `pickRate` não sintetiza a taxa 1 para BRL (REV-8-02).
- **Membro de cúpula não consegue criar gasto nem marcar reserva paga** com a conta padrão da viagem: a conta é do dono dos dados e o serviço exige que ela seja do pagador (REV-8-03). A ação de pagar também não pergunta a conta que a 7.6 exige.
- **Desfazer a exclusão da viagem apaga itens de roteiro, checklists, itens de checklist e companheiros criados por outro membro** — o retrato filtra por `user_id` do dono, mas essas linhas nasceram com o `user_id` do editor (REV-8-04).
- **Desfazer a exclusão de reserva feita por editor perde os anexos do dono** (REV-8-05), e **desfazer a edição de um modelo de checklist perde os itens antigos** (REV-8-06).
- **O desfazer genérico de linha é escopado pelo ator**: tags não voltam, e em cúpula o retrato "antes" fica `null` e o desfazer falha (REV-8-07).
- **Se o lançamento sumir, editar o gasto responde 404 e apagar trava o gasto**; o contrato pede 409 com "recriar o lançamento" (REV-8-08).
- **Reserva paga nasce com o dia do início (futuro)**, driblando a regra de "dia futuro recusado" e jogando o lançamento para um mês futuro (REV-8-09).

Em volta disso, a mesma regra aparece em dois lugares: orçamento (dois `budgetOf`), reserva mapeada (`toReservation` duas vezes), categorias de reserva, formatação de dinheiro, semente dos modelos e o "hoje" do status. A lista de viagens faz N+1 (`pageOf` e `visibleRole` por linha), pagina em memória e perde a segunda página; o cartão não tem destino, próxima reserva nem anel, e a tela não tem "carregar mais". Das telas da 7.2, faltam cancelar/descancelar, ligar meta, criar/desvincular diário, ver membros da cúpula, recriar lançamento e atualizar o gasto da reserva — e o cabeçalho/orçamento/gastos não escondem ações que o papel proíbe.

| Prioridade | Quantidade |
| ---------- | ---------- |
| Alta       | 9          |
| Média      | 26         |
| Baixa      | 10         |
| **Total**  | **45**     |

## 2. Sondas temporárias

Quatorze sondas executadas com `npx tsx` contra os serviços reais e banco temporário, e apagadas no fim (P1–P10 e P12–P15; P11 é o teste existente de `setPaid`). A coluna "resultado real" é o que o código devolveu.

| Caso | O que fazia                                                                           | Esperado pelo contrato               | Resultado real                                                   |
| ---- | ------------------------------------------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------- |
| P1   | Gasto `€ 45,00`, taxa manual `6,12`; `updateExpense({ currency: 'BRL' })`             | `brlCents = 4500`, taxa `RATE_SCALE` | **`brlCents = 27540`, taxa `612000000`** (REV-8-01)              |
| P2   | `predictedFromReservations` com uma reserva `BRL 800,00` pendente                     | previsto `stay = 80000`              | **todas as categorias `0`** (REV-8-02)                           |
| P3   | Viagem de cúpula criada pelo dono com a conta dele; editor cria gasto sem `accountId` | gasto criado na conta do editor      | **`NotFoundError: Conta não encontrada.`** (REV-8-03)            |
| P4   | Editor cria item de roteiro; dono exclui a viagem; dono desfaz                        | item do editor de volta              | **`Dia 04/03` com 0 itens** (REV-8-04)                           |
| P5   | Editor cria checklist "Do editor"; dono exclui a viagem; dono desfaz                  | checklist de volta                   | **só `Mala` e `Antes de sair`** (REV-8-04)                       |
| P6   | Editor envia anexo, apaga a reserva; editor desfaz                                    | anexo de volta                       | **`files` volta com 0** (REV-8-05)                               |
| P7   | Modelo com itens A e B; troca para C; desfaz                                          | itens A e B                          | **itens ficam `['C']`** (REV-8-06)                               |
| P8   | Viagem pessoal, `PATCH { tagIds: [tag] }`; desfaz                                     | tags voltam a `[]`                   | **tag continua** (REV-8-07)                                      |
| P9   | Viagem de cúpula, editor muda só o nome; desfaz                                       | nome anterior                        | **`before: null`; 409 "O registro não existe mais."** (REV-8-07) |
| P10  | Lançamento do gasto apagado por fora; `updateExpense`                                 | 409 com "recriar"                    | **404 "Lançamento não encontrado."** (REV-8-08)                  |

Também foram confirmados por sonda: o cabeçalho do diário fora da seção (P12: faixa 03–04/03, seção "Notas" adicionada, alargada até 06/03; conteúdo termina `... Notas, texto do dono, Dia 3, Dia 4`), a divergência de status entre detalhe e agenda (P13: detalhe `planning`, feed `ongoing` no mesmo instante), o desfazer da exclusão de viagem em cúpula sem a cúpula da nota (P14: `before: cupola`, `afterDelete: null`, `afterUndo: null`) e a taxa do cliente gravada como `api` (P15: `{ rateScaled: 500_000_000, rateSource: 'api' }` persiste `api`). O dia futuro do gasto de reserva (P11) está fixado no teste existente `travel-reservations.test.ts` (`day: '2027-03-03'`).

## 3. Tabela de achados

| Id       | Prioridade | Título                                                                                                                  | Local (disco)                                                                                                                                                                                               | Estado                                                                                                                                                                                                                                                            |
| -------- | ---------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REV-8-01 | Alta       | Trocar a moeda para BRL mantém a taxa estrangeira manual                                                                | `services/travel-money.ts:1092-1112`; `expense-form.tsx:192-199`                                                                                                                                            | aberto                                                                                                                                                                                                                                                            |
| REV-8-02 | Alta       | Reserva em BRL não entra no previsto e fica sem valor em reais                                                          | `travel/budget.ts:127-140`; `services/travel-trips.ts:895-923`                                                                                                                                              | parcial: o detalhe lê o valor em reais do serviço de reservas (`travel-trips.test.ts`); o previsto usa `reservationBrlCents` (FX1, `travel/budget.test.ts`)                                                                                                       |
| REV-8-03 | Alta       | Editor não gasta/paga com a conta padrão da viagem; `paid` sem escolha de conta                                         | `services/travel-money.ts:517-524,992-1055`; `travel-reservations.ts:986-1014`; `reservation-paid.tsx:37-47`                                                                                                | aberto                                                                                                                                                                                                                                                            |
| REV-8-04 | Alta       | Exclusão de viagem + desfazer perde filhos criados por outro membro                                                     | `travel-itinerary.ts:278`; `travel-checklists.ts:342,358,738`; `entities.ts:1044-1105,1608-1621`                                                                                                            | corrigido (`entities.test.ts`, `travel-checklists.test.ts`); `travel-itinerary.ts:278` corrigido nesta rodada (`travel-trips.test.ts`)                                                                                                                            |
| REV-8-05 | Alta       | Desfazer exclusão de reserva por editor perde os anexos                                                                 | `travel-reservations.ts:195-222,1069`                                                                                                                                                                       | aberto                                                                                                                                                                                                                                                            |
| REV-8-06 | Alta       | Desfazer edição de modelo de checklist perde os itens                                                                   | `travel-checklists.ts:470-530`; `entities.ts` (`travel_checklist_template`)                                                                                                                                 | corrigido (`travel-checklists.test.ts`, `entities.test.ts`)                                                                                                                                                                                                       |
| REV-8-07 | Alta       | Desfazer genérico por ator: tags não voltam, cúpula falha, orçamento e itens idem                                       | `travel-trips.ts:2151-2166,2402-2447`; `core.ts:107-108`; `registry.ts:208-221,258-281`; `travel-money.ts:859-912`                                                                                          | corrigido em `registry.ts`, `core.ts` e `entities.ts` (`entities.test.ts`); `travel-trips.ts` corrigido (`travel-trips.test.ts`: tags, área, meta/conta, cúpula e itens no `travel_trip_edit`); `travel-money.setBudget` usa o retrato `travel_budget_plan` (FX1) |
| REV-8-08 | Alta       | Lançamento sumido: editar/apagar responde 404 e trava o gasto                                                           | `travel-money.ts:1067-1069,1162-1190,1201-1203`; `finance-transactions.ts:1049-1059`                                                                                                                        | aberto                                                                                                                                                                                                                                                            |
| REV-8-09 | Alta       | Gasto de reserva paga nasce com dia futuro; lançamento em mês futuro                                                    | `travel-reservations.ts:986-1014`; `travel-reservations.test.ts:449-462`                                                                                                                                    | aberto                                                                                                                                                                                                                                                            |
| REV-8-10 | Média      | `online` e cache de cotação valem para o primeiro usuário/dono, não o requisitante/pagador                              | `services/index.ts:270-279`; `travel-geocoding.ts:48-50`; `map-proxy.ts:115-118`; `travel-money.ts:725,850-852`                                                                                             | corrigido em `services/index.ts`, `travel-geocoding.ts` e `map-proxy.ts` (`map-proxy.test.ts`, `travel-geocoding.test.ts`, `travel-wiring.test.ts`); a taxa do gasto por pagador fica com a FX4                                                                   |
| REV-8-11 | Média      | "Hoje" do status diverge entre detalhe/lista (fuso do usuário) e agenda (fuso da viagem)                                | `travel-trips.ts:760-762,1120,1778`; `agenda/providers/travel.ts:204-209`                                                                                                                                   | corrigido (`agenda/providers/travel.test.ts`)                                                                                                                                                                                                                     |
| REV-8-12 | Média      | Orçamento duplicado nos dois serviços, meta calculada à mão e sem agregação no banco                                    | `travel-money.ts:729-792`; `travel-trips.ts:1007-1096`; contrato 4.5/4.10/6.9                                                                                                                               | corrigido (`travel-trips.test.ts`, `travel-money.test.ts`): o detalhe usa `travel-money.budget`, a fonte única do orçamento                                                                                                                                       |
| REV-8-13 | Média      | Lista faz N+1 (`pageOf`/`visibleRole`), pagina em memória e o cursor quebra se o item some                              | `travel-trips.ts:775-826,1773-1919`                                                                                                                                                                         | corrigido (`travel-trips.test.ts`)                                                                                                                                                                                                                                |
| REV-8-14 | Média      | Lista mostra só a primeira página (50) e não tem "carregar mais"                                                        | `travel-page.tsx:125-127,194-257`; `api/travel.ts:121,197`                                                                                                                                                  | aberto                                                                                                                                                                                                                                                            |
| REV-8-15 | Média      | Cartão da lista sem destino, próxima reserva e anel; `TravelTrip` não expõe os campos                                   | `travel-list.tsx:9-53`; `contracts/travel.ts:262-284`                                                                                                                                                       | corrigido no contrato e no domínio (`travel-trips.test.ts`, `contracts/src/travel.test.ts`); o cartão fica com a FX4                                                                                                                                              |
| REV-8-16 | Média      | Não há rota nem tela para criar/desvincular a nota do diário                                                            | `contracts/travel.ts:176-203`; `trip-overview.tsx:180-196`                                                                                                                                                  | corrigido no contrato, no domínio e no `PATCH /travel/trips/:id` (`pageId`) (`travel-trips.test.ts`, `apps/server/src/routes/travel.test.ts`); a tela fica com a FX4                                                                                              |
| REV-8-17 | Média      | `remindEnabled` não sai no `TravelTrip` e não há interruptor na viagem                                                  | `contracts/travel.ts:262-284`; `travel-form.tsx`; `trip-overview.tsx`                                                                                                                                       | corrigido no contrato e na saída (`contracts/src/travel.test.ts`, `travel-trips.test.ts`); o interruptor fica com a FX4                                                                                                                                           |
| REV-8-18 | Média      | Diário acrescenta os dias no fim do documento, fora da seção "Diário"                                                   | `travel-trips.ts:405-442`                                                                                                                                                                                   | corrigido (`travel-trips.test.ts`)                                                                                                                                                                                                                                |
| REV-8-19 | Média      | Orçamento e ordem (viagens/fotos) fazem N escritas e N desfazer, não uma                                                | `routes/travel-money.ts:155-169`; `travel-trips.ts:2326-2350`; `travel-photos.ts:316-345`                                                                                                                   | parcial: ordem de viagens e de fotos numa escrita e um desfazer (`travel-trips.test.ts`, `travel-photos.test.ts`); o orçamento usa `setPlan` (FX1, `travel-money.test.ts`)                                                                                        |
| REV-8-20 | Média      | Apagar a viagem não limpa o sino; remover membro não limpa avisos de viagem                                             | `travel-trips.ts:2226-2324`; `cupolas.ts:612-621`                                                                                                                                                           | corrigido (`travel-trips.test.ts`, `reminder-horizon-travel.test.ts`)                                                                                                                                                                                             |
| REV-8-21 | Média      | Desfazer exclusão de viagem em cúpula não restaura a cúpula da nota                                                     | `travel-trips.ts:2310-2315`; `entities.ts:1034-1121`                                                                                                                                                        | corrigido em `entities.ts` (`entities.test.ts`), que já guarda `cupolaId`/`parentId` da nota no retrato                                                                                                                                                           |
| REV-8-22 | Média      | Reserva derivada fora das datas efetivas desaparece do roteiro                                                          | `travel/itinerary.ts:186-224`; `travel-itinerary.ts:247`                                                                                                                                                    | corrigido (`travel/itinerary.test.ts`)                                                                                                                                                                                                                            |
| REV-8-23 | Média      | `remindMinutes: 0` ("sem aviso") produz aviso                                                                           | `reminder-horizon.ts:1193-1203`                                                                                                                                                                             | corrigido (`reminder-horizon-travel.test.ts`)                                                                                                                                                                                                                     |
| REV-8-24 | Média      | Categorias "Viagem" resolvidas por nome, não `name_key`; renomear duplica e quebra o `moveTo`                           | `finance-categories.ts:150-260,765-788`; `schema/finance.ts:101-116`                                                                                                                                        | aberto                                                                                                                                                                                                                                                            |
| REV-8-25 | Média      | Paleta de reserva varre todas as viagens/reservas; `SearchHit` sem `tripId`                                             | `command-menu.tsx:91-111`; `entities.ts:580-593`; `services/search.ts:160-173`                                                                                                                              | corrigido no contrato e no domínio (`search.test.ts`); a paleta (`command-menu.tsx`) fica com a F6                                                                                                                                                                |
| REV-8-26 | Média      | Gasto de viagem não dispara alerta de orçamento do Finanças                                                             | `travel-money.ts:304`; `services/index.ts:402-418`; `finance-transactions.ts:1104-1109`                                                                                                                     | aberto                                                                                                                                                                                                                                                            |
| REV-8-27 | Média      | Extrato sem filtro por viagem; `FinanceTransactionFilters` sem `travel`/`travelTripId`                                  | `api/finance.ts:157-184`; `transactions-page.tsx:134-171`                                                                                                                                                   | aberto                                                                                                                                                                                                                                                            |
| REV-8-28 | Média      | Decisões sem tela: cancelar viagem, ligar meta, recriar lançamento, atualizar gasto da reserva, membros                 | 7.2 × telas reais; `travel-form.tsx`; `trip-budget.tsx`; `trip-header.tsx`; `trip-overview.tsx`                                                                                                             | aberto                                                                                                                                                                                                                                                            |
| REV-8-29 | Média      | Papel não esconde ações (editar/excluir/orçamento/gasto); editor vê apagar foto que o servidor recusa                   | `trip-header.tsx:205-239`; `trip-budget.tsx:65-74`; `expense-list.tsx`; `travel-photos.ts:280`                                                                                                              | aberto                                                                                                                                                                                                                                                            |
| REV-8-30 | Média      | Anexo PDF abre em nova aba, não na moldura do app                                                                       | `reservation-attachment.tsx:131-139`                                                                                                                                                                        | aberto                                                                                                                                                                                                                                                            |
| REV-8-31 | Média      | `LIMITS.travelItineraryItems` (20 000 no cofre) não é aplicado                                                          | `travel-itinerary.ts:211-220`                                                                                                                                                                               | corrigido (`travel-itinerary.test.ts`)                                                                                                                                                                                                                            |
| REV-8-32 | Média      | Importação valida as linhas de viagem, mas não valida dono das FKs de viagem                                            | `vault.ts:239-285,748-1010`                                                                                                                                                                                 | corrigido (`backup.test.ts`)                                                                                                                                                                                                                                      |
| REV-8-33 | Média      | `travel-trips.toReservation` ignora o gasto: `nextReservation` fica velho e "não pago"                                  | `travel-trips.ts:955-994` × `travel-reservations.ts:652-703`                                                                                                                                                | corrigido (`travel-trips.test.ts`): o detalhe usa o mapeador do serviço de reservas                                                                                                                                                                               |
| REV-8-34 | Média      | `assertUndoDestination` sem `travel_cover`/`travel_reservation_file`; `travel_trip_edit` responde 403 em vez de 409     | `entities.ts:2467-2876`; `travel-trips.ts:602-716`                                                                                                                                                          | corrigido (`entities.test.ts`) no switch; `restoreTripEdit` responde 409 e é coberto por `travel-trips.test.ts`                                                                                                                                                   |
| REV-8-35 | Média      | Taxa informada pelo cliente pode ser gravada como `api` e depois sobrescrita                                            | `travel-money.ts:568-577`; `contracts/travel-money.ts:177-201`                                                                                                                                              | aberto                                                                                                                                                                                                                                                            |
| REV-8-36 | Baixa      | Cartão da Início usa o último trecho como destino ("POR" no vez de "LIS")                                               | `travel-trips.ts:1694,1709`; protótipo `embarque/index.html:210`                                                                                                                                            | corrigido (`travel-trips.test.ts`)                                                                                                                                                                                                                                |
| REV-8-37 | Baixa      | Estouro de `MONEY_MAX_CENTS` vira 500 do `CHECK`; `manualRate` aceita BRL ≠ 1                                           | `travel/money.ts:11-26`; `travel-money.ts:1192-1247`                                                                                                                                                        | aberto                                                                                                                                                                                                                                                            |
| REV-8-38 | Baixa      | Mesma regra escrita duas vezes: formatação, categorias de reserva, semente, `defaultReminder`, progresso                | `travel-format.ts:147-163,201-211`; `travel-money.ts:73-83`; `travel/budget.ts:87-96`; `travel-trips.ts:117-126`; `travel-checklists.ts:51-60`; `db/travel-seed.ts:6-15`; `drizzle/0015_travel.sql:362-388` | corrigido em parte (`travel-checklists.test.ts`): a semente usa a fonte única de `packages/db/src/travel-seed.ts`; `DEFAULT_TEMPLATES` de `travel-trips.ts`, categorias de reserva e `defaultReminder` ficam com a FX2/FX4                                        |
| REV-8-39 | Baixa      | Código morto/sem uso: `setChecked`, `travelPhotos.setCover`, tipos de atividade e hooks                                 | `travel-checklists.ts:813-835`; `travel-photos.ts:347-370`; `activity.ts:91-111`; `travel-hooks.ts:305-335`                                                                                                 | corrigido em parte (`travel-checklists.test.ts`): `setChecked` saiu; os tipos de atividade da 3.4 ficam (removê-los quebra `Record<ActivityEntityType, MessageKey>` em `apps/web/src/pages/activity.tsx`, fora desta pista)                                       |
| REV-8-40 | Baixa      | Fake-api não restaura `travel_trip_delete`, `travel_expense_delete` nem `travel_photo`; `no-fixed-colors` no hex antigo | `test/fake-api.ts`; F1/F4/F5                                                                                                                                                                                | aberto                                                                                                                                                                                                                                                            |
| REV-8-41 | Baixa      | Divergências de contrato a atualizar: DELETE devolve `{ok}`, CSP sem `blob:` no worker, `travel_expense_undo`, `$apply` | contrato 5.1/6.4/3.4/5.5 × código                                                                                                                                                                           | aberto                                                                                                                                                                                                                                                            |
| REV-8-42 | Baixa      | `?status=sonho`, filtro "pessoal", ano em UTC e contagem só da página                                                   | `travel-filters.ts:31-33,58-116`; `travel-page.tsx:54-58,126,249-251`                                                                                                                                       | aberto                                                                                                                                                                                                                                                            |
| REV-8-43 | Baixa      | Área/tags não aparecem na visão; viagem sonho do globo/Início nasce sem o formulário de área/tags                       | `trip-overview.tsx`; `travel-form.tsx`; `today-trip.tsx:388-405`; `globe-place-card.tsx:111-117`                                                                                                            | aberto                                                                                                                                                                                                                                                            |
| REV-8-44 | Baixa      | Apagar viagem deixa anexos de reserva e referências de lugar apontando para a viagem apagada                            | `travel-trips.ts:2240-2320`                                                                                                                                                                                 | corrigido na exclusão (`travel-trips.test.ts`); o desfazer precisa levar anexos e vínculos de lugar no retrato de `entities.ts` (FX3)                                                                                                                             |
| REV-8-45 | Baixa      | `travel-form` não edita o fuso da viagem                                                                                | `travel-form.tsx`                                                                                                                                                                                           | aberto                                                                                                                                                                                                                                                            |

## 4. Detalhe dos achados altos

### REV-8-01 — Trocar a moeda para BRL mantém a taxa estrangeira manual

**Onde.** `packages/domain/src/services/travel-money.ts:1092-1112` (ramo `row.rateSource === 'manual'` do `updateExpense`) e o envio do front em `apps/web/src/pages/travel/expense-form.tsx:192-199` (para BRL, `rateFields = {}`).

**Cenário.** Um gasto de `€ 45,00` com taxa manual `6,12` (`brlCents = 27540`) é editado para BRL. O `updateExpense` vê `rateSource = manual` e, como o `PATCH` não manda `rateSource: 'api'`, preserva `row.rateScaled` (`612_000_000`) e recalcula `brlCents` com a taxa estrangeira. A tela manda exatamente esse `PATCH` (moeda BRL sem campos de taxa), então o caminho é o normal, não um caso de borda de API.

**Sonda (P1).**

```ts
const created = await money.createExpense(ctx, tripId, {
  category: 'food',
  description: 'Jantar',
  day: today,
  amountMinor: 4500,
  currency: 'EUR',
  rateScaled: 612_000_000,
  rateSource: 'manual',
});
const changed = await money.updateExpense(ctx, tripId, created.id, created.revision, {
  currency: 'BRL',
});
expect(changed.brlCents).toBe(4500); // falha: 27540
expect(changed.rateScaled).toBe(RATE_SCALE); // falha: 612000000
```

**Correção.** No ramo manual, se `currency !== row.currency` ou se a moeda nova for `BRL`, **não** reutilizar a taxa antiga: chamar `moneyFor` com a moeda nova (BRL devolve `RATE_SCALE`) ou fixar `rateScaled = RATE_SCALE` para BRL. A condição de preservar a manual deve ser `day !== row.day` (data mudou, taxa real continua) **e** `currency === row.currency`; qualquer troca de moeda recalcula. Teste de regressão: moeda BRL com taxa manual antiga e `brlCents === amountMinor`.

### REV-8-02 — Reserva em BRL não entra no previsto e fica sem valor em reais

**Onde.** `packages/domain/src/travel/budget.ts:127-140` (`predictedFromReservations`) e `packages/domain/src/services/travel-trips.ts:895-923` (`brlOf` do detalhe). Os dois filtram as taxas por `currency` e chamam `pickRate`; `travel_rates` nunca tem uma linha BRL (`cachedTravelRate` e `moneyFor` fazem o caso especial, mas esses dois caminhos não).

**Cenário.** Uma hospedagem de `R$ 800,00` pendente, num orçamento sem nenhuma taxa estrangeira, aparece como `previsto = 0` em todas as categorias. No detalhe da viagem, `nextReservation.amountBrlCents` de uma reserva BRL é `null` (a aba de reservas, que usa `cachedTravelRate`, mostra certo). O critério de pronto usa valores em EUR, então o caso BRL passa despercebido.

**Sonda (P2).**

```ts
const result = predictedFromReservations(
  [
    {
      type: 'stay',
      status: 'pending',
      paid: false,
      amountMinor: 80000,
      currency: 'BRL',
      startAt: Date.UTC(2026, 2, 3, 12),
      timeZone: 'America/Sao_Paulo',
    },
  ],
  [],
  '2026-11-22',
);
expect(result.find((line) => line.category === 'stay')?.cents).toBe(80000); // falha: 0
```

**Correção.** Uma função única de conversão de reserva (usada por `predictedFromReservations`, `travel-trips.brlOf` e `travel-reservations.brlOf`) que devolva `RATE_SCALE` para BRL antes de chamar `pickRate`. Não espalhar o `if (currency === 'BRL')` em mais um lugar; é o mesmo defeito que a duplicação de `brlOf` produziu.

### REV-8-03 — Editor não gasta/paga com a conta padrão da viagem; `paid` sem escolha de conta

**Onde.** `travel-money.ts:517-524` (`accountForPayer` recebe `ctx.userId` como dono da conta), `:992-1023` (`createReservationExpense`) e `:1025-1055` (`createReservationExpenseSync`); `travel-reservations.ts:986-1014` (`setPaid`) chama `createReservationExpenseSync` sem conta; `contracts/src/travel.ts:526-529` (`travelReservationPaidInputSchema` só tem `paid`/`baseRevision`); `reservation-paid.tsx:37-47` mostra a conta padrão mas não deixa escolher.

**Cenário.** A viagem é da cúpula "Casa", criada por A com a conta de A (`default_account_id = conta_A`). B é `editor` e cria um gasto sem `accountId` (o formulário usa `trip.defaultAccountId`). `accountForPayer` acha `conta_A` e exige `financeAccounts.userId = B`; responde **404 "Conta não encontrada."**. O mesmo acontece em "Marcar como pago" (`setPaid`), que não aceita `accountId` nenhum. A 2.14 diz que o lançamento é pessoal de quem pagou; a conta precisa ser do pagador, mas o código usa a conta do dono dos dados. É o fluxo central da decisão 16 e do critério de pronto em cúpula.

**Sonda (P3).**

```ts
const trip = trips.create(owner, { name: 'Casa', cupolaId, defaultAccountId: ownerAccount.id });
const expense = await money.createExpense(editor, trip.id, {
  category: 'food',
  description: 'Jantar',
  day: today,
  amountMinor: 5000,
  currency: 'BRL',
});
// falha: NotFoundError Conta não encontrada.
```

**Correção.** `accountForPayer` deve: (a) usar a conta pedida quando ela for do pagador; (b) se a padrão da viagem não for do pagador, cair na **primeira conta viva do pagador** (mesma regra de `create`); (c) aceitar `accountId` opcional em `PUT .../paid` (a 7.6 pede escolher a conta, com a padrão marcada) e passá-lo a `createReservationExpenseSync`. No front, o seletor do diálogo de pagamento e o formulário de gasto devem listar as contas do pagador, não `trip.defaultAccountId` cegamente. Teste de rota: `editor` cria gasto e paga reserva sem `accountId` → 201; com conta do dono → 404; com a própria → 201.

### REV-8-04 — Exclusão de viagem + desfazer perde filhos criados por outro membro

**Onde.** `travel-itinerary.ts:278` grava `userId: ctx.userId` no item; `travel-checklists.ts:342,358,738` grava `userId: ctx.userId` na checklist e nos itens; `entities.ts:1044-1105` monta o retrato da exclusão com `liveChildRows(db, travelItineraryItems, owner, ...)`, `travelChecklists` e `travelChecklistItems` filtrando `user_id = owner` (dono dos dados). `remove` apaga por `trip_id` (sem filtro de dono), então o que o retrato não viu é apagado e não volta.

**Cenário.** A é dona da viagem; B é editor. B cria o item "Jantar" e a checklist "Do editor". A exclui a viagem (permitido, é `owner`) e desfaz. O item e a checklist não voltam: o retrato não os continha. O mesmo vale para `travel_companions` que B ligou (o `user_id` é de B) e para os itens de checklist que B acrescentou numa checklist de A.

**Sondas (P4/P5).**

```ts
const item = itinerary.create(editor, trip.id, { day: '2027-03-04', title: 'Jantar' });
trips.remove(owner, trip.id);
activity.undo(owner, activityOf('travel_trip_delete', trip.id));
expect(itinerary.days(owner, trip.id).days.find((d) => d.day === '2027-03-04')?.items).toHaveLength(
  1,
); // falha: 0

checklists.create(editor, trip.id, { name: 'Do editor' });
trips.remove(owner, trip.id);
activity.undo(owner, activityOf('travel_trip_delete', trip.id));
expect(checklists.list(owner, trip.id).items.map((c) => c.name)).toContain('Do editor'); // falha
```

**Correção.** Duas partes, na mesma regra de posse da 3.1: (1) as linhas filhas de viagem nascem com `user_id = trip.userId` (paradas, itens, reservas, gastos, checklists, itens, fotos, companheiros? companheiro é pessoal — este último não), como já fazem paradas/reservas/gastos/fotos; (2) o retrato de exclusão busca os filhos **por `trip_id`**, não por `user_id` do dono, e o desfazer restaura pelos ids originais. Os companheiros são pessoais: o retrato precisa buscá-los por `trip_id` também, porque a exclusão da viagem os apaga para todos. Teste de rota com usuário sintético: editor cria item/checklist/companheiro, dono apaga e desfaz, tudo volta.

### REV-8-05 — Desfazer exclusão de reserva por editor perde os anexos

**Onde.** `travel-reservations.ts:195-222` (`deleteSnapshot`) filtra `attachments.userId = userId` (o ator); o upload grava `attachments.userId = trip.userId` (`addFile`, `:1152-1162`). `remove` apaga os anexos por `entityType/entityId` (`:1077-1086`), sem filtro de dono.

**Cenário.** B (editor) envia o PDF do bilhete e depois apaga a reserva; o `deleteSnapshot` de B não encontra o anexo (o dono é A), mas o `remove` apaga o anexo mesmo assim. O desfazer restaura a reserva sem o PDF. O mesmo caminho serve para qualquer membro que não seja o dono dos dados.

**Sonda (P6).**

```ts
await reservations.addFile(editor, trip.id, reservation.id, png, 'bilhete.png');
reservations.remove(editor, trip.id, reservation.id);
activity.undo(editor, activityOf('travel_reservation_delete', reservation.id));
expect(reservations.get(owner, trip.id, reservation.id).files).toHaveLength(1); // falha: 0
```

**Correção.** `deleteSnapshot` busca os anexos por `entityType = 'travel_reservation'` e `entityId`, sem `userId` (ou com `trip.userId`), e o desfazer restaura pelos ids; a checagem de acesso continua em `assertUndoDestination` (editor na viagem). Teste de rota: anexo do dono + editor apaga/desfaz → arquivo presente.

### REV-8-06 — Desfazer edição de modelo de checklist perde os itens

**Onde.** `travel-checklists.ts:470-530` (`updateTemplate`): quando `items` vem no `PATCH`, a escrita soft-deleta todos os itens vivos e insere os novos; a atividade usa o tipo `travel_checklist_template`, cujo handler é o **genérico de linha** (`entities.ts`, entidade `travel_checklist_template`) e restaura só a linha do modelo. Não há `travel_checklist_template_apply`/retrato próprio.

**Cenário.** Modelo "Mala" com A e B; o dono troca os itens para C; desfaz. O nome/posição/revisão do modelo voltam, mas A e B continuam apagados e C continua vivo: o desfazer mente. A 2.9 diz "editáveis ... apagados com desfazer, e cada item pode ser editado"; a 3.4 exige o retrato com o que o desfazer precisa.

**Sonda (P7).**

```ts
const tpl = checklists.createTemplate(ctx, {
  name: 'Modelo',
  items: [{ title: 'A' }, { title: 'B' }],
});
checklists.updateTemplate(ctx, tpl.id, tpl.revision, { items: [{ title: 'C' }] });
activity.undo(ctx, activityOf('travel_checklist_template', tpl.id));
expect(
  checklists
    .templates(ctx)
    .items.find((t) => t.id === tpl.id)
    ?.items.map((i) => i.title),
).toEqual(['A', 'B']); // falha: ['C']
```

**Correção.** Handler próprio (como `travel_checklist_apply`) que guarde o modelo **e** os itens (posições e revisions) e, no restore, soft-delete os itens atuais e reescreva os do retrato por id; `assertUndoDestination` confere o dono do modelo. Teste de domínio: editar/desfazer e editar itens/desfazer.

### REV-8-07 — Desfazer genérico por ator: tags não voltam, cúpula falha, orçamento e itens idem

**Onde.** `core.ts:107-108` só ressincroniza a busca quando `spec.snapshot` é `undefined`; o handler genérico de `registry.ts:208-221` faz `where user_id = actor`, e `applySnapshot` (`:258-281`) também filtra `user_id = actor`. `travel-trips.ts:2151-2166` só escolhe `travel_trip_edit` quando há paradas novas ou itens saindo; um `PATCH` só de `tagIds`, nome, status ou fuso usa `travel_trip` genérico. `setArea`/`setGoal`/`setDefaultAccount` (`:2402-2447`) usam `updateRow`, que também é genérico. `travel-money.ts:859-912` (`setBudget`) usa `travel_budget` genérico.

**Cenário A (tags).** Viagem pessoal, `PATCH { tagIds: [x] }`; desfazer. A linha `travel_trips` volta, mas a `taggings` não é tocada (o genérico só restaura a linha). A tag continua. A UI evita o caso porque o formulário manda sempre `stops`, mas a rota 5.1 aceita o subconjunto e a promessa é "desfazer em toda escrita" (I12).

**Cenário B (cúpula).** A é dona dos dados, B é editor. B faz `PATCH { name }`; a atividade guarda `before: null` (o `snapshot` genérico procura `user_id = B` numa linha de A). Desfazer: 409 "O registro não existe mais". O mesmo acontece com `setBudget` (linha de `travel_budgets` é de A) e com um item de roteiro criado por B quando A edita (o `user_id` do item é de B).

**Sondas (P8/P9).**

```ts
trips.update(ctx, trip.id, trip.revision, { tagIds: [tagId] });
activity.undo(ctx, activityOf('travel_trip', trip.id));
expect(trips.get(ctx, trip.id).tagIds).toEqual([]); // falha: [tagId]

trips.update(editor, cupolaTrip.id, cupolaTrip.revision, { name: 'Depois' });
activity.undo(editor, activityOf('travel_trip', cupolaTrip.id)); // falha: 409; before é null
```

**Correção.** Um retrato por entidade/trip que ignore o ator e inclua tudo o que a escrita muda: `travel_trip` com paradas, itens, tags, orçamento? (orçamento é tabela própria) e `travel_budget` com a linha do orçamento; o `assertUndoDestination` continua conferindo o papel atual (ADR 0014). Use `travel_trip_edit` também para `tagIds`/nome/fuso e para `setArea`/`setGoal`, e um retrato próprio para `setBudget`. Teste de domínio: edição de tags desfaz; editor em cúpula desfaz nome e orçamento; após remover o membro, 409.

### REV-8-08 — Lançamento sumido: editar/apagar responde 404 e trava o gasto

**Onde.** `travel-money.ts:1067-1069` e `:1201-1203` só recusam quando `transactionId === null`; não conferem se a linha existe. `finance-transactions.ts:1049-1059` (`travelTransaction`) lança `NotFoundError` quando sumiu. `removeExpense` (`:1167-1169`) chama `deleteTravelTransaction`, que também lança 404 dentro da transação: o gasto não é apagado.

**Cenário.** O lançamento é apagado por fora (importação antiga/restauração; a rota genérica hoje é bloqueada). O dono tenta editar a descrição do gasto: `updateTravelTransaction` responde **404 "Lançamento não encontrado."** em vez do **409** com `details` e a oferta "recriar o lançamento" da 2.7. Se tentar apagar o gasto, o `remove` falha e o gasto fica preso, mesmo sendo o gasto a fonte da verdade. O `recreateTransaction` existe e funciona, mas nenhum caminho chega a ele.

**Sonda (P10).**

```ts
handle.db
  .update(financeTransactions)
  .set({ deletedAt: now })
  .where(eq(financeTransactions.id, expense.transactionId!))
  .run();
await expect(
  money.updateExpense(ctx, trip.id, expense.id, expense.revision, {
    description: 'Jantar 2',
  }),
).rejects.toMatchObject({ code: 'conflict' }); // falha: 404
```

**Correção.** Uma checagem `transactionLive(row.transactionId, row.paidByUserId)` (a função já existe) antes de `updateExpense`/`manualRate` → `ConflictError(TRANSACTION_MISSING_MESSAGE)`; `removeExpense` deve apagar o gasto e **pular** a exclusão do lançamento quando ele já não existe. Teste de rota: apagar o lançamento por fora, `PATCH` → 409 com `code conflict`; `DELETE` → 200 e gasto some; `POST .../transaction` → recria.

### REV-8-09 — Gasto de reserva paga nasce com dia futuro

**Onde.** `travel-reservations.ts:986-1014` usa `day = formatDay(row.startAt, row.timeZone)` e grava o gasto com esse dia; o teste `travel-reservations.test.ts:449-462` fixa `day: '2027-03-03'` para uma reserva de 2027 paga em 2026. `createExpense` recusa dia futuro (`travelExpenseFutureDayIssue`), mas `setPaid` não passa por essa checagem.

**Cenário.** O dono paga hoje o voo de março de 2027. O gasto e o lançamento nascem com `day = 2027-03-03`; o extrato de novembro/2026 não mostra a saída, e o mês de março/2027 já nasce com ela. A 3.1 diz que o dia do gasto é "hoje ou passado (o futuro é recusado)" e a 2.6 diz que o dia do gasto é o dia local do gasto; a cotação é que vem do início da reserva (4.4), não o dia. O teste atual codifica a divergência, então ela não aparece como vermelho.

**Sonda (P11).** O próprio teste de `setPaid` falha se a expectativa for a regra da 3.1:

```ts
const paid = await reservations.setPaid(ctx, tripId, reservationId, true, 1);
const expense = money.listExpenses(ctx, tripId, { limit: 10 }).items[0];
expect(expense?.day).toBe(today()); // falha: '2027-03-03'
expect(expense?.rateDay).toBe('2026-11-22'); // ok (cotação do dia)
```

**Correção.** Separar as duas datas: `day = todayOf(ctx)` (dia local do pagamento, no fuso do usuário) e `rateDay` = dia do início da reserva (ou a cotação disponível mais próxima, como já faz `rateDayFor`). O lançamento passa a cair no mês do pagamento. Se o produto quiser manter o dia da reserva, o contrato 2.6/3.1 e a validação de dia futuro precisam mudar juntos — hoje eles se contradizem.

## 5. Detalhe dos achados médios

### REV-8-10 — `online` e cotação valem para o primeiro usuário/dono, não para quem pede/paga

`services/index.ts:270-279` (`createOnlineChecker`) pega o **primeiro usuário vivo do banco** e devolve o `online` dele; `travel-geocoding.ts:48-50` e `map-proxy.ts:115-118` chamam esse checker sem `ctx` (`_ctx` ignorado). `travel-money.ts:725,850-852` resolve a cotação e grava no cache com `trip.userId`, e `setPaid` usa `resolveMoney` do mesmo jeito. Consequências: o interruptor de um membro desliga a busca/mapa de todos; e o gasto de B usa o cache/interruptor de A (dono da viagem). A 2.13 diz "chave própria do usuário"; a 2.5 diz cache por usuário. Com um usuário só, o defeito fica invisível; a 2.14 prepara a cúpula. Correção: `online: (ctx) => onlineEnabled(db, ctx.userId)` nas dependências de mapa/geocoding, e `moneyFor(ctx, ctx.userId, ...)` para a taxa do gasto (o `user_id` da linha continua o dono dos dados). Teste: dois usuários com `online` opostos; o mapa/geocode de cada um responde conforme o seu; gasto de B grava em `travel_rates(B)`.

```ts
setOnline(owner, false);
setOnline(editor, true);
await expect(geocode.search(editor, 'Sintra')).resolves.toBeDefined(); // falha: 409
await expect(mapProxy.tile(editor, 1, 0, 0)).resolves.toBeDefined(); // falha: 409
```

### REV-8-11 — "Hoje" do status diverge entre detalhe/lista e agenda

`travel-trips.ts:760-762` computa `todayOf(ctx)` no fuso do **usuário** e usa em `toTrip`, `list`, `overview` (`dayNumber`, `todayItems`); a agenda usa `formatDay(ctx.now(), row.timeZone)` (`agenda/providers/travel.ts:204-209`). Com fuso da viagem a leste do usuário, no mesmo instante o detalhe diz `planning` e o feed diz `ongoing` (sonda P13). A 2.1 diz que `time_zone` é o fuso dos dias; o status compara "hoje" com as datas da viagem, então precisa de uma regra só. Correção: `tripToday(ctx, trip) = formatDay(ctx.now(), trip.timeZone)` para status, "Dia N de M" e "roteiro de hoje"; a lista calcula por viagem (não uma vez para todas). Teste com `now = 2026-11-23T01:00Z`, usuário `America/Sao_Paulo`, viagem `Pacific/Kiritimati`, faixa 23–25/11: os dois lados `ongoing`.

### REV-8-12 — Orçamento duplicado, meta calculada à mão e sem agregação no banco

Há dois `budgetOf`: `travel-money.ts:729-792` (bom: `ensureTravelCategories`, nomes em lote, `goals.readMany`) e `travel-trips.ts:1007-1096` (sem `ensure`, nomes um a um, `goalOf` que lê `goalCheckins` e calcula `percent` por conta própria). O detalhe da viagem (`travel-trips`) e a aba Orçamento (`travel-money`) podem mostrar percentuais de meta diferentes; a 4.10 manda usar `goals.readMany`. Além disso, os dois **carregam todos os gastos e reservas** para somar em JS (`travel-money.ts:735-779`), enquanto a 4.5/6.9 pedem agregação no banco e no máximo quatro consultas; `travel-money.budgetOf` ainda faz 1 consulta do pai + 6 das filhas em `ensureTravelCategories` a cada leitura. Correção: um único `budgetOf` em `travel/budget.ts` ou num serviço injetado, com `group by category`/`paid_by_user_id` e `goals.readMany`; `travel-trips` chama o mesmo caminho. Teste: `GET /trips/:id` e `GET /trips/:id/budget` devolvem o mesmo `goal.percent`/`realized` com um gasto e uma meta; e o número de consultas do orçamento não cresce com 20 000 gastos.

### REV-8-13 — Lista faz N+1, pagina em memória e o cursor quebra quando o item some

`travel-trips.ts:1773-1919` carrega **todas** as viagens visíveis, filtra/ordena em JS e só então fatia a página; `toTrip` chama `pageOf` (1 consulta por viagem, `:813`) e a lista chama `visibleRole` (`travelRoleOf` faz 1–2 consultas por viagem de cúpula, `:1913`). O contrato 4.2 diz "uma consulta para a página, uma para paradas, uma para tags e uma para o progresso". O cursor (`:1887-1895`) guarda só o id e reencontra a posição: se a viagem do cursor for apagada entre as páginas, `findIndex` devolve -1 e a rota responde 400 "Cursor inválido" em vez de continuar; se a data de uma viagem mudar, a página pode repetir/pular. Correção: filtros, ordenação e cursor no SQL (chave composta `start_day, position, id`), e `page`/`myRole` resolvidos em lote. Teste de rota: três viagens, `limit=2`, apagar a segunda, pedir a próxima com o cursor → 200 com a terceira, não 400; e contar consultas com 5 viagens de cúpula sem crescer por linha.

```ts
const first = await list(ctx, { limit: 2, sort: 'date' });
await trips.remove(ctx, second.id);
await expect(
  list(ctx, { limit: 2, sort: 'date', cursor: first.nextCursor! }),
).resolves.toBeDefined(); // falha: ValidationError "Cursor de paginação inválido."
```

### REV-8-14 — Lista mostra só a primeira página (50) e não tem "carregar mais"

`api/travel.ts:121,197` fixa `limit = 50`; `useTravelTrips` é `useInfiniteQuery`, mas `travel-page.tsx:125-127` só faz `pages.flatMap` e nunca chama `fetchNextPage`; a contagem (`:249-251`) e a seção "Sonhos" usam `items` carregados. Com 60 viagens, a 51ª não aparece em lugar nenhum, e o `aria-live` anuncia "10 viagens" em vez do total. A 7.3 diz que a lista tem paginação/contagem; o contrato 6.9 permite 500. Correção: botão "Carregar mais" (ou interseção) com `hasNextPage`, e a contagem vem do servidor (campo `total` no `TravelTripList` ou `GET` de contagem). Teste de tela com a `fake-api` semeada com 60 viagens: a 51ª aparece depois de "Carregar mais"; a contagem anuncia 60.

### REV-8-15 — Cartão da lista sem destino, próxima reserva e anel

`travel-list.tsx:9-53` mostra capa, nome, status, datas e contagens de reservas/fotos; a 7.3 exige também **destino** (cidade da primeira parada ou "Sem destino"), **próxima reserva** e o **anel da checklist**. O `TravelTrip` (`contracts/travel.ts:262-284`) não tem `destination`, `nextReservation` nem `checklist`, então o front não tem de onde tirar; o contrato 4.2 manda a lista buscar paradas e progresso de checklist, o que só faz sentido se a saída expuser isso. Correção: estender `TravelTrip` com `destination: {city,country}|null`, `nextReservation: {type,title,startAt,timeZone}|null` e `checklist: {name,checkedCount,itemCount}|null`, preencher na consulta única (paradas e progresso já vêm em lote) e renderizar o cartão. Teste de tela: viagem com Lisboa+Porto, uma reserva e uma Mala 3/12 mostra "Lisboa", o título da reserva e "3 de 12".

### REV-8-16 — Não há rota nem tela para criar/desvincular a nota do diário

`travelTripCreateInputSchema`/`UpdateInput` (`contracts/travel.ts:176-203`) não aceitam `pageId`, e `TravelTripsService` não tem `setPage`; a nota só nasce no `create` e é desvinculada no `remove`. A 2.12 diz "Desvincular não apaga a nota nem o diário; o desfazer religa" e a 7.4 pede "nota/diário (abrir, criar, desvincular)" na visão; a tela (`trip-overview.tsx:180-196`) só abre a nota existente. Cenário: o dono apaga/desvincula a nota (ou a nota está na lixeira) e não consegue criar/religar outra; a visão fica com "Sem nota" permanente. Correção: `pageId: idSchema.nullable().optional()` no `PATCH`, método `setPage` validando página viva, pessoal ou da mesma cúpula, ainda não ligada a outra viagem/projeto/pessoa (2.1), `travel_trip_edit` no retrato, e ações "Criar nota"/"Desvincular" na visão. Teste de rota: desvincular → nota continua viva; desfazer → religa; página de outro dono → 404.

### REV-8-17 — `remindEnabled` não sai no `TravelTrip` e não há interruptor

A coluna existe (2.1), o `PATCH` aceita (`contracts/travel.ts:189`) e o horizonte respeita (`reminder-horizon.ts:1178,1225`), mas a **saída** `TravelTrip` (`:262-284`) e `TravelTripDetail` não têm `remindEnabled`, e `travel-form`/`trip-overview` não têm o controle. O dono nunca vê nem desliga o sino da viagem, que a 7.2 (decisão 17) e a 7.12 exigem configurável. Correção: incluir `remindEnabled` no `TravelTrip` e no cartão/detalhe (switch com texto, "Sino desta viagem"), chamando o `PATCH` existente. Teste de tela: desligar o sino some do painel para uma reserva futura, sem afetar outra viagem.

### REV-8-18 — Diário acrescenta os dias no fim do documento, fora da seção "Diário"

`ensureDiary` (`travel-trips.ts:405-442`) acha o índice do cabeçalho "Diário" mas, para cada dia novo, faz `content.push(dayHeading(...))` — append no fim do **documento**, não no fim da seção. Se o dono escreveu uma seção depois do Diário (por exemplo "Notas"), os dias novos entram depois dela. Sonda P12 (faixa 03–04/03, seção "Notas" adicionada, alargada até 06/03) devolve `Diário, Dia 1, Dia 2, Notas, texto do dono, Dia 3, Dia 4`. A 2.12 diz "no fim da seção Diário" e "nunca reescreve o texto do dono". Correção: inserir os cabeçalhos antes do próximo `heading` nível 1 (ou no fim do documento se o Diário for a última seção), preservando o conteúdo do dono. Teste de domínio: documento com `Diário` + `Notas`; alargar datas; os dias ficam entre `Dia 2` e `Notas`.

### REV-8-19 — Orçamento e ordem fazem N escritas e N desfazer, não uma

`routes/travel-money.ts:155-169` chama `setTotal` e depois `setBudget` para cada categoria: sete `core.mutate`/atividades separadas. Se uma categoria falhar no meio (corrida/limite), total e anteriores já commitados — transação parcial. `travel-trips.ts:2326-2350` e `travel-photos.ts:316-345` fazem `core.mutate` dentro do loop só para as linhas que mudaram: reordenar 3 viagens gera 3 atividades e o desfazer volta uma por vez. A 2.1 diz "a ordem inteira num mutate só" e a 2.6 trata o orçamento como uma escrita. Correção: `core.mutate` único por operação com um retrato do conjunto (total+categorias; posições antigas/novas), `core.transaction` para a escrita e um desfazer que restaure tudo. Teste de rota: `PUT /budget` gera **uma** entrada de atividade e, ao desfazer, total e seis categorias voltam; reordenar 3 viagens gera uma e desfaz as três.

### REV-8-20 — Apagar viagem não limpa o sino; remover membro não limpa avisos de viagem

`travelTrips.remove` (`travel-trips.ts:2226-2324`) não chama `clearPendingForItemEverywhere('travel_reservation', ...)`; as reservas são apagadas e o lembrete fica pendente até o próximo horizonte (que o remove no reconcile, `reminder-horizon.ts:1342-1353`). A 2.15/2.14 pedem limpeza imediata de todos ao editar/apagar reserva/viagem. `cupolas.removeMember` (`cupolas.ts:612-621`) só limpa `project`/`project_milestone`, nunca `travel_reservation`; o membro removido mantém o aviso até o horizonte. Correção: injetar o `reminders` no `TravelTripsService` e chamar `clearPendingForItemEverywhere` para as reservas no `remove`; em `removeMember`, limpar `travel_reservation` das reservas das viagens daquela cúpula para o usuário. Teste de rota: reserva futura gera lembrete; apagar a viagem → painel vazio na hora (sem rodar horizonte); remover membro → idem para ele.

### REV-8-21 — Desfazer exclusão de viagem em cúpula não restaura a cúpula da nota

`remove` faz `pages.cupolaId = null` (`travel-trips.ts:2310-2315`) para desvincular a nota, e o retrato de exclusão (`entities.ts:1034-1121`) não inclui a linha da página. O `travel_trip_delete` restaura a viagem com `pageId`, mas a nota continua pessoal (sonda P14: `before: cupola`, `afterDelete: null`, `afterUndo: null`). Numa cúpula, o desfazer devolve a viagem, mas os outros membros perdem o diário. A 2.12 diz que desvincular não apaga a nota; a 2.14 diz que a nota acompanha o papel. Correção: o retrato guarda `pages.cupolaId`/`parentId` e o restore devolve a cúpula (e o `assertUndoDestination` confere que a página não foi religada a outra viagem). Teste de domínio: excluir/desfazer viagem de cúpula e ler a página como outro membro.

### REV-8-22 — Reserva derivada fora das datas efetivas desaparece do roteiro

`groupByDay` (`travel/itinerary.ts:186-224`) só distribui reservas nos dias de `days` (os dias efetivos); reserva com dia local fora da faixa não entra em `days` nem em "Sem dia". Cenário: viagem Lisboa 03–09/03 e voo às 23:00 de 02/03 (chegada na véspera); o item derivado some do roteiro, embora a 2.3/3.4 digam que "cada reserva aparece automaticamente como item do roteiro no dia certo" e o derivado seja projetado na leitura. Correção: incluir um grupo extra para cada dia de reserva fora da faixa (somente leitura, com selo), ou mandar o derivado para "Sem dia" com aviso "fora das datas"; documentar na 2.2. Teste de domínio: `groupByDay(items, reservations, ['2027-03-03'...])` com reserva em 02/03 → item presente num grupo 02/03 (ou "Sem dia"), não ausente.

### REV-8-23 — `remindMinutes: 0` ("sem aviso") produz aviso

`reminder-horizon.ts:1193-1203` faz `row.remindMinutes ?? padrão`; `0` não é nulo, então `dueAt = startAt - 0` e o aviso é criado. A 3.1 define `0 = sem aviso`; a 2.3 diz nulo usa o padrão. Cenário: reserva com `remindMinutes: 0` ainda aparece no sino na hora do início. Correção: `if (minutes === 0) continue;` antes de montar `DesiredReminder`. Teste de horizonte: reserva com 0 não entra em `desired`; com nulo entra 24 h/3 h.

### REV-8-24 — Categorias "Viagem" resolvidas por nome, não `name_key`

`ensureTravelCategories`/`travelCategoryId` (`finance-categories.ts:150-260`) procuram pai e filhas por `name = 'Viagem'/'Transporte'...`; `finance_categories` não tem `name_key` (`schema/finance.ts:101-116`). A 2.7 diz "resolvidas por name_key sob o pai" e permite renomear. Cenário: o dono renomeia "Transporte" para "Voos"; o próximo gasto de transporte cria uma **segunda** "Transporte" e o gasto novo vai para ela. Se renomear "Viagem", `travelParentOf` devolve `undefined`, `ensure` cria um segundo pai e o guard do `moveTo` (`:765-788`) recusa mover lançamento de viagem para a árvore renomeada. Correção: coluna/key estável (`name_key` ou `system_key`) nas categorias de sistema, semeada com as filhas, e todas as buscas por key; ou uma tabela `travel_category_map`. Teste de domínio: renomear a filha e criar outro gasto → uma só categoria; renomear o pai → o `moveTo` para uma filha continua permitido.

### REV-8-25 — Paleta de reserva varre todas as viagens; `SearchHit` sem `tripId`

`command-menu.tsx:91-111` (`travelReservationDestination`) pagina **todas** as viagens (50 por vez) e, para cada uma, baixa **todas** as reservas até achar o id; com 500 viagens × 100 reservas, a paleta dispara centenas de requisições ao abrir uma reserva. A 7.12 diz que o Ctrl+K abre a reserva na viagem certa; o hit já sabe o `entityId`, mas não o `tripId`. `travelReservationSearchDoc` (`entities.ts:580-593`) também não indexa companhia/número que a 3.4 pede. Correção: incluir `tripId` (e talvez `tripName`) no `SearchHit` de `travel_reservation` — `stillVisible` já consulta a reserva e a viagem —, usar `hit.tripId` no `hitDestination` e apagar a varredura; incluir `airline`/`flight_number` no documento. Teste de rota de busca: hit de reserva traz `tripId`; teste da paleta: uma requisição, sem `listTravelTrips`.

### REV-8-26 — Gasto de viagem não dispara alerta de orçamento do Finanças

`travel-money.ts:304` cria o serviço de Finanças com `createFinanceTransactionsService(core)` **sem** `onExpenseChanged`; a fiação principal (`services/index.ts:402-418`) passa `financeBudgets.checkBudgetAlerts` para transações/recorrências/importação. `createTravelTransaction`/`updateTravelTransaction`/`deleteTravelTransaction` não chamam `notifyExpense`. Cenário: um gasto de viagem na categoria "Viagem" estoura o orçamento do mês e nenhum alerta da fase 5 é criado/atualizado; um lançamento comum na mesma categoria cria. A 2.7 diz que o lançamento de viagem é o mesmo lançamento; a I3 exige o comportamento de Finanças. Correção: criar o serviço de Finanças com o mesmo callback (injetar `finance` em `createTravelMoneyService` depois de `financeBudgets` existir) e chamar o alerta em criar/editar/apagar. Teste de rota: orçamento de "Viagem" apertado, criar gasto de viagem → alerta aparece como no lançamento comum.

### REV-8-27 — Extrato sem filtro por viagem; `FinanceTransactionFilters` sem `travel`

A 2.7 pede o filtro por viagem (`travelTripId`) na tela; `transactions-page.tsx:134-171` cria um `useTravelTransactions` local só com `travel=1`, e `api/finance.ts:157-184` (`FinanceTransactionFilters`/`transactionQuery`) não tem `travel` nem `travelTripId`. O servidor aceita os dois (5.1/4.10), mas o cliente não os expõe; o workaround duplica a consulta e o tipo `transactions` vira união de dois `useInfiniteQuery`. Correção: acrescentar `travel?: boolean` e `travelTripId?: string` a `FinanceTransactionFilters` e ao `transactionQuery`, passar no hook existente e apagar `useTravelTransactions`; na tela, um `Select` de viagem quando "Viagens" está ligado (lista de viagens). Teste de API: `listFinanceTransactions({ travelTripId })` envia o parâmetro; teste de tela: escolher a viagem filtra e os totais vêm do servidor.

### REV-8-28 — Decisões sem tela (7.2)

A tabela "decisão → telas" foi conferida linha a linha (seção 6). Faltam telas/ações que o contrato exige:

- **Cancelar/descancelar viagem** (decisão 2; 2.1): `travel-form` não tem `status`, `trip-header` não tem ação; o `PATCH { status }` existe, mas nenhuma tela o usa. Sem isso, o status "cancelada" só nasce por API.
- **Ligar/desligar a meta** (decisão 8; 2.7/I5): `useSetTravelTripGoal` (`travel-hooks.ts:317`) não é usado por nenhuma tela; `trip-budget` só exibe a meta ligada.
- **"Recriar o lançamento"** (2.7): `recreateTravelExpenseTransaction` existe no cliente (`travel-money.ts:131`) e nenhuma tela oferece a ação; a 2.7 diz que a tela oferece quando o lançamento sumiu.
- **"Atualizar o gasto para o novo valor"** (2.6): editar a reserva paga não reescreve o gasto (certo), mas não há ação explícita na tela para atualizar o gasto; o gasto fica com o valor antigo sem caminho.
- **Membros da cúpula em leitura no detalhe** (decisão 16; 7.2): `trip-header` mostra só o nome da cúpula; não há lista de membros, embora a tabela peça "membros em leitura no detalhe".

Correção: um teste de tela por ação (o botão/link existe e chama a rota), no molde da 7.2; as rotas de status/goal/recriação já existem. A ação de atualizar o gasto precisa de uma rota/serviço explícito (`PATCH` do gasto com o valor da reserva, `baseRevision` e retrato) — hoje só dá para fazer à mão na aba Orçamento.

### REV-8-29 — Papel não esconde ações; editor vê apagar foto que o servidor recusa

`trip-header.tsx:205-239` mostra Editar e Excluir para qualquer papel (viewer/editor levam 403); `trip-budget.tsx:65-74` mostra "Editar orçamento" e `expense-list.tsx` mostra criar/editar/apagar gasto sem `canEdit`; as abas de roteiro/checklists/reservas/fotos já usam `trip.myRole === null || trip.myRole !== 'viewer'` (ex.: `trip-itinerary.tsx:134`). Além disso, `travel-photos.ts:280-282` exige **owner** para apagar qualquer foto, mas a tela mostra o botão para editor (`canEdit`); a 2.14 diz que o owner apaga foto **de outro**, o que implica o editor apagar a própria. Sem coluna de quem enviou (3.1), o servidor não consegue distinguir. Correção: usar `myRole` nas ações do cabeçalho/orçamento/gastos (owner para excluir a viagem e trocar conta; editor+ para editar), e decidir a foto: ou `uploaded_by_user_id` na `travel_photos` (editor apaga a própria, owner qualquer), ou o contrato muda para "só owner apaga". Teste de tela: sessão viewer não vê "Excluir"/"Editar orçamento"; editor vê apagar a própria foto.

### REV-8-30 — Anexo PDF abre em nova aba

`reservation-attachment.tsx:131-139` usa `<a href="/api/v1/files/:id" target="_blank">` para todo anexo. A 2.3/6.5 diz que o PDF abre **na moldura do próprio app** com CSP `sandbox` sem scripts e `X-Frame-Options: SAMEORIGIN`; a fase 1 tem o visualizador. Abrir em nova aba funciona, mas foge da regra de conteúdo hostil e do desenho. Correção: usar o visualizador de PDF da fase 1 (iframe/rota de prévia) para `mime = application/pdf`; manter `target="_blank"` só para o que não é PDF (se o contrato permitir). Teste de tela: anexo PDF abre em `<iframe>`/diálogo do app, não em nova aba.

### REV-8-31 — `LIMITS.travelItineraryItems` (20 000) não é aplicado

`travel-itinerary.ts:211-220` só checa `travelItineraryItemsPerTrip` (1 000); o teto global de 20 000 no cofre (5.8/6.9) não aparece em nenhum lugar (`LIMITS.travelItineraryItems` não tem uso). Cenário: 21 viagens com 1 000 itens cada passam; o banco cresce além do teto prometido. Correção: contar por `user_id` no `create` (como `travelExpenses`) e responder 409. Teste de domínio: 20 000 itens e o próximo `create` → 409.

### REV-8-32 — Importação não valida dono das FKs de viagem

`vault.ts:220-237` valida as 14 tabelas e `validateTravel*Row` valida listas/dias/moedas/faixas, mas `IMPORT_OWNER_REFERENCES` (`:239-285`) não ganhou nenhuma referência de viagem. Um `data.json` pode ligar `travel_stops.trip_id` a uma viagem de outro usuário, `travel_expenses.account_id` a conta alheia, `travel_itinerary_items.trip_id` etc.; o SQLite aceita a FK e o dono não é conferido. A 3.3 diz "valida ... FKs do mesmo dono". Correção: acrescentar `{child:'travel_stops', column:'trip_id', parent:'travel_trips'}`, o mesmo para itens/reservas/gastos/orçamentos/checklists/fotos/lugares/companheiros, `account_id`→`finance_accounts`, `transaction_id`→`finance_transactions`, `file_id`→`files`, `person_id`→`people`, `page_id`/`goal_id`/`life_area_id`→ seus pais. Teste de importação: linha de viagem de outro dono → `ValidationError`; linha correta → importa.

### REV-8-33 — `travel-trips.toReservation` ignora o gasto

O detalhe da viagem mapeia `nextReservation` com `travel-trips.ts:955-994`, que lê `amountMinor`/`amountBrlCents`/`paid`/`paidExpenseId` **da reserva**; a aba de reservas usa `travel-reservations.ts:652-703`, que lê o gasto (`amountMinor`, `brlCents`, `paid || expense`). Depois de editar o valor do gasto (ou pagar), a visão geral mostra o valor antigo e "não pago", enquanto a aba mostra o novo/pago. A 2.3 diz que o valor da reserva passa a ser lido do gasto para não divergir. Correção: um único mapeador `toReservation` (no serviço de reservas ou num módulo compartilhado) usado pelos dois; `travel-trips` injeta o serviço de reservas ou importa o mapeador. Teste de serviço: pagar/editar o gasto e comparar `get(trip).nextReservation` com `reservations.list`.

### REV-8-34 — `assertUndoDestination` sem `travel_cover`/`travel_reservation_file`; `travel_trip_edit` responde 403

O switch de `entities.ts:2467-2876` cobre `travel_reservation_delete`/`paid` (S acrescentou no disco), gastos, foto, checklist, roteiro e exclusão de viagem, mas **não** tem `travel_cover` nem `travel_reservation_file`; os dois handlers restauram sem conferir o papel atual. Um membro removido da cúpula ainda pode desfazer a troca de capa/remoção de anexo e alterar a viagem. `travel_trip_edit` não está no switch e seu restore (`travel-trips.ts:602-716`) chama `assertRole`, que lança **403** quando o ator perdeu o papel, enquanto a 2.14 diz que a divergência responde **409**. Correção: cases para `travel_cover`/`travel_reservation_file` conferindo `travelRoleOf(editor)` e a coerência (viagem viva, arquivo não reaproveitado); no `restoreTripEdit`, converter a falta de papel em `ConflictError` (ou passar pelo `assertUndoDestination`). Teste de domínio: remover o membro e desfazer capa/anexo → 409; desfazer edição de viagem → 409 (não 403).

### REV-8-35 — Taxa do cliente pode ser gravada como `api` e depois sobrescrita

`travelExpenseCreateInputSchema`/`UpdateInput` aceitam `rateSource: 'api'` junto com `rateScaled` (`contracts/travel-money.ts:177-201`), e `moneyFor` (`travel-money.ts:568-577`) apenas faz `input.rateSource ?? 'manual'`; um cliente manda `{ rateScaled: 500_000_000, rateSource: 'api' }` e a linha nasce `api` (sonda P15). Depois, um `PATCH` de data (`row.rateSource !== 'manual'`) chama a rede e sobrescreve a taxa informada, contrariando a 2.5 ("a manual nunca é sobrescrita"). Correção: quando `rateScaled` vem do cliente, forçar `rateSource = 'manual'` (o `api` só nasce de `resolveRate`), ou recusar `rateSource: 'api'` no schema de entrada. Teste de rota: `POST` com taxa e `rateSource:'api'` → 400 ou `rateSource manual`; `PATCH` de dia não chama o cliente.

## 6. Auditoria da 7.2 (decisão → telas)

| Decisão                                | O que o contrato pede                                                      | Estado no código                                                                                                                                              |
| -------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Viagem                              | lista, nova, visão (capa, área, tags, nota, paradas), fotos (capa)         | **parcial**: capa/nome/paradas/nota na visão; **área e tags só no diálogo de edição**; nota não cria/desvincula (REV-8-16/43)                                 |
| 2. Status                              | lista, detalhe, Início, calendário; sonho em `?status=sonho`               | **parcial**: selos e calendário ok; **sem cancelar/descancelar** (REV-8-28); `?status=sonho` não é aceito, só `dream` (REV-8-42)                              |
| 3. Roteiro                             | aba roteiro, dias, Sem dia, arrastar, Mover para, desfazer                 | atende (F3)                                                                                                                                                   |
| 4. Reservas                            | lista, diálogo por tipo, anexos, pago, detalhe, derivado                   | atende no essencial; **pago sem escolher conta** (REV-8-03) e atualizar gasto sem tela (REV-8-28)                                                             |
| 5. Agenda                              | calendário com fonte Viagens, faixa, reservas, itens                       | atende; status "hoje" divergente (REV-8-11)                                                                                                                   |
| 6. Câmbio                              | campos de valor/moeda/cotação no gasto/reserva, aviso de outro dia         | atende no essencial; BRL/previsto (REV-8-02), troca de moeda (REV-8-01)                                                                                       |
| 7. Orçamento                           | aba orçamento, planejado × previsto × realizado, total, falta, quem pagou  | atende visualmente; fonte duplicada (REV-8-12)                                                                                                                |
| 8. Finanças                            | selo, valor original, filtro Viagens, leitura, categorias, meta, orçamento | **parcial**: selo/leitura ok; **filtro por viagem ausente** (REV-8-27), **meta sem tela** (REV-8-28), alerta de orçamento (REV-8-26)                          |
| 9. Globo                               | quero conhecer, por onde andei, mapa da viagem, cartão, pino               | atende (F5)                                                                                                                                                   |
| 10. Recursos online                    | Ajustes, globo contorno, Abrir no mapa                                     | atende na tela; interruptor global no servidor (REV-8-10)                                                                                                     |
| 11. Checklists                         | aba, modelos, aplicar modelo, virar tarefa                                 | atende; desfazer de modelo (REV-8-06), reordenar/renomear sem desfazer (baixa)                                                                                |
| 12. Documentos                         | nenhuma                                                                    | atende                                                                                                                                                        |
| 13. Diário, fotos, lugares             | visão (diário), fotos, lugares                                             | **parcial**: diário só abre (REV-8-16); fotos/lugares ok                                                                                                      |
| 14. Quero conhecer/Por onde andei      | listas, globo, contagem, linha do tempo                                    | atende                                                                                                                                                        |
| 15. Pessoas                            | companheiros na visão, bloco no detalhe da pessoa                          | atende                                                                                                                                                        |
| 16. Cúpula                             | seletor em nova/filtro, membros em leitura, quem pagou                     | **parcial**: seletor/quem pagou ok; **membros não aparecem** (REV-8-28); papéis não escondem ações (REV-8-29); conta/pagamento (REV-8-03)                     |
| 17. Início/Ctrl+K/sino/modelo/projetos | cartão, paleta, sino, modelo                                               | **parcial**: cartão/paleta/sino ok; **sem interruptor do sino** (REV-8-17); paleta de reserva N+1 (REV-8-25); cartão da Início usa o último trecho (REV-8-36) |
| 18. Processo                           | esta tabela e a seção 9                                                    | atende                                                                                                                                                        |
| 19. Testes sem rede                    | fakes cobrem cotação/busca/globo                                           | atende                                                                                                                                                        |

## 7. Pendências das pistas, classificadas

| Pendência                                                                                                                 | Classificação                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A3: handlers dedicados em `travel_expense`/`travel_expense_delete`, sem `travel_expense_undo`                             | **não é achado**: os dois restauram gasto+lançamento e o tipo existe na lista da 3.4. O nome `travel_expense_undo` do contrato é que está desalinhado; atualizar o texto (REV-8-41). |
| A3: `travel_trip` (edição) e `travel_checklist` usam undo genérico                                                        | **achado**: REV-8-07 (genérico por ator + tags). `travel_checklist` genérico é código morto (REV-8-39); o serviço usa `travel_checklist_apply`.                                      |
| A3: lembretes de reserva não entram no retrato                                                                            | **não é achado**: o horizonte reconcilia (`reminder-horizon.ts:1342-1353`). Mas apagar a viagem/remover membro não limpa na hora: REV-8-20 (média).                                  |
| F1: formas fixadas (companions, `{taskId}`, `{ok}`, `TravelTripDetail`, sem cursor em places, `TravelChecklist.revision`) | **não é achado**; a única divergência é o `DELETE` que o contrato diz "devolve o impacto" e a rota devolve `{ok}` (REV-8-41, baixa).                                                 |
| B6: cache em `<dataDir>/map-cache`, `{fetch}`, verificador online                                                         | **não é achado**; o verificador é global por primeiro usuário (REV-8-10, média).                                                                                                     |
| F2: item da lista sem destino/próxima reserva/anel                                                                        | **achado**: REV-8-15 (média).                                                                                                                                                        |
| F2: filtro "pessoal" de cúpula ausente                                                                                    | **achado**: REV-8-42 (baixa).                                                                                                                                                        |
| F2: diário só abre nota existente; sem rota/sela de criar/desvincular                                                     | **achado**: REV-8-16 (média).                                                                                                                                                        |
| F2: toggle `remindEnabled` ausente                                                                                        | **achado**: REV-8-17 (média).                                                                                                                                                        |
| F2: fake-api não restaura `travel_trip_delete`                                                                            | **achado**: REV-8-40 (baixa, ferramenta de teste).                                                                                                                                   |
| F2: placeholders de F3/F4/F5                                                                                              | **não é achado**: as abas já usam os componentes reais (`trip-page.tsx`).                                                                                                            |
| B2 follow-up: `travel_trip_edit` em tipos/rótulos/pt-BR                                                                   | **não é achado**: presente (`activity.ts:91-111`, `activity.tsx:126-145`, pt-BR).                                                                                                    |
| B4: fiação/rotas de companions/places/photos/checklists/people.trips                                                      | **não é achado**; todas as rotas existem hoje.                                                                                                                                       |
| B4: `travel_photos` sem coluna de quem enviou; apagar só owner                                                            | **achado**: REV-8-29 (média) — o editor não apaga a própria foto.                                                                                                                    |
| B4: servir foto de cúpula por `GET /files/:id`                                                                            | **não é achado** no caminho funcional; a rota resolve por membro (S está auditando a impersonação).                                                                                  |
| F4: filtro por viagem na tela                                                                                             | **achado**: REV-8-27 (média).                                                                                                                                                        |
| F4: "recriar lançamento" sem tela                                                                                         | **achado**: REV-8-28 (média).                                                                                                                                                        |
| F4: `FinanceTransactionFilters` sem travel/travelTripId                                                                   | **achado**: REV-8-27 (média).                                                                                                                                                        |
| F4: fake-api não restaura `travel_expense_delete`                                                                         | **achado**: REV-8-40 (baixa).                                                                                                                                                        |
| B3: tipos de atividade `travel_reservation_paid`/`file`                                                                   | **não é achado**: estão em `ACTIVITY_ENTITY_TYPES` e com rótulo.                                                                                                                     |
| B3: `setPaid`/gasto async; `paid:true` em POST/PATCH → 400; gasto de membro usa conta/árvore do pagador                   | **parcial**: `paid:true` 400 e árvore do pagador ok; **conta do pagador não** (REV-8-03, alta). `services.test` passa.                                                               |
| F3: `PUT paid` sem escolha de conta                                                                                       | **achado**: REV-8-03 (alta).                                                                                                                                                         |
| F3: "Nova checklist" usa POST com `templateId`, `/apply` sem uso                                                          | **não é achado**: a 5.5 permite criar de um modelo; a rota `/apply` extra é baixa (REV-8-39).                                                                                        |
| F3: anexo PDF em nova aba                                                                                                 | **achado**: REV-8-30 (média).                                                                                                                                                        |
| F3: renomear/reordenar checklist e modelo sem desfazer                                                                    | **achado baixo**: o servidor registra; a tela não oferece desfazer (REV-8-39, item de limpeza de UI).                                                                                |
| F5: CSP mínima `worker-src 'self'` sem `blob:`                                                                            | **não é achado**: a F5 provou o worker por asset; é mais restritivo que o contrato. Atualizar a 6.4 (REV-8-41).                                                                      |
| F5: fake-api não restaura `travel_photo` no undo                                                                          | **achado**: REV-8-40 (baixa).                                                                                                                                                        |
| F5: `no-fixed-colors` falha no hex antigo do fake-api                                                                     | **achado**: REV-8-40 (baixa, pré-existente da F1).                                                                                                                                   |
| F6: `SearchHit` da reserva sem `tripId`; paleta faz N requisições                                                         | **achado**: REV-8-25 (média).                                                                                                                                                        |
| F6: `/viagens/quero-conhecer?lugar=` depende da F5                                                                        | **não é achado**: a wishlist consome `params.get('lugar')` (`wishlist-page.tsx:33`).                                                                                                 |

## 8. Regressão de fases anteriores

- **Finanças**: 409 na edição/exclusão de lançamento de viagem, 409 ao apagar conta com gasto, guarda do `moveTo` de categoria, meta apagada limpando a viagem e área apagada limpando só a ligação estão implementados e verdes. O que falta é o **alerta de orçamento** (REV-8-26) e o **filtro por viagem** (REV-8-27). `finance-categories` por nome também afeta a fase 5 depois de renomear (REV-8-24).
- **Pessoas**: `GET /people/:id/trips` filtra `travel_companions.user_id` do ator e a visibilidade da viagem, sem interação/cadência; o detalhe da pessoa ganhou o bloco. Sem achado.
- **Agenda**: o provedor `travel` entra depois de `people`, respeita `budget.limit`, sonho/cancelada fora, e o item derivado não é linha; o "hoje" é o único desalinhamento (REV-8-11).
- **Sino**: o horizonte cria/limpa por membro e a remoção do membro é coberta pelo horizonte; a limpeza imediata e o `remindMinutes: 0` faltam (REV-8-20/23).
- **Busca**: `stillVisible` confere viagem/reserva/lugar; a reserva perde `tripId` na saída (REV-8-25).
- **Exportação/backup**: migração/export/import verdes; a validação de dono das FKs novas falta (REV-8-32). `fileHasLiveReference` conta foto e capa; apagar viagem deixa anexos de reserva (REV-8-44).
- **`services.test.ts`/preferências**: passa (B7 já fechou o `DEFAULT_SETTINGS.online`).
- **Comentários**: nenhum comentário novo no diff (`git diff | Select-String '^\+\s*(//|/\*)'` vazio); resta só `scan-secrets: allow` já existente. Sem achado.

## 9. Comandos e resultado

| Comando                                                                                                                                                                                  | Resultado                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `npx tsc -p tsconfig.json --noEmit`                                                                                                                                                      | ok, sem saída                                 |
| `npx tsc -p tsconfig.web.json --noEmit`                                                                                                                                                  | ok, sem saída                                 |
| `npx vitest run packages/domain/src/travel packages/domain/src/services/{travel-money,travel-reservations,travel-itinerary}.test.ts`                                                     | ok: 11 arquivos, 114 testes                   |
| `npx vitest run packages/domain/src/services/{travel-trips,travel-checklists,travel-wiring,finance-transactions,services}.test.ts`                                                       | ok: 5 arquivos, 109 testes                    |
| `npx vitest run packages/domain/src/services/{finance-categories,finance-accounts,goals,life-areas-travel,people-trips,settings-online,reminder-horizon-travel,agenda,exporter}.test.ts` | ok: 9 arquivos, 116 testes                    |
| `npx vitest run apps/server/src/routes/{travel,travel-money,travel-reservations,travel-places,map,travel-integration}.test.ts`                                                           | ok: 6 arquivos, 28 testes                     |
| `npx vitest run apps/server/src/routes/travel-security.test.ts apps/server/src/security.test.ts`                                                                                         | ok: 2 arquivos, 126 testes                    |
| `npx vitest run packages/db/src/{migrate,export}.test.ts packages/domain/src/{backup,vault}.test.ts`                                                                                     | ok: 4 arquivos, 87 testes                     |
| sondas P1–P10 e P12–P15 (tsx, banco temporário)                                                                                                                                          | 14 falhas esperadas, cada uma um achado acima |

A suíte inteira, `npm run build` e o e2e não foram rodados (fora do combinado; o disco estava sendo editado por S/F7).

## 10. O que deixei de fora, de propósito

- **Correções de código**: a tarefa desta pista proíbe editar produto; todas as correções estão descritas para as pistas donas (B2/B3/B4/B7/C/F3/F4/F5/F6) ou para uma rodada de fechamento.
- **CSP/`worker-src` e o repasse de mapa**: a S está auditando; aqui só registrei a divergência de texto (REV-8-41).
- **Medição de performance (M)**: os N+1 e a agregação do orçamento estão descritos; não medi p95 (não é o papel da R).
- **`no-fixed-colors`**: a falha no `fake-api.ts` é pré-existente da F1; não mexi.
- **Comentários**: nenhum novo; não há o que limpar.

## 11. Nota de posse

Não editei nenhum arquivo além deste relatório. As pistas que estavam escrevendo no disco no momento da revisão: **S** (`packages/domain/src/entities.ts`, `services/search.ts`, `services/map-proxy.ts`, testes de segurança) e **F7** (`apps/web/src/router.test.tsx`, `apps/web/src/shell/app-shell.test.tsx`, `apps/web/src/test/fake-api.ts`). Se as linhas citadas mudarem, os nomes de função e os trechos de código continuam válidos. O arquivo `.tmp-probe/web-run-mw8.txt` que restou na pasta temporária não é desta pista e foi preservado.
