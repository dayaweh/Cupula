# Medições de desempenho — Calendário, tarefas e rotinas (fase 2, seção 9.6 F3)

Data: 15/11/2026. Contrato: `docs/contratos/fase-2.md`, seção 9.6 F3 e riscos R7/R8.
Commit medido: `124e028` (`fix(web): correcoes do front da revisao, QA e seguranca (fase 2)`),
com as correções de revisão/QA/segurança de `488a72b` e a árvore de trabalho desta tarefa
(nada em `src` foi alterado por ela; os e2e e este documento são os arquivos novos).

Scripts (nenhum toca `data/`; cada um abre um cofre novo em `os.tmpdir()` e remove a pasta no fim):

- `node scripts/bench-agenda.ts` — feed, conclusão de tarefa e horizonte de lembretes.
- `npm run build && node scripts/bench-calendar-render.ts` — primeira renderização do bloco
  `/calendario/*` no Chrome do sistema.

## 1. Máquina e ambiente

| Item         | Valor                                                          |
| ------------ | -------------------------------------------------------------- |
| CPU          | AMD Ryzen 7 5700U with Radeon Graphics (8 núcleos, 16 threads) |
| RAM          | 15,35 GiB                                                      |
| Sistema      | Windows 11 (build 26300), x64, disco local NTFS                |
| Node         | v26.13.0 (V8 14.6.202.34-node.40), SQLite via `node:sqlite`    |
| Navegador    | Chrome do sistema via Playwright 1.65 (canal `chrome`)         |
| Concorrência | nenhuma outra suíte rodando durante estas medições             |

## 2. Método

- **Feed, conclusão e horizonte:** cofre real criado com `createCupula` em pasta temporária,
  senha de teste e KDF mínimo (o KDF só pesa no login), aplicação montada com `createApp` e
  chamada por `app.request(...)`, **sem abrir porta**: passa por toda a pilha real (Host, Origin,
  CSRF, sessão, validação Zod da rota, serviço de domínio, SQLite e expansão de RRULE).
  Cada chamada é cronometrada da requisição até o corpo da resposta ser lido.
- **Horizonte:** o `Vault` não expõe o `Core`, então o job roda pelo caminho público —
  `scheduler.enqueue('agenda.reminder_horizon')` + `await scheduler.tick()` (o mesmo laço do
  agendador, com `systemCtx`) — num cofre próprio, para as ~1.000 linhas não contaminarem as
  medições do feed.
- **Primeira renderização:** a aplicação de verdade (`apps/server/src/main.ts`) servindo
  `apps/web/dist`, num cofre temporário. Cinco navegações **frias** (contexto novo por execução,
  sem cache): `page.goto('/calendario?view=month')` e espera do título "Calendário" e do primeiro
  evento da grade; o instante é `performance.now()` da própria página (origem = início da
  navegação). O JavaScript da rota é a soma de `decodedBodySize` das entradas `.js` de
  `performance.getEntriesByType('resource')`.
- Percentis por posto mais próximo: `ceil(p/100 × n) − 1`, com `n` em cada linha. Aquecimento
  fora dos percentis (10 leituras no feed, 15 conclusões).
- Conjunto do "mês cheio": janela de **42 dias** (teto de uma visão de mês, 6.4) com 120 eventos
  com hora, 5 séries diárias com `COUNT=42` (210 ocorrências), 120 tarefas com prazo, 5 rotinas
  ativas todos os dias (210 ocorrências) e 120 lembretes avulsos — **767 itens** no feed, sem
  truncamento.

## 3. Resultados

### 3.1 `GET /api/v1/agenda/feed` em mês cheio (1)

| Cenário                                   | n   | p50 (ms)  | p95 (ms)  | p99 (ms) | máx (ms) |
| ----------------------------------------- | --- | --------- | --------- | -------- | -------- |
| 1ª página (100 itens, `limit=100`)        | 60  | **40,61** | **45,16** | 47,33    | 47,33    |
| Caminhada completa (8 páginas, 767 itens) | 10  | 330,99    | 354,25    | 354,25   | 354,25   |

Meta do contrato: p95 < 80 ms local. **Atendida com folga:** a primeira página — o que a pessoa
espera ao abrir a visão — sai em 45,16 ms no p95, com quatro provedores, expansão de 5 séries
diárias e 767 ocorrências na janela. O p99 fica em 47,33 ms: sem cauda relevante nesta medição.

**Leitura da caminhada:** 8 páginas custam 331 ms (~41 ms por página) porque **cada página
re-expande todas as fontes** desde o início da janela e só então filtra pelo cursor
(`packages/domain/src/services/agenda.ts:130-179`). Não é um defeito para o uso real — a tela
carrega 100 itens por vez e as páginas seguintes só aparecem com "Carregar mais" —, mas é o teto
a lembrar se a fase 3 aumentar as fontes: o custo por página cresce com o total da janela, não
com o que sobra. A meta da 9.6 é sobre a consulta, e ela está atendida.

### 3.2 `POST /api/v1/tasks/:id/complete` numa tarefa recorrente (2)

| Cenário                                           | n   | p50 (ms) | p95 (ms) | p99 (ms) | máx (ms) |
| ------------------------------------------------- | --- | -------- | -------- | -------- | -------- |
| Concluir tarefa diária (recorrência rola o prazo) | 300 | **4,89** | **7,19** | 14,22    | 35,34    |

Cada conclusão grava `task_completions`, recalcula `due_date` para a próxima ocorrência, sobe a
revisão e passa por `Core.mutate` (atividade + desfazer). Depois de 300 conclusões a tarefa
continua `open`, com `revision=311` e prazo no dia seguinte — o comportamento do 2.4 sob carga.
Custo de um dígito em milissegundos: sem risco para a interação.

### 3.3 Horizonte de lembretes com ~1.000 pendências (3)

34 séries diárias com `reminder_minutes=[10]` geram **1.020 ocorrências** dentro dos 30 dias do
horizonte (2.11). O job roda pelo agendador (fila `jobs` + `tick`).

| Rodada                                        | Tempo                       |
| --------------------------------------------- | --------------------------- |
| 1ª (calcula o horizonte e cria 1.020 linhas)  | 3.042,61 ms                 |
| 2ª (reconcilia ~1.020 pendências já gravadas) | 80,14 ms                    |
| Rodadas seguintes, estado estável (n=5)       | p50 78,58 ms · p95 84,42 ms |

A primeira rodada é caríssima por desenho: ela expande 34 séries × 30 dias e insere 1.020 linhas,
cada uma por `Core.mutate` (atividade + retrato). **As rodadas seguintes — o regime do job
horário — custam ~79 ms no p50 com 1.000 pendências na tabela**, o que é aceitável para um job de
fundo que não concorre com a interação e tem teto de 2.000 linhas (2.11). O número que importa
para o R7 é o do regime estável: 1.000 pendências não degradam o job.

O custo da 1ª rodada é o mesmo que a pessoa paga **uma vez**, no primeiro uso com lembretes de
item (ou ao criar uma série longa). Fica registrado como ponto de atenção para a fase 3, quando
o Google Calendar pode trazer séries externas em lote — não é um problema da fase 2.

### 3.4 Primeira renderização do bloco `/calendario/*` (4)

Chunks do bloco no build medido (sem compressão, `apps/web/dist/assets`):

| Chunk                 | Tamanho      | O que é                               |
| --------------------- | ------------ | ------------------------------------- |
| `calendar-shell-*.js` | 59,7 kB      | casca, barra, diálogos e escopo       |
| `agenda-view-*.js`    | 269,0 kB     | visão de agenda + FullCalendar 6.1.22 |
| `month-view-*.js`     | 8,1 kB       | grade de mês                          |
| `week-view-*.js`      | 11,6 kB      | grade de semana/dia                   |
| `day-view-*.js`       | 0,2 kB       | reexport da grade de dia              |
| `tasks-page-*.js`     | 25,4 kB      | tela de Tarefas                       |
| `routines-page-*.js`  | 21,8 kB      | tela de Rotinas                       |
| **Soma do bloco**     | **396,0 kB** | (código do bloco, antes de gzip)      |

Navegação fria para `/calendario?view=month`, 5 execuções:

| Medida                                    | p50        | p95        |
| ----------------------------------------- | ---------- | ---------- |
| Até o título "Calendário" na tela         | 948,4 ms   | 978,4 ms   |
| JavaScript baixado para a rota (sem gzip) | 1.216,7 kB | 1.216,7 kB |

O bloco é lazy (o `index-*` da casca não o inclui), mas a rota carrega, além dos 396 kB do bloco,
o restante do pacote inicial e o React Query (~820 kB): 1,2 MB sem compressão, ~300 kB em gzip
nos tamanhos do `vite build`. Em máquina local o título aparece em menos de 1 s — **a maior parte
não é o feed** (45 ms, seção 3.1) e sim baixar e avaliar o JavaScript do FullCalendar mais o
resto da casca. Não há meta numérica para esta medida no contrato; o número fica registrado para
comparar com a fase 3, quando o Google Calendar não deve aumentar o bloco, e para a decisão de
trocar o FullCalendar por visões próprias (opção 3 do R2), que cortaria os 269 kB do
`agenda-view`.

## 4. Conclusão

- **A meta da 9.6 é atendida:** p95 de `GET /agenda/feed` em mês cheio = **45,16 ms** (< 80 ms),
  com 767 ocorrências das quatro fontes.
- **Concluir tarefa recorrente custa 7,19 ms no p95** — o caminho de escrita da fase 2
  (histórico, revisão, atividade) não é gargalo.
- **O horizonte de lembretes é barato no regime estável** (p95 84,42 ms com ~1.000 pendências) e
  caro só na primeira rodada (3,04 s para criar 1.020 linhas), que acontece uma vez.
- **A rota `/calendario/*` renderiza em menos de 1 s em máquina local**, com 396 kB de código do
  bloco (269 kB são o FullCalendar). Se algum dia essa medida precisar caber em orçamento de
  rede, o corte natural é a opção 3 do R2 (visões próprias), não o feed.

## 5. O que ficou de fora

- **Traço de memória e GC:** não medidos; o contrato pede tempo, não memória.
- **Rede real (gzip/brotli e latência):** os tamanhos são os do arquivo no `dist` e do que o
  navegador recebeu da própria máquina. Com compressão, o JavaScript da rota fica em ~300 kB; a
  latência de rede não existe no uso local do produto.
- **Primeira renderização a 360 px:** medida só a 1280 px, que é o caso mais pesado (mesma
  quantidade de código, grade de mês desenhada). O bloco é o mesmo nas duas larguras.
- **Variação entre execuções:** a medição foi feita sem outra suíte rodando; os valores absolutos
  mudam alguns por cento com a carga da máquina, e a ordem de grandeza se repetiu nas execuções
  de ajuste dos scripts.
