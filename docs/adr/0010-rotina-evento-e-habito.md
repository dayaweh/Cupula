# ADR 0010: Rotina, evento e hábito são modelos diferentes

Data: 15/11/2026. Estado: aceito.

## Contexto

A fase 2 junta três coisas no mesmo dia: compromisso com hora, tarefa com prazo e ritual de manhã. É tentador guardar tudo em um modelo só — um evento recorrente com checklist na descrição, uma tarefa com `kind='routine'`, ou a rotina como hábito da fase 4. Cada atalho desses parece economizar uma tabela e cobra caro depois.

A decisão 11 do dono do produto fixou que a **rotina ocupa bloco na grade** e que a tarefa recorrente rola depois de concluir. O contrato da fase 2 fecha o desenho na seção 2.5 e deixa hábitos e metas para a fase 4 (seção 1, "Não entra").

## Decisão

Três modelos, cada um respondendo uma pergunta diferente:

- **Evento** (quando): série com regra, exceções por ocorrência, local, link, fuso, deslocamento e, na fase 3, espelho do Google. Editar "só este" faz sentido porque cada ocorrência é um encontro.
- **Tarefa** (o que fazer): linha própria com prazo (data ou instante), prioridade, status, estimativa, subtarefa, tags e nota. A recorrência é **rolante**: concluir grava `task_completions` e recalcula o prazo para a próxima ocorrência a partir de agora, mantendo o status aberto. Não há instância nem exceção.
- **Rotina** (como começar o dia): modelo leve com `start_time`, `duration_minutes`, `days_of_week`, passos ordenados e marcação por passo **e por dia** (`routine_checks`, único por passo e dia). Sem `rrule`: `days_of_week` cobre "todo dia", "dias úteis" e "seg, qua, sex" com um campo e nenhuma expansão.
- **Hábito** (fase 4, tendência): quantidade ou caixa por dia, frequência ("3× por semana"), sequência e gráfico de calor. Não entra nesta fase e não compartilha tabela com a rotina; `task_completions` e `routine_checks` já guardam histórico para ele ler depois.
- As três fontes se encontram só no **feed da agenda** (ADR 0009). Cada uma registra o seu provedor; nenhuma tela junta as três por conta própria.

## Alternativas consideradas

- **Rotina como evento recorrente com checklist na descrição**: descartada. O estado de execução iria para o texto do evento (sem consulta, sem histórico, sem unicidade), e o bloco entraria na sincronização do Google na fase 3 — rotina de manhã não é compromisso de agenda para o Google.
- **Rotina como tarefa com `kind='routine'`**: descartada. Mistura as listas ("Atrasadas" com rotina de ontem) e a conclusão de tarefa é por ocorrência única, enquanto a rotina tem N passos por dia.
- **Rotina como hábito**: descartada. Hábito precisa de meta numérica e frequência que a rotina não tem; rotina precisa de passos e horário que o hábito não tem. Juntar os dois faria cada tela filtrar o que não é dela.
- **Tabela `routine_days` materializada por dia**: descartada. Mesma explosão de instâncias do ADR 0009, e o passado só precisa das marcações, não da lista de blocos.
- **Tarefa recorrente com instâncias e exceções, como evento**: descartada. A pessoa não quer "editar a ocorrência de terça" de uma tarefa: quer concluí-la e ver a próxima. Instância materializada enche a lista de pendências duplicadas quando ninguém conclui.

## Consequências

- Cada modelo tem o seu teto e a sua revisão otimista; nenhum é "um evento com campo a mais".
- A rotina não vai para a fase 3 (Google) e não tem busca por ocorrência: ela é um bloco por dia, com `total`, `checked` e `done` calculados das marcações vivas. Na busca global, entra pelo título e pelo texto dos passos.
- Marcar passo aceita dia a até um ano de hoje e é idempotente por `(passo, dia)`; desmarcar apaga a marcação, e as duas coisas são desfazíveis.
- A tarefa recorrente não duplica linha: `GET /tasks/today` mostra a tarefa uma vez, no dia dela, e a atrasada aparece só em "Atrasadas".
- Hábito, meta e sequência continuam fora até a fase 4; quando entrarem, entram como provedor novo no feed, sem mudar evento, tarefa ou rotina.
