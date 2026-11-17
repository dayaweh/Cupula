# ADR 0012: Hábito por dia, cálculo na leitura e fontes de meta abertas

Data: 17/11/2026. Estado: aceito.

## Contexto

A fase 4 traz o módulo central do produto: hábitos com meta numérica, sequência e calendário de calor; metas manuais, por hábito e por marcos; e a Roda da Vida. Quatro forças disputam o desenho:

- **O dia é a unidade.** Toda métrica pedida — calor, sequência, taxa por semana/mês/ano, comparação de períodos — é uma conta por dia. O toque é só a forma de chegar ao valor do dia.
- **O histórico é longo e barato de ler.** Três anos de hábito são ~1 100 linhas por hábito; qualquer cálculo que dependa de varrer instante a instante ou de denormalizar a cada leitura cresce no lugar errado.
- **As fases 5 e 6 vão alimentar metas com outras fontes.** Finanças e projetos ainda não existem; a meta não pode nascer sabendo o que é um lançamento ou uma tarefa.
- **A CSP e a superfície de dependências são fechadas.** A fase 1 fixou CSP sem script inline; a fase 2 abriu uma exceção estreita só para o FullCalendar; a fase 3 recusou SDK de centenas de MB. Uma biblioteca de gráficos reintroduziria justamente o que essas fases fecharam.

O contrato da fase 4 fixa o resultado nas seções 2, 4 e 8; este ADR registra as quatro decisões estruturais e o que elas custam.

## Decisão

### 1. Hábito é modelo próprio, com uma linha por hábito por dia

`habits` guarda a definição (frequência, meta, área, lembrete, `start_day`, `archived_at`, `page_id`, ordem, revisão) e `habit_logs` guarda **o valor do dia**, uma linha por hábito por dia, com índice único parcial `(user_id, habit_id, day) where deleted_at is null`. O dia é texto local `AAAA-MM-DD` no fuso do usuário; não há instante no registro, e mudar de fuso não reescreve histórico.

Registro rápido **soma no banco** (`value = round(min(teto, max(0, value + delta)), 3)`), nunca lê-e-grava no cliente: dois toques em duas abas somam os dois. Editar o valor é **definir** o absoluto. Valor `0` apaga a linha (exclusão lógica), para "sem linha" e "zero" significarem a mesma coisa; uma linha apagada é restaurada em vez de duplicada. O detalhe por toque não entra no modelo — fica no `activity_log`, que é o que o desfazer precisa.

### 2. Cálculo na leitura, em módulos puros, sem valor denormalizado

Sequência, recorde, taxa, calor, série, percentual, ritmo ideal, projeção e status são calculados **na leitura**, por quatro módulos puros:

- `packages/domain/src/habits/schedule.ts` — agenda do hábito (`isScheduled`, `weekOf`, `scheduledDays`), com `weekStartsOn` e fuso por parâmetro;
- `packages/domain/src/habits/stats.ts` — `isDone`, `heatmap`, `completionRate`, `streaks`, `series`, `compare`, com a janela de três anos no módulo;
- `packages/domain/src/goals/progress.ts` — `currentValue`, `percent`, `idealAt`, `projection`, `status`, `series`, recebendo o valor atual já resolvido;
- `packages/domain/src/goals/sources.ts` — as fontes `manual` e `habit`, que só leem o banco e devolvem valor atual e série.

Nenhuma linha de `habits`, `goals` ou `life_wheel_scores` guarda progresso, percentual, sequência ou status. A meta alimentada por hábito muda quando o hábito registra **sem o serviço de hábitos conhecer metas** (I4), e o desfazer da exclusão do hábito religa a fonte sozinho. A única marca gravada é `completed_at`, e mesmo ela é derivada do valor na meta numérica: sincronizada em toda avaliação, idempotente, sem atividade e sem subir `revision`.

O custo é pago com desenho: o mapa `dia → valor` é montado **uma vez** por chamada e compartilhado por série, taxa, calor e sequência, então o custo é O(dias + registros), não O(baldes × registros); a janela de estatística é limitada a 1 095 dias e a comparação só entra no recorte quando cabe inteira depois de `start_day`; a lista de metas resolve fuso uma vez, marcos numa consulta e fontes em lote. O recorde de todo o histórico custa uma segunda consulta curta, só com os dias cumpridos.

### 3. Fontes de meta extensíveis para as fases 5 e 6

`GoalSourceRegistry` é aberto: uma fonte implementa `{ id, read }` e, opcionalmente, `readMany` (leitura em lote). `createGoalSourceRegistry()` registra `manual` e `habit`; `createGoalsService` aceita um registro injetado, e o teste de fonte nova faz o papel da fase 5/6. A fonte devolve **valor atual e série real**; as fórmulas de percentual, ritmo, projeção e status ficam em `goals/progress.ts` e não sabem de onde o número veio.

Assim, `finance` e `project` entram sem mudar rota, schema de saída, tela de meta ou o cálculo: só uma migração que acrescenta o valor em `source` e um registro a mais. O contrato de saída já carrega `habitRemoved`; uma fonte futura que perca o vínculo segue o mesmo aviso.

### 4. Gráficos em SVG próprio, sem dependência nova

`packages/ui/src/components/charts/` tem `Heatmap`, `LineChart`, `BarChart` e `RadarChart` desenhados em `<svg>` pelo React, sobre `chart-support.tsx` (moldura, resumo acessível, rolagem própria e tabela equivalente). Cada gráfico tem `role="img"` com `aria-label`, botão "Ver como tabela" e `ChartTable` com `caption` e `note`; o calor tem roving tabindex e setas. Cor só por token, nenhum `<style>` em tempo de execução, nenhum `innerHTML`, e só o que o React desenha como nó de texto.

`package.json` e `package-lock.json` não mudam em toda a fase. Os quatro componentes são reusados pelas finanças na fase 5.

## Alternativas consideradas

- **Hábito como tarefa recorrente**: descartada. A conclusão de tarefa é binária e rola a data; "3 L de água" precisa de soma no dia, e a tarefa não tem meta numérica nem frequência "X vezes por semana".
- **Hábito como rotina com passos**: descartada. Rotina tem passos e horário; hábito tem meta e frequência. Juntar faria cada tela filtrar o que não é dela (ADR 0010).
- **Uma linha por toque (`habit_events`)**: descartada. Cada "+250 ml" viraria linha; três anos de histórico somariam milhares de linhas por hábito, e o dia é a unidade de toda métrica pedida. O detalhe por toque fica no `activity_log`.
- **Materializar o dia cumprido, a sequência ou o percentual na escrita**: descartada. Exigiria escrita cruzada entre hábito e meta (contrariando I4), ficaria errada quando a meta diária mudasse (R5) e envelheceria a cada virada de dia. O cálculo na leitura é barato com o mapa por dia e a janela limitada.
- **Denormalizar só `completed_at` e nada mais**: é o que ficou, com a diferença de que a data é sincronizada na leitura para a meta de hábito. A alternativa — só gravar em escrita da meta — deixaria a meta concluída sem data (REV-4-16).
- **Sequência com "hoje quebra"**: descartada. Quem abre o app de manhã veria a sequência zerada todo dia antes de registrar; a regra única é "hoje não quebra até acabar" (2.5).
- **Fonte de meta fechada em `manual` e `habit`, com `switch` no serviço**: descartada. As fases 5 e 6 já estão no roteiro; um registro aberto custa uma interface e evita reabrir o serviço, a rota e a tela duas vezes.
- **Fonte de meta como tabela de lançamentos genérica**: descartada. Finança e projeto têm formatos e semânticas diferentes; uma tabela polimórfica trocaria três tipos de leitura por um `JSON` sem tipo, e o cálculo perderia a checagem.
- **Biblioteca de gráficos (Recharts, Chart.js, visx)**: descartada. Puxaria dezenas de pacotes e um `<style>`/canvas que a CSP não cobre, para quatro gráficos; os tokens de cor e a tabela equivalente teriam de ser reescritos de qualquer forma.
- **Gráfico em canvas**: descartada. Sem nó de texto acessível, a tabela equivalente passaria a ser o único caminho, e o calor navegável por setas não existiria.
- **Tabela equivalente só como `aria-label` gigante**: descartada. A 7.2 pede a tabela; leitor de tela e quem precisa copiar o dado usam a mesma estrutura.
- **Piso de início só na tela**: descartada. A API e a importação precisam da mesma recusa; o piso vive em `MIN_START_DAY`, no contrato, no serviço e na importação (SEG-4-01).
- **Lembrete de hábito no horizonte de 30 dias das rotinas**: descartada. 100 hábitos diários pediriam ~3 000 pendências contra o teto de 2 000 e o job ficaria `capped` em toda rodada; 7 dias cabem com folga (SEG-4-06).
- **Hábitos na grade do calendário por padrão**: descartada. Seis hábitos por dia viram seis chips em cada dia do mês e escondem os compromissos; a preferência `habitsInGrid` é desligada por padrão (decisão 14, pergunta 1).

## Consequências

- **O dia é a chave de tudo.** Estatística é uma consulta indexada por hábito; o valor do dia é a soma; o zero é ausência de linha. O preço é que "quantas vezes" não é uma pergunta respondível pelo modelo — só pelo `activity_log`, que é histórico de escrita, não métrica.
- **Nada de progresso envelhece.** Mudar a meta diária recalcula o passado de propósito (R5), e a tela de edição avisa. A meta de hábito muda sem escrita cruzada, e o desfazer da exclusão do hábito religa a fonte sem migração de dado.
- **A leitura paga o custo, com orçamento.** O pior caso aceito pela API (3 anos, balde diário) ficou em ~13 ms de p95, e o pior histórico permitido (início em 2000-01-01) em ~24 ms; a lista de metas ficou em 6 consultas fixas para 200 metas. O preço é o desenho do mapa por dia e a segunda consulta do recorde.
- **`completed_at` é escrita em leitura.** É a única exceção ao "GET não escreve" do módulo, restrita à transição de conclusão de meta numérica, sem atividade e sem revisão. Quem lê a tabela direto encontra a data coerente com o valor; duas leituras simultâneas gravam o mesmo desfecho.
- **As fases 5 e 6 não reabrem a meta.** Acrescentam uma fonte e um valor em `source`; rota, tela, cálculo e testes de progresso continuam os mesmos.
- **A fase não ganha dependência.** Os quatro gráficos são código do projeto, cobertos por teste e reusáveis; a CSP continua a da fase 3, e o único `<style>` do app segue sendo o vazio do FullCalendar, agora com a corrida do `@font-face` fechada pelo filtro de inserção do QA-4-03.
- **Duas divergências de contrato ficam registradas em vez de escondidas:** os tetos respondem `409` onde a 6.3 pede `400/422` (REV-4-05), e o horizonte do lembrete de hábito é 7 dias (SEG-4-06). As duas foram decididas olhando o custo real e estão em `docs/arquitetura.md`, "Divergências entre o contrato e o código".
- **Superfície sem consumidor:** `LifeWheelService.get(month)` existe para os testes, sem rota nem tela (REV-4-22). Fica registrado para a fase que precisar da leitura de um mês só.
