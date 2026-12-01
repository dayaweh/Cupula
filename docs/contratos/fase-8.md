# Contrato da fase 8 — Viagens

Status: fechado em 22/11/2026. As 19 decisões do dono estão na seção 11 e não se reabrem.

Fonte: seção 4.8 do pedido original ("Viagens"), decisão 10 do `PROGRESSO.md` (áreas integradas), ADR 0013 (Finanças, com o câmbio adiado para esta fase), ADR 0014 (cúpulas e papéis, que obriga toda área a dizer se pode morar numa cúpula), ADR 0015 (Pessoas, molde dos companheiros e da foto cifrada), contratos das fases 1 (notas, `[[ ]]`, anexos, modelos), 2 (agenda por provedores, tarefas, lembretes), 5 (dinheiro em centavos, orçamento, meta financeira, leitura em lote) e 7 (pessoas, foto cifrada, vínculo pessoal), o protótipo Ateliê (`data-area="viagens"`, `#i-aviao`, tokens `--area-travel-*`) e a decisão 19 do `PROGRESSO.md` (todo contrato da 7 em diante responde à pergunta da cúpula).

## 1. Escopo e critério de pronto

Entra:

- **Viagem**: nome, capa escolhida da galeria, área da vida, tags, uma nota ligada e cúpula (pessoal ou compartilhada). Tem **paradas** com cidade, país e datas próprias; as datas da viagem vão da primeira à última parada e, sem paradas, valem a ida e a volta.
- **Status**: sonho, planejando, reservada, em andamento, concluída e cancelada. Sonho é a viagem sem datas, não aparece na agenda e vira "planejando" ao ganhar datas; reservada exige ao menos uma reserva confirmada antes do início; em andamento e concluída saem das datas; cancelada é marcada e desmarcada à mão.
- **Roteiro dia a dia**: cada dia tem itens em ordem (título, horário opcional, local, nota curta e link); arrastar reordena dentro do dia e move para outro dia, sempre com alternativa de teclado ("Mover para…") e desfazer; encurtar a viagem manda os itens dos dias que sumiram para a caixa **"Sem dia"**, sem apagar nada.
- **Reservas**: tipos fixos (voo, hospedagem, carro, trem ou ônibus, passeio ou ingresso, restaurante, outro), início e fim com fuso, local, código de confirmação, valor e moeda, status (pendente, confirmada, cancelada), pago, anexos cifrados e nota; voo guarda companhia, número, origem e destino, e hospedagem guarda endereço, check-in e check-out. Cada reserva aparece **automaticamente** como item do roteiro no dia certo.
- **Agenda**: fonte "Viagens" ligada por padrão, com a viagem como faixa de dia inteiro, cada reserva no fuso dela convertida para o fuso do usuário e os itens do roteiro que têm horário. **Nada vai ao Google.**
- **Câmbio online**: AwesomeAPI como fonte e Frankfurter como reserva, chamados **pelo servidor**, só com o par de moedas; cache por dia e por moeda; cada gasto usa a cotação da data do gasto (ou a do dia mais próximo); correção manual por gasto, marcada e nunca sobrescrita.
- **Orçamento e gastos**: orçamento total em reais divisível por categoria (transporte, hospedagem, alimentação, passeios, compras, outros); gasto em qualquer moeda convertido para reais; planejado contra realizado; reserva com valor conta como previsto e, paga, como realizado.
- **Ligação com Finanças**: todo gasto vira lançamento em reais, na conta padrão da viagem, com a categoria "Viagem" e subcategorias espelhadas; selo da viagem com link, valor original, filtro "Viagens", lançamento só de leitura com "editar na viagem", gasto como fonte da verdade, reserva só vira lançamento quando paga, meta da fase 5 ligável e desfazer conjunto.
- **Globo**: MapLibre GL (projeção globo, carregado só nas telas que usam), Terra girando devagar e mapa plano ao aproximar; tiles vetoriais do OpenFreeMap por **repasse no servidor**, com estilo, tiles, glifos e sprites reescritos para o próprio app; busca de lugar por **Enter** no Nominatim (1 pedido por segundo, sem dado do usuário); pino solto à mão; cartão do lugar com "Criar viagem para cá", "Adicionar a Quero conhecer" e "Marcar como visitado"; paradas ligadas por arcos e, ao aproximar, as reservas e o roteiro do dia; contornos dos países **embutidos** para o globo funcionar sem rede; rotação parada com `prefers-reduced-motion` e alternativa em lista e por teclado.
- **Interruptor "Recursos online"** nos Ajustes, ligado por padrão, que desliga globo detalhado, busca de lugar e cotação online de uma vez; desligado, volta a cotação manual, o globo fica só com os contornos e cada local ganha "Abrir no mapa", que abre o navegador externo sem carregar nada no app.
- **Mala e checklists**: checklists por viagem ("Mala", "Antes de sair") criadas de modelos reutilizáveis e editáveis, com os itens marcados salvos por viagem, fora das tarefas, mas com um item podendo virar tarefa por ação explícita.
- **Diário, fotos e lugares**: o diário é a nota ligada à viagem, criada do modelo "viagem", com uma entrada por dia; galeria de fotos cifrada de até 10 MiB por foto, com a capa escolhida dela; cada lugar visitado tem nome, cidade, país, coordenadas opcionais e nota, marcado a partir de um item do roteiro ou do globo.
- **"Quero conhecer" e "Por onde andei"**: lista de lugares desejados com pinos no globo, cada um podendo virar viagem "sonho", com o ponto de encaixe do Quadro dos Sonhos da fase 9 apenas declarado; globo com os países visitados pintados em água-marinha, cidades como pinos, contagem e linha do tempo.
- **Pessoas**: companheiros são pessoas da fase 7, ligação **pessoal** de quem ligou, visível só para ele, e aparecem no detalhe da pessoa; a viagem **não** conta como interação.
- **Cúpula**: a viagem pode ser pessoal ou de uma cúpula, com papel decidindo leitura e escrita; companheiros e lançamento no Finanças continuam pessoais de quem os fez (2.14).
- **Telas**: `/viagens`, `/viagens/:id` em abas, `/viagens/quero-conhecer`, `/viagens/por-onde-andei`, `/viagens/modelos`, o cartão "Próxima viagem" na Início, o Ctrl+K, o sino, a fonte no calendário e o interruptor nos Ajustes; tudo por teclado, em claro e escuro, em 1280 e 360 px.
- **Testes** na fronteira das rotas HTTP (Hono + domínio + banco temporário real), e2e nas jornadas e uma regressão visual nova; os testes de tela com a `fake-api` só para regra visual, e **nenhum teste chama AwesomeAPI, Frankfurter, OpenFreeMap ou Nominatim** (decisão 19, seção 11).

Não entra: **área ou campo de documentos de viagem** (passaporte, visto, seguro — decisão 12); anexo fora das reservas; reserva de grupo com quartos, assentos ou tarifa por pessoa; emissão, remarcação ou cancelamento junto à companhia; rastreio de voo em tempo real; mapa com trânsito, rotas ou navegação; edição de mapa ou contribuição ao OpenStreetMap; geocodificação reversa por clique (só pino solto); importar reserva de e-mail, PDF ou `.ics`; dividir contas ("quem deve a quem"); mover viagem entre cúpulas; moeda além da lista fechada; cotação de cripto, ações ou índices; câmbio retroativo automático por rota; Quadro dos Sonhos construído (fase 9).

**Ideias futuras** (fora desta fase, sem promessa de desenho): divisão de contas e acerto entre membros (decisão 16); importação de reserva por e-mail ou PDF; impressão do roteiro em PDF; rastreio de voo; mapa offline de ruas com pacote baixado; "Quero conhecer" no Quadro dos Sonhos da fase 9 (o ponto de encaixe fica pronto: `status: 'dream'` em `travel_trips` e `kind: 'wish'` em `travel_places`).

**Critério de pronto**: criar a viagem "Lisboa e Porto 2027", escolher a capa da galeria, a área "Lazer", duas tags e a cúpula "Casa"; criar as paradas Lisboa de 03/03 a 06/03 e Porto de 06/03 a 09/03 e ver as datas da viagem irem de 03/03 a 09/03; criar um voo com companhia, número, origem e destino, início 03/03 22:40 no fuso `Europe/Lisbon`, código de confirmação, valor € 420,00, status confirmada e anexo PDF, e ver a viagem virar "reservada", a reserva aparecer no roteiro do dia 03/03 e no calendário no horário convertido para o fuso do usuário; criar um item de roteiro no dia 04/03 sem horário, arrastar para o dia 05/03, desfazer e voltar; encurtar a viagem para terminar em 07/03 e ver o item do dia 08/03 na caixa "Sem dia" e o item do dia 09/03 também, sem nada apagado; marcar a reserva como paga e ver o gasto de € 420,00 virar lançamento de R$ 2.570,40 (cotação 6,12) na conta padrão da viagem, com o selo "✈ Lisboa e Porto 2027", o valor original e o filtro "Viagens" no extrato, e o lançamento recusando edição com "editar na viagem"; abrir o orçamento, ver 1.200,00 planejado em transporte contra 2.570,40 realizado e a meta "Viagem" ligada; desligar "Recursos online" nos Ajustes e ver o globo só com os contornos, a busca de lugar desligada, cada local com "Abrir no mapa" e a cotação voltando para manual; com a rede ligada, digitar "Sintra" no globo, apertar Enter, voar até o lugar e escolher "Adicionar a Quero conhecer"; marcar Lisboa como visitada e ver o país pintado em água-marinha em "Por onde andei" com a contagem 1 país e 1 cidade; criar a checklist "Mala" do modelo, marcar três itens, transformar um em tarefa; escrever no diário do dia 04/03 e achar a nota pela viagem; adicionar Helena como companheira e ver a viagem no detalhe dela, sem interação nova; tudo em claro/escuro, 1280 e 360 px, por teclado, com o console sem erro de CSP e nenhuma requisição do navegador para fora do app. App sobe, testes e e2e verdes, nenhum achado crítico ou alto aberto.

## 2. Decisões

### 2.1 Viagem: campos, status derivado e datas das paradas

**Decisão.** A viagem é uma linha de `travel_trips` com os campos abaixo. Ela pode ser pessoal (`cupola_id` nulo) ou de uma cúpula (2.14).

| Campo                 | Regra                                                                                              |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| `name`                | obrigatório, 1–120, texto de uma linha                                                             |
| `cupola_id`           | nulo = pessoal; preenchido = cúpula, com papel pelo ADR 0014 (2.14)                                |
| `cover_file_id`       | opcional; uma foto da galeria da própria viagem (2.10)                                             |
| `life_area_id`        | opcional, área da vida do dono; apagar a área limpa a ligação (com desfazer)                       |
| `tagIds`              | as tags do app, até 20 por viagem, via `taggings` (`entityType = 'travel_trip'`)                   |
| `page_id`             | nota ligada (o diário), única por viagem e uma viagem por nota                                     |
| `status`              | coluna guarda só `dream`, `planning` ou `cancelled`; os seis status são derivados na leitura (2.1) |
| `start_day`/`end_day` | "ida e volta", usados **só sem paradas**; nulos juntos = sonho                                     |
| `time_zone`           | IANA, obrigatório; padrão = fuso do usuário na criação; é o fuso dos dias e do roteiro             |
| `default_account_id`  | conta padrão do Finanças para os gastos; obrigatória quando existe gasto, trocável por gasto       |
| `budget_total_cents`  | orçamento total em reais, 0–`MONEY_MAX_CENTS`; dividido por categoria em `travel_budgets`          |
| `remind_enabled`      | 0/1, padrão 1; desliga o sino das reservas desta viagem                                            |
| `goal_id`             | opcional, meta financeira da fase 5 ligada (uma meta por viagem)                                   |
| `wish_place_id`       | opcional, lugar de "Quero conhecer" que originou a viagem sonho (2.11)                             |
| `position`            | ordem na lista e no sonho                                                                          |
| `revision`            | revisão otimista (409), como nas fases 2–7                                                         |

**Status derivado, nunca gravado por inteiro.** A coluna `travel_trips.status` só aceita `dream`, `planning` e `cancelled` (`CHECK`), porque os outros três são fatos do calendário e das reservas. A saída `TravelTrip.status` tem os seis, pela regra única de `travel/status.ts`:

```
status =
  'cancelled'  se guardado = 'cancelled'
  'dream'      se não há datas efetivas
  'ongoing'    se início <= hoje <= fim
  'done'       se hoje > fim
  'booked'     se há reserva confirmada e hoje < início
  'planning'   caso contrário
```

- **Ganhar datas** grava `planning` (o `dream` só existe sem datas) na mesma escrita que cria parada ou data; **perder todas as datas** volta a `dream` e limpa o que era derivado. **Cancelar** e **descancelar** são atos explícitos e independentes das datas; cancelada não aparece na agenda nem no cartão da Início.
- **Reservada** não é escolhida: aparece quando existe ao menos uma reserva viva com `status = 'confirmed'` e a viagem ainda não começou. Cancelar a última reserva confirmada devolve a viagem a "planejando" sozinha.
- **Datas efetivas**: com paradas, `início = min(paradas.início)` e `fim = max(paradas.fim)`; sem paradas, valem `start_day`/`end_day`. A saída sempre traz `startDay`/`endDay` **efetivos** e nunca deixa o intervalo invertido (a última parada pode começar no dia em que a anterior termina, como Lisboa 3–6 e Porto 6–9).
- **Sonho** é o único status sem datas, não entra na agenda, não tem roteiro por dia (os itens ficam todos em "Sem dia" se existirem) e não gera aviso de reserva. Ao ganhar datas vira "planejando" no mesmo `mutate`, sem tocar em reserva, gasto ou nota.
- **Ordem**: `position` com o padrão de `life_areas`/`projects`; `PUT /travel/trips/order` grava a ordem inteira num `mutate` só, com desfazer (REV-0-06).
- **Nota ligada**: vincular exige página pessoal viva (`pages.cupola_id is null`) ainda não ligada a outra viagem nem a projeto/pessoa; desvincular ou apagar a viagem **não apaga a nota**. Viagem em cúpula vincula nota **da mesma cúpula** e a nota acompanha o papel (2.14). O painel de itens ligados da nota (`GET /pages/:id/attached`) lista a viagem.
- **Capa**: só uma foto existente na galeria da viagem; trocar a capa é um `mutate` com desfazer; apagar a foto que era capa limpa a capa (com desfazer).

### 2.2 Roteiro dia a dia, arrastar e "Sem dia"

**Decisão.** O roteiro é uma linha por item em `travel_itinerary_items`, com um `day` (`AAAA-MM-DD`) ou nulo.

| Campo      | Regra                                                                            |
| ---------- | -------------------------------------------------------------------------------- |
| `trip_id`  | viagem                                                                           |
| `day`      | `AAAA-MM-DD` real, dentro das datas efetivas, ou **nulo** = "Sem dia"            |
| `position` | ordem dentro do dia, inteiro; dias diferentes têm espaços independentes          |
| `title`    | obrigatório, 1–200, uma linha                                                    |
| `time`     | opcional, `HH:MM` no fuso da viagem; sem hora o item é do dia, não da grade      |
| `place`    | opcional, ≤ 200                                                                  |
| `note`     | opcional, ≤ 500, texto puro                                                      |
| `link`     | opcional, `http`/`https` ≤ 2 048, sem usuário nem senha na URL (regra da fase 2) |
| `revision` | revisão otimista                                                                 |

O item derivado de reserva (2.3) **não é linha** desta tabela: ele é projetado na leitura, sem `reservation_id` gravado.

- **Reordenar e mover de dia**: `POST /travel/trips/:id/itinerary/:itemId/move` com `{ day, beforeId, baseRevision }`, no molde de `POST /tasks/:id/move`: valida que `beforeId` é do mesmo dia de destino, reescreve as posições dos irmãos numa escrita só e guarda a ordem antiga e a nova no retrato do desfazer. `day: null` move para "Sem dia".
- **Arrastar** é a mesma rota; o menu **"Mover para…"** (teclado) abre a lista de dias da viagem e das caixas "Sem dia", com `Enter` para confirmar; subir, descer, topo e fim dentro do dia também existem no menu, como na visão Tarefas da fase 6. O anúncio vai por `aria-live` ("Item movido para 05/03, posição 2 de 4").
- **Encurtar a viagem não apaga item**: ao gravar datas/paradas novas, todo item cujo `day` saiu do intervalo recebe `day = null` na mesma transação (vai para "Sem dia", mantendo `position` relativa e o dia antigo no retrato do desfazer). Alargar a viagem **não** devolve ninguém sozinho; o item fica em "Sem dia" até o dono mover.
- **Dias**: os dias do roteiro são os dias efetivos da viagem, no fuso `time_zone` da viagem, um por dia inclusive as pontas. Sonho não tem dias.
- **Itens derivados de reserva** aparecem no dia da reserva (2.3), são somente leitura no roteiro, têm selo do tipo e abrem a reserva; eles não entram na reordenação e não são apagados por encurtar a viagem (a reserva manda).
- **Checklist → tarefa** é ação explícita e cria uma tarefa da fase 2 pelo caminho que já existe (`POST /tasks/from-checklist`), sem vínculo automático de volta (2.9).

### 2.3 Reservas: tipos, campos, fuso e item derivado no roteiro

**Decisão.** `travel_reservations` guarda as reservas da viagem, com tipos fixos e listas fechadas.

**Tipos:** `flight` (voo), `stay` (hospedagem), `car` (carro), `train` (trem ou ônibus), `tour` (passeio ou ingresso), `restaurant` (restaurante), `other` (outro).

**Campos comuns:** `start_at` e `end_at` (instantes em ms), `time_zone` (IANA, obrigatório), `place` (≤ 200), `confirmation_code` (≤ 60), `amount_minor` + `currency` (2.5), `status` (`pending` \| `confirmed` \| `cancelled`), `paid` (0/1), `remind_minutes` (opcional; nulo usa o padrão do tipo, 4.10), `note` (≤ 1 000), anexos cifrados e `revision`.

**Campos próprios:** `flight` usa `airline` (≤ 120), `flight_number` (≤ 20), `origin` (≤ 80) e `destination` (≤ 80); `stay` usa `address` (≤ 300), `check_in` (≤ 20) e `check_out` (≤ 20). O zod recusa campo próprio de um tipo em outro (`strictObject` por tipo, 400), e o banco não ganha `CHECK` cruzado.

- **Horário com fuso**: o instante é gravado em UTC (inteiro) e o `time_zone` é o **fuso do lugar da reserva**, validado resolvendo pelo `Intl` (regra da fase 2: formato e resolução, 400 fechado). O horário local é o do lugar; a agenda e as telas convertem para o fuso do usuário e mostram os dois ("22:40 em Lisboa · 19:40 para você").
- **O dia do item derivado** é o dia local de `start_at` **no fuso da reserva** (um voo que sai às 23:00 em Lisboa é do dia de Lisboa), e não muda quando o usuário troca de fuso.
- **Derivado na leitura, sem linha duplicada**: o roteiro e a agenda projetam a reserva a partir dela mesma, com `id = <reservationId>:r` no roteiro; não nasce item em `travel_itinerary_items` e editar a reserva atualiza o roteiro na hora. Apagar a reserva tira o item. É o mesmo desenho do encontro derivado da fase 7 (sem linha, sem duplicata) e o oposto do que faria um espelho gravado (duas fontes da verdade).
- **Fim obrigatório**: `end_at > start_at`; uma reserva de voo pode atravessar a data (02:00 do dia seguinte) e o item continua sendo do dia da partida. Duração máxima de 30 dias por reserva.
- **Status**: `pending` é o padrão; `confirmed` é o que faz a viagem virar "reservada"; `cancelled` mantém a reserva no histórico e some do roteiro e da agenda. Mudar de `confirmed` para `cancelled` com o gasto já criado **não apaga** o lançamento: o gasto é a fonte da verdade (2.7) e a tela avisa.
- **Pago**: marcar `paid` cria o gasto e o lançamento (2.7) e é idempotente; desmarcar só é permitido se o gasto ainda existir e for dele (senão 409 com a mensagem "apague o gasto na viagem"). O gasto guarda `reservation_id`, e o valor da reserva passa a ser lido do gasto para não divergir.
- **Anexos**: até 5 por reserva, PDF do bilhete e voucher incluídos, com o mesmo tratamento dos anexos da fase 1 (`attachments`, `entityType = 'travel_reservation'`, 50 MiB por arquivo, tipo pelos magic bytes, cifrado, `nosniff` e CSP `sandbox`). Anexo não é documento de viagem: existe **só** dentro da reserva.
- **Check-in/check-out** são texto de apoio (horário do balcão), não datas: as datas da hospedagem são `start_at`/`end_at`.

### 2.4 Agenda: a fonte "Viagens" e o nada ao Google

**Decisão.** `agenda/providers/travel.ts` é a fonte **`travel`**, ligada por padrão (não entra em `hiddenSources`).

- **A viagem** é **uma** ocorrência de dia inteiro por faixa: `start` = 00:00 do primeiro dia no fuso da viagem e `end` = 00:00 do dia seguinte ao último, `kind = 'trip'`, `palette = 'teal'`, `icon = 'plane'`, `meta = { tripId, tripName, tripStatus }`, título = nome. Sonho e cancelada não entram.
- **Cada reserva** (viva, não cancelada) é uma ocorrência com horário: `start`/`end` são os instantes, `timeZone` é o da reserva, `kind = 'trip_reservation'`, `icon = 'plane'` (voo) ou `ticket` (demais), título = `Tipo · Cidade` (ou `Voo AA123 · Lisboa`), `meta = { tripId, reservationId, reservationType, place, confirmationCode }`. A grade e o chip mostram o horário no fuso do usuário; o detalhe mostra o horário do lugar.
- **Itens do roteiro com horário** entram como `kind = 'trip_item'`, `icon = 'map-pin'`, título = título do item, `meta = { tripId, itemId, place }`, no fuso da viagem. Itens sem horário não entram (o roteiro os mostra).
- **Orçamento do feed**: o provedor resolve a janela por faixa (`start_at`/`end_at` das reservas e das viagens com interseção na janela; itens por `day` na faixa) e respeita `budget.limit`; ordena com `compareAgendaOccurrences`, sem varrer viagem por viagem.
- **Clicar** abre a viagem na aba certa (`?aba=roteiro&dia=`, `?aba=reservas&reserva=`).
- **Nada vai ao Google**: viagem, parada, reserva e item de roteiro nunca viram evento; o motor de envio não conhece essas tabelas e o teste de integração confirma **zero** requisição ao Calendar com dado de viagem (6.7).

### 2.5 Câmbio: AwesomeAPI, Frankfurter, cache por dia e correção manual

**Decisão.** Dinheiro de viagem segue o ADR 0013 (inteiro na menor unidade) e ganha **uma moeda estrangeira por valor** com cotação em reais.

- **Guardar**: `amount_minor` é `integer` na **menor unidade** da moeda (centavo para EUR/USD, unidade para JPY/KRW/CLP/PYG), `currency` é o código **ISO 4217** de uma lista fechada de 30 moedas (`TRAVEL_CURRENCIES`, com `minorUnits` e símbolo), e `rate_scaled` é a taxa **BRL por 1 unidade maior** como inteiro escalado por `RATE_SCALE = 100_000_000` (8 casas). Exemplo: `€ 45,00` = `4500` minor, taxa `6,12` = `612_000_000`, e `brl_cents = round(4500 × 612_000_000 / 10^8) = 27_540` (R$ 275,40). Toda conversão passa por `travel/money.ts` (uma implementação só para domínio, rotas e telas) e cada passo é conferido em `Number.isSafeInteger`; estourar responde 409 com a mensagem do ADR 0013.
- **Conversão com moeda de 0 casas**: `brl_cents = round(amount_minor × rate_scaled × 100 / (10^minorUnits × RATE_SCALE))`. A fórmula é a mesma e o `minorUnits` vem da lista fechada, não de uma tabela externa.
- **Fonte**: o **servidor** chama a **AwesomeAPI** (`economia.awesomeapi.com.br`, sem chave, pares `<MOEDA>-BRL`) e, quando ela falha ou não tem o dia, o **Frankfurter** (`api.frankfurter.app`, dados do Banco Central Europeu) como reserva. O navegador **nunca** fala com nenhum dos dois (`connect-src 'self'` fechado).
- **O que sai da máquina**: só o par de moedas (`EUR-BRL`) e, quando a fonte exige, a data; nunca usuário, viagem, valor, local ou ip do navegador (o IP que aparece é o do processo local, como no Google da fase 3).
- **Cache por dia e por moeda**: `travel_rates(user_id, currency, day, rate_scaled, source, fetched_at)` com único por `(user_id, currency, day)`. Antes de chamar, o serviço lê o cache; depois grava. Sem internet, o app usa a **última cotação guardada** (a maior `day` ≤ alvo; se não houver, a menor `day` > alvo com aviso de "cotação de outro dia").
- **Data do gasto**: cada gasto usa a cotação do **dia do gasto** (o `day` local do gasto, no fuso do usuário). Sem cotação daquele dia, usa a **do dia mais próximo** e grava `rate_day` diferente de `day`; a tela mostra "cotação de 12/03" e nunca esconde a diferença.
- **Histórico**: para uma data passada, o serviço pede à AwesomeAPI a série diária do par (`/json/daily/<PAR>/<n>`, n ≤ 30) e indexa por dia; para datas fora da janela, o Frankfurter por data (`/v1/<AAAA-MM-DD>?base=<MOEDA>&symbols=BRL`). Cada requisição é cacheada por dia, então o mesmo par não é pedido duas vezes no mesmo dia.
- **Correção manual**: cada gasto aceita `rate_scaled` e `rate_source = 'manual'` (a taxa real do cartão). A manual **nunca** é sobrescrita por escrita automática, por mudança de data ou por recarga do cache; só o dono do gasto (ou quem tem o papel, 2.14) a troca de volta para `api` explicitamente, e toda troca recalcula `brl_cents` e o lançamento na mesma transação.
- **Valor original**: o gasto e o lançamento guardam `amount_minor`, `currency` e `rate_scaled`, então o selo "€ 45,00 a R$ 6,12" é leitura, não recálculo de tela.
- **Sem moeda estrangeira**: `currency = 'BRL'` é aceito com `rate_scaled = RATE_SCALE` (taxa 1) e não chama rede.
- **Interruptor**: com "Recursos online" desligado (2.13), a cotação online não é chamada; o gasto em moeda estrangeira exige a taxa **manual** e a tela pede ("cotação online desligada; informe a taxa").

### 2.6 Orçamento, gastos e planejado contra realizado

**Decisão.** O orçamento é da viagem, em reais, com total e divisão por categoria.

- **Categoria do orçamento** é lista fechada de 6: `transport` (transporte), `stay` (hospedagem), `food` (alimentação), `tours` (passeios), `shopping` (compras) e `other` (outros). `travel_budgets` tem uma linha por `(trip, category)` com `planned_cents`, e `travel_trips.budget_total_cents` é o total; o total é **livre** e não precisa fechar a soma (a tela mostra a diferença e avisa quando estoura, sem bloquear).
- **Gasto** (`travel_expenses`) é a linha do dinheiro gasto: `trip_id`, `category` (a mesma lista), `description` (≤ 200), `day` (dia local no fuso do usuário), `amount_minor`, `currency`, `rate_scaled`, `rate_source` (`api` \| `manual`), `rate_day`, `brl_cents`, `account_id` (padrão da viagem, trocável por gasto), `paid_by_user_id`, `reservation_id` (quando veio de reserva paga), `transaction_id` e `revision`.
- **Planejado contra realizado**: planejado = Σ `planned_cents` (por categoria e total); **previsto** = reservas vivas com valor ainda **não pagas** (Σ convertido na cotação do dia do início da reserva); **realizado** = Σ `brl_cents` dos gastos. Reserva que vira gasto sai do previsto e entra no realizado, sem contar duas vezes (o previsto filtra `paid = 0`).
- **Tela**: células de planejado, previsto e realizado por categoria, a barra de progresso (realizado ÷ planejado) e o total, mais "quem pagou" por item na lista de gastos (nome ou "você"). Nada é recalculado na tela além da soma de exibição "falta".
- **Gasto é a fonte da verdade**: criar, editar e apagar gasto atualiza o lançamento do Finanças na mesma transação (2.7). Editar a reserva **depois** de paga não reescreve o gasto; a tela oferece "atualizar o gasto para o novo valor" (ação explícita, com desfazer), porque o gasto pode ter tido taxa e valor reais diferentes.
- **Conta padrão**: `travel_trips.default_account_id` é escolhida ao criar a viagem (a primeira conta viva se o dono não escolher) e pode ser trocada gasto a gasto; conta arquivada é recusada com a sugestão de escolher outra (409), e apagar a conta usada por gasto exige trocar antes (o serviço devolve 409 com a contagem).
- **Moeda do orçamento** é sempre BRL (decisão 15 do `PROGRESSO.md`); o gasto pode ser em qualquer moeda da lista.

### 2.7 Ligação com Finanças: lançamento, categoria "Viagem" e selo

**Decisão.** Todo gasto de viagem vira **lançamento** no Finanças, em reais, e o gasto continua sendo a fonte da verdade.

- **O lançamento**: `finance_transactions` com `kind = 'expense'`, `amount_cents = brl_cents`, `day` = dia do gasto, `account_id` da conta do gasto, `category_id` da subcategoria "Viagem" correspondente, `description` = descrição do gasto, `note` = `Viagem: <nome>`, `status = 'cleared'` e `travel_expense_id` (coluna nova, única parcial) ligando ao gasto.
- **Categoria "Viagem"**: pai `Viagem` (despesa) com as seis subcategorias espelhadas (**Transporte, Hospedagem, Alimentação, Passeios, Compras, Outros**), resolvidas por `name_key` sob o pai e **semeadas na primeira escrita** de gasto (como as categorias padrão da fase 5, REV-5-19), sem tocar na migração. A subcategoria do gasto é a da categoria do orçamento; o dono pode renomear/recolorir, mas apagar a categoria usada exige `moveTo` (regra da fase 5) e a próxima escrita recria a que faltar.
- **Selo**: o lançamento na lista e no extrato mostra "✈ <nome da viagem>", com link para `/viagens/<id>?aba=orcamento&gasto=<id>`, e o valor original ("€ 45,00 a R$ 6,12"). O selo vem do join do gasto na leitura da lista (uma consulta, sem N+1), não de campo denormalizado na transação.
- **Filtro "Viagens"**: `GET /finance/transactions?travel=1` e o filtro por viagem (`travelTripId`) na tela; os totais do filtro continuam vindo do servidor.
- **Só leitura no Finanças**: `PATCH`/`DELETE` de lançamento com `travel_expense_id` responde **409** com a mensagem "Edite esse gasto na viagem." (e `details.tripId`); o formulário de lançamento abre em leitura e mostra o link. `POST /finance/transactions` não aceita `travelExpenseId` (campo de escrita só pelo serviço de viagem), e mover/limpar/parcelar/importar não tocam em lançamento de viagem (o `moveTo` de categoria recusa com 409 quando o destino não é "Viagem").
- **Reserva com valor** só vira gasto quando marcada como **paga** (2.3); antes disso é previsto (2.6).
- **Meta financeira** (fonte `finance`, fase 5): `travel_trips.goal_id` liga uma meta da fase 5 à viagem e o orçamento mostra o progresso lido por `goals` (uma leitura, sem cálculo de tela); a meta continua sendo da pessoa e não muda de dono com a cúpula. Desligar a meta é `goalId: null`, e apagar a meta limpa a ligação.
- **Desfazer**: criar/editar/apagar gasto grava **um** retrato com o gasto **e** o lançamento (e o consumo de orçamento, se houver), então o desfazer devolve os dois juntos, na ordem inversa, pelos ids originais. Apagar a reserva paga não desfaz o gasto sozinho: o gasto fica e a reserva avisa.
- **Gerado uma vez**: o lançamento de viagem não é recriado por job, nem "consertado" na leitura; se o dono apagar o lançamento por fora (rota genérica já bloqueada), a próxima edição do gasto responde 409 e a tela oferece "recriar o lançamento" (ação explícita).

### 2.8 Globo, repasse de mapas e busca de lugar

**Decisão.** O mapa é um **globo** (MapLibre GL com projeção globo) alimentado por tiles vetoriais do OpenFreeMap **através do servidor**.

- **Biblioteca**: `maplibre-gl` (versão 5 ou acima), importada **só** no bloco lazy do globo, com o CSS pelo bundle do Vite (não há `<style>` injetado).
- **Visual**: de longe, a Terra girando devagar (rotação lenta em `requestAnimationFrame`, parada por `prefers-reduced-motion` e por um botão "Parar a rotação"); ao aproximar, a projeção vira mapa plano detalhado pela própria MapLibre. Cores pelos tokens da área (água-marinha), sem cor fixa.
- **Mapas**: vetoriais do **OpenFreeMap** (`tiles.openfreemap.org`), sempre por um **repasse** em `/api/v1/map/...`: o estilo (`style.json`), os tiles (`/tiles/:z/:x/:y`), os glifos (`/fonts/:fontstack/:range`) e os sprites (`/sprite/:name`). O servidor reescreve o estilo para apontar para si mesmo e o navegador nunca conhece o host de origem.
- **Contornos embutidos**: os contornos dos países ficam no app (Natural Earth 110m, GeoJSON de cerca de 150 KB, domínio público, gerado uma vez e versionado), e o globo funciona **sem rede** com eles. Com rede e cache, aparece o detalhe de ruas; sem, fica o contorno e o aviso "detalhe do mapa indisponível".
- **Cache**: em disco, `<dataDir>/map-cache/`, com teto de **256 MiB** (LRU por bytes e por data de acesso) e TTL de 30 dias; em teste, o `dataDir` é a pasta temporária e o cache **nunca** toca em `data/` (6.2).
- **Busca de lugar**: o usuário digita e aperta **Enter**; **não há autocompletar** (regra de uso do Nominatim). O servidor consulta o **Nominatim** (`nominatim.openstreetmap.org/search`), no máximo **1 pedido por segundo** (fila global no processo), com `User-Agent` genérico (`Cupula/0.0 (app local)`), sem nenhum dado do usuário, timeout de 8 s, no máximo 5 resultados e cache de 30 dias por consulta normalizada. O globo voa até o lugar e mostra um marcador temporário.
- **Pino solto**: clicar no mapa (ou usar as setas com o globo focado) solta um pino com as coordenadas; o cartão do lugar oferece "Criar viagem para cá", "Adicionar a Quero conhecer" e "Marcar como visitado".
- **Na viagem**: as paradas são ligadas por **arcos** (linha geodésica entre paradas consecutivas) e, aproximando, aparecem as reservas e o roteiro do dia; a capa e o nome vêm no cartão da parada.
- **Acessibilidade**: o globo tem alternativa em lista (paradas, lugares e reservas em ordem, com botões "Ver no globo") e todo o fluxo é possível por teclado (busca, resultados, pino, cartão do lugar); a rotação respeita `prefers-reduced-motion`; nada depende só de cor (país visitado tem nome na lista e contagem em texto).
- **Desligado** (2.13): sem busca, sem tiles e sem cotação; o globo mostra só os contornos e cada local ganha "Abrir no mapa", um link `https://www.openstreetmap.org/?mlat=&mlon=#map=` aberto em `<a rel="noreferrer noopener" target="_blank">`, sem carregar nada no app.

### 2.9 Checklists e modelos

**Decisão.** Cada viagem tem checklists; os modelos são reutilizáveis, editáveis e **pessoais**.

- **Modelos** (`travel_checklist_templates` + `travel_checklist_template_items`): nome 1–120, itens 1–200, posições e `revision`; semente idempotente com **"Mala"** (Documentos, Remédios, Carregadores, Roupas, Necessaire) e **"Antes de sair"** (Reservas conferidas, Check-in feito, Documentos à mão, Casa fechada), criadas no `setup` e na primeira leitura de modelos de um usuário sem nenhum (como a semente preguiçosa das categorias, REV-5-19). Editar o modelo **não** reescreve checklist já criada.
- **Checklists da viagem** (`travel_checklists` + `travel_checklist_items`): nome, modelo de origem (`template_id`, opcional), posição e itens com `checked` 0/1, `position` e `revision`. Aplicar um modelo copia os itens na ordem; criar do zero é permitido; renomear, reordenar e apagar item/checklist é ato explícito com desfazer.
- **Itens marcados ficam salvos por viagem** (a marcação é por item da viagem, não do modelo), e o progresso da checklist (marcados ÷ total) vem do servidor.
- **Fora das tarefas**: checklist não cria tarefa nem aparece em `/calendario`. Um item pode virar tarefa por **ação explícita** ("Transformar em tarefa"), que cria a tarefa da fase 2 com `pageId` opcional e **não** apaga o item; a resposta devolve o `taskId` e o item mostra "virou tarefa" com link. Desfazer a tarefa não desmarca o item.
- **Na capa** (7.11): o anel de progresso do cartão de embarque usa o progresso da checklist "Mala" (ou da primeira checklist, se não houver "Mala").

### 2.10 Galeria e capa

**Decisão.** A galeria é da viagem, cifrada, e a capa sai dela.

- **Entrada**: PNG, JPG ou WEBP de até **10 MiB**; tipo pelos magic bytes, raster de até **12 megapixels** e lado máximo de 4096 px (o navegador reduz para 2560 px no maior lado antes de enviar, o que também remove EXIF/GPS). SVG, GIF, AVIF, HTML e poliglota são recusados. Nada de recorte quadrado: a foto é a foto.
- **Guardar**: arquivo comum do cofre cifrado com AES-256-GCM e AAD do id (como os anexos e a foto de pessoa), `files` com `user_id` do **dono dos dados** da viagem, e `travel_photos(trip_id, file_id, position, caption ≤ 200, taken_day, revision)` única por `(trip, file_id)`.
- **Servir**: `GET /files/:id` (a rota da fase 1), com `nosniff`, CSP `sandbox` e inline só para raster seguro; a tela mostra em `<img>` com texto alternativo (legenda ou "Foto 3 de 12").
- **Limites**: até **200 fotos** por viagem, 409 ao estourar; 413 acima de 10 MiB. Apagar/restaurar é exclusão lógica com desfazer, e `file-refs.ts` passa a contar `travel_photos.file_id` e `travel_trips.cover_file_id` como referência viva (senão a limpeza de órfãos apagaria a capa).
- **Capa**: escolhida da galeria (`PUT /travel/trips/:id/cover`); a primeira foto enviada vira capa se ainda não houver.
- **Cúpula**: a galeria acompanha a viagem: o arquivo nasce com o `dataOwnerId` da viagem e o papel decide quem envia e apaga (2.14).

### 2.11 Lugares: "Quero conhecer" e "Por onde andei"

**Decisão.** Um único modelo de lugar, com dois estados.

`travel_places`: `name` (1–120), `city` (≤ 120), `country` (≤ 80), `country_code` (ISO 3166-1 alfa-2, opcional, de lista fechada), `lat_e6`/`lon_e6` (inteiros em micrograus, opcionais, faixa válida), `note` (≤ 1 000), `kind` (`wish` \| `visited`), `trip_id` (opcional), `itinerary_item_id` (opcional), `visited_day` (opcional), `revision`.

- **"Quero conhecer"** são os `kind = 'wish'`, com pino no globo. Cada um pode virar viagem sonho (`POST /travel/places/:id/trip`): cria `travel_trips` com `status = 'dream'`, nome `"<Cidade>, <País>"`, `wish_place_id` e a área/tags herdadas do formulário; o lugar continua na lista (não é consumido).
- **"Por onde andei"** são os `kind = 'visited'`, com `visited_day` e a viagem de origem quando houver. Marcar um lugar como visitado a partir de um item do roteiro grava `itinerary_item_id` e `trip_id`; a partir do globo, só o lugar e o dia.
- **Países visitados** = conjunto de `country_code` dos lugares visitados; o globo pinta esses países em água-marinha (o contorno embutido já tem o código) e a tela mostra a **contagem** de países e cidades e a **linha do tempo** por ano (agrupada no servidor).
- **Coordenadas**: quando o lugar vem do Nominatim, `lat_e6`/`lon_e6` vêm da resposta; quando é pino solto, do clique. Sem coordenada, o lugar aparece na lista e não no globo (com o aviso "sem localização").
- **Cúpula**: os lugares são **pessoais** (são o mapa de vida de quem os marcou), mesmo quando a viagem é de cúpula; a viagem compartilhada não compartilha "Quero conhecer"/"Por onde andei" (2.14).

### 2.12 Diário, nota ligada e modelo "viagem"

**Decisão.** A nota ligada **é** o diário, e nasce do modelo embutido "Viagem" da fase 1.

- **Criação**: ao criar a viagem, o serviço cria a nota a partir do modelo `b.trip` (Destino e datas, Roteiro, Bagagem, aviso) com título = nome da viagem, e liga em `travel_trips.page_id`. A seção "Diário" é acrescentada ao fim do documento, vazia.
- **Uma entrada por dia**: quando as datas efetivas mudam, o serviço garante, no fim da seção "Diário", um cabeçalho `## Dia N — AAAA-MM-DD` para cada dia que ainda não tem; **nunca remove** o que já foi escrito e **nunca** reescreve o texto do dono. Encurtar a viagem deixa as entradas antigas (o dia continua no texto, com o aviso na viagem de que o dia saiu do roteiro).
- **Quem escreve**: é conteúdo de nota; em viagem pessoal só o dono; em viagem de cúpula, `editor`/`owner` escrevem e `viewer` lê (regra do `page-access.ts`, 2.14). A viagem não reescreve a nota se ela estiver na lixeira ou tiver sido desvinculada.
- **Desvincular** não apaga a nota nem o diário; o desfazer religa. Se a nota já foi ligada a outra viagem/projeto nesse meio-tempo, o religar responde 409 (regra do ADR 0014).
- **Modelos**: o modelo "Viagem" continua disponível em Anotações; criar uma nota por ele **não** cria viagem (o caminho é a viagem criar a nota). A viagem criada por "Quero conhecer" também nasce com nota.
- **Sem documentos**: não há campo nem área de documentos de viagem; passaporte, visto e seguro ficam na nota, em texto do dono (decisão 12).

### 2.13 Ajustes: o interruptor "Recursos online"

**Decisão.** Um interruptor nos Ajustes desliga de uma vez o globo detalhado, a busca de lugar e a cotação online.

- **Contrato**: `settings.online = { enabled: boolean }`, **padrão `true`**, gravado na chave própria do usuário como as demais preferências (`settingsPatchSchema` ganha o bloco). A mudança é um `mutate` comum e entra na atividade.
- **Efeito no servidor**: com `enabled = false`, `POST /travel/rates/refresh` e a cotação automática respondem 409 `invalid_state` ("Recursos online desligados nos Ajustes."), `GET /travel/geocode` responde 409 `invalid_state` e `/api/v1/map/*` responde 409 `invalid_state`; o app não chama nenhuma fonte externa. O cache existente continua legível (a última cotação guardada continua valendo), e o gasto em moeda estrangeira exige taxa manual.
- **Efeito na tela**: o globo usa só os contornos embutidos (sem tiles, sem glifos, sem sprites), a busca de lugar some, cada local ganha "Abrir no mapa" (link externo, `target="_blank"`, sem carregar nada) e o campo de cotação do gasto passa a pedir a taxa à mão. O interruptor fica visível e com texto ("Recursos online: ligado/desligado"), nunca só cor.
- **Sem estado parcial**: não há um segundo interruptor por recurso nesta fase (o pedido é desligar "de uma vez"); a chave fica pronta para um desdobramento futuro sem migração.

### 2.14 Cúpula: a resposta explícita do ADR 0014

**Decisão.** **Sim, a viagem pode morar numa cúpula compartilhada**, com papel pelo ADR 0014, e o que é pessoal continua pessoal.

| Papel    | Lê viagem, paradas, roteiro, reservas, checklists, orçamento, gastos, galeria e a nota | Cria/edita roteiro, paradas, reservas, checklists, orçamento, gastos, fotos, capa e nota | Apaga a viagem, apaga foto de outro, muda a conta padrão e mexe em membros | Companheiros | Lançamento no Finanças  |
| -------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------ | ----------------------- |
| `viewer` | sim                                                                                    | 403                                                                                      | 403                                                                        | só os seus   | —                       |
| `editor` | sim                                                                                    | sim                                                                                      | 403                                                                        | só os seus   | só o próprio            |
| `owner`  | sim                                                                                    | sim                                                                                      | sim                                                                        | só os seus   | próprio e de quem pagou |

- **Por quê sim**: viagem é conteúdo do grupo (roteiro, reserva, checklist, orçamento), não dado de terceiro; a cúpula "Casa" já existe e o dono vai usar com uma pessoa só até a 13.5. Sem cúpula, a fase criaria uma área que finge ser pessoal e obrigaria a migrar o modelo na 13.5 — exatamente o que o ADR 0014 quer evitar.
- **Como**: `travel_trips.cupola_id` (nulo = pessoal), `travel_trips.user_id` = **dono dos dados** (quem criou) e autorização por `cupola_members` com `travel/access.ts` (que reusa `ROLE_RANK`/`canRead`/`canEdit`/`canOwn` de `projects/roles.ts`). Não-membro e membro removido recebem **404**; membro abaixo do papel, **403**. A cúpula pessoal do dono é sempre `owner`. Viagem pessoal usa `cupola_id` nulo e o dono dos dados como única porta (404 para os outros).
- **O que é pessoal de quem fez**:
  - **Companheiros**: `travel_companions(user_id, trip_id, person_id)`, com `user_id` de quem ligou; o membro só vê e edita os seus (o `people` de outro membro vem **ausente** da resposta, como na tarefa de projeto da fase 7). O detalhe da pessoa lista as viagens **do próprio dono**.
  - **Lançamento no Finanças**: a viagem é da cúpula, mas o **dinheiro é pessoal**. `travel_expenses.paid_by_user_id` diz quem pagou; o `finance_transactions` nasce com `user_id = paid_by_user_id` e vive no Finanças dessa pessoa. O orçamento soma os gastos de **todos** e mostra quem pagou cada item; um membro não vê o Finanças do outro (a rota de Finanças continua `scoped`), mas vê o gasto e o "quem pagou" na viagem.
  - **Área da vida e tags**: área é do dono da viagem (uma só, como no projeto não há área por membro nesta fase); tags são do dono dos dados e compartilhadas com a viagem.
  - **"Quero conhecer" e "Por onde andei"**: sempre pessoais (2.11).
- **O que é compartilhado**: viagem, paradas, roteiro, reservas, anexos das reservas, orçamento, gastos (o registro, não o lançamento), checklists, modelos aplicados e a nota/diário pelo papel da cúpula.
- **Escrita por papel**: `editor` cria/edita conteúdo; `owner` apaga a viagem, apaga foto de outro membro e troca a conta padrão (o que mexeria no gasto de todos). Editar um gasto de outro membro é permitido ao `editor` (o gasto é da viagem), e o lançamento continua no Finanças de quem pagou — o ator fica na atividade.
- **Sem mover viagem entre cúpulas** nesta fase: nasce na cúpula escolhida e fica nela; mover entra na 13.5, como no projeto (decisão 17 do `PROGRESSO.md`).
- **Sino**: o aviso de reserva é de **cada membro** que pode ler a viagem; editar/apagar a reserva ou a viagem limpa a pendência de todos (`clearPendingForItemEverywhere`), e remover membro limpa a dele (`clearPendingForUserItem`).
- **Desfazer**: viagem em cúpula usa `assertUndoDestination` (ADR 0014, decisão 6): o ator precisa do papel atual na cúpula e o destino tem de continuar coerente (viagem não apagada, gasto não religado a outro lançamento, foto não reaproveitada). Divergência responde 409 e nada é restaurado pela metade.
- **Até a 13.5 o uso real é de um usuário só**, mas a matriz inteira é exercitada com **usuário sintético no mesmo banco** (linha em `users` + `cupola_members`, sem sessão), como na fase 6.

### 2.15 Integração com outras áreas

| Id  | Ligação                                                                                                                   | Teste obrigatório                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| I1  | Fonte `travel` do feed, ligada por padrão: faixa da viagem, reserva com horário no fuso dela e item com horário           | `packages/domain`: provedor; `apps/web`: calendário                            |
| I2  | Sino antes de cada reserva (24 h voo, 3 h demais), configurável e legível por membro; editar/apagar limpa a pendência     | `packages/domain`: horizonte; `apps/server`: rota de reserva                   |
| I3  | Todo gasto vira lançamento em reais com a categoria "Viagem", selo, valor original, filtro e leitura só no Finanças       | `packages/domain`: gasto/lançamento; `apps/server`: lista do extrato           |
| I4  | Reserva paga vira gasto e lançamento; desfazer desfaz os dois; editar o gasto atualiza o lançamento                       | `packages/domain`: transação; `transaction-guard.test.ts`                      |
| I5  | Meta financeira da fase 5 ligada à viagem e mostrada no orçamento; apagar a meta limpa a ligação                          | `packages/domain`: metas; `apps/server`: orçamento                             |
| I6  | Companheiros são pessoas da fase 7, pessoais de quem ligou, visíveis no detalhe da pessoa, e a viagem não é interação     | `packages/domain`: pessoas; `apps/server`: rotas de viagem e de pessoa         |
| I7  | Cúpula pelo papel (ADR 0014), com companheiros e Finanças pessoais e orçamento somando todos                              | `packages/domain`: acesso; `apps/server`: matriz 404/403 com usuário sintético |
| I8  | Nota ligada criada do modelo "viagem", com uma entrada por dia, e painel de itens ligados da nota                         | `packages/domain`: nota/diário; `packages/db`: modelo embutido                 |
| I9  | Área da vida e tags da viagem; apagar a área limpa só a ligação daquela viagem                                            | `packages/domain`: `life-areas`, tags                                          |
| I10 | Ctrl+K acha viagem, reserva pelo código de confirmação e lugar; paleta abre o destino certo                               | `packages/domain`: busca; `apps/web`: paleta                                   |
| I11 | Cartão "Próxima viagem" na Início, com dia da viagem, lugar sorteado e progresso da checklist                             | `apps/server`: overview; `apps/web`: Início                                    |
| I12 | Atividade e desfazer em toda escrita, com gasto + lançamento no mesmo retrato e `assertUndoDestination`                   | `packages/domain`: atividade/undo                                              |
| I13 | Exportação e backup levam as tabelas novas e os arquivos da galeria; a importação valida e reindexa                       | `packages/domain`: export; `packages/db`: migrate/import                       |
| I14 | Nada de viagem vai ao Google, nem com reserva e evento no mesmo dia                                                       | `packages/domain`: motor + servidor falso (zero requisição)                    |
| I15 | Fontes externas (AwesomeAPI, Frankfurter, Nominatim, OpenFreeMap) só pelo servidor, atrás de interface injetável com fake | `apps/server`: rotas; `test-support`: fakes                                    |
| I16 | Interruptor "Recursos online" desliga globo detalhado, busca e cotação de uma vez                                         | `apps/server`: rotas; `apps/web`: Ajustes e globo                              |

## 3. Esquema

### 3.1 Tabelas novas (migração `0015_travel.sql`)

Todas com `baseColumns()` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`) e índices parciais `deleted_at is null`, como nas fases anteriores. A última migração existente é `0014_people.sql`; a nova é a `0015`. **Não há reconstrução de tabela**: só `CREATE TABLE`/`CREATE INDEX` e **uma** coluna nova em `finance_transactions` (`travel_expense_id`), que não exige reconstrução.

**`travel_trips`**

| Coluna               | Tipo                           | Regra                                          |
| -------------------- | ------------------------------ | ---------------------------------------------- |
| `user_id`            | text → `users`                 | dono dos dados (quem criou)                    |
| `cupola_id`          | text null → `cupolas`          | nulo = pessoal; preenchido = cúpula            |
| `name`               | text                           | 1–120                                          |
| `cover_file_id`      | text null → `files`            | foto da galeria da viagem                      |
| `life_area_id`       | text null → `life_areas`       | área do dono                                   |
| `page_id`            | text null → `pages`            | nota ligada (diário), única por viagem         |
| `status`             | text                           | `dream` \| `planning` \| `cancelled` (`CHECK`) |
| `start_day`          | text null                      | `AAAA-MM-DD`; ida, usada só sem paradas        |
| `end_day`            | text null                      | `AAAA-MM-DD`; volta, usada só sem paradas      |
| `time_zone`          | text                           | IANA; fuso dos dias e do roteiro               |
| `default_account_id` | text null → `finance_accounts` | conta padrão dos gastos                        |
| `budget_total_cents` | integer                        | 0–`MONEY_MAX_CENTS`, padrão 0                  |
| `remind_enabled`     | integer                        | 0/1, padrão 1                                  |
| `goal_id`            | text null → `goals`            | meta financeira ligada, única por viagem       |
| `wish_place_id`      | text null → `travel_places`    | lugar de "Quero conhecer" que originou a sonho |
| `position`           | integer                        | ordem                                          |
| `revision`           | integer                        | revisão otimista                               |

Índices: `travel_trips_pos_idx (user_id, position) WHERE deleted_at IS NULL`; `travel_trips_cupola_idx (cupola_id, position) WHERE cupola_id IS NOT NULL AND deleted_at IS NULL`; `travel_trips_page_uq (page_id) WHERE page_id IS NOT NULL AND deleted_at IS NULL`; `travel_trips_goal_uq (goal_id) WHERE goal_id IS NOT NULL AND deleted_at IS NULL`; `travel_trips_days_idx (user_id, start_day, end_day) WHERE deleted_at IS NULL`.

`CHECK`s: `travel_trips_status_ck` (lista de três), `travel_trips_days_ck` (início e fim os dois nulos ou os dois preenchidos e `end_day >= start_day`), `travel_trips_budget_ck` (0–`MONEY_MAX_CENTS`), `travel_trips_remind_ck` (0/1). O status derivado, o fuso e o intervalo das paradas são validados no contrato.

**`travel_stops`**

| Coluna         | Tipo                  | Regra                              |
| -------------- | --------------------- | ---------------------------------- |
| `user_id`      | text → `users`        | dono dos dados (o mesmo da viagem) |
| `trip_id`      | text → `travel_trips` | viagem                             |
| `city`         | text                  | 1–120                              |
| `country`      | text                  | 1–80                               |
| `country_code` | text null             | ISO 3166-1 alfa-2, lista fechada   |
| `start_day`    | text                  | `AAAA-MM-DD` real                  |
| `end_day`      | text                  | `AAAA-MM-DD`, `>= start_day`       |
| `time_zone`    | text null             | IANA; nulo herda o da viagem       |
| `lat_e6`       | integer null          | −90 000 000 a 90 000 000           |
| `lon_e6`       | integer null          | −180 000 000 a 180 000 000         |
| `position`     | integer               | ordem; é a ordem dos arcos         |
| `revision`     | integer               | revisão otimista                   |

Índices: `travel_stops_trip_idx (trip_id, position) WHERE deleted_at IS NULL`; `travel_stops_day_idx (user_id, start_day) WHERE deleted_at IS NULL`. `CHECK`s: `travel_stops_days_ck` (`end_day >= start_day`), `travel_stops_lat_ck`, `travel_stops_lon_ck`.

**`travel_itinerary_items`**

| Coluna     | Tipo                  | Regra                            |
| ---------- | --------------------- | -------------------------------- |
| `user_id`  | text → `users`        | dono dos dados                   |
| `trip_id`  | text → `travel_trips` | viagem                           |
| `day`      | text null             | `AAAA-MM-DD` ou nulo = "Sem dia" |
| `position` | integer               | ordem dentro do dia              |
| `title`    | text                  | 1–200                            |
| `time`     | text null             | `HH:MM` no fuso da viagem        |
| `place`    | text null             | ≤ 200                            |
| `note`     | text null             | ≤ 500                            |
| `link`     | text null             | `http`/`https` ≤ 2 048           |
| `revision` | integer               | revisão otimista                 |

Índices: `travel_itinerary_day_idx (trip_id, day, position, id) WHERE deleted_at IS NULL`; `travel_itinerary_undated_idx (trip_id, position) WHERE day IS NULL AND deleted_at IS NULL`.

**`travel_reservations`**

| Coluna              | Tipo                  | Regra                                                                                 |
| ------------------- | --------------------- | ------------------------------------------------------------------------------------- |
| `user_id`           | text → `users`        | dono dos dados                                                                        |
| `trip_id`           | text → `travel_trips` | viagem                                                                                |
| `type`              | text                  | `flight` \| `stay` \| `car` \| `train` \| `tour` \| `restaurant` \| `other` (`CHECK`) |
| `title`             | text                  | 1–200 (descrição curta, opcional na tela)                                             |
| `start_at`          | integer               | instante em ms                                                                        |
| `end_at`            | integer               | instante em ms, `end_at > start_at`                                                   |
| `time_zone`         | text                  | IANA, fuso do lugar                                                                   |
| `place`             | text null             | ≤ 200                                                                                 |
| `confirmation_code` | text null             | ≤ 60                                                                                  |
| `amount_minor`      | integer null          | ≥ 1 na menor unidade da moeda                                                         |
| `currency`          | text null             | ISO 4217 da lista fechada                                                             |
| `status`            | text                  | `pending` \| `confirmed` \| `cancelled` (`CHECK`)                                     |
| `paid`              | integer               | 0/1                                                                                   |
| `remind_minutes`    | integer null          | 0 = sem aviso; nulo = padrão do tipo                                                  |
| `note`              | text null             | ≤ 1 000                                                                               |
| `airline`           | text null             | só voo, ≤ 120                                                                         |
| `flight_number`     | text null             | só voo, ≤ 20                                                                          |
| `origin`            | text null             | só voo, ≤ 80                                                                          |
| `destination`       | text null             | só voo, ≤ 80                                                                          |
| `address`           | text null             | só hospedagem, ≤ 300                                                                  |
| `check_in`          | text null             | só hospedagem, ≤ 20                                                                   |
| `check_out`         | text null             | só hospedagem, ≤ 20                                                                   |
| `revision`          | integer               | revisão otimista                                                                      |

Índices: `travel_reservations_trip_idx (trip_id, start_at, id) WHERE deleted_at IS NULL`; `travel_reservations_code_idx (user_id, confirmation_code) WHERE confirmation_code IS NOT NULL AND deleted_at IS NULL`; `travel_reservations_start_idx (user_id, start_at) WHERE deleted_at IS NULL`.

`CHECK`s: `travel_reservations_type_ck`, `travel_reservations_status_ck`, `travel_reservations_times_ck` (`end_at > start_at`), `travel_reservations_amount_ck` (nulo ou ≥ 1), `travel_reservations_currency_ck` (nulo ou na lista), `travel_reservations_paid_ck` (0/1), `travel_reservations_remind_ck` (nulo ou 0–10 080).

**`travel_expenses`**

| Coluna            | Tipo                               | Regra                                               |
| ----------------- | ---------------------------------- | --------------------------------------------------- |
| `user_id`         | text → `users`                     | dono dos dados (a viagem)                           |
| `trip_id`         | text → `travel_trips`              | viagem                                              |
| `category`        | text                               | as seis do orçamento (`CHECK`)                      |
| `description`     | text                               | 1–200                                               |
| `day`             | text                               | `AAAA-MM-DD`, hoje ou passado (o futuro é recusado) |
| `amount_minor`    | integer                            | ≥ 1 na menor unidade da moeda                       |
| `currency`        | text                               | ISO 4217 da lista fechada                           |
| `rate_scaled`     | integer                            | ≥ 1; BRL por 1 unidade maior × 10^8                 |
| `rate_source`     | text                               | `api` \| `manual` (`CHECK`)                         |
| `rate_day`        | text                               | dia da cotação usada (pode diferir de `day`)        |
| `brl_cents`       | integer                            | 1–`MONEY_MAX_CENTS`                                 |
| `account_id`      | text → `finance_accounts`          | conta do lançamento                                 |
| `paid_by_user_id` | text → `users`                     | membro que pagou (pessoal no Finanças)              |
| `reservation_id`  | text null → `travel_reservations`  | reserva que originou, única por reserva             |
| `transaction_id`  | text null → `finance_transactions` | lançamento espelho, único                           |
| `revision`        | integer                            | revisão otimista                                    |

Índices: `travel_expenses_trip_idx (trip_id, day, id) WHERE deleted_at IS NULL`; `travel_expenses_category_idx (trip_id, category) WHERE deleted_at IS NULL`; `travel_expenses_reservation_uq (reservation_id) WHERE reservation_id IS NOT NULL AND deleted_at IS NULL`; `travel_expenses_transaction_uq (transaction_id) WHERE transaction_id IS NOT NULL AND deleted_at IS NULL`; `travel_expenses_payer_idx (trip_id, paid_by_user_id) WHERE deleted_at IS NULL`.

`CHECK`s: `travel_expenses_category_ck`, `travel_expenses_source_ck`, `travel_expenses_amount_ck`, `travel_expenses_rate_ck`, `travel_expenses_brl_ck`.

**`travel_budgets`**

| Coluna          | Tipo                  | Regra               |
| --------------- | --------------------- | ------------------- |
| `user_id`       | text → `users`        | dono dos dados      |
| `trip_id`       | text → `travel_trips` | viagem              |
| `category`      | text                  | as seis (`CHECK`)   |
| `planned_cents` | integer               | 0–`MONEY_MAX_CENTS` |
| `revision`      | integer               | revisão otimista    |

Índice único: `travel_budgets_uq (trip_id, category) WHERE deleted_at IS NULL`.

**`travel_rates`**

| Coluna        | Tipo           | Regra                                     |
| ------------- | -------------- | ----------------------------------------- |
| `user_id`     | text → `users` | dono                                      |
| `currency`    | text           | ISO 4217 da lista fechada                 |
| `day`         | text           | `AAAA-MM-DD`                              |
| `rate_scaled` | integer        | ≥ 1                                       |
| `source`      | text           | `awesomeapi` \| `frankfurter` \| `manual` |
| `fetched_at`  | integer        | instante da coleta                        |

Índice único: `travel_rates_uq (user_id, currency, day) WHERE deleted_at IS NULL`.

**`travel_checklist_templates`**, **`travel_checklist_template_items`**, **`travel_checklists`**, **`travel_checklist_items`**

| Tabela                            | Colunas                                                                                                           |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `travel_checklist_templates`      | `user_id`, `name` (1–120), `position`, `revision`                                                                 |
| `travel_checklist_template_items` | `user_id`, `template_id`, `title` (1–200), `position`, `revision`                                                 |
| `travel_checklists`               | `user_id`, `trip_id`, `template_id` (null), `name` (1–120), `position`, `checked_count`, `item_count`, `revision` |
| `travel_checklist_items`          | `user_id`, `checklist_id`, `title` (1–200), `checked` (0/1), `position`, `task_id` (null), `revision`             |

Índices: `travel_checklist_templates_pos_idx (user_id, position) WHERE deleted_at IS NULL`; `travel_checklist_template_items_idx (template_id, position) WHERE deleted_at IS NULL`; `travel_checklists_trip_idx (trip_id, position) WHERE deleted_at IS NULL`; `travel_checklist_items_idx (checklist_id, position) WHERE deleted_at IS NULL`. `checked_count`/`item_count` são **contadores materializados na escrita** (a checklist é lida em toda tela da viagem e o cartão da Início precisa do progresso sem agregar item por item); todo item criado, marcado, desmarcado ou apagado os reescreve na mesma transação, e a importação os recalcula.

**`travel_photos`**

| Coluna      | Tipo                  | Regra            |
| ----------- | --------------------- | ---------------- |
| `user_id`   | text → `users`        | dono dos dados   |
| `trip_id`   | text → `travel_trips` | viagem           |
| `file_id`   | text → `files`        | foto cifrada     |
| `position`  | integer               | ordem na galeria |
| `caption`   | text null             | ≤ 200            |
| `taken_day` | text null             | `AAAA-MM-DD`     |
| `revision`  | integer               | revisão otimista |

Índice único: `travel_photos_uq (trip_id, file_id) WHERE deleted_at IS NULL`; `travel_photos_pos_idx (trip_id, position) WHERE deleted_at IS NULL`.

**`travel_places`**

| Coluna              | Tipo                                 | Regra                                 |
| ------------------- | ------------------------------------ | ------------------------------------- |
| `user_id`           | text → `users`                       | dono (sempre pessoal, 2.11)           |
| `name`              | text                                 | 1–120                                 |
| `city`              | text                                 | 1–120                                 |
| `country`           | text                                 | 1–80                                  |
| `country_code`      | text null                            | ISO 3166-1 alfa-2, lista fechada      |
| `lat_e6`/`lon_e6`   | integer null                         | micrograus, faixas válidas            |
| `note`              | text null                            | ≤ 1 000                               |
| `kind`              | text                                 | `wish` \| `visited` (`CHECK`)         |
| `trip_id`           | text null → `travel_trips`           | viagem de origem (visitado)           |
| `itinerary_item_id` | text null → `travel_itinerary_items` | item que marcou (visitado)            |
| `visited_day`       | text null                            | `AAAA-MM-DD`; obrigatório em visitado |
| `revision`          | integer                              | revisão otimista                      |

Índices: `travel_places_kind_idx (user_id, kind, name) WHERE deleted_at IS NULL`; `travel_places_country_idx (user_id, country_code) WHERE country_code IS NOT NULL AND deleted_at IS NULL`; `travel_places_trip_idx (trip_id) WHERE trip_id IS NOT NULL AND deleted_at IS NULL`. `CHECK`s: `travel_places_kind_ck`, `travel_places_visited_ck` (`kind = 'wish' OR visited_day IS NOT NULL`), as faixas de coordenada.

**`travel_companions`**

| Coluna      | Tipo                  | Regra                      |
| ----------- | --------------------- | -------------------------- |
| `user_id`   | text → `users`        | quem ligou (pessoal, 2.14) |
| `trip_id`   | text → `travel_trips` | viagem                     |
| `person_id` | text → `people`       | pessoa da fase 7           |
| `revision`  | integer               | revisão otimista           |

Índice único: `travel_companions_uq (user_id, trip_id, person_id) WHERE deleted_at IS NULL`; `travel_companions_person_idx (user_id, person_id, trip_id) WHERE deleted_at IS NULL`.

### 3.2 Contratos, colunas existentes e reuso

- **`finance_transactions` ganha uma coluna**: `travel_expense_id` (text null → `travel_expenses`), com `CHECK` de nulo ou id e índice único parcial `finance_transactions_travel_uq (travel_expense_id) WHERE travel_expense_id IS NOT NULL AND deleted_at IS NULL`. Não há reconstrução. O lançamento de viagem é o mesmo lançamento do Finanças; nada é duplicado.
- **`attachments`**: sem mudança. Os anexos de reserva usam `entityType = 'travel_reservation'` (a tabela já é genérica), com teto de 5 por reserva e os mesmos `fileHasLiveReference`/limpeza de órfãos.
- **`files`**: sem mudança. `file-refs.ts` passa a contar `travel_photos.file_id` e `travel_trips.cover_file_id` como referência viva.
- **`taggings`**: `entityType = 'travel_trip'` (as tags do app).
- **`links`**: sem mudança; nenhuma menção nova.
- **`reminders`**: sem mudança de esquema; `entity_type` ganha `travel_reservation` (a coluna não tem `CHECK`), e o único de ocorrência garante um aviso por reserva e por ocorrência.
- **`pages`**: sem mudança; a nota da viagem é pessoal ou de cúpula, como na fase 6.
- **`goals`**: sem mudança; a ligação mora em `travel_trips.goal_id` (uma meta por viagem), e a meta continua com a fonte `finance` da fase 5.
- **`settings`**: sem coluna; ganha a chave `online` (`{ enabled: boolean }`, padrão `true`).
- **Contratos sem `CHECK` no banco**: `AGENDA_SOURCE_IDS` ganha `travel` (9), `AGENDA_KINDS` ganha `trip`, `trip_reservation` e `trip_item` (11), `AGENDA_ICONS` ganha `plane`, `ticket` e `map-pin` (10); `REMINDER_SOURCES` ganha `travel_reservation`; `LIMITS.agendaSources` sobe para 9, `agendaKinds` para 11 e `agendaIcons` para 10.
- **Saídas** (`TravelTrip`, `TravelTripDetail`, `TravelStop`, `TravelItineraryDay`, `TravelItineraryItem`, `TravelReservation`, `TravelExpense`, `TravelBudget`, `TravelRate`, `TravelChecklist`, `TravelChecklistTemplate`, `TravelPhoto`, `TravelPlace`, `TravelOverview`, `TravelMapData`, `TravelPlaceSearch`): nenhum campo calculado (`status`, `startDay`/`endDay` efetivos, `brlCents`, `rateScaled` derivado, `checkedCount`, `progress`, `daysUntil`, `paidByName`, `countryCount`) entra na escrita. As entradas são `strictObject` e recusam campo extra (400).

### 3.3 Migração

Ordem da `0015`, dentro do backup `pre_migration` de sempre:

1. `CREATE TABLE`/`CREATE INDEX` das 14 tabelas (3.1).
2. `ALTER TABLE finance_transactions ADD COLUMN travel_expense_id text REFERENCES travel_expenses(id)` e o índice único parcial. (SQLite aceita `ADD COLUMN` com FK nula sem reconstrução; o `defer_foreign_keys` do Drizzle não é preciso aqui.)
3. **Semente dos modelos de checklist** ("Mala" e "Antes de sair") para cada usuário vivo, com ids UUIDv7 gerados no SQL e `not exists`, como a semente dos círculos na `0014`. A semente é idempotente e **não** roda na abertura do cofre (modelo apagado não volta; a primeira leitura de modelos de um usuário sem nenhum semeia uma vez, e a importação de exportação anterior à fase 8 semeia).
4. Snapshot/journal do Drizzle.

`migrate.test.ts`: banco com 0000–0014 e dados de todas as áreas — notas com documento/versões/anexos, tarefas com projeto/marco, eventos locais e do Google, hábitos, metas, finanças com lançamentos e orçamento, cúpulas e pessoas — recebe a `0015` e **nada some**. Conferir contagens antes/depois, ids, `revision`, FKs, as duas checklists-modelo uma vez por usuário, que reabrir/`setup` não duplica e que uma segunda execução não recria modelo apagado.

`export.test.ts`: as 14 tabelas, os filhos, a coluna nova de `finance_transactions`, as fotos (linhas de `files`; os blobs continuam no `fileStore`) e os anexos de reserva saem no `data.json` e voltam; a importação valida dono, listas fechadas, dias reais, moedas, taxas, faixas de coordenada, contadores de checklist (recalculados) e reindexa a busca. Uma exportação anterior à fase 8 (sem modelos) semeia os dois uma vez.

### 3.4 Registro de entidades

| Tipo                             | Tabela                            | `linkable` | `undoable` | `searchDoc`                                                      |
| -------------------------------- | --------------------------------- | ---------- | ---------- | ---------------------------------------------------------------- |
| `travel_trip`                    | `travel_trips`                    | sim        | sim        | nome + paradas (cidade, país)                                    |
| `travel_stop`                    | `travel_stops`                    | não        | sim        | —                                                                |
| `travel_itinerary_item`          | `travel_itinerary_items`          | não        | sim        | —                                                                |
| `travel_reservation`             | `travel_reservations`             | sim        | sim        | título + tipo + local + código de confirmação + companhia/número |
| `travel_expense`                 | `travel_expenses`                 | não        | sim        | —                                                                |
| `travel_budget`                  | `travel_budgets`                  | não        | sim        | —                                                                |
| `travel_rate`                    | `travel_rates`                    | não        | sim        | —                                                                |
| `travel_checklist`               | `travel_checklists`               | não        | sim        | —                                                                |
| `travel_checklist_item`          | `travel_checklist_items`          | não        | sim        | —                                                                |
| `travel_checklist_template`      | `travel_checklist_templates`      | não        | sim        | —                                                                |
| `travel_checklist_template_item` | `travel_checklist_template_items` | não        | sim        | —                                                                |
| `travel_photo`                   | `travel_photos`                   | sim        | sim        | —                                                                |
| `travel_place`                   | `travel_places`                   | sim        | sim        | nome + cidade + país + nota                                      |
| `travel_companion`               | `travel_companions`               | não        | sim        | —                                                                |

Escritas em mais de uma tabela passam por `Core.transaction` e entram em `transaction-guard.test.ts`: criar/editar viagem (viagem + paradas + tags + nota + modelos de checklist + `travel_budgets`), apagar viagem (viagem + filhos + reservas + gastos + lançamentos + fotos + nota desvinculada), mover item de roteiro (posições antigas e novas), marcar reserva paga (reserva + gasto + lançamento + orçamento), criar/editar/apagar gasto (gasto + lançamento), aplicar modelo (checklist + itens), apagar foto (foto + capa) e transformar item de checklist em tarefa.

Tipos de atividade próprios, além dos genéricos: `travel_trip`, `travel_trip_delete`, `travel_itinerary_move`, `travel_reservation_delete`, `travel_expense`, `travel_expense_delete`, `travel_budget`, `travel_rate_manual`, `travel_checklist`, `travel_checklist_apply`, `travel_checklist_item_task`, `travel_photo`, `travel_cover`, `travel_place`, `travel_companion`. Os retratos guardam o que o desfazer precisa: a viagem e os filhos, as posições antigas do roteiro, a reserva e o gasto, o gasto **e** o lançamento, o contador da checklist e o dia que saiu do roteiro. O desfazer do gasto usa um `UndoHandler` próprio (`travel_expense_undo`) que restaura as duas linhas numa transação, no molde de `financeImportBatchUndo`.

## 4. Serviços de domínio

### 4.1 Módulos puros (sem banco), em `packages/domain/src/travel/`

- `dates.ts`: `effectiveRange(trip, stops)`, `tripDays(range, timeZone)`, `daysOutside(range, items)` (o que vai para "Sem dia"), `statusOf({ stored, range, hasConfirmedReservation, today })`, `daysUntil(range, today)`, `tripDurationDays(range)`.
- `money.ts`: `convertToBrl({ amountMinor, currency, rateScaled })`, `rateFromText`, `assertRateSafe`, `formatOriginal` (usado também pelo front via contrato).
- `rates.ts`: `pickRate(rows, day)` (dia exato → maior dia ≤ alvo → menor dia > alvo → nulo), `rateDayFor(day)`, `pairOf(currency)`.
- `budget.ts`: `budgetSummary({ planned, predicted, realized, total })` com previsto, realizado, falta e percentual inteiro; `predictedFromReservations(reservations, rates, today)`.
- `itinerary.ts`: `groupByDay(items, reservations, days)` (deriva a reserva no dia, junta por dia ordenando por hora e posição), `derivedReservationItem(reservation)` (o item somente leitura), `mergeDay(items, derived)` sem duplicar, `moveWithin(items, itemId, day, beforeId)` (nova ordem e a antiga) e `undatedBox(items)`.
- `places.ts`: `visitedCountries(places)`, `timeline(places)`, `counts(places)`, `geodesicArc(from, to)` para os arcos.
- `checklists.ts`: `progress(checklist)`, `applyTemplate(template)`.

Nada aqui toca banco; fuso, `today`, `now` e limites entram por parâmetro, como em `habits/`, `goals/` e `people/`.

### 4.2 `TravelTripsService` (`services/travel-trips.ts`)

`list(ctx, query)`, `get(ctx, id)`, `overview(ctx)`, `create(ctx, input)`, `update(ctx, id, baseRevision, patch)`, `remove(ctx, id)`, `reorder(ctx, ids)`, `setCover(ctx, id, photoId, baseRevision)`, `setArea(ctx, id, lifeAreaId)`, `setGoal(ctx, id, goalId)`, `setDefaultAccount(ctx, id, accountId)`, `impact(ctx, id)`.

- `create` resolve a cúpula (pessoal se ausente), valida o papel (`editor`), cria a viagem, as paradas, as tags, os seis `travel_budgets` zerados, as duas checklists a partir dos modelos, a nota do modelo `b.trip` (2.12) e a atividade `travel_trip`, tudo numa transação. `defaultAccountId` ausente usa a primeira conta viva do dono; sem conta, a viagem nasce com nulo e a tela pede uma ao criar o primeiro gasto.
- `update` substitui paradas e tags quando presentes (semântica de conjunto), recalcula as datas efetivas e manda para "Sem dia" os itens que saíram (2.2), além de garantir as entradas do diário (2.12) na mesma transação. `status` só aceita `dream`/`planning`/`cancelled` (2.1).
- `remove` exige `owner` e apaga logicamente viagem, paradas, itens, reservas, gastos **e os lançamentos** (o dinheiro de **todos** os membros sai do Finanças junto, e o diálogo avisa), fotos, checklists, companheiros e orçamento; desvincula a nota e devolve os contadores (quantas reservas, gastos com total, fotos e itens). O retrato agregado é montado antes da escrita e o desfazer restaura pelos ids originais, com `assertUndoDestination`.
- `overview` devolve a **próxima viagem** (a mais próxima não cancelada com data futura), a **viagem em andamento** (com "Dia N de M" e o roteiro de hoje) e um **lugar sorteado de "Quero conhecer"** quando não há viagem marcada, com o progresso da checklist "Mala".
- `list` filtra por status (incluindo o derivado), cúpula, área, tag, ano e busca por nome/parada, ordena por data, nome ou criação e pagina por cursor; não faz N+1 (uma consulta para a página, uma para paradas das viagens da página, uma para tags e uma para o progresso das checklists).

### 4.3 `TravelItineraryService` (`services/travel-itinerary.ts`)

`days(ctx, tripId)`, `create(ctx, tripId, input)`, `update(ctx, tripId, itemId, baseRevision, patch)`, `remove(ctx, tripId, itemId)`, `move(ctx, tripId, itemId, input)`, `toTask(ctx, tripId, itemId)`, `moveUndated(ctx, tripId, input)`.

- `days` monta os dias efetivos com os itens e as reservas derivadas (ordem: hora, depois posição; sem hora vai para o fim do dia) e a caixa "Sem dia"; a tela não agrupa.
- `move` segue `POST /tasks/:id/move`: valida `beforeId` no dia de destino, reescreve as posições dos irmãos numa escrita e guarda a ordem antiga e a nova.
- `create` recusa dia fora do intervalo (400) e horário com formato inválido; `day: null` é o caminho para "Sem dia".
- `toTask` cria a tarefa da fase 2 (título, sem prazo por padrão, `pageId` opcional) e guarda `taskId` no item? Não: o item não tem `task_id` nesta fase; a resposta devolve o id e o item passa a mostrar "virou tarefa" pelo vínculo da tarefa com a nota. (Divergência registrada: um `task_id` no item seria uma segunda ligação a manter; a tarefa guarda o contexto.)

### 4.4 `TravelReservationsService` (`services/travel-reservations.ts`)

`list(ctx, tripId, query)`, `get(ctx, tripId, id)`, `create(ctx, tripId, input)`, `update(ctx, tripId, id, baseRevision, patch)`, `remove(ctx, tripId, id)`, `setPaid(ctx, tripId, id, paid, baseRevision)`, `addFile(ctx, tripId, id, bytes, fileName)`, `removeFile(ctx, tripId, id, fileId)`, `defaultReminder(type)`.

- Valida o tipo e os campos próprios (2.3), o fuso pelo `Intl` e o intervalo. `create` e `update` sobem a revisão, limpam/recriam o aviso (4.10) e devolvem o item derivado do roteiro.
- `setPaid(true)` cria o gasto e o lançamento com a cotação do dia do **início** da reserva, a conta padrão da viagem e a categoria do orçamento derivada do tipo (`flight`/`car`/`train` → transporte; `stay` → hospedagem; `restaurant` → alimentação; `tour` → passeios; `other` → outros); é idempotente. `setPaid(false)` apaga o gasto e o lançamento, e recusa com 409 quando o ator não é quem pagou nem o `owner` da cúpula (o dinheiro do outro membro não sai do Finanças dele por um `editor`).
- `remove` apaga a reserva, os anexos e o aviso; **não** apaga o gasto (a tela avisa e o gasto fica, com o vínculo desfeito).
- Anexos: até 5, 50 MiB, tipo pelos magic bytes, cifrado, com desfazer.

### 4.5 `TravelMoneyService` (`services/travel-money.ts`)

`rates(ctx, { currency, day })`, `refreshRate(ctx, { currency, day })`, `budget(ctx, tripId)`, `setBudget(ctx, tripId, category, plannedCents)`, `setTotal(ctx, tripId, totalCents)`, `createExpense(ctx, tripId, input)`, `updateExpense(ctx, tripId, id, baseRevision, patch)`, `removeExpense(ctx, tripId, id)`, `recreateTransaction(ctx, tripId, id)`, `manualRate(ctx, tripId, id, rateScaled, baseRevision)`.

- `rates` lê o cache e, se faltar e os recursos online estiverem ligados, chama o cliente injetado (`TravelRateClient`) com a série do dia e grava; sem rede, cai na última guardada e marca `stale: true` na saída (a tela avisa).
- `budget` devolve planejado por categoria, previsto (reservas não pagas), realizado (gastos) e o total, com "quem pagou" agregado por pessoa — quatro consultas agregadas no máximo, sem ler gasto por gasto.
- `createExpense` resolve a conta (padrão da viagem ou a escolhida), confere o teto por conta, converte, grava o gasto e o lançamento na **mesma transação** (com o lançamento aninhado do serviço de Finanças), atualiza o orçamento e a atividade.
- `updateExpense` recalcula `brl_cents` quando valor, moeda, dia ou taxa mudam e reescreve o lançamento; a taxa `manual` nunca é trocada por `api`.
- `removeExpense` apaga o gasto e o lançamento; `recreateTransaction` só age quando o lançamento sumiu por fora (409 quando existe).
- Os limites de soma do ADR 0013 valem para `brl_cents`, para o total do orçamento e para a soma do previsto.

### 4.6 `TravelChecklistsService` (`services/travel-checklists.ts`)

`templates(ctx)`, `createTemplate(ctx, input)`, `updateTemplate(ctx, id, baseRevision, patch)`, `removeTemplate(ctx, id)`, `list(ctx, tripId)`, `applyTemplate(ctx, tripId, templateId)`, `create(ctx, tripId, input)`, `update(ctx, tripId, id, baseRevision, patch)`, `remove(ctx, tripId, id)`, `addItem(ctx, tripId, checklistId, input)`, `updateItem(...)`, `removeItem(...)`, `setChecked(ctx, tripId, checklistId, itemId, checked)`, `toTask(ctx, tripId, checklistId, itemId)`.

- Modelos são pessoais (`user_id` de quem os criou), com a semente idempotente de "Mala" e "Antes de sair"; editar o modelo não toca em checklist existente.
- Aplicar modelo copia os itens sem marcar; criar checklist com o mesmo nome é permitido.
- `setChecked` é otimista e atualiza `checked_count` na mesma transação; o desfazer devolve o item e o contador.
- `toTask` cria a tarefa (`POST /tasks` interno) e guarda `task_id` no item; repetir responde 409 (já virou tarefa).

### 4.7 `TravelPhotosService` (`services/travel-photos.ts`)

`list(ctx, tripId)`, `upload(ctx, tripId, bytes, fileName)`, `update(ctx, tripId, id, baseRevision, patch)`, `remove(ctx, tripId, id)`, `reorder(ctx, tripId, ids)`, `setCover(ctx, tripId, photoId)`.

- Upload valida 10 MiB, magic bytes, raster de até 12 MP e 4096 px, cifra com AAD e grava `files` + `travel_photos` (posição no fim), na mesma transação da atividade; a primeira foto vira capa.
- `remove` apaga logicamente a foto e limpa a capa se era ela; o desfazer devolve os dois.

### 4.8 `TravelPlacesService` (`services/travel-places.ts`)

`wishlist(ctx)`, `visited(ctx)`, `timeline(ctx)`, `create(ctx, input)`, `update(ctx, id, baseRevision, patch)`, `remove(ctx, id)`, `visit(ctx, id, { day, tripId?, itineraryItemId? })`, `wish(ctx, id)`, `createTripFromPlace(ctx, id, input)`, `search(ctx, term, limit)`.

- Sempre pessoal (`scoped(user_id)`), id de outro dono é 404.
- `visit` grava `kind = 'visited'`, `visited_day` e a origem (viagem/item), com desfazer; `wish` volta a desejo e limpa `visited_day`.
- `createTripFromPlace` cria a viagem sonho (2.11) e devolve a viagem criada.
- `search` alimenta o Ctrl+K e o autocomplete do formulário de parada (teto de 8).

### 4.9 Clientes externos e repasse de mapas

- `packages/domain/src/external/http.ts`: `fetchText`/`fetchJson` com host fixo por chamador, `redirect: 'error'`, `cache: 'no-store'`, `credentials: 'omit'`, timeout de 8 s, teto de resposta (64 KiB para cotação e geocodificação, 512 KiB por tile, 512 KiB por glifo, 2 MiB por estilo/sprites, 2 MiB por sprite sheet), `User-Agent` próprio e erro fechado (`network`/`timeout`, 502). **Nenhuma URL vem de parâmetro**: caminho montado de host fixo + peças validadas.
- `external/awesomeapi.ts` e `external/frankfurter.ts` implementam `TravelRateClient` (`daily(pair, days)` e `on(pair, day)`); `external/nominatim.ts` implementa `PlaceSearchClient` (`search(term)`); `external/openfreemap.ts` implementa `MapTileClient` (`style()`, `tile(z,x,y)`, `glyphs(font, range)`, `sprite(name)`).
- Os quatro são **injetáveis** (`createServices(core, { external })`) e os testes usam `test-support/travel-fake-*.ts`, que respondem de forma determinística e contam chamadas (decisão 19).
- `services/travel-geocoding.ts`: fila global de 1 pedido por segundo, cache em memória (500 consultas normalizadas, 30 dias), recusa com `enabled = false` (2.13), sem `autocomplete` (só busca por Enter).
- `services/map-proxy.ts` e `services/map-cache.ts`: repasse de estilo/tiles/glifos/sprites, reescrita do estilo para `/api/v1/map/...` (sem host externo no JSON servido), validação de caminho (6.2), cache em disco com teto de 256 MiB e TTL de 30 dias.

### 4.10 Ajustes em serviços existentes

- `finance-transactions.ts`: a lista e o extrato ganham o join do gasto (selo e valor original) e o filtro `travel`; `PATCH`/`DELETE` de lançamento com `travel_expense_id` responde 409; `moveTo` de categoria recusa tirar um lançamento de viagem da categoria "Viagem"; `create` recusa `travelExpenseId` na entrada.
- `finance-categories.ts`: `ensureTravelCategories(ctx)` resolve/cria a mãe "Viagem" e as seis filhas por `name_key`, chamada pela primeira escrita de gasto e pelo orçamento; a semeadura continua preguiçosa (REV-5-19).
- `finance-accounts.ts`: apagar conta com gasto de viagem responde 409 com a contagem (a mesma regra de recorrência da fase 5); arquivar é permitido e o gasto mantém a conta.
- `goals.ts`: a leitura do orçamento usa `goals.readMany` para a meta ligada, sem cálculo novo; apagar a meta limpa `travel_trips.goal_id`.
- `people.ts`: o detalhe da pessoa ganha as viagens **do próprio dono** (`GET /people/:id/trips`), sem interação e sem cadência.
- `life-areas.ts`: apagar a área limpa `travel_trips.life_area_id` do dono e o desfazer religa.
- `file-refs.ts`: `travel_photos.file_id` e `travel_trips.cover_file_id` contam como referência viva.
- `agenda.ts`: registra o provedor `travel` depois de `people`, sem mudar janela nem orçamento.
- `reminder-horizon.ts`: item `travel_reservation` (entityId = reserva), aviso `remind_minutes` antes do início (24 h para voo, 3 h para os demais quando nulo), às horas do próprio instante; lê por faixa de `start_at` na janela de 30 dias e respeita o orçamento de iterações.
- `search.ts`: `stillVisible` confere viagem viva do mesmo dono (ou membro vivo da cúpula), reserva viva da viagem visível e lugar vivo do dono; os documentos ficam em `entities.ts` (A3).
- `settings.ts`: a chave `online` entra nas `KEYS` e no `storedSettings`/`readSettings`; `cachedSettings` continua somente leitura.
- `exporter.ts`/`vault.ts`: sem lista nova (o exportador despeja todas as tabelas); o `setup` semeia os dois modelos de checklist; `setupFromExport` valida as 14 tabelas e a coluna nova, e semeia os modelos só quando a exportação não tem nenhum.

### 4.11 Jobs

Nenhum job novo obrigatório. O horizonte de lembretes passa a varrer reservas na mesma rodada horária. O `agenda.prune` de 2 anos não toca em viagem, reserva, item, foto nem lugar. O cache de mapas é limpo **na escrita** (LRU quando passa de 256 MiB) e não precisa de job. O cache de cotações é permanente (uma linha por dia e moeda) e entra na exportação.

## 5. API (`/api/v1`, mesmas regras de sessão, CSRF, `Origin` e cota)

### 5.1 Viagens

| Método e caminho                                                                   | Uso                                                          |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `GET /travel/trips?status=&cupolaId=&areaId=&tagId=&year=&q=&sort=&cursor=&limit=` | lista com filtros e paginação por cursor                     |
| `POST /travel/trips`                                                               | cria com paradas, tags, cúpula, conta, orçamento e nota      |
| `GET /travel/trips/overview`                                                       | cartão da Início (próxima, em andamento, lugar sorteado)     |
| `GET /travel/trips/:id`                                                            | detalhe com status derivado, datas efetivas e contadores     |
| `PATCH /travel/trips/:id`                                                          | edita (`baseRevision`); paradas e tags substituem o conjunto |
| `DELETE /travel/trips/:id`                                                         | exclusão lógica com desfazer; devolve o impacto              |
| `GET /travel/trips/:id/impact`                                                     | contadores do diálogo de exclusão                            |
| `PUT /travel/trips/order`                                                          | `{ ids }`, uma transação                                     |
| `PUT /travel/trips/:id/cover`                                                      | `{ photoId, baseRevision }`                                  |
| `PUT /travel/trips/:id/area`                                                       | `{ lifeAreaId }`                                             |
| `PUT /travel/trips/:id/goal`                                                       | `{ goalId }`                                                 |
| `PUT /travel/trips/:id/account`                                                    | `{ accountId }`                                              |
| `GET /travel/trips/:id/map`                                                        | paradas, reservas e lugares para o globo                     |

As rotas estáticas (`/travel/trips/overview`, `/travel/trips/order`) entram antes de `/travel/trips/:id`, como `/tasks/today` e `/projects/overview`.

### 5.2 Roteiro

| Método e caminho                                | Uso                                            |
| ----------------------------------------------- | ---------------------------------------------- |
| `GET /travel/trips/:id/itinerary`               | dias com itens, reservas derivadas e "Sem dia" |
| `POST /travel/trips/:id/itinerary`              | cria item (`day` nulo = "Sem dia")             |
| `PATCH /travel/trips/:id/itinerary/:itemId`     | edita (`baseRevision`)                         |
| `DELETE /travel/trips/:id/itinerary/:itemId`    | apaga com desfazer                             |
| `POST /travel/trips/:id/itinerary/:itemId/move` | `{ day, beforeId, baseRevision }`              |
| `POST /travel/trips/:id/itinerary/:itemId/task` | item vira tarefa da fase 2                     |

### 5.3 Reservas e anexos

| Método e caminho                                                     | Uso                                                |
| -------------------------------------------------------------------- | -------------------------------------------------- |
| `GET /travel/trips/:id/reservations?type=&status=&paid=`             | lista da viagem, ordem por início                  |
| `POST /travel/trips/:id/reservations`                                | cria (campos comuns + próprios do tipo)            |
| `GET /travel/trips/:id/reservations/:reservationId`                  | detalhe com anexos, gasto e aviso                  |
| `PATCH /travel/trips/:id/reservations/:reservationId`                | edita (`baseRevision`)                             |
| `DELETE /travel/trips/:id/reservations/:reservationId`               | apaga, sem apagar o gasto                          |
| `PUT /travel/trips/:id/reservations/:reservationId/paid`             | `{ paid, baseRevision }`; cria o gasto quando paga |
| `POST /travel/trips/:id/reservations/:reservationId/files`           | multipart (`file`); anexo cifrado, até 5           |
| `DELETE /travel/trips/:id/reservations/:reservationId/files/:fileId` | apaga o anexo com desfazer                         |

### 5.4 Dinheiro: câmbio, orçamento e gastos

| Método e caminho                                          | Uso                                                                |
| --------------------------------------------------------- | ------------------------------------------------------------------ |
| `GET /travel/rates?currency=&day=`                        | taxa do dia (cache, última guardada, `stale`)                      |
| `POST /travel/rates/refresh`                              | força a coleta do par/dia (409 com recursos online desligados)     |
| `GET /travel/trips/:id/budget`                            | planejado × previsto × realizado por categoria, total e quem pagou |
| `PUT /travel/trips/:id/budget`                            | `{ totalCents, categories: [{ category, plannedCents }] }`         |
| `GET /travel/trips/:id/expenses?category=&cursor=&limit=` | lista de gastos                                                    |
| `POST /travel/trips/:id/expenses`                         | cria gasto e lançamento                                            |
| `PATCH /travel/trips/:id/expenses/:expenseId`             | edita e atualiza o lançamento (`baseRevision`)                     |
| `DELETE /travel/trips/:id/expenses/:expenseId`            | apaga gasto e lançamento com desfazer                              |
| `PUT /travel/trips/:id/expenses/:expenseId/rate`          | correção manual da taxa (`rateScaled`, `baseRevision`)             |
| `POST /travel/trips/:id/expenses/:expenseId/transaction`  | recria o lançamento que sumiu por fora                             |

### 5.5 Checklists, fotos e lugares

| Método e caminho                                                    | Uso                                           |
| ------------------------------------------------------------------- | --------------------------------------------- |
| `GET /travel/checklist-templates`                                   | modelos do dono (semeia na primeira leitura)  |
| `POST /travel/checklist-templates`                                  | cria modelo                                   |
| `PATCH /travel/checklist-templates/:id`                             | edita (`baseRevision`)                        |
| `DELETE /travel/checklist-templates/:id`                            | apaga modelo com desfazer                     |
| `GET /travel/trips/:id/checklists`                                  | checklists da viagem com progresso            |
| `POST /travel/trips/:id/checklists`                                 | cria (do zero ou de um modelo)                |
| `POST /travel/trips/:id/checklists/apply`                           | `{ templateId }`                              |
| `PATCH /travel/trips/:id/checklists/:checklistId`                   | renomeia/reordena (`baseRevision`)            |
| `DELETE /travel/trips/:id/checklists/:checklistId`                  | apaga com desfazer                            |
| `POST /travel/trips/:id/checklists/:checklistId/items`              | cria item                                     |
| `PATCH /travel/trips/:id/checklists/:checklistId/items/:itemId`     | edita/marca (`baseRevision`)                  |
| `DELETE /travel/trips/:id/checklists/:checklistId/items/:itemId`    | apaga item com desfazer                       |
| `POST /travel/trips/:id/checklists/:checklistId/items/:itemId/task` | item vira tarefa                              |
| `GET /travel/trips/:id/photos`                                      | galeria                                       |
| `POST /travel/trips/:id/photos`                                     | multipart (`file`), até 10 MiB                |
| `PATCH /travel/trips/:id/photos/:photoId`                           | legenda/dia (`baseRevision`)                  |
| `DELETE /travel/trips/:id/photos/:photoId`                          | apaga com desfazer                            |
| `PUT /travel/trips/:id/photos/order`                                | `{ ids }`                                     |
| `GET /travel/places?kind=wish\|visited&q=`                          | "Quero conhecer" e "Por onde andei"           |
| `GET /travel/places/timeline`                                       | linha do tempo e contagem de países e cidades |
| `POST /travel/places`                                               | cria lugar                                    |
| `PATCH /travel/places/:id`                                          | edita (`baseRevision`)                        |
| `DELETE /travel/places/:id`                                         | apaga com desfazer                            |
| `POST /travel/places/:id/visit`                                     | `{ day, tripId?, itineraryItemId? }`          |
| `POST /travel/places/:id/wish`                                      | volta para "Quero conhecer"                   |
| `POST /travel/places/:id/trip`                                      | cria a viagem sonho                           |
| `GET /travel/places/search?q=&limit=`                               | autocomplete de lugar (≤ 8, sem rede)         |

O multipart existe em **dois** pontos novos: o upload de foto da galeria (teto de 10 MiB + moldura) e o anexo de reserva (teto de 50 MiB + moldura), com a exceção estreita de `contentTypeGuard`, como a prévia de extrato da fase 5 e a foto de pessoa da fase 7.

### 5.6 Globo, mapas e geocodificação

| Método e caminho                   | Uso                                                     |
| ---------------------------------- | ------------------------------------------------------- |
| `GET /map/style.json`              | estilo reescrito para o próprio app                     |
| `GET /map/tiles/:z/:x/:y`          | tile vetorial do OpenFreeMap, por repasse               |
| `GET /map/fonts/:fontstack/:range` | glifos                                                  |
| `GET /map/sprite/:name`            | sprites                                                 |
| `GET /travel/geocode?q=`           | busca de lugar no Nominatim (Enter; 1/s)                |
| `GET /travel/world`                | contornos dos países embutidos (asset do app, sem rede) |

`GET /travel/world` serve o GeoJSON versionado (Natural Earth 110m) para o globo sem rede; o mesmo asset está no bundle do front (o servidor existe para o caso de o front não o ter em cache). O estilo nunca devolve host externo: `sources.*.url`/`tiles` e `sprite`/`glyphs` apontam para `/api/v1/map/...`.

### 5.7 Ajustes, agenda, busca, Início e Pessoas

- `GET/PATCH /settings` aceita `online: { enabled }`.
- `GET /agenda` aceita a fonte `travel`; `hiddenSources` aceita `travel`.
- `GET /search` devolve `travel_trip`, `travel_reservation` e `travel_place`; a paleta abre `/viagens/<id>`, `/viagens/<id>?aba=reservas&reserva=<id>` e `/viagens/quero-conhecer?lugar=<id>`.
- `GET /travel/trips/overview` alimenta o cartão da Início.
- `GET /people/:id/trips` devolve as viagens do dono com a pessoa como companheira.

Formas de saída (contratos em `packages/contracts/src/travel.ts`, `travel-money.ts` e `travel-geo.ts`):

- `TravelTrip`: `id`, `name`, `cupolaId`, `myRole`, `status`, `startDay`, `endDay`, `days`, `timeZone`, `coverFileId`, `lifeAreaId`, `tagIds`, `page: { id, title } | null`, `defaultAccountId`, `budgetTotalCents`, `goalId`, `counts: { stops, reservations, expenses, photos }`, `revision`, `createdAt`, `updatedAt`.
- `TravelTripDetail`: o resumo + `stops`, `budget: TravelBudgetSummary`, `checklists: TravelChecklist[]`, `nextReservation: TravelReservation | null`, `companions: PersonRef[]` (só as do dono), `wishPlace: TravelPlace | null`.
- `TravelStop`: `id`, `tripId`, `city`, `country`, `countryCode`, `startDay`, `endDay`, `timeZone`, `lat`, `lon`, `position`, `revision`.
- `TravelItineraryDay`: `{ day: string | null, items: TravelItineraryItem[] }`; `TravelItineraryItem` = `{ id, day, position, title, time, place, note, link, derived: false, revision }` ou a derivada `{ id: '<reservationId>:r', derived: true, reservationId, day, time, title, type, place, status }` (união discriminada por `derived`).
- `TravelReservation`: `id`, `tripId`, `type`, `title`, `startAt`, `endAt`, `timeZone`, `place`, `confirmationCode`, `amountMinor`, `currency`, `amountBrlCents`, `status`, `paid`, `paidExpenseId`, `remindMinutes`, `note`, `flight: { airline, number, origin, destination } | null`, `stay: { address, checkIn, checkOut } | null`, `files: { id, name, size, mime }[]`, `revision`.
- `TravelExpense`: `id`, `tripId`, `category`, `description`, `day`, `amountMinor`, `currency`, `rateScaled`, `rateSource`, `rateDay`, `brlCents`, `accountId`, `paidByUserId`, `paidByName`, `reservationId`, `transactionId`, `revision`.
- `TravelBudgetSummary`: `{ totalCents, plannedCents, predictedCents, realizedCents, remainingCents, percent, categories: [{ category, plannedCents, predictedCents, realizedCents, percent }], payers: [{ userId, name, brlCents }], goal: { id, title, percent, currentValue, targetValue } | null }`.
- `TravelRate`: `{ currency, day, rateScaled, source, stale, fetchedAt }`.
- `TravelChecklist`: `{ id, tripId, name, templateId, position, checkedCount, itemCount, items: TravelChecklistItem[] }`; `TravelChecklistItem` = `{ id, title, checked, position, taskId, revision }`.
- `TravelChecklistTemplate`: `{ id, name, position, items: { id, title, position }[], revision }`.
- `TravelPhoto`: `{ id, fileId, caption, takenDay, position, revision }`.
- `TravelPlace`: `{ id, name, city, country, countryCode, lat, lon, note, kind, tripId, itineraryItemId, visitedDay, revision }`.
- `TravelOverview`: `{ next: TravelOverviewTrip | null, current: TravelOverviewTrip | null, wish: TravelPlace | null }`; `TravelOverviewTrip` = `{ tripId, name, coverFileId, startDay, endDay, status, daysUntil, dayNumber, totalDays, destinationCode, originCode, todayItems, nextReservation: { type, title, startAt, timeZone } | null, checklist: { name, checkedCount, itemCount } | null }`. `originCode` é a origem do primeiro voo da viagem (ou `null`, e o cartão mostra só o destino); `todayItems` são até 4 itens do roteiro de hoje (reservas derivadas incluídas), `{ time, title }`, só em `current`.
- `TravelMapData`: `{ stops, reservations, places, visitedCountryCodes }`.
- `TravelPlaceSearch`: `{ items: { displayName, name, city, country, countryCode, lat, lon }[] }`.

### 5.8 Contratos (`packages/contracts`) e `LIMITS`

Arquivos novos `travel.ts`, `travel-money.ts` e `travel-geo.ts`, com `TRAVEL_STATUSES` (seis) e `TRAVEL_STORED_STATUSES` (três), `TRAVEL_RESERVATION_TYPES`, `TRAVEL_RESERVATION_STATUSES`, `TRAVEL_BUDGET_CATEGORIES`, `TRAVEL_RATE_SOURCES`, `TRAVEL_PLACE_KINDS`, `TRAVEL_CURRENCIES` (30, com `minorUnits` e símbolo), `TRAVEL_COUNTRY_CODES`, `RATE_SCALE`, `travelMoneySchema` e os schemas de entrada/saída acima. Acréscimos em `agenda.ts` (fonte, kinds, ícones, `meta`), `reminders.ts` (`travel_reservation`), `settings.ts` (`online`), `finance.ts` (`travelExpenseId` na saída do lançamento, filtro `travel`/`travelTripId`, `TravelTransactionBadge`), `notes.ts` (`PageAttached.travelTrip`), `people.ts` (`trips` no detalhe), `common.ts` e `index.ts`.

Tetos em `LIMITS`:

- campos: `travelTripName` 120, `travelStopCity` 120, `travelStopCountry` 80, `travelItineraryTitle` 200, `travelItineraryPlace` 200, `travelItineraryNote` 500, `travelItineraryLink` 2 048, `travelReservationTitle` 200, `travelReservationPlace` 200, `travelConfirmationCode` 60, `travelReservationNote` 1 000, `travelAirline` 120, `travelFlightNumber` 20, `travelAirport` 80, `travelAddress` 300, `travelCheckIn` 20, `travelChecklistName` 120, `travelChecklistItemTitle` 200, `travelPhotoCaption` 200, `travelPlaceName` 120, `travelPlaceCity` 120, `travelPlaceCountry` 80, `travelPlaceNote` 1 000;
- listas: `travelTrips` 500, `travelStopsPerTrip` 30, `travelItineraryItemsPerTrip` 1 000, `travelItineraryItems` 20 000, `travelReservationsPerTrip` 100, `travelReservationFiles` 5, `travelExpensesPerTrip` 1 000, `travelExpenses` 20 000, `travelPhotosPerTrip` 200, `travelChecklistsPerTrip` 20, `travelChecklistItems` 100, `travelChecklistTemplates` 20, `travelTemplateItems` 100, `travelCompanionsPerTrip` 20, `travelPlaces` 2 000, `travelTagsPerTrip` 20, `travelCurrencies` 30, `travelBudgetCategories` 6;
- números: `travelPhotoMaxBytes` 10 MiB, `travelPhotoMaxPixels` 12 000 000, `travelPhotoMaxSide` 4 096, `travelPhotoUploadMaxBytes` 10 MiB, `travelRateScale` 100 000 000, `travelReservationMaxDays` 30, `travelRemindMinutesMax` 10 080, `travelRatesWindowDays` 30, `travelGeocodePerSecond` 1, `travelGeocodeResults` 5, `travelMapCacheBytes` 256 MiB, `travelMapCacheTtlDays` 30, `travelTileMaxBytes` 524 288, `travelStyleMaxBytes` 2 097 152, `travelExternalTimeoutMs` 8 000;
- agenda: `agendaSources` 9, `agendaKinds` 11, `agendaIcons` 10.

### 5.9 Cliente do front

`apps/web/src/api/travel.ts`, `travel-money.ts`, `travel-hooks.ts`, `travel-place-hooks.ts`, `map.ts` + hooks. Chaves: `['travel']`, `['travel', 'list', filtros]`, `['travel', id]`, `['travel', id, 'itinerary']`, `['travel', id, 'reservations']`, `['travel', id, 'budget']`, `['travel', id, 'expenses']`, `['travel', id, 'checklists']`, `['travel', id, 'photos']`, `['travel', id, 'map']`, `['travel', 'overview']`, `['travel', 'rates', currency, day]`, `['travel', 'places', kind]`, `['travel', 'timeline']`, `['travel', 'checklist-templates']`. Escrita de viagem invalida `['travel']`, `['agenda']` (fonte viagens), `['search']` e `['travel', 'overview']`; gasto invalida `['travel', id, 'budget']`, `['travel', id]` e `['finance']`; reserva paga invalida `['finance']` e `['travel', id, 'budget']`; foto invalida `['travel', id, 'photos']` e `['travel', id]`; lugar invalida `['travel', 'places']`, `['travel', 'timeline']` e `['search']`.

### 5.10 Códigos de erro

| Situação                                                                                                                                           | Código HTTP / `code`            |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| corpo/query inválido, campo calculado na entrada, dia fora da viagem, data invertida, moeda fora da lista                                          | 400 `validation_error`          |
| viagem, parada, item, reserva, gasto, foto, lugar, modelo, pessoa, conta, meta ou cúpula de outro dono                                             | 404 `not_found`                 |
| membro abaixo do papel mínimo (viewer escrevendo, editor apagando viagem ou foto de outro)                                                         | 403 `forbidden`                 |
| revisão otimista vencida, teto de lista/campo de serviço, lançamento de viagem editado no Finanças, conta com gasto apagada, gasto já virou tarefa | 409 `conflict`                  |
| recursos online desligados (cotação, busca de lugar, repasse de mapa)                                                                              | 409 `invalid_state`             |
| foto acima de 10 MiB, anexo acima de 50 MiB                                                                                                        | 413 `payload_too_large`         |
| fonte externa fora do ar, timeout ou resposta acima do teto                                                                                        | 502 `network` / `timeout`       |
| sessão ausente/expirada, CSRF, `Origin` ou `content-type` errado                                                                                   | 401/403/415 (guardas da fase 0) |

Os esquemas de entrada são os de 5.8 (todos `strictObject`); a mensagem é fechada e nunca ecoa o valor recusado, o nome da viagem, o código de confirmação ou a taxa.

## 6. Segurança

### 6.1 Modelo de ameaça

Ativos novos: **onde o dono está e vai estar** (viagem, parada, reserva, coordenada), **quanto gastou** (inclusive em moeda estrangeira e o número do cartão, que não é guardado), **documentos de viagem** (PDF do bilhete com nome e código de reserva) e **fotos** (que podem ter pessoas e lugares). Adversários: site malicioso no mesmo navegador (CSRF/DNS rebinding), conteúdo hostil que entra (PDF, foto, nomes e notas de lugar vindos do Nominatim), outro programa local, disco roubado, dependência comprometida e — novo nesta fase — **serviço externo** (AwesomeAPI, Frankfurter, Nominatim e OpenFreeMap) e **membro de cúpula** com papel menor.

### 6.2 SSRF no repasse de mapas

O repasse é a maior superfície nova: ele busca uma URL por causa de um pedido do navegador.

- **Só hosts fixos**: `tiles.openfreemap.org` (tiles, glifos, sprites e estilo), `economia.awesomeapi.com.br`, `api.frankfurter.app` e `nominatim.openstreetmap.org`. Nenhum host, esquema ou porta vem de parâmetro, banco ou resposta.
- **Caminhos validados**: `z`, `x`, `y` inteiros com faixa (z ≤ 14, x/y dentro de `2^z`), `fontstack` só `[A-Za-z0-9 _,-]{1,64}`, `range` só `0-255`/`256-511`/… com três dígitos e até 512, `sprite` de uma lista fechada (`basic`, `basic@2x`), `style` da lista fechada (`liberty`, `bright`, `positron`), `currency` da lista ISO, `day` `AAAA-MM-DD` real. Fora disso, 400 antes de qualquer `fetch`.
- **Sem redirecionamento**: `redirect: 'error'` (um `302` falha a chamada), como no cliente do Google (fase 3). Timeout de 8 s com `AbortSignal`, corpo com teto por tipo (tile 512 KiB, glifo 512 KiB, estilo/sprites 2 MiB) e `cache: 'no-store'` (o cache é o nosso).
- **Resposta servida com o tipo certo**: tile `application/vnd.mapbox-vector-tile`, glifo `application/x-protobuf`, estilo `application/json`, sprite `image/png`; `nosniff` e CSP de conteúdo do usuário (`sandbox; default-src 'none'`) nos binários. Nenhum corpo é refletido sem validação de tipo.
- **Estilo reescrito**: o JSON do estilo é lido e reconstruído com as fontes apontando para `/api/v1/map/...`; chaves desconhecidas que tragam URL absoluta são descartadas, e um teste falha se a resposta citar `openfreemap.org` ou qualquer `http(s)://`.
- **Geocodificação**: a consulta sai com o texto digitado (≤ 120, sem controle, sem HTML) e nada mais; a resposta é lida como JSON com campos fechados (`display_name`, `name`, `address.city`, `address.country`, `address.country_code`, `lat`, `lon`), strings cortadas no teto, coordenadas validadas na faixa e `country_code` contra a lista fechada.
- **Cota**: 1 pedido por segundo no Nominatim (fila global), 5 resultados, 30 dias de cache; a de cotação é 1 série por par e por dia (o cache de banco é a cota); o repasse de mapa é limitado pelo cache de 256 MiB e pelo tamanho por objeto.

### 6.3 Privacidade: o que sai da máquina

| Destino     | O que sai                                                     | O que nunca sai                                                      |
| ----------- | ------------------------------------------------------------- | -------------------------------------------------------------------- |
| AwesomeAPI  | o par (`EUR-BRL`) e, na série, a quantidade de dias           | usuário, viagem, valor, local, coordenada, IP do navegador           |
| Frankfurter | o par e a data                                                | idem                                                                 |
| Nominatim   | o texto digitado na busca de lugar e um `User-Agent` genérico | quem buscou, a viagem, as datas, as outras buscas, o IP do navegador |
| OpenFreeMap | z/x/y do tile, o nome do estilo, o glifo e o sprite pedidos   | idem, mais: o navegador do usuário nunca fala com o serviço          |
| Google      | nada de viagem                                                | tudo de viagem (6.7)                                                 |
| IA          | nada nesta fase                                               | tudo                                                                 |

- O pedido do navegador sai sempre do **processo local** (o endereço de origem é o do servidor), então o IP visível aos serviços é o da máquina, como no Google da fase 3, e nunca o do navegador.
- **Log**: nenhum nome de viagem, cidade, local, código de confirmação, valor, taxa, coordenada ou caminho de foto vai para o log. Erro externo leva o id da chamada e o código fechado (`network`, `timeout`, `rate_limited`), nunca o termo da busca nem a URL completa.
- **Cache**: cotações no banco cifrado; tiles em disco sob `<dataDir>/map-cache/`, com nomes derivados de z/x/y (sem consulta do usuário), apagados pelo LRU e **fora** de `data/` nos testes (o `dataDir` do teste é pasta temporária).

### 6.4 CSP

A CSP ganha **uma** diretiva: `worker-src 'self' blob:`. A MapLibre monta o worker a partir de um `Blob`, e `worker-src` é o que autoriza; sem ela o globo não sobe. O mínimo proposto é:

```
default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

- **`connect-src 'self'` continua fechado**: tiles, estilo, glifos, sprites, cotação e busca passam pelo próprio app.
- **`img-src`** já tem `blob:` e `data:` (fase 1), que cobrem o canvas e os sprites da MapLibre; **`style-src-attr 'unsafe-inline'`** já existe desde o FullCalendar (geometria), e a MapLibre posiciona canvas por atributo, não por `<style>`.
- **Sem `<style>` novo**: o CSS da MapLibre entra pelo bundle (`*.css` de `'self'`), não por injeção; um teste falha se a tela do globo injetar `<style>` (a guarda do `<style>` vazio do FullCalendar continua valendo).
- O teste S28 da fase 3 ganha a varredura dos quatro hosts: a CSP não pode citá-los e o `dist` não pode contê-los; `worker-src` é a única linha nova, e a diretiva `child-src` não volta.

### 6.5 Fotos, anexos e poliglota

- **Foto da galeria**: 10 MiB, tipo por magic bytes, raster PNG/JPEG/WEBP até 12 MP e 4096 px, recusando SVG, GIF, AVIF, HTML e poliglota (a checagem de marcação ativa da fase 1 rebaixa para `octet-stream`); o navegador re-encoda para 2560 px, o que remove EXIF/GPS. O arquivo é cifrado (AES-256-GCM, AAD do id) e sai por `GET /files/:id` com `nosniff`, CSP `sandbox` e `Content-Disposition: inline` só para raster seguro.
- **Anexo de reserva**: 50 MiB, mesma decisão de tipo e mesma cifra; PDF abre na moldura do próprio app com a CSP `sandbox` sem scripts e `X-Frame-Options: SAMEORIGIN` (regra da fase 1). Nenhum anexo é servido como HTML, e o nome é sanitizado.
- **Arquivos órfãos**: `fileHasLiveReference` conta `travel_photos` e `travel_trips.cover_file_id`, então a limpeza de órfãos não apaga foto em uso; apagar foto/capa é exclusão lógica com desfazer, e o desfazer depois da purga de órfãos não tem o que restaurar (mesmo risco aceito desde a fase 1).

### 6.6 Isolamento por `user_id` e por cúpula

- Toda tabela nova tem `user_id`; toda consulta de viagem pessoal usa `scoped` e id de outro dono responde **404**. Viagem de cúpula resolve o papel por `cupola_members`: não-membro e removido **404**, membro abaixo do papel **403**, cúpula pessoal sempre `owner`.
- O `resolution` é uma porta só (`travel/access.ts`, no molde de `projects/roles.ts`): `requireTrip(ctx, tripId, minimum)` devolve a viagem, a cúpula e o papel; **nenhum** serviço de viagem lê `travel_*` sem passar por ela. As tabelas filhas (parada, item, reserva, gasto, checklist, foto, orçamento) sempre conferem o `trip_id` da viagem resolvida — id de outra viagem responde 404 mesmo sendo do mesmo dono.
- **Companheiros** são `user_id` de quem ligou: o outro membro não vê a linha e a resposta omite `people`/`companions` (ausente, não vazio), como na tarefa de projeto da fase 7.
- **Finanças**: o lançamento tem `user_id = paid_by_user_id`; um membro não lê o Finanças do outro pela rota de Finanças (continua `scoped`), mas vê o gasto e o "quem pagou" na viagem. Editar o gasto de outro membro não abre o Finanças dele: a escrita no lançamento é interna e restrita ao serviço.
- **Nota**: a nota da viagem em cúpula passa pelo `page-access.ts` (fase 6); a viagem não é atalho para ler conteúdo de página de outro membro.
- **Lugares**: sempre pessoais; o globo de "Por onde andei" de um membro não mostra o do outro.

### 6.7 Google, IA e exportação

- **Nada de viagem vai ao Google**: viagem, parada, reserva, item de roteiro, gasto e lugar nunca viram evento; o motor de envio não conhece `travel_*` e ignora qualquer `travelId`; o teste de integração roda viagem + reserva + evento no mesmo dia contra o servidor falso e confirma **zero** requisição com dado de viagem.
- **IA**: nada de viagem vai a provedor de IA nesta fase; a regra para a fase 11 é explícita: viagem, local, reserva, código de confirmação, valor e foto ficam fora do contexto por padrão, com opt-in por item.
- **Exportação**: o backup é o arquivo do cofre mais os blobs cifrados, então a galeria entra sem lista nova; a exportação em JSON leva as 14 tabelas, a coluna nova e as linhas de `files` das fotos, e a importação valida cada linha (listas fechadas, dias reais, moedas, taxas, faixas, FKs do mesmo dono) e reindexa a busca.

### 6.8 Termos de uso do Nominatim e do OpenFreeMap

- **Nominatim**: uso de instância pública com, no máximo, 1 requisição por segundo (o contrato impõe a fila global), `User-Agent` identificando o app, **sem autocomplete** (só Enter), cache de 30 dias por consulta, sem "bulk geocoding" e sem uso comercial em massa. O app não faz geocodificação reversa nem carrega o mapa do Nominatim. Se o dono passar a usar em volume, a saída é instância própria — registrada em "Ideias futuras".
- **OpenFreeMap**: uso dos tiles públicos com cache local (o repasse e o cache de 256 MiB reduzem o volume), atribuição obrigatória no canto do mapa ("© OpenFreeMap © OpenStreetMap") com link, sem remoção; o app não redistribui os tiles nem os usa fora das telas de viagem. A atribuição entra por texto (não por imagem), com link acessível.
- **Natural Earth**: domínio público, sem atribuição obrigatória; o arquivo versionado tem a origem registrada no `NOTAS.md` do protótipo e na seção 8.

### 6.9 Tetos e custo

500 viagens, 30 paradas por viagem, 1 000 itens de roteiro por viagem (20 000 no cofre), 100 reservas por viagem, 5 anexos por reserva, 1 000 gastos por viagem (20 000 no cofre), 200 fotos por viagem, 20 checklists por viagem, 100 itens por checklist, 20 modelos com 100 itens, 20 companheiros por viagem, 2 000 lugares, 20 tags por viagem, 6 categorias de orçamento, 30 moedas. Estourar responde **409** (teto de serviço) ou **400** (lista/campo pelo zod), e tamanho de arquivo responde **413**. A lista não carrega filhos: paradas, tags e progresso de checklist vêm de consultas restritas à página; o orçamento é agregado no banco (quatro consultas no máximo); o repasse de mapa é servido do cache. Medições em `docs/medicoes/fase-8.md`.

### 6.10 Testes de segurança obrigatórios

Viagem, parada, item, reserva, gasto, foto, lugar, modelo e checklist de outro dono respondem **404** em toda rota com id (matriz com usuário sintético e com cúpula alheia); `viewer` escrevendo e `editor` apagando viagem respondem **403**; membro removido volta a 404. Companheiro de outro membro não aparece na resposta. Gastar com conta de outro dono responde 404; editar lançamento de viagem no Finanças responde 409; apagar conta com gasto responde 409. O repasse recusa host, caminho, `z/x/y` fora da faixa, `fontstack` estranho e sprite desconhecido, e não segue redirecionamento; o estilo servido não cita host externo; nenhum teste toca a rede (clientes falsos contam chamadas). Nominatim com 2 pedidos no mesmo segundo: o segundo espera (teste do relógio injetado). Foto SVG/HTML/600 px/poliglota e anexo acima de 50 MiB são recusados; foto com HTML embutido não sai inline. Com `online.enabled = false`, cotação, busca e repasse respondem 409 `invalid_state` e nenhum cliente externo é chamado. Nenhum log com nome, local, código, valor, taxa, coordenada ou caminho. Nada de viagem chega ao Google (zero requisição no servidor falso).

## 7. Front

### 7.1 Rotas (substituem o `AreaPlaceholderPage` de `/viagens`)

| Rota                                                                                         | Tela                                                  |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `/viagens?status=&cupula=&area=&tag=&ano=`                                                   | lista de viagens, sonhos e arquivo (padrão)           |
| `/viagens/nova`                                                                              | criação (diálogo em tela cheia no celular)            |
| `/viagens/quero-conhecer`                                                                    | "Quero conhecer" com lista e globo                    |
| `/viagens/por-onde-andei`                                                                    | "Por onde andei" com globo, contagem e linha do tempo |
| `/viagens/modelos`                                                                           | modelos de checklist                                  |
| `/viagens/:tripId?aba=visao\|roteiro\|reservas\|orcamento\|checklists\|fotos\|lugares\|mapa` | detalhe com abas                                      |

Bloco lazy próprio, `data-area="travel"`, tokens `--area-travel-*` e ícone `Plane` (o mesmo `#i-aviao` do protótipo). A paleta de comandos abre `/viagens/<id>` para `travel_trip`, a reserva na aba certa e o lugar em "Quero conhecer". O atalho **V** (com o foco fora de campo de texto) abre a criação em qualquer tela de `/viagens`.

### 7.2 Decisão → telas (regra nova do processo)

Toda decisão do dono tem tela; a tabela fecha a regra da decisão 18 e corrige o esquecimento da fase 7 (a tela do vCard).

| Decisão do dono                                   | Telas exigidas                                                                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Viagem (nome, capa, área, tags, nota, paradas) | `/viagens`, `/viagens/nova`, `/viagens/:id?aba=visao` (capa, área, tags, nota, paradas), `/viagens/:id?aba=fotos` (capa)                                                                    |
| 2. Status                                         | lista (selo por status), detalhe, cartão da Início, calendário; sonho em `/viagens?status=sonho`                                                                                            |
| 3. Roteiro arrastável                             | `/viagens/:id?aba=roteiro` (dias, "Sem dia", arrastar, "Mover para…", desfazer)                                                                                                             |
| 4. Reservas                                       | `/viagens/:id?aba=reservas` (lista, diálogo por tipo, anexos, pago), detalhe da reserva, item derivado no roteiro                                                                           |
| 5. Agenda                                         | `/calendario` (fonte Viagens, faixa, reservas, itens), Agenda de hoje na Início                                                                                                             |
| 6. Câmbio online                                  | campos de valor/moeda/cotação no gasto e na reserva (aba Orçamento e diálogo de reserva); aviso de cotação do dia mais próximo                                                              |
| 7. Orçamento e gastos                             | `/viagens/:id?aba=orcamento` (planejado × previsto × realizado, total, falta, quem pagou)                                                                                                   |
| 8. Finanças                                       | `/financas/lancamentos` (selo, valor original, filtro Viagens, leitura com "editar na viagem"), `/financas/categorias` ("Viagem" e filhas), `/metas/:id` (meta ligada), orçamento da viagem |
| 9. Globo                                          | `/viagens/quero-conhecer`, `/viagens/por-onde-andei`, `/viagens/:id?aba=mapa`, cartão do lugar e pino solto                                                                                 |
| 10. Recursos online                               | `/configuracoes` (interruptor "Recursos online"), globo em modo contorno, "Abrir no mapa" em cada local                                                                                     |
| 11. Mala e checklists                             | `/viagens/:id?aba=checklists`, `/viagens/modelos`, diálogo "aplicar modelo" e "transformar em tarefa"                                                                                       |
| 12. Documentos                                    | nenhuma (não há área nem campo; os documentos ficam na nota)                                                                                                                                |
| 13. Diário, fotos e lugares                       | `/viagens/:id?aba=visao` (diário/nota), `?aba=fotos` (galeria), `?aba=lugares` (marcar visitado)                                                                                            |
| 14. "Quero conhecer" e "Por onde andei"           | `/viagens/quero-conhecer`, `/viagens/por-onde-andei` (contagem e linha do tempo)                                                                                                            |
| 15. Pessoas                                       | `/viagens/:id?aba=visao` (companheiros) e `/pessoas/:id` (bloco "Viagens")                                                                                                                  |
| 16. Cúpula                                        | seletor de cúpula em `/viagens/nova` e no filtro da lista; membros em leitura no detalhe; "quem pagou" no orçamento                                                                         |
| 17. Início, Ctrl+K, sino, modelo, projetos        | cartão "Próxima viagem" na Início, Ctrl+K, painel do sino, Anotações (modelo "Viagem"); projetos sem mudança                                                                                |
| 18. Processo                                      | esta tabela e a seção 9                                                                                                                                                                     |
| 19. Testes sem rede                               | sem tela nova; os fakes cobrem as telas de cotação, busca e globo                                                                                                                           |

### 7.3 Lista de viagens

Busca no topo (debounce ~250 ms), filtros de **status** (seis, com "sonho" e "arquivo" separados), cúpula, área, tag e ano, e ordenação (data, nome, criação). Cada linha/cartão: capa (ou faixa da área), nome, destino (cidade da primeira parada ou "Sem destino"), datas ("3–9 mar 2027" ou "Sonho"), status em texto, contagem de dias, próxima reserva e o anel da checklist. Em 360 px cada viagem vira cartão; em 1280 px a lista é uma grade de cartões (não tabela). Vazio ("Nenhuma viagem ainda. Crie a primeira."), carregando e erro com "tentar de novo"; a contagem é anunciada por `aria-live`. Teclado: setas/Home/End com foco no cartão, `Enter` abre, `V` cria. A seção "Sonhos" no topo mostra as viagens sem data e o botão "Ver no globo".

### 7.4 Detalhe: cabeçalho e visão geral

Cabeçalho com capa, nome, destino, datas, status, cúpula e ações "Editar", "Compartilhar no globo" (abre `?aba=mapa`) e o menu de exclusão, cujo diálogo lista **quantas reservas, gastos (com total), fotos e itens** serão apagados e avisa que os lançamentos saem do Finanças e a nota fica. Abas:

- **Visão geral**: resumo (datas, dias, contagem, orçamento), próxima reserva, paradas (ordem, com "ver no globo"), companheiros (com avatar, só os do dono, e o seletor de pessoas), nota/diário (abrir, criar, desvincular) e os alertas ("2 itens em Sem dia", "cotação de outro dia", "dias removidos do roteiro").
- **Roteiro**, **Reservas**, **Orçamento**, **Checklists**, **Fotos**, **Lugares** e **Mapa** nas seções seguintes.

### 7.5 Roteiro

Uma seção por dia (com o dia da semana e o "hoje" destacado quando a viagem está em andamento), o dia com os itens em ordem, as reservas derivadas no topo (selo do tipo, hora e local) e o botão "Adicionar item". Arrastar com o mouse/toque reordena e move entre dias (o `@fullcalendar/interaction` já instalado não serve aqui: o arrastar é o `drag`/`drop` nativo do HTML com `pointer` e `dataTransfer`, sem dependência nova); o menu **"Mover para…"** por teclado lista os dias e "Sem dia", com subir/descer/topo/fim. Cada movimento mostra o toast "Item movido" com "Desfazer" e anuncia por `aria-live`. A caixa **"Sem dia"** aparece no fim, com contagem, e explica em texto por que os itens estão ali ("dias que saíram da viagem"). Item vira tarefa por "Transformar em tarefa". Vazio por dia ("Nada marcado para este dia") e vazio geral ("Comece o roteiro"). O sonho mostra só "Sem dia" com o aviso "Sem datas ainda".

### 7.6 Reservas

Lista por data, com tipo (ícone + nome), local, horário no fuso do usuário e o do lugar entre parênteses, status, valor com a moeda original e o convertido, selo "pago" e o link do gasto. Diálogo por tipo (campos comuns + os próprios), com validação no ponto, fuso com sugestão do lugar, moeda de uma lista fechada e a cotação do dia carregada (com "usar taxa manual" e o aviso quando a cotação é de outro dia). Anexos com envio, prévia de PDF e remoção; "Marcar como pago" pergunta a conta (a padrão da viagem vem marcada) e mostra o valor em reais antes de confirmar. Apagar reserva paga avisa que o gasto fica. O status "confirmada" é o que move a viagem para "reservada" e a tela mostra isso em texto.

### 7.7 Orçamento e gastos

Cabeçalho com total planejado, previsto, realizado, falta e a barra (realizado ÷ planejado, com `aria-valuenow`), mais a meta ligada (percentual e valor, quando houver). A tabela por categoria (planejado, previsto, realizado, falta) usa `<table>` com `<bdi>` nos nomes. "Editar orçamento" abre o total e as seis categorias com o leitor de reais (`parseBrl` do contrato, nunca `parseFloat`). A lista de gastos mostra descrição, categoria, dia, valor original + cotação, valor em reais, conta, **quem pagou** e as ações editar/apagar/corrigir a taxa; a linha de gasto de reserva mostra o selo da reserva e leva a ela. O botão "Novo gasto" pede valor, moeda, dia, categoria, descrição, conta (padrão da viagem) e a taxa (automática ou manual, com o aviso de recursos online desligados). Todo gasto mostra o link "ver no Finanças". Vazio e erro com tentar de novo; nada é recalculado na tela.

### 7.8 Globo e lugares

`/viagens/quero-conhecer` e `/viagens/por-onde-andei` abrem o **globo lazy** (MapLibre) com a lista ao lado (1280) ou abaixo (360). Elementos: a Terra girando devagar (parada por `prefers-reduced-motion` e pelo botão "Parar a rotação"), o campo de busca com "Enter para buscar", os resultados (até 5) em lista com teclado, o pino solto e o cartão do lugar ("Criar viagem para cá", "Adicionar a Quero conhecer", "Marcar como visitado", "Abrir no mapa"). Em "Por onde andei": países visitados pintados em água-marinha, cidades como pinos, a contagem ("3 países, 12 cidades") em texto e a linha do tempo por ano. Na viagem (`?aba=mapa`): paradas ligadas por arcos, reservas e roteiro do dia ao aproximar, e a capa da parada no cartão. Com "Recursos online" desligado: só os contornos, sem campo de busca, com o aviso "Mapa detalhado desligado nos Ajustes" e "Abrir no mapa" em cada local. Alternativa em lista sempre visível (paradas, lugares e reservas com botão "Ver no globo"), foco visível e navegação por teclado em todos os controles.

### 7.9 Checklists

Por viagem, cada checklist com nome, progresso ("3 de 12") e itens marcáveis (checkbox acessível, `Enter`/`Espaço`), com adicionar, renomear, reordenar (arrastar e menu "Mover para…") e apagar. "Nova checklist" oferece o modelo (Mala, Antes de sair, os próprios) ou do zero; "Editar modelos" leva a `/viagens/modelos`, onde os modelos são criados, renomeados, reordenados e apagados com desfazer, e cada item pode ser editado. "Transformar em tarefa" aparece no item de checklist da viagem, com confirmação, e o item passa a mostrar "Tarefa criada" com link. O progresso alimenta o anel do cartão da Início. Vazio ("Nenhuma checklist. Comece pela Mala.").

### 7.10 Fotos

Grade de fotos (3 colunas em 360, 5 em 1280) com envio por botão (múltiplo, até 10 MiB cada, com o contador e o erro por arquivo), legenda, dia, reordenar e "Usar como capa"; prévia em diálogo com a navegação por teclado (setas) e o texto alternativo. Apagar com desfazer; a capa aparece com o selo "Capa". O upload reduz a 2560 px no navegador (`canvas`/`toBlob`) antes de enviar. Vazio ("Nenhuma foto ainda") e o aviso quando a viagem não tem capa.

### 7.11 Início: o cartão de embarque

O cartão **"Próxima viagem"** é construído **depois** do protótipo estático aprovado (pista P, 9.1) e segue o desenho aprovado:

- **Visual**: a capa ao fundo com véu água-marinha; o código ou nome do destino em letras grandes ("LIS"), com um voo tracejado da origem ao destino; a contagem regressiva em dígitos de painel de aeroporto, com virada suave que respeita `prefers-reduced-motion`; um canhoto picotado com a próxima reserva e o horário; e um anel com o progresso da checklist.
- **Durante a viagem**: vira "Dia 3 de 7" com o roteiro de hoje (até 4 itens com hora).
- **Sem viagem marcada**: mostra um lugar **sorteado** de "Quero conhecer", com "Planejar viagem" (cria a viagem sonho do lugar; o "Criar viagem para cá" fica no cartão do globo).
- **Desenho aprovado**: `design/prototipos/embarque/` (aprovado pelo dono em 22/11/2026); as medidas e cores estão no `NOTAS.md` de lá.
- **Sem nada**: o cartão não aparece.
- Funciona em claro, escuro e 360 px, com texto equivalente para leitor de tela (o destino e a contagem não são só imagem) e link para a viagem.

### 7.12 Busca, sino e calendário

O Ctrl+K acha viagem por nome e parada, reserva pelo **código de confirmação** (e por título/local) e lugar por nome/cidade/país, com o ícone da área e o tipo certo, e abre o destino (viagem na aba certa, reserva no detalhe, lugar em "Quero conhecer"). O painel do sino mostra "Voo AA123 · Lisboa", "Hospedagem em Porto" e "Passeio em Sintra" com o horário no fuso do usuário, e o link abre a reserva; dispensar não recria o mesmo aviso. No calendário, a fonte **"Viagens"** nasce ligada, com a faixa da viagem, as reservas e os itens com horário na paleta `teal`; desligar esconde só os marcadores. A Agenda de hoje da Início mostra as reservas e os itens com hora do dia.

### 7.13 Ajustes: "Recursos online"

Em `/configuracoes`, um bloco "Recursos online" com um interruptor (ligado por padrão), a explicação em texto ("globo detalhado, busca de lugar e cotação online; desligado, o mapa fica só com os contornos, a cotação passa a ser manual e cada local ganha 'Abrir no mapa'") e o estado lido do servidor. A mudança grava em `settings.online` e invalida as chaves de cotação, lugares e globo. O bloco salienta que nada de viagem sai da máquina e que os serviços externos veem só o par de moedas, o texto buscado ou o tile pedido.

### 7.14 Estados, teclado, celular e acessibilidade

Vazio, carregando e erro em toda tela; foco visível; menu acessível em toda linha; `aria-live` ao criar, mover, pagar, apagar e desfazer; nenhuma informação só por cor (status com texto, país visitado com nome na lista, cotação com o dia). 360 px: lista em cartões, detalhe em coluna, abas roláveis, diálogos em tela cheia, globo com a lista abaixo e altura fixa; 1280 px: lista em grade e detalhe em duas colunas quando couber. Claro/escuro pelos tokens da área, sem cor fixa (`no-fixed-colors` cobre `apps/web` e `packages/ui`). Nomes de viagem, cidade, lugar e descrição saem como nó de texto do React com `<bdi>` nas listas. O leitor de tela real continua não medido (limitação das fases anteriores), mas papéis, nomes, ordem de foco e anúncios entram no QA.

## 8. Dependências novas

| Dependência                  | Versão | Onde                                  | Por quê                                                                              |
| ---------------------------- | ------ | ------------------------------------- | ------------------------------------------------------------------------------------ |
| `maplibre-gl`                | `^5`   | `apps/web` (import dinâmico no globo) | globo com projeção globo, tiles vetoriais, arcos e pinos; MIT; sem chave             |
| contornos dos países (asset) | —      | `apps/web/public/` ou `src/assets/`   | GeoJSON Natural Earth 110m (domínio público, ~150 KB), versionado; funciona sem rede |

- **`topojson-client` não entra**: o contorno é convertido uma vez, fora do runtime, por `scripts/build-world-outlines.mjs` (ferramenta de desenvolvimento, sem dependência no app), e o GeoJSON resultante é versionado. Se o orquestrador preferir TopoJSON para economizar bytes, `topojson-client` entra como **devDependency** e o asset continua GeoJSON no bundle; o app não ganha dependência de runtime por isso.
- **`natural-earth`/`world-atlas` não entram como dependência**: os dados são um asset público, não um pacote npm a atualizar.
- **Nada mais**: o arrastar é HTML nativo, o upload usa `canvas`/`toBlob`, o dinheiro é o `parseBrl`/`formatCurrency` das fases 5 e o vCard não muda. `package.json` e `package-lock.json` mudam **só** por `maplibre-gl` (e o eventual `topojson-client` de desenvolvimento).
- **CSP**: o mínimo é `worker-src 'self' blob:` (6.4). Não é preciso `child-src`, `script-src blob:` nem liberar `connect-src`; o CSS da MapLibre vem pelo bundle.

## 9. Plano de implementação

Construção em TDD: vermelho → verde → refatorar, um comportamento por vez, pela interface pública. A fronteira principal é a **rota HTTP** com Hono + domínio + banco temporário real, no molde de `finance.test.ts`, `projects.test.ts` e `people.test.ts`; a secundária é o **e2e Playwright** das jornadas; os testes de tela com `fake-api` ficam só onde a regra é visual (cartão de embarque, anel da checklist, globo em modo contorno). Os clientes externos são **fakes injetáveis** e a guarda de rede dos projetos do Vitest continua valendo (decisão 19).

### 9.1 Pista P — protótipo do cartão de embarque (bloqueia a F6)

Antes de construir o cartão real, uma pista própria entrega o **protótipo HTML estático** em `design/prototipos/embarque/` (`index.html`, `estilos.css`, `NOTAS.md`), com os tokens do Ateliê, o grão de papel, a capa com véu água-marinha, o "LIS" grande, o voo tracejado, a contagem em dígitos de painel (com `prefers-reduced-motion`), o canhoto e o anel da checklist, nas variantes: claro, escuro, 360 px, "durante a viagem" e "sem viagem (lugar sorteado)". O dono aprova o protótipo antes de a F6 começar; a aprovação é registrada no commit e a F6 reproduz o aprovado com componentes do `packages/ui` (sem imagem de fundo além da capa, sem `style=` de cor).

Posse: `design/prototipos/embarque/**` (arquivos novos). Nenhuma outra pista toca essa pasta. Testes de P: nenhum automatizado; a conferência é visual e de contraste (mesmo script de OKLCH do Ateliê) e o aceite do dono.

### 9.2 Pista A — contratos, banco e registro (bloqueia o resto)

1. **A1 contratos** (`packages/contracts`): `travel.ts`, `travel-money.ts`, `travel-geo.ts`, testes; acréscimos em `agenda.ts` (fonte, kinds, ícones, `meta`), `reminders.ts` (`travel_reservation`), `settings.ts` (`online`), `finance.ts` (saída com `travelExpenseId`, filtro `travel`/`travelTripId`, `TravelTransactionBadge`), `notes.ts` (`PageAttached.travelTrip`), `people.ts` (`trips`), `common.ts` e `index.ts`.
   Testes primeiro, nesta ordem: viagem recusa nome vazio/>120, status fora dos três graváveis, data invertida, fuso inválido, orçamento negativo/acima do teto, conta/meta/cúpula de tipo errado; parada recusa dia fora, fim antes do início, coordenada fora da faixa, país fora da lista; item recusa título >200, hora `25:00`, link `javascript:`, nota >500, dia fora da viagem; reserva recusa tipo fora, fim antes do início, duração >30 dias, campo de voo em hospedagem, moeda fora da lista, valor 0, `paid` sem valor; gasto recusa moeda fora, taxa 0, dia futuro, categoria fora, `brlCents` na entrada, `rateSource` fora; orçamento recusa categoria repetida e valor negativo; checklist recusa nome vazio e item repetido no mesmo modelo; lugar recusa `visited` sem dia, `countryCode` inválido, lat/lon fora; `TRAVEL_CURRENCIES` com 30 e `minorUnits` corretos (JPY 0); `RATE_SCALE` e a conversão de € 45,00 a 6,12 = 27 540; agenda aceita `travel`/`trip`/`plane` e as fontes novas do sino; `settings.online` aceita booleano e recusa extra; `LIMITS` sobe (9/11/10 e os tetos da 5.8); campo calculado (`status` derivado, `startDay` efetivo, `brlCents`, `percent`, `paidByName`) na entrada é 400.
2. **A2 banco** (`packages/db`): `schema/travel.ts`, acréscimos em `schema/index.ts` e em `schema/finance.ts` (`travelExpenseId`), `0015_travel.sql` + snapshot/journal; `migrate.test.ts`, `export.test.ts`.
   Testes primeiro: migração 0014→0015 preserva todas as áreas (contagens, ids, revisões, FKs) e a coluna nova não perde lançamento; os dois modelos de checklist nascem uma vez e não voltam ao reabrir; os índices únicos (nota da viagem, meta, orçamento por categoria, foto por viagem, gasto por reserva e por lançamento, companheiro por pessoa, taxa por dia) recusam duplicata; FK de viagem, parada, reserva, gasto, conta, meta, lugar, pessoa, arquivo e cúpula recusa id inexistente; exportação/importação levam as 14 tabelas e a coluna; `fileHasLiveReference` vê a foto e a capa; a importação recalcula `checked_count`/`item_count`.
3. **A3 registro** (`packages/domain/src/entities.ts`; tipos de atividade em `packages/contracts/src/activity.ts`): tipos, busca (`travelTripSearchDoc` com paradas, `travelReservationSearchDoc` com código, `travelPlaceSearchDoc`) e handlers de desfazer.
   Testes primeiro: viagem e reserva são pesquisáveis e o documento da reserva tem o código; tipos novos não repetem; `travel_trip_delete` tem retrato e restauração; `travel_expense_undo` devolve gasto e lançamento; `travel_photo` devolve arquivo e capa; `travel_checklist_apply` desfaz a checklist; `travel_itinerary_move` devolve as ordens antiga e nova.

### 9.3 Pista B — domínio (depende de A)

1. **B1 puros** (`packages/domain/src/travel/{dates,status,itinerary,money,rates,budget,itinerary,places,checklists}.ts` + testes): datas efetivas e dias, status derivado nas seis transições, itens fora do intervalo, agrupamento por dia com reservas derivadas, conversão com 0 e 2 casas, escolha da cotação (dia exato, mais próximo antes, depois, nulo), orçamento, arcos/contagem/linha do tempo e progresso de checklist. Ordem: datas → status → roteiro → dinheiro → taxas → orçamento → lugares → checklists.
2. **B2 viagens, paradas e roteiro** (`services/travel-trips.ts`, `services/travel-itinerary.ts`, `services/file-refs.ts` + testes): CRUD com revisão, paradas, tags, área, capa, cúpula, nota, orçamento inicial, checklists iniciais, overview, impacto, lista com cursor e 404; mover item com ordem antiga/nova, "Sem dia", encurtar a viagem, item vira tarefa.
3. **B3 reservas, dinheiro e Finanças** (`services/travel-reservations.ts`, `services/travel-money.ts`, `services/finance-transactions.ts`, `services/finance-categories.ts`, `services/finance-accounts.ts`, `services/goals.ts` + testes): reserva com campos por tipo, fuso, aviso, pago idempotente, anexos; gasto com taxa do dia, taxa manual preservada, lançamento na conta e categoria certas, desfazer conjunto, leitura só no Finanças, filtro, categoria "Viagem" semeada por preguiça, conta com gasto recusada, meta ligada.
4. **B4 cúpula, companheiros, nota e lugares** (`travel/access.ts`, `services/travel-places.ts`, `services/travel-photos.ts`, `services/travel-checklists.ts`, `services/people.ts` + testes): papel em cada rota, 404/403, companheiro pessoal invisível ao outro membro, gasto de outro membro com lançamento no Finanças dele, nota da viagem pelo `page-access.ts`, diário por dia, galeria e capa, lugares sempre pessoais, item de checklist vira tarefa.
5. **B5 agenda, sino, ajustes e áreas** (`agenda/providers/travel.ts`, `services/agenda.ts`, `services/reminder-horizon.ts`, `services/settings.ts`, `services/life-areas.ts` + testes): faixa, reserva com fuso convertido, item com hora, sonho/cancelada fora, orçamento do feed; sino 24 h/3 h e por membro; `online` gravado e lido; área apagada limpa só a ligação.
6. **B6 clientes externos** (`packages/domain/src/external/{http,awesomeapi,frankfurter,nominatim,openfreemap}.ts`, `services/map-proxy.ts`, `services/map-cache.ts`, `services/travel-geocoding.ts` + testes): hosts fechados, caminho validado, sem redirect, tetos e timeout; série diária e por data; 1 pedido/s no Nominatim; cache em disco com LRU e teto; estilo reescrito sem host externo; todas as chamadas com fake e contagem.
7. **B7 fiação e dados** (`services/index.ts`, `packages/domain/src/index.ts`, `vault.ts`, `exporter.ts` + testes): serviços no `Services`, clientes injetáveis, `setup` semeia modelos de checklist, `setupFromExport` valida as 14 tabelas e a coluna, exportação/importação redondas, busca reindexada.

### 9.4 Pista C — servidor

`apps/server/src/routes/travel.ts`, `travel-reservations.ts`, `travel-money.ts`, `travel-places.ts`, `map.ts`; acréscimos em `app.ts`, `security.ts` (dois multipart novos e `worker-src`), `routes/core.ts` (settings já existe) e OpenAPI; testes `travel.test.ts`, `travel-reservations.test.ts`, `travel-money.test.ts`, `travel-places.test.ts`, `map.test.ts`, `travel-security.test.ts`, `travel-integration.test.ts`.

Testes primeiro, nesta ordem: criar/listar/ler/editar viagem e o 409 de revisão; paradas, tags, área, capa, meta, conta e overview; roteiro (criar, editar, mover, "Sem dia", item vira tarefa); reservas por tipo, pago e anexos; cotações, orçamento, gasto e lançamento no Finanças; checklists e modelos; fotos; lugares, visita, sonho e linha do tempo; repasse de mapa e geocodificação com fakes; settings `online`; agenda/sino/busca/Início; matriz de 404/403 com usuário sintético e cúpula; tetos e validação. O papel de outro usuário é exercitado com **usuário sintético no mesmo banco** (sessão de um usuário só), como nas fases 6 e 7.

### 9.5 Pista F — front (começa contra a `fake-api`)

1. **F1 cliente** (`apps/web/src/api/travel.ts`, `travel-money.ts`, `travel-hooks.ts`, `travel-place-hooks.ts`, `map.ts`, `apps/web/src/test/fake-api.ts` + testes): contratos de leitura/escrita, chaves e invalidação; fake-api fiel (status derivado, roteiro com reservas derivadas, orçamento, cotação `stale`, checklist, foto, lugar, globo sem rede).
2. **F2 lista, formulário, detalhe e rotas** (`apps/web/src/pages/travel/{travel-page,travel-list,travel-filters,travel-form,trip-page,trip-header,trip-overview,travel-format,trip-cover}.tsx`, `apps/web/src/router.tsx`, `apps/web/src/pages/people/person-trips.tsx` + a linha de import em `person-page.tsx` + testes): lista/sonho/arquivo, 360, teclado e atalho V, criação com paradas/tags/cúpula/conta/orçamento, detalhe em abas, exclusão com impacto, estados e vazio, bloco "Viagens" no detalhe da pessoa.
3. **F3 roteiro, reservas e checklists** (`apps/web/src/pages/travel/{trip-itinerary,trip-itinerary-item,trip-itinerary-move,trip-reservations,reservation-dialog,reservation-attachment,reservation-paid,trip-checklists,checklist-dialog,checklist-templates-page}.tsx` + testes): arrastar e mover por teclado com desfazer, "Sem dia", reservas por tipo, anexos, pago, checklists e modelos, item vira tarefa.
4. **F4 orçamento, gastos e Finanças** (`apps/web/src/pages/travel/{trip-budget,budget-category-row,expense-list,expense-form,rate-field}.tsx`, `apps/web/src/pages/finance/{transaction-row,transactions-page,transaction-form}.tsx` + testes): planejado/previsto/realizado, quem pagou, gasto com cotação (online e manual), selo e valor original no extrato, filtro "Viagens", lançamento em leitura com "editar na viagem", meta ligada.
5. **F5 globo e lugares** (`apps/web/src/pages/travel/globe/{globe-view,globe-lazy,globe-legend,globe-place-card,place-search,place-list,wishlist-page,visited-page,globe-trip}.tsx`, `apps/web/src/pages/travel/globe/globe-style.ts` + testes): Terra girando e parada, contornos sem rede, busca por Enter, pino, cartão do lugar, arcos da viagem, água-marinha dos países, contagem e linha do tempo, modo "Recursos online desligado".
6. **F6 Início, busca, paleta e Ajustes** (`apps/web/src/pages/home/today-trip.tsx`, `apps/web/src/pages/pages.tsx`, `apps/web/src/shell/command-menu.tsx`, `apps/web/src/pages/settings/online.tsx`, `apps/web/src/pages/settings/settings-page.tsx` + testes): cartão de embarque aprovado (P), "Dia N de M", lugar sorteado, destino da busca, comando "Nova viagem" e o interruptor.
7. **F7 e2e e baseline** (`e2e/tests/viagens.spec.ts`, `e2e/tests/98-regressao-visual-viagens.spec.ts`): critério de pronto inteiro (com o protótipo aprovado) e baselines de lista, detalhe, roteiro, reservas, orçamento, checklists, fotos, globo (com contornos), "Quero conhecer", "Por onde andei", cartão da Início e Ajustes; claro/escuro; 1280/360; console sem erro de CSP e **zero** requisição externa (os fakes do e2e respondem cotação, busca e mapa).

### 9.6 Pista S/R/Q/M/D — fechamento

- **S — segurança** (`docs/seguranca/fase-8.md`): audita a matriz 404/403, o repasse (SSRF, caminho, redirect, teto), a privacidade do que sai, a CSP com `worker-src`, foto/anexo/poliglota, o isolamento por cúpula, o "nada ao Google" e os termos do Nominatim/OpenFreeMap; achados com commit; **nenhum crítico/alto aberto** no fechamento. Não edita produto no início; as correções entram pela pista dona do arquivo ou por S depois que as outras pistas assentarem (sem escrita paralela no mesmo arquivo).
- **R — revisão** (`docs/revisao/fase-8.md`): lê o código e aponta defeito, duplicação e contrato furado (em especial dinheiro/taxa, status derivado, datas e fusos, gasto × lançamento e o derivado do roteiro); aplica correções na mesma regra de posse.
- **Q — QA no Chrome** (`docs/qa/fase-8.md`, com a `verify-cupula`): roteiro no navegador real em 1280 e 360, claro/escuro, teclado, arrastar, reserva paga, extrato com selo, globo (com e sem rede), sino semeado e console; achados corrigidos e retestados. O QA usa instância isolada (`CUPULA_DATA_DIR` em `os.tmpdir()`, porta 4460–4479) e **nenhuma** chamada externa: cotação, busca e mapa vêm dos fakes ou do cache.
- **M — medições** (`scripts/bench-travel.ts`, `docs/medicoes/fase-8.md`): 500 viagens, 20 000 itens de roteiro e 20 000 gastos; lista e detalhe < 100 ms p95, orçamento < 80 ms e tile já em cache < 30 ms; correções se estourar (causa e antes/depois).
- **D — documentação** (`docs/arquitetura.md`, `SECURITY.md`, `PROGRESSO.md`, `docs/adr/0016-viagens-globo-e-dinheiro-em-moeda-estrangeira.md`): seção "Viagens (fase 8)" com divergências e limitações, linha da fase e CSP no `SECURITY.md`, fechamento no `PROGRESSO.md` e o ADR das decisões estruturais (status derivado, reserva derivada no roteiro, dinheiro com moeda e taxa escalada, repasse de mapa e recursos online).

### 9.7 Ordem, paralelismo e posse de arquivos

P (paralela, bloqueia F6) → A1 → A2 → A3 → (B1 ∥ F1) → (B2 ∥ B3 ∥ B4 ∥ B5 ∥ B6 ∥ F2 esqueleto) → (B7 ∥ C ∥ F3 ∥ F4 ∥ F5) → F6 → F7 → S/R em paralelo → correções → Q/M → D.

Cada pista possui seus arquivos e não edita os das outras: **P** só `design/prototipos/embarque/**`; **A1** só `packages/contracts`; **A2** só `packages/db` (schema, drizzle, migrate/export); **A3** `packages/domain/src/entities.ts` (e os tipos de atividade em A1); **B1** só `packages/domain/src/travel/**` (puros); **B2** `services/travel-trips.ts`, `services/travel-itinerary.ts`, `services/file-refs.ts`; **B3** `services/travel-reservations.ts`, `services/travel-money.ts`, `services/finance-transactions.ts`, `services/finance-categories.ts`, `services/finance-accounts.ts`, `services/goals.ts`; **B4** `packages/domain/src/travel/access.ts`, `services/travel-places.ts`, `services/travel-photos.ts`, `services/travel-checklists.ts`, `services/people.ts`; **B5** `agenda/providers/travel.ts`, `services/agenda.ts`, `services/reminder-horizon.ts`, `services/settings.ts`, `services/life-areas.ts`; **B6** `packages/domain/src/external/**`, `services/map-proxy.ts`, `services/map-cache.ts`, `services/travel-geocoding.ts`, `test-support/travel-fake-*.ts`; **B7** `services/index.ts`, `packages/domain/src/index.ts`, `vault.ts`, `exporter.ts`; **C** só `apps/server`; **F1** `api/travel*`, `api/map*` e `test/fake-api.ts`; **F2** os arquivos do item 2 de 9.5, `router.tsx`, `pages/people/person-trips.tsx` e a linha de import em `person-page.tsx`; **F3** os do item 3; **F4** os do item 4 (inclui os três de `pages/finance`); **F5** os do item 5; **F6** `pages/home/today-trip.tsx`, `pages/pages.tsx`, `shell/command-menu.tsx`, `pages/settings/online.tsx`, `pages/settings/settings-page.tsx`; **F7** `e2e/tests/viagens.spec.ts` e `e2e/tests/98-*`; **S/R/Q/M/D** só seus documentos (e o script de medição em M).

`packages/i18n/src/locales/pt-BR.ts` é o único arquivo compartilhado: cada pista só acrescenta chaves num bloco próprio (`travel.*`, `travelStatus.*`, `travelReservation.*`, `travelMoney.*`, `travelChecklist.*`, `travelGlobe.*`, `home.trip.*`, `settings.online.*`), sem reordenar nem reescrever as das outras. Nenhum par de pistas paralelas edita o mesmo arquivo. **B2, B3, B4 e B6 são sequenciais entre si** quando tocam `services/` vizinhos (`file-refs` e `finance-*`); B5 não toca em `services/index.ts` (B7 toca). F2 importa `travel-format.ts` (dono: F2) e F3/F4/F5 importam de F2 sem editar; F4 é a única que edita `pages/finance`, e nenhuma outra pista toca essa pasta.

### 9.8 Ordem de testes de cada pista (resumo)

| Pista | Ordem dos testes (um comportamento por vez)                                                                                                                                              |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P     | protótipo claro → escuro → 360 → durante a viagem → sem viagem → contraste e aceite do dono                                                                                              |
| A1    | viagem → parada → item → reserva → gasto → orçamento → checklist → lugar → moedas/conversão → agenda/sino/settings → limites                                                             |
| A2    | migração preserva tudo → coluna do lançamento → modelos uma vez → índices únicos → FKs → export/import → contadores de checklist                                                         |
| A3    | busca (viagem/reserva/lugar) → tipos sem repetição → retratos/undo de viagem/gasto+foto/checklist/roteiro                                                                                |
| B1    | datas → status → roteiro → dinheiro → taxas → orçamento → lugares → checklists                                                                                                           |
| B2    | CRUD/revisão → paradas/datas → tags/área/capa/nota → overview/impacto → lista/cursor/404 → mover/"Sem dia"/encurtar → item vira tarefa                                                   |
| B3    | reserva por tipo → fuso → pago → anexos → cotação (cache/stale) → gasto+lançamento → manual → desfazer → Finanças só leitura → categoria/conta/meta                                      |
| B4    | papel 404/403 → companheiro pessoal → gasto de outro membro → nota/diário → galeria/capa → lugares → checklist vira tarefa                                                               |
| B5    | faixa/reserva/item no feed → sonho e cancelada fora → sino 24h/3h → por membro → `online` → área                                                                                         |
| B6    | host/caminho fechados → sem redirect → tetos/timeout → série e data → 1/s do Nominatim → cache/LRU → estilo reescrito → fake conta chamadas                                              |
| B7    | fiação → clientes injetáveis → setup/modelos → import valida 14 tabelas → export/import redondo → reindex                                                                                |
| C     | CRUD → revisão → paradas → roteiro → reservas → pago/anexos → cotações/orçamento/gasto → checklists → fotos → lugares → mapa/geocode → settings/agenda/sino/busca/Início → 404/403/tetos |
| F1    | contratos de leitura → escrita/invalidação → fake-api fiel                                                                                                                               |
| F2    | lista/filtros → 360 → teclado/V → criação → detalhe/abas → exclusão → pessoa                                                                                                             |
| F3    | roteiro/arrastar → teclado/desfazer → "Sem dia" → reservas por tipo → anexos → pago → checklists/modelos → item vira tarefa                                                              |
| F4    | orçamento → gasto online → manual → aviso de cotação → selo no extrato → filtro → leitura com "editar na viagem" → meta                                                                  |
| F5    | globo/contornos → girar/parar → busca Enter → pino → cartão do lugar → arcos → países → desligado                                                                                        |
| F6    | cartão de embarque → dia da viagem → lugar sorteado → busca → paleta/comando → interruptor                                                                                               |
| F7    | jornada inteira → baselines claro/escuro → 1280/360 → CSP/zero rede                                                                                                                      |
| S     | matriz 404/403 → repasse/SSRF → privacidade → CSP/worker → foto/anexo → cúpula/Finanças → Google zero → termos/tetos/log                                                                 |
| R     | contrato × código → dinheiro/taxa/fuso → gasto × lançamento → derivado do roteiro → regressão de fases anteriores → correções                                                            |
| Q     | lista/formulário → roteiro/arrastar/teclado → reserva paga/extrato → orçamento → checklist/foto → globo (rede e sem) → sino → 1280/360 → claro/escuro → reteste                          |
| M     | lista → detalhe → orçamento → tile em cache → causa e antes/depois                                                                                                                       |
| D     | arquitetura/limitações → SECURITY (CSP e termos) → PROGRESSO → ADR 0016                                                                                                                  |

## 10. Riscos

| Id  | Risco                                                                           | Mitigação                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R1  | Migração/semente perder dado ou recriar modelo de checklist apagado             | 0015 só cria tabela/índice e uma coluna nula; teste 0014→0015 com todas as áreas; semente `not exists` só na migração/setup e na primeira leitura; teste de reabrir e importar |
| R2  | Gasto e lançamento divergirem (valor, conta, categoria, apagar um só)           | lançamento com `travel_expense_id` único, escrita e desfazer na mesma transação, Finanças com 409 para editar, `recreateTransaction` só quando sumiu, teste de fases cruzadas  |
| R3  | Cotação errada, de outro dia ou sobrescrevendo a manual                         | módulo puro de escolha, `rate_day` na saída, `rate_source` imutável para `manual`, teste de dia exato/próximo/stale e de recarga não sobrescrevendo                            |
| R4  | SSRF, redirecionamento ou vazamento pelo repasse de mapa                        | hosts fixos, caminho validado, `redirect: 'error'`, tetos e timeout, estilo reescrito sem host externo, testes de host/caminho/redirect/teto                                   |
| R5  | Fuso da reserva, do usuário e da viagem embaralharem o dia do roteiro e do feed | instante + `time_zone` da reserva, dia derivado no fuso dela, teste com voo às 23:00 em Lisboa e usuário em São Paulo, e2e com data fixa                                       |
| R6  | Status derivado surpreender (reservada, em andamento, concluída)                | regra única em `travel/status.ts` com precedência escrita, saída com `status` e datas efetivas, teste das seis transições e de reserva cancelada                               |
| R7  | Encurtar a viagem apagar ou duplicar item de roteiro                            | item vai para "Sem dia" com dia antigo no retrato, nunca apaga, alargar não devolve sozinho, teste de encurtar/alargar/desfazer                                                |
| R8  | Reserva derivada duplicar item ou divergir do roteiro                           | derivado só na leitura, sem linha, `id` com sufixo `:r`, edição da reserva reflete na hora, teste de editar/apagar/cancelar                                                    |
| R9  | Cúpula vazar companheiro ou Finanças do membro                                  | companheiro com `user_id` de quem ligou e omissão na resposta; lançamento com `user_id` do pagador; matriz 404/403 com usuário sintético                                       |
| R10 | Foto/anexo poliglota ou órfão apagado pela limpeza                              | magic bytes + geometria + `nosniff` + CSP, `fileHasLiveReference` com foto e capa, teste de trocar/apagar/desfazer                                                             |
| R11 | Globo quebrar a CSP ou a build não carregar sem rede                            | `worker-src 'self' blob:` só, CSS pelo bundle, contornos embutidos, teste S28 com os quatro hosts e o e2e com contornos offline                                                |
| R12 | Escopo crescer para divisão de contas, documentos ou mapa completo              | "Não entra" escrito; divisão em "Ideias futuras"; documentos só na nota; sem rotas, importação ou edição de mapa                                                               |
| R13 | Orçamento lento com 20 000 gastos                                               | agregados no banco com índice por viagem/categoria, quatro consultas no máximo, medição M com meta de 80 ms                                                                    |
| R14 | Cotação deixar o app dependente de rede ou de um serviço gratuito               | cache de banco por dia, última guardada para offline, Frankfurter como reserva, taxa manual e interruptor de recursos online                                                   |
| R15 | Cartão de embarque virar efeito sem aprovação ou com imagem pesada              | protótipo aprovado antes (P), componentes do `packages/ui`, só a capa como imagem, contagem com `prefers-reduced-motion`                                                       |

## 11. Decisões do dono (22/11/2026)

1. **Viagem.** Nome, capa escolhida da galeria, área da vida, tags e uma nota ligada. Tem paradas, cada uma com cidade, país e datas próprias, por exemplo Lisboa de 3 a 6 e Porto de 6 a 9. As datas da viagem vão da primeira à última parada; sem paradas, valem a ida e a volta.
2. **Status.** Sonho, planejando, reservada, em andamento, concluída, cancelada. Sonho é a viagem sem datas, só a vontade de ir: é o único status que aceita viagem sem datas, não aparece na agenda e, ao ganhar datas, vira "planejando". Reservada vale quando existe ao menos uma reserva confirmada e a viagem ainda não começou. Em andamento e concluída saem das datas. Cancelada é marcada e desmarcada à mão.
3. **Roteiro arrastável.** O roteiro é dia a dia. Cada dia tem itens em ordem, com título, horário opcional, local, nota curta e link. Arrastar reordena dentro do dia e move para outro dia, sempre com alternativa de teclado ("Mover para…") e desfazer. Os dias saem das datas da viagem. Encurtar a viagem manda os itens dos dias que sumiram para a caixa "Sem dia", sem apagar nada.
4. **Reservas.** Tipos fixos: voo, hospedagem, carro, trem ou ônibus, passeio ou ingresso, restaurante, outro. Campos comuns: início e fim com fuso, local, código de confirmação, valor e moeda, status (pendente, confirmada, cancelada), pago (sim ou não), anexos cifrados (PDF do bilhete, voucher) e nota. Campos próprios: voo (companhia, número, origem, destino); hospedagem (endereço, check-in, check-out). Cada reserva aparece automaticamente como item do roteiro no dia certo.
5. **Agenda.** Nova fonte "Viagens", ligada por padrão. Ela mostra a viagem como faixa de dia inteiro, cada reserva com horário no fuso dela convertido para o fuso do usuário e os itens do roteiro que têm horário. **Nada vai ao Google.**
6. **Câmbio online.** Fonte: a AwesomeAPI (`economia.awesomeapi.com.br`, sem chave, com pares em reais); a reserva é o Frankfurter, com dados do Banco Central Europeu. Quem chama é o servidor, nunca o navegador, e o serviço só fica sabendo o par de moedas, por exemplo EUR-BRL. Cache por dia e por moeda; sem internet, o app usa a última cotação guardada. Cada gasto usa a cotação da data do gasto; se não houver histórico daquele dia, usa a do dia mais próximo. Correção manual por gasto (a taxa real do cartão), marcada como "manual" e nunca sobrescrita.
7. **Orçamento e gastos.** O orçamento total é em reais e pode ser dividido por categoria: transporte, hospedagem, alimentação, passeios, compras, outros. Os gastos são lançados em qualquer moeda e convertidos para reais. A tela mostra planejado contra realizado. Reserva com valor conta como previsto e, quando paga, como realizado.
8. **Finanças (lançamento claro e específico).** Todo gasto vira lançamento no Finanças, em reais, na conta padrão da viagem, que é escolhida ao criar a viagem e pode ser trocada gasto a gasto. O Finanças ganha a categoria "Viagem", com subcategorias que espelham as da viagem. O lançamento mostra o selo da viagem ("✈ Lisboa 2027"), com link para ela, e o valor original ("€ 45,00 a R$ 6,12"); o extrato ganha o filtro "Viagens". O gasto é a fonte da verdade: editar ou apagar o gasto atualiza o lançamento, e no Finanças o lançamento é só leitura e mostra "editar na viagem". A reserva só vira lançamento quando é marcada como paga. A meta financeira "viagem" da fase 5 pode ser ligada à viagem e aparece no orçamento. Desfazer desfaz o gasto e o lançamento juntos.
9. **Globo (no lugar de mapa plano).** Biblioteca MapLibre GL (versão 5 ou acima, projeção globo), carregada só nas telas que a usam (lazy). Visual: de longe, a Terra girando devagar; ao aproximar, vira mapa plano detalhado. Mapas vetoriais do OpenFreeMap (sem chave), sempre por um repasse no servidor (`/api/v1/map/...`), com estilo, tiles, glifos e sprites reescritos para o próprio app; a CSP continua com `connect-src 'self'`; o IP e o navegador do usuário não chegam ao servidor de mapas; o cache fica em disco, com teto de tamanho, e nunca na pasta `data/` em testes. Busca de lugar: o usuário digita e aperta Enter, sem autocompletar, por regra do Nominatim; o servidor consulta o Nominatim, no máximo 1 pedido por segundo, com User-Agent genérico e sem dado do usuário; o globo voa até o lugar; também dá para soltar o pino à mão. No lugar achado, um cartão oferece "Criar viagem para cá", "Adicionar a Quero conhecer" ou "Marcar como visitado". Na viagem, as paradas ligadas por arcos e, ao aproximar, as reservas e o roteiro do dia. Offline: os contornos dos países ficam embutidos no app (cerca de 150 KB, por exemplo Natural Earth 110m ou `world-atlas`) e o globo funciona sem rede; o detalhe de ruas só aparece com rede ou com cache. Acessibilidade: a rotação para com `prefers-reduced-motion` e tudo tem alternativa em lista e por teclado.
10. **Interruptor "Recursos online"** nos Ajustes: desliga de uma vez o globo detalhado, a busca de lugar e a cotação online; vem ligado; desligado, o app volta para a cotação manual, o globo fica só com os contornos e cada local ganha o link "Abrir no mapa", que abre o navegador externo sem carregar nada no app.
11. **Mala e checklists.** Cada viagem tem checklists (por exemplo "Mala" e "Antes de sair"), criadas a partir de modelos reutilizáveis e editáveis. Os itens marcados ficam salvos por viagem. As checklists ficam fora das tarefas, mas um item pode virar tarefa por ação explícita.
12. **Documentos.** Não há área nem campo de documentos de viagem (passaporte, visto etc.). Anexos existem só nas reservas.
13. **Diário, fotos e lugares.** O diário é uma nota ligada à viagem, com uma entrada por dia, criada pelo modelo "viagem". A galeria de fotos é cifrada, aceita até 10 MiB por foto, e a capa é escolhida dela. Cada lugar visitado tem nome, cidade, país, coordenadas opcionais e nota, e pode ser marcado a partir de um item do roteiro ou do globo.
14. **"Quero conhecer" e "Por onde andei".** "Quero conhecer" é a lista de lugares desejados, com pinos no globo; cada um pode virar viagem "sonho". Deixe pronto o ponto de encaixe com o Quadro dos Sonhos da fase 9, sem construir a fase 9. "Por onde andei" é o globo com os países visitados pintados em água-marinha e as cidades como pinos, mais a contagem de países e cidades e a linha do tempo.
15. **Pessoas.** A viagem pode ter companheiros, que são pessoas da fase 7, e aparece no detalhe de cada uma; a viagem não conta como interação; a ligação é pessoal de quem ligou, no molde do `personIds`.
16. **Cúpula (ADR 0014).** Sim, a viagem pode ser pessoal ou de uma cúpula. Na cúpula, os membros leem e editam roteiro, reservas, checklists, orçamento e gastos conforme o papel, com a matriz no molde dos projetos. Os companheiros ligados (Pessoas) e o lançamento no Finanças são pessoais de quem os fez: o gasto lançado por um membro vai para o Finanças dele. O orçamento soma o gasto de todos e mostra quem pagou cada item. A divisão de contas ("quem deve a quem") fica em "Ideias futuras". Até a fase 13.5 o uso real é de um usuário só, mas tudo nasce preparado.
17. **Outras integrações.** Início: cartão "Próxima viagem" no estilo cartão de embarque, com a capa ao fundo e véu água-marinha, o código ou nome do destino em letras grandes ("LIS") com um voo tracejado da origem ao destino, a contagem regressiva em dígitos de painel de aeroporto com virada suave que respeita a preferência por menos movimento, um canhoto picotado com a próxima reserva e o horário e um anel com o progresso do checklist; durante a viagem vira "Dia 3 de 7" com o roteiro de hoje; sem viagem marcada mostra um lugar sorteado de "Quero conhecer"; funciona em claro, escuro e 360 px; e um protótipo HTML estático é aprovado pelo dono antes de construir, numa pista própria, em `design/prototipos/`. Busca Ctrl+K: viagens, reservas pelo código de confirmação e lugares. Sino: aviso antes de cada reserva, com padrão de 24 h para voo e 3 h para as outras, configurável. Modelo de nota "viagem": cria a nota já ligada. Projetos continuam sem viagens.
18. **Processo.** Igual ao da fase 7: TDD nas costuras combinadas, sendo a principal o teste de rota HTTP (Hono, domínio e banco temporário reais) e as secundárias as jornadas e2e e a baseline visual; os testes de tela com a `fake-api` só para regras visuais. Depois: segurança, revisão de código, QA no Chrome com a `verify-cupula`, medições e documentação. O código não leva comentários. Regra nova: o contrato lista toda tela que cada decisão exige, com a tabela "decisão → telas" na seção de front (7.2), porque na fase 7 faltou a tela do vCard.
19. **Testes sem rede.** Nenhum teste chama AwesomeAPI, Frankfurter, OpenFreeMap ou Nominatim. Os clientes externos ficam atrás de uma interface injetável, com fakes.

20. **Escolhas do contrato aprovadas (22/11/2026).** O dono aprovou as escolhas que o contrato fez onde não havia decisão: metas da seção 9.6 (M); moeda ISO 4217 em menor unidade com taxa escalada por 1e8 e 30 moedas; reserva derivada no roteiro na leitura, com fuso próprio; cotação do dia exato, senão anterior mais próximo, senão posterior; cache de mapas de 256 MiB e 30 dias; galeria de 10 MiB, 200 fotos, redução a 2 560 px no navegador e primeira foto como capa; diário com cabeçalho por dia só acrescentado; lugares sempre pessoais; pagador padrão é o ator, só pagador ou `owner` desmarca pago e o `owner` apaga a viagem levando os lançamentos; modelos "Mala" e "Antes de sair"; CSP só com `worker-src 'self' blob:`; dependência de runtime só `maplibre-gl` e os contornos como asset. Também aprovou o protótipo do cartão de embarque (9.1).

### 11.21 Ajustes da construção

A construção fechou o contrato com os ajustes abaixo. Onde o texto original e o código divergem, vale o código, e o registro está em `docs/arquitetura.md`, "Viagens (fase 8)". Nenhuma decisão do dono foi reaberta.

- **`maplibre-gl` entrou na 6.19.0**, não em `^5` como a seção 8 dizia: a 6 já tem a projeção globo e o worker em arquivo próprio, e a licença é BSD-3-Clause (o texto dizia MIT). É a única dependência de runtime nova. (F5)
- **O contorno é gerado por `scripts/build-world-outlines.mjs`**, com decodificador TopoJSON próprio e sem `topojson-client` (nem runtime nem devDependency); o GeoJSON resultante é versionado no front e no servidor. (F5)
- **A CSP entregue é `worker-src 'self'`, sem `blob:`**, e não `worker-src 'self' blob:` como a 6.4 previa: o worker da MapLibre é um asset do bundle (`?url` + `setWorkerUrl`), não um `Blob`. É mais restritivo que o texto, e o teste de `travel-security.test.ts` exige essa forma. `connect-src 'self'` e `img-src 'self' blob: data:` continuam como estavam porque estilo, tiles, glifos e sprites passam pelo servidor. (C, F5, S)
- **O `DELETE` das rotas de viagem devolve `{ ok: true }`**, não o impacto como a 5.1 sugeria; o diálogo de exclusão lê `GET /travel/trips/:id/impact`. (C, F1)
- **Companheiros ganharam rotas próprias**: `GET/POST /travel/trips/:id/companions` e `DELETE /travel/trips/:id/companions/:personId`, com `personRef` na resposta e `{ ok }` na remoção. (B4, C)
- **`travel/access.ts` nasceu na pista B2**, e não na B4 como a 9.7 lista, porque viagens e roteiro já dependiam dele; onde o planejamento e o código divergem, vale o código. (B2)
- **`travel_trip_edit` e `travel_budget_plan` são os tipos de atividade** da edição da viagem e do orçamento, no lugar do genérico `travel_budget`; a edição grava um retrato agregado com a viagem, as paradas, as posições do roteiro e as tags (e, em cúpula, a área, a meta, a conta e a cúpula da nota). (B2, B3, FX1, FX3)
- **O `PUT .../paid` aceita `accountId`** além de `paid` e `baseRevision`, para o diálogo de pagamento perguntar a conta como a 7.6 pede; `POST`/`PATCH` de reserva continuam recusando `paid: true` com 400. (FX1, FX4)
- **A nota do diário é ligada e desligada pelo `pageId` no `PATCH /travel/trips/:id`**, não por rota própria. (FX2)
- **O `PageAttached.travelTrip` é preenchido pelo `attachedOf`** quando a nota é o diário de uma viagem viva e acessível: viagem apagada ou sem papel na cúpula não aparece (a resposta omite o campo), e o painel de itens ligados mostra a viagem com link para `/viagens/<id>`. (correção de fechamento)
- **O `SearchHit` carrega `tripId`** para a reserva abrir a viagem certa e a paleta não varrer viagens. (FX3, FX4)
- **`TravelChecklist` expõe `revision`**, que a saída da 5.7 não listava, porque o `PATCH` exige `baseRevision`. (B4)
- **`TravelTrip` ganhou `remindEnabled`, `destination`, `nextReservation` e `checklist`** (além de `days`, `counts` e `page`, que a saída já tinha), para o cartão da lista e o interruptor do sino. (FX2, FX4)
- **A chave estável das categorias "Viagem" é `travel.categoryMap` nas preferências**, e não só o `name_key`: renomear a categoria não duplica nem quebra o `moveTo`, e se o dono apagar uma, a próxima escrita recria e regrava o mapa. (FX1)
- **O harness de teste mora em `test-support/travel-harness.ts`**, fora de `src`: ele nasceu em `src` e saiu no fechamento (`a5db435`), com a guarda de import valendo. Os fakes de Viagens ficam em `packages/domain/src/test-support/` (`travel-fake-{rates,places,maps}.ts`), e não na raiz `test-support/`. (B6, B7)
- **`travel_expense` e `travel_expense_delete` têm handler dedicado** (`travelExpenseUndo` e `travelExpenseDeleteUndo`), e não o tipo `travel_expense_undo` da 3.4. Os dois restauram gasto e lançamento juntos. (A3, B3, B4)
- **A lista da 3.4 cresceu** com `travel_trip_edit`, `travel_itinerary_item`, `travel_reservation`, `travel_reservation_paid`, `travel_reservation_file`, `travel_budget_plan` e `travel_checklist_template`; `travel_budget`, `travel_rate_manual`, `travel_checklist` e `travel_checklist_item_task` ficaram sem uso e continuam registrados. (A1, B2, B3, B4)
- **`GET /travel/places` não pagina**: a query só tem `kind` e `q` (sem `cursor`/`limit`), o teto é 2 000 e `nextCursor` vem nulo; `year` (lista de viagens) e `limit` (busca de lugar) chegam como texto e são convertidos na rota. (C, F1)
- **O serviço de viagens tem `setPage`**, além dos métodos da 4.2, para o `PATCH` ligar/desligar o diário. (FX2)
- **A tela de checklists cria pelo `POST /travel/trips/:id/checklists` com `templateId`**, e a rota `POST .../checklists/apply` continua existindo para o mesmo efeito; não há divergência de produto. (F3)
- **O código não leva comentários**, como a decisão 18 manda; nenhum comentário novo entrou na fase, e resta só o `scan-secrets: allow` já existente.

## 12. Anexo — o que foi conferido no código

- `packages/domain/src/agenda/registry.ts:28-35` define `AgendaProvider` (`id`, `label`, `palettes`, `icon`, `expand`), `:60-112` o registro com paleta/ícone validados, e `packages/domain/src/services/agenda.ts:103-114` registra os oito provedores atuais (o `travel` entra depois de `people`); `:44-45` é o cursor fechado por kind, que ganha os três novos.
- `packages/domain/src/agenda/providers/people.ts:71-94` monta a ocorrência de dia inteiro e `:105-225` resolve a janela por faixa com `budget.limit` e `compareAgendaOccurrences` — o molde do item de dia inteiro; `providers/finance.ts` é o molde do item com hora e `meta` de dinheiro.
- `packages/contracts/src/agenda.ts:17-26` lista as oito fontes, `:30-40` os sete ícones, `:42-53` os oito kinds e `:101-137` o `meta` fechado; `packages/contracts/src/common.ts:45-49` fixa `agendaSources: 8`, `agendaIcons: 7` (e não tem `agendaKinds`, que entra nesta fase).
- `packages/domain/src/services/reminder-horizon.ts:74-78` fixa o horizonte de 30 dias, `:92-103` a lista `ITEM_TYPES`, `:935-978` o coletor de pessoa (09:00 locais, `zonedDateTimeToInstant`, `addDays`) e `:1139-1193` a composição dos coletores com o orçamento de 2 000 iterações e a reconciliação `desired`/`existing`; `packages/contracts/src/reminders.ts:19-31` são as fontes (sem `CHECK` no banco).
- `packages/domain/src/services/reminders.ts:34-44` é o `ReminderItemType`, `:307-318` o serviço (`clearPendingForItem`, `clearPendingForItemEverywhere`, `clearPendingForUserItem`) e `:320-326` o `ReminderOccurrenceInput` — o sino de viagem usa o mesmo caminho.
- `packages/contracts/src/finance.ts:63-100` fixa `MONEY_MAX_CENTS`, os centavos assinados/positivos e o agregado seguro, `:430-457` a saída do lançamento (ganha `travel`), `:471-506` os filtros (ganham `travel`/`travelTripId`) e `:568-589` a entrada (recusa `travelExpenseId`); `packages/contracts/src/money.ts:10-16` e `:30-…` são o `parseBrl` e as mensagens.
- `packages/db/src/schema/finance.ts:60-96` são as contas, `:100-115` as categorias, `:197-260` os lançamentos com os índices e únicos (o `travel_expense_id` entra aqui, sem reconstrução), `:289-311` o orçamento versionado e `:331-347` as contas da meta.
- `packages/domain/src/services/finance-categories.ts:51-71` são as categorias padrão e `:73-80` o `everHadCategories` da semeadura preguiçosa — a mãe "Viagem" e as seis filhas entram com a mesma ideia (REV-5-19); `services/finance-accounts.ts` é onde a conta com gasto/recorrência é recusada.
- `packages/domain/src/services/files.ts:226-289` é o upload (teto de 50 MiB, `detectMime`, `encryptBlob`, `attachments` por `entityType`) e `:171-224` o alvo de anexo e o teto por tipo (5 no lançamento) — a reserva usa o mesmo `attachments` com `entityType = 'travel_reservation'`; `services/file-refs.ts:19-70` é onde a foto e a capa da viagem passam a contar como referência viva.
- `packages/domain/src/services/file-type.ts:22` é a checagem de marcação ativa, `:28` o raster por magic bytes, `:79-104` o `detectMime`, `:116-134` as dimensões e `:146-153` o inline/anexo — o mesmo filtro da galeria; `apps/server/src/routes/files.ts:17-20` são as duas CSP de conteúdo e `:130-144` a resposta com `nosniff` e `Content-Disposition`.
- `packages/domain/src/services/people.ts:484-517` é a validação da foto (5 MiB, quadrada, 64–512 px) e `:2146-2198` o `setPhoto` com `encryptBlob`, linha em `files` e exclusão lógica da anterior — o molde da galeria, que troca o recorte por 10 MiB e 12 MP.
- `apps/server/src/security.ts:20-36` é a CSP e o `MAX_JSON_BYTES`, `:67-92` as quatro exceções de multipart atuais e `:228-275` os `bodyLimit` por rota — os dois multipart novos e o `worker-src` entram aqui; `:277-304` é o `contentTypeGuard` que continua exigindo multipart só nas rotas declaradas.
- `packages/domain/src/services/projects.ts:424-461` é o `requireCupola`/`resolveAccess` com 404 de não-membro e 403 de papel, e `packages/domain/src/projects/roles.ts:4-30` o `ROLE_RANK`/`canRead`/`canEdit`/`canOwn`/`assertRole` — o `travel/access.ts` copia o desenho.
- `packages/domain/src/services/tasks.ts:1436-1504` é o `move` com ordem antiga/nova, `beforeId` do mesmo grupo e uma escrita só, e `packages/contracts/src/tasks.ts:196-201` o `taskMoveInputSchema`; o `POST /travel/trips/:id/itinerary/:itemId/move` segue esse molde.
- `packages/contracts/src/settings.ts:35-64` é o schema de settings (o bloco `online` entra junto) e `packages/domain/src/services/settings.ts:18` são as `KEYS` gravadas, `:31-56` a leitura com `DEFAULT_SETTINGS` e `:70-96` o `cachedSettings`/`userTimeZone` — a chave nova entra sem mudar o cache.
- `packages/domain/src/entities.ts:463-476` é a entidade de pessoa (molde `linkable`/`searchDoc`), `:408-461` o `personSearchDoc` e `:1931-2018` o `createRegistry` (as 14 entidades e os `UndoHandler` novos entram aqui); `packages/domain/src/registry.ts:22-29` define `EntityDefinition`, `:63-80` o `UndoHandler` e `:164-243` o registro e o `assertLinkable`.
- `packages/db/src/search.ts:39-47` monta o `MATCH` com prefixo e `:149-171` ranqueia com `bm25` — o código de confirmação e o nome do lugar entram como texto do documento; `packages/domain/src/services/search.ts:119-151` é a `stillVisible` (ganha viagem, reserva e lugar) e `:153-193` a busca paginada com revalidação.
- `packages/db/src/schema/relations.ts:77-92` é a tabela genérica `attachments` (o anexo de reserva não pede tabela nova) e `:61-75` é `files`; `packages/db/src/schema/base.ts:5-14` são as colunas base das 14 tabelas novas; `packages/db/drizzle` termina em `0014_people.sql`.
- `packages/domain/src/vault.ts:1353-1377` é o `setup` (áreas e categorias semeadas) e `:1377-…` o `setupFromExport` — a semente dos modelos de checklist e a validação das 14 tabelas entram aqui; `packages/domain/src/services/exporter.ts:18-19` são as tabelas excluídas do dump (as novas entram sem lista).
- `apps/server/src/app.ts:92-119` é a ordem de registro das rotas (as de viagem entram depois de `people`, e as estáticas `/travel/trips/overview` e `/travel/trips/order` antes de `/travel/trips/:id`).
- `apps/web/src/areas.ts:31` já aponta Viagens para `/viagens` com `Plane`, e `apps/web/src/router.tsx:279` ainda é `AreaPlaceholderPage`; `packages/ui/src/styles/tokens.css:165-167` e `:380-384` são os tokens `--area-travel-*` (água-marinha); `design/prototipos/atelie/index.html:38` é o item "Viagens" com `#i-aviao` e `:238` o "Roteiro de Lisboa" na lista de notas.
- `packages/domain/src/note-templates.ts:178-192` é o modelo embutido "Viagem" (Destino e datas, Roteiro, Bagagem, aviso), base da nota ligada e do diário; `apps/web/src/pages/home/today-people.tsx` é o molde do cartão da Início (estado, vazio, link e `data-area`) e `apps/web/src/pages/pages.tsx:180-184` é a ordem dos cartões.
- `packages/domain/src/services/finance-transactions.ts` é a lista com cursor `(day, created_at, id)` e os totais no servidor, e `packages/domain/src/finance/reports.ts` são os painéis puros — o orçamento da viagem não reusa painel de mês: é o módulo puro novo de `travel/budget.ts`.
