# ADR 0009: Série + exceções na leitura e feed por provedores

Data: 15/11/2026. Estado: aceito.

## Contexto

A fase 2 precisava de recorrência de evento com as três perguntas de edição ("só este", "este e os próximos", "todos") e de um lugar único que respondesse "o que tem neste intervalo" para o calendário, a Início e as fases seguintes. Havia duas forças em conflito:

- guardar cada ocorrência como linha simplifica a leitura, mas multiplica o dado ("todo dia às 7h" = 365 linhas por ano por evento) e troca o id da ocorrência a cada regeneração, quebrando notificação, link e busca;
- guardar só a regra barateia a escrita, mas obriga toda leitura a expandir, o que abre a porta de uma regra hostil travar o servidor.

Além disso, cinco fontes diferentes (eventos, tarefas, rotinas, lembretes avulsos e lembretes de bloco) precisam aparecer na mesma grade, ordenadas e paginadas, sem que o front repita a cola em cada tela.

O contrato da fase 2 fixa o resultado nas seções 2.1, 2.6, 2.7, 2.10 e 6.1; este ADR registra a decisão estrutural e o que ela custa.

## Decisão

- A tabela `events` guarda a **série**: primeira ocorrência, duração implícita no par `start_at`/`end_at`, `time_zone` e `rrule` (nulo = evento único).
- Uma ocorrência alterada ou cancelada vira **uma linha em `event_exceptions`**, identificada por `recurrence_at` — o instante em que ela começaria pela regra. `kind` é `override` (campo nulo herda da série) ou `cancelled`; "movida" é `override` com início diferente, não um terceiro tipo.
- **Nada é materializado.** A ocorrência é calculada na leitura por `expandSeries`/`nextAfter`, em hora de parede do fuso do evento, com as exceções já carregadas pelo serviço.
- Os limites são parte da decisão, não um detalhe: janela de 62 dias por consulta, 400 ocorrências por série, 1 000 iterações por série, `COUNT` ≤ 500, `UNTIL` com janela só na escrita, 500 exceções por série. A expansão avança o `dtstart` por períodos inteiros até a janela.
- `AgendaService.feed` é o **único** caminho de leitura por intervalo. Cada área registra um `AgendaProvider` num registro; o serviço valida a janela e as fontes, distribui orçamento (400 por fonte, 1 000 no total), ordena por `(start, id, occurrenceAt, kind)`, pagina por cursor e marca `truncated`.
- O item do feed (`AgendaOccurrence`) é um contrato fechado e igual para toda fonte; provedor novo não muda a rota nem o front.
- A divisão de série ("este e os próximos") troca `COUNT` por `UNTIL` na série velha e cria uma série nova, com as exceções a partir do corte. "Todos" mantém as exceções existentes.

## Alternativas consideradas

- **Materializar ocorrências** (uma linha por instância): descartada. Gera centenas de linhas por ano por evento, exige regeneração total a cada edição da regra e troca o id da ocorrência — notificação, link e busca apontariam para o nada. Também obrigaria migração destrutiva quando a fase 3 sincronizasse com o Google.
- **Tabela só de ocorrências, sem série**: descartada. Perde a regra; editar "todos" vira atualização em massa, e não há como responder "por que esta ocorrência existe".
- **Exceção como evento novo e independente**: descartada. Duplica identidade e faz "este e os próximos" adivinhar quais eventos soltos pertenciam à série.
- **Front chamando cinco rotas e juntando**: descartada. Cada tela teria a própria ordenação, o fuso seria aplicado em cinco lugares e a Início (fase 10) repetiria a cola.
- **Tabela `agenda_items` alimentada por gatilho ou sincronização**: descartada. Vira segunda verdade de tudo, com o custo de manter coerente a cada edição de qualquer entidade.
- **`UNION` único em SQL sobre cinco tabelas**: descartada. Cada fonte tem regra de expansão diferente (`rrule`, dias da semana, recorrência rolante de tarefa), e o `UNION` transformaria isso num `CASE` ilegível, sem teste isolado por fonte.

## Consequências

- Toda leitura de agenda passa por expansão; por isso os tetos são obrigatórios e o expansor precisa ser barato para série antiga (avanço de `dtstart`). O que resta de custo está em "Limitações conhecidas da fase 2" de `docs/arquitetura.md`.
- `event_exceptions` não é entidade de topo: não tem tag, vínculo, anexo nem busca, e é sempre lida e escrita pelo serviço de eventos. Ela não tem desfazer próprio de linha; o desfazer é o da escrita (`event_occurrence`, `event_series`, `event_delete`).
- A leitura tolera regra corrompida no banco: a linha é pulada com `warn` que leva só o id. Uma linha ruim não derruba o calendário inteiro.
- A fase 3 mapeia o modelo direto: `recurrence_at` corresponde a `originalStartTime` do Google, e as colunas `origin`, `google_event_id`, `google_etag` e `google_recurring_event_id` já nascem em `0006`.
- Fonte nova (hábitos, finanças, aniversários, viagens, contatos, diário) entra com um arquivo de provedor, uma linha de registro e o id na lista fechada do contrato; a rota e o serviço não mudam. Se o item tiver outra natureza, o `kind` também entra na lista, e o front ganha rótulo e ícone.
