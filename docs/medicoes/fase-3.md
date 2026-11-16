# Medições de desempenho — Integração Google Calendar (fase 3, seção 9.6 F3)

Data: 16/11/2026. Contrato: `docs/contratos/fase-3.md`, seção 9.6 F3 e riscos R7/R13.
Commit medido: `bc079f0` (`feat(web): calendario no dialogo de evento, calendario padrao e
conflitos resolvidos (fase 3, FIX-CAL)`), com a árvore de trabalho desta tarefa (nada em `src`
foi alterado por ela; o script, o e2e e este documento são os arquivos novos).

Script (nenhum toca `data/`; cada cenário abre um cofre novo em `os.tmpdir()` e remove a pasta no
fim):

- `node scripts/bench-google.ts` — feed com 50 séries importadas, rodada de sincronização com
  1.000 eventos, primeira sincronização completa com 5.000 itens e "sincronizar agora" sem
  mudança. `node scripts/bench-google.ts feed|rodada|completa` roda um cenário só.

Tudo contra o servidor falso do Google (`test-support/google-fake-server.ts`) em loopback: nenhuma
conta real e nenhuma rede externa.

## 1. Máquina e ambiente

| Item         | Valor                                                          |
| ------------ | -------------------------------------------------------------- |
| CPU          | AMD Ryzen 7 5700U with Radeon Graphics (8 núcleos, 16 threads) |
| RAM          | 15,35 GiB                                                      |
| Sistema      | Windows 11 (build 26300), x64, disco local NTFS                |
| Node         | v26.13.0 (V8 14.6.202.34-node.40), SQLite via `node:sqlite`    |
| Concorrência | nenhuma outra suíte rodando durante estas medições             |

## 2. Método

- **Cofre real, sem porta aberta.** Cada cenário cria um cofre com `createCupula` em pasta
  temporária, senha de teste e KDF mínimo (o KDF só pesa no setup/login), monta a aplicação com
  `createApp` e chama as rotas por `app.request(...)`: passa por toda a pilha real (Host, Origin,
  CSRF, sessão, validação Zod, serviço de domínio, SQLite e expansão de RRULE). A conta Google é
  conectada pelo caminho do domínio (`beginConnect` → authorize do falso → `completeConnect`),
  sem navegador.
- **Rodada de sincronização:** `services.googleSync.runOnce(ctx)` é o motor completo (reconciliar
  → enviar → puxar → resumir). A primeira rodada de cada cenário é a sincronização completa; as
  seguintes são incrementais, com `syncToken`.
- **Feed:** `GET /api/v1/agenda/feed` de 42 dias (o teto de uma visão de mês, 6.4), primeira
  página com `limit=100`, cronometrada da requisição até o corpo da resposta ser lido. Aquecimento
  fora dos percentis (10 leituras).
- Percentis por posto mais próximo: `ceil(p/100 × n) − 1`, com `n` em cada linha.

## 3. Resultados

### 3.1 `GET /api/v1/agenda/feed` com 50 séries importadas (meta < 80 ms)

50 séries semanais (`FREQ=WEEKLY;BYDAY=…;COUNT=12`) importadas do falso, uma por dia da semana,
espalhadas pelos 7 dias da semana: **301 ocorrências** na janela de 42 dias. A importação das 50
séries custou 215,23 ms (uma requisição de listagem e 50 eventos no banco).

| Cenário                            | n   | p50 (ms)  | p95 (ms)  | p99 (ms) | máx (ms) |
| ---------------------------------- | --- | --------- | --------- | -------- | -------- |
| 1ª página (100 itens, `limit=100`) | 60  | **18,78** | **20,04** | 20,70    | 20,70    |

Meta do contrato: p95 < 80 ms local. **Atendida com folga de quase 4×:** 20,04 ms no p95 com 50
séries importadas e 301 ocorrências na janela. O p99 fica em 20,70 ms — sem cauda relevante. O
número é menor que o do mês cheio da fase 2 (45,16 ms) porque o feed só tem a fonte de eventos:
as 50 séries são todas do mesmo provedor.

### 3.2 Rodada de sincronização com 1.000 eventos

1.000 eventos com hora, espalhados por 30 dias, no calendário escolhido do falso.

| Cenário                                     | Tempo                                       |
| ------------------------------------------- | ------------------------------------------- |
| Primeira rodada (importa os 1.000)          | 2.947,26 ms                                 |
| Incremental com 10 eventos novos (n=5), p50 | 206,32 ms                                   |
| Incremental, p95                            | **306,52 ms**                               |
| Requisições por rodada incremental          | 1 `GET` (listagem incremental) · 0 escritas |

A primeira rodada é a importação completa: ~2,95 s para 1.000 eventos, ~2,95 ms por item (o mesmo
custo por item da completa de 5.000, 3,65 ms). A rodada incremental **não** paga o tamanho do
calendário: 206 ms no p50 com 1.000 eventos já importados, 1 requisição de listagem e nenhuma
escrita — o custo é a varredura de reconciliação (até 300 eventos com `updated_at` novo) mais a
aplicação dos 10 eventos.

### 3.3 Primeira sincronização completa com 5.000 itens

5.000 eventos de dia inteiro no falso, uma única rodada (`runOnce`), paginados de 2.500 em 2.500.

| Medida                  | Valor            |
| ----------------------- | ---------------- |
| Rodadas até concluir    | **1**            |
| Tempo total             | **18.245,04 ms** |
| Requisições de listagem | 2                |
| Itens importados        | 5.000            |
| Custo por item          | 3,65 ms          |

A completa cabe no orçamento da rodada (`runBudgetMs` = 90 s): 18,2 s para 5.000 itens, duas
páginas e nenhuma retomada. O custo é dominado pela escrita no SQLite (registro de entidade,
índices e hash), não pela rede local. **Gatilho do R13** (banco crescendo com histórico
importado): 5.000 itens levam ~18 s uma vez; o teto de 100 000 itens por calendário (2.5)
levaria ~6 min de importação distribuída em rodadas de até 90 s, e é o ponto de atenção
registrado no contrato — não é problema desta medição.

**Observação de fronteira (SEG-3-02).** O cliente recusa corpo de resposta acima de 1 MiB (2.4 e
S21) e o falso devolve a página exata de 2.500 recursos (o Google real recorta a página por
tamanho). Com eventos "ricos" (com hora, fuso, local e descrição) a página de 2.500 passa de
1 MiB e a rodada termina em `network`; por isso esta medição usa eventos de dia inteiro e título
curto, que cabem em ~920 kB por página. Fica registrado: calendário real com eventos cheios pode
precisar de página menor que 2.500 para avançar — é o achado SEG-3-02 da auditoria, confirmado
aqui por medição, e **não** foi corrigido nesta tarefa (fora do escopo de F3).

### 3.4 "Sincronizar agora" sem mudança

Com os 1.000 eventos já importados e nenhuma alteração dos dois lados, `syncNow` (o caminho do
botão e do foco da janela, com a trava de 10 s):

| Medida                                   | Valor       |
| ---------------------------------------- | ----------- |
| Tempo                                    | **9,61 ms** |
| `GET` (listagem incremental)             | 1           |
| Escritas no Calendar (POST/PATCH/DELETE) | **0**       |

A rodada vazia custa um `GET` incremental por calendário e **nenhuma escrita**: o hash do conteúdo
enviável (`events.google_sync_hash`) impede o motor de se alimentar (2.5 e S23). O tempo de 9,61 ms
é o da listagem incremental com `syncToken` e a reconciliação sem novidades.

## 4. Conclusão

- **A meta do F3 é atendida:** p95 de `GET /agenda/feed` com 50 séries importadas = **20,04 ms**
  (< 80 ms).
- **A rodada de sincronização é barata no regime estável:** 206 ms no p50 e 307 ms no p95 com
  1.000 eventos, uma requisição de listagem e nenhuma escrita quando nada mudou.
- **A primeira completa custa ~3,5 ms por item:** 2,95 s para 1.000 e 18,2 s para 5.000 (duas
  páginas, uma rodada), dentro do orçamento de 90 s.
- **"Sincronizar agora" sem mudança é praticamente o custo de uma listagem:** 9,61 ms e zero
  escritas — o hash de conteúdo cumpre o papel de impedir laço.
- **Um limite fica registrado:** página de 2.500 eventos cheios passa de 1 MiB e o cliente recusa
  (SEG-3-02); o calendário real com eventos ricos pode precisar de página menor.

## 5. O que ficou de fora

- **Rede real e latência do Google:** proibido nesta tarefa; tudo passou pelo falso em loopback.
  Com o Google real, a mesma rodada soma a latência de rede (não medida aqui).
- **Job de polling de 5 min:** o cenário mede a rodada (`runOnce`), não a espera do agendador.
- **Séries em modo espelho (2.8) em volume:** o cenário 1 usa séries dentro da gramática; o custo
  de materializar ocorrências espelho é medido nos testes de domínio, não aqui.
- **Envio (push) em volume:** o cenário mede o envio de poucos itens (10 por rodada incremental) e
  o "sem mudança" com zero; um lote de 25 operações por rodada (o orçamento) não foi saturado.
- **Variação entre execuções:** a medição foi feita sem outra suíte rodando; os valores absolutos
  mudam alguns por cento com a carga da máquina, e a ordem de grandeza se repetiu nas execuções de
  ajuste (p95 do feed entre 19,9 e 21,8 ms; completa entre 18,2 e 18,5 s).
