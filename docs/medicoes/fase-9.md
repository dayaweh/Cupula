# Medições de desempenho — Quadro dos Sonhos (fase 9, seção 9.6, pista M)

Data: 25 e 26/11/2026. Contrato: `docs/contratos/fase-9.md`, seções 9.6 (pista M), 6.9 (tetos e
custo) e 9.8. Molde: `scripts/bench-travel.ts` e `docs/medicoes/fase-8.md`.

Script:

- `npm run bench:dreams` (ou `node scripts/bench-dreams.ts`) — todos os cenários.
  `node scripts/bench-dreams.ts quadro|biblioteca|layout|hoje|apoio|diagnostico` roda um cenário só,
  para ajustar sem repetir tudo.
- Cada execução abre **um** cofre novo em `os.tmpdir()` (nunca `data/`), semeia a carga pelo domínio
  e remove a pasta no fim. Nenhuma rede é usada: o `fetch` global fica bloqueado durante toda a
  medição e o app é criado com a porta 4491, chamado por `app.request` em processo, sem `listen` — a
  porta 4317 não é tocada.
- Toda chamada não-GET monta `Origin` e `X-Cupula-Request` com o host do cofre de medição; o helper
  de rotas do servidor fixa a origem da porta 4317 e por isso o script tem o próprio `api()`.

## 1. Máquina e ambiente

| Item         | Valor                                                                    |
| ------------ | ------------------------------------------------------------------------ |
| CPU          | AMD Ryzen 7 5700U with Radeon Graphics (8 núcleos, 16 threads)           |
| RAM          | 15,35 GiB                                                                |
| Sistema      | Windows 11 (build 26300), x64, disco local NTFS                          |
| Node         | v26.13.0, SQLite via `better-sqlite3` (SQLCipher, SQLite 3.53.4)         |
| Rodadas      | cinco execuções completas; a 2 é a linha de base e a 5 a do código final |
| Concorrência | as rodadas 2 a 5 rodaram sozinhas, sem e2e nem Playwright                |
| Semeadura    | 10,1 s (rodadas 2 e 3), 9,2 s (rodada 4) e 8,2 s (rodada 5)              |

A variação entre rodadas é a mesma das fases 7 e 8: com a mesma árvore, o `p95` do quadro foi
19,92 ms na rodada 3, 26,69 ms na rodada 4 e 17,76 ms na rodada 5 (`p50` de 15,2 a 16,1 ms). O
veredito não mudou.

## 2. Método

- **Cofre real, sem porta aberta.** `createCupula` em pasta temporária, senha de teste e KDF mínimo,
  `createApp` por cima e as rotas chamadas por `app.request(...)`: passa pela pilha real (Host,
  Origin, CSRF, sessão, validação Zod, serviço de domínio e SQLite). O número da meta é a rota; a
  chamada só-serviço aparece no diagnóstico.
- **Semeadura pelos serviços reais.** Sonhos por `DreamsService.create` (com `boardId`, `at`, tags,
  área, horizonte, nota e o par de imagem já enviado), quadros por `DreamBoardsService.create` e
  `addItem`, ligações por `DreamLinksService.link`, metas por `GoalsService.create`, projetos por
  `ProjectsService.create`, viagens por `TravelTripsService.create`, notas por `PagesService.create`
  e imagens por `DreamImagesService.upload`. Nenhum `INSERT` direto na semeadura; a única leitura por
  fora é a contagem final (`count(*)`) e o `EXPLAIN QUERY PLAN` do diagnóstico.
- **Aquecimento e repetições.** 10 leituras de aquecimento fora dos percentis e **50** leituras
  cronometradas por variante de GET; o `PUT` do layout tem 5 de aquecimento e **30** cronometradas
  (cada uma é uma escrita com a revisão seguinte, como no navegador).
- **Contagem de consultas SQL.** O processo instrumenta o `prepare` do driver (`better-sqlite3`); o
  drizzle prepara uma instrução por `.get()`/`.all()`/`.run()`, então uma preparação é uma consulta.
  A instrumentação vive no script, nunca no app. A contagem da rota inclui a sessão e os cabeçalhos.
- **Percentis** por posto mais próximo: `ceil(p/100 × n) − 1`, com `n` em cada linha.
- **Diagnóstico.** Um bloco extra (20 repetições, fora das metas) mede as peças isoladas do caminho
  — o select dos 1 000 sonhos, o dos 50 quadros, o dos 300 itens do quadro grande e os serviços sem a
  rota — e imprime o `EXPLAIN QUERY PLAN` das consultas que decidem o custo.

### 2.1 Conjunto semeado (9.6 e 6.9)

| Item     | Composição                                                                                                                                                                             |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sonhos   | **1 000**, o teto de `LIMITS.dreams`: **280 no quadro grande**, o resto distribuído nos outros 49 quadros; todos com área, horizonte (ano, "algum dia" ou data) e 1 a 3 tags           |
| Quadros  | **50**, o teto de `LIMITS.dreamBoards`: o principal pessoal ("Meu quadro") mais 49 pessoais                                                                                            |
| Itens    | **1 020** no cofre; **300 no quadro grande**, o teto de `LIMITS.dreamBoardItems`: 280 cartões de sonho, 10 frases soltas (5 títulos e 5 frases) e 10 imagens decorativas               |
| Ligações | **517** por `dreamLinks.link`: 250 com metas (uma a cada 4 sonhos), 167 com projetos (a cada 6) e 100 com viagens (a cada 10); 134 sonhos ficaram com mais de uma ligação              |
| Metas    | **10** numéricas, ligadas aos sonhos do quadro grande e dos outros quadros                                                                                                             |
| Projetos | **10** na cúpula pessoal, ligados aos sonhos                                                                                                                                           |
| Viagens  | **5** em "planejando", cada uma com uma parada de 10 dias, ligadas aos sonhos                                                                                                          |
| Tags     | **20** tags do app; cada sonho tem de 1 a 3                                                                                                                                            |
| Áreas    | as **6** áreas da vida semeadas pelo `setup`                                                                                                                                           |
| Notas    | **65**: 60 notas ligadas a sonhos do quadro grande (pelas quais a consulta condicional de páginas aparece) e 5 criadas pelas viagens                                                   |
| Imagens  | **8 pares** (16 arquivos) enviados pelo domínio e reutilizados entre os sonhos e os itens decorativos; o quadro lê só os ids do par, então o desenho não depende do número de arquivos |
| Semeação | **8,2 s** (rodada 5), **9,2 s** (rodada 4) e **10,1 s** (rodadas 2 e 3), do cofre vazio ao conjunto completo                                                                           |

O conjunto foi conferido no fim da semeadura por contagem direta na mesma base: **1 000** sonhos,
**50** quadros e **300** itens no quadro grande, os tetos do contrato.

### 2.2 Custo da semeadura

Os 1 000 sonhos custam ~7,0 ms cada (7,0 s) porque o `create` grava o sonho, as tags, a atividade, o
índice de busca e o item do quadro. As 517 ligações custam ~4,2 ms cada (2,2 s) porque o `link` valida
o alvo e devolve o detalhe do sonho. É o custo de criar o conjunto pela API, registrado e não
escondido; ele fica fora dos números das metas.

## 3. Resultados

### 3.1 Quadro — `GET /dreams/boards/{id}` com 300 itens (meta p95 < 100 ms)

| Variante              | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) | consultas (serviço/rota) |
| --------------------- | ------ | --- | -------- | --------- | -------- | -------- | ------------------------ |
| antes (linha de base) | 2      | 50  | 19,22    | **21,39** | 24,50    | 24,50    | 54 / 55                  |
| depois                | 3      | 50  | 16,14    | **19,92** | 21,92    | 21,92    | 15 / 16                  |
| depois (final)        | 5      | 50  | 15,23    | **17,76** | 21,27    | 21,27    | 15 / 16                  |

**Meta:** p95 < 100 ms — **passou** nas três rodadas, com folga de 3,7× a 5,6×. A resposta traz 300
itens e 280 sonhos com tags, quadros, nota, ligações, progresso e sugestão.

**Consultas:** 15 no serviço, **4 de base** (quadro, itens, sonhos com tags/quadros/nota e ligações)
mais **11 de leitura em lote**: 5 de metas (linhas, fuso, marcos, check-ins e conclusão), 2 de projetos
(linhas e tarefas) e 4 de viagens (fuso, viagens, paradas e reservas). Antes eram 54: 40 delas eram
4 consultas **por meta** ligada (ver 5.3).

### 3.2 Biblioteca — `GET /dreams` com 1 000 sonhos (meta p95 < 100 ms)

| Variante                        | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) | consultas (serviço/rota) |
| ------------------------------- | ------ | --- | -------- | --------- | -------- | -------- | ------------------------ |
| antes: primeira página (50)     | 2      | 50  | 15,42    | **17,60** | 17,87    | 17,87    | 52 / 53                  |
| depois: primeira página (50)    | 4      | 50  | 12,22    | **16,14** | 16,44    | 16,44    | 16 / 17                  |
| depois: página do meio (cursor) | 4      | 50  | 11,99    | **15,83** | 16,51    | 16,51    | 16 / 17                  |
| depois: filtro por área         | 4      | 50  | 7,05     | **8,96**  | 10,06    | 10,06    | 16 / 17                  |
| depois: filtro por tag          | 4      | 50  | 22,82    | **24,11** | 24,90    | 24,90    | 16 / 17                  |
| depois: filtro por quadro       | 4      | 50  | 7,51     | **9,09**  | 11,30    | 11,30    | 16 / 17                  |
| depois: filtro por horizonte    | 4      | 50  | 7,42     | **9,66**  | 10,34    | 10,34    | 16 / 17                  |
| depois: filtro por status       | 4      | 50  | 7,57     | **9,25**  | 9,87     | 9,87     | 16 / 17                  |
| depois: busca por `farol`       | 4      | 50  | 4,34     | **6,05**  | 6,49     | 6,49     | 5 / 6                    |

**Meta:** p95 < 100 ms — **passou** em todas as variantes, com folga de 4× a 17×. O filtro por tag é o
mais caro porque o `EXISTS` em `taggings` roda em cada sonho antes do `LIMIT` (e a página é montada em
JS, ver 6).

**Sem N+1:** a contagem é **a mesma para qualquer tamanho de página** — 16 consultas com 1, 10, 50 ou
100 itens. Antes era 16, 24, 52 e 52: crescia com o número de metas distintas da página (4 consultas
por meta). São 5 consultas de base (lista, tags, quadros, páginas e ligações) mais as 11 leituras em
lote dos três tipos de alvo; a busca por `farol` acha um sonho a cada dez, todos sem ligação, e por
isso cai para 5.

### 3.3 Layout — `PUT /dreams/boards/{id}/layout` com 300 itens (meta p95 < 80 ms)

| Variante       | Rodada | n   | p50 (ms) | p95 (ms)   | p99 (ms) | máx (ms) | consultas (serviço) |
| -------------- | ------ | --- | -------- | ---------- | -------- | -------- | ------------------- |
| antes          | 2      | 30  | 129,02   | **172,28** | 177,70   | 177,70   | 662                 |
| depois         | 3      | 30  | 33,82    | **57,38**  | 57,81    | 57,81    | 25                  |
| depois (final) | 5      | 30  | 31,17    | **44,39**  | 53,02    | 53,02    | 25                  |

**Meta:** p95 < 80 ms — **estourava** antes (172,28 ms) e **passou** depois (44,39 ms), com folga de
1,8×. A resposta continua sendo o detalhe do quadro com os 300 itens e os 280 sonhos.

**Consultas:** 25 no serviço para 300 itens — resolução em uma consulta, uma escrita em lote, os dois
retratos do desfazer (2 cada), a revisão do quadro, a atividade agrupada e a leitura do quadro (15).
Antes eram 662: 300 `SELECT` (um por item) e 300 `UPDATE` (um por item).

### 3.4 Sonho do dia — `GET /dreams/today` (meta p95 < 30 ms)

| Variante       | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) | consultas (serviço/rota) |
| -------------- | ------ | --- | -------- | --------- | -------- | -------- | ------------------------ |
| antes          | 2      | 50  | 5,77     | **10,33** | 12,07    | 12,07    | 6 / 7                    |
| depois         | 3      | 50  | 7,62     | **9,43**  | 10,32    | 10,32    | 3 / 4                    |
| depois (final) | 5      | 50  | 6,81     | **8,24**  | 9,09     | 9,09     | 3 / 4                    |

**Meta:** p95 < 30 ms — **passou** com folga de 3,6×. São **3 consultas**: uma de candidatos que já
traz o quadro principal e as relações (tags, quadros e nota), uma de fuso e uma das ligações do sonho
escolhido; o `dreamOfDay` é o módulo puro. Antes eram 6 (quadro, candidatos, tags, quadros, ligações e
fuso). O contrato 6.9 fala em "uma consulta e o módulo puro": a **leitura dos candidatos é uma só**; o
fuso e as ligações vêm porque a saída `DreamToday` carrega o `Dream` inteiro.

### 3.5 Leituras de apoio (fora das metas)

| Variante                             | n   | p50 (ms) | p95 (ms) | consultas (serviço/rota) |
| ------------------------------------ | --- | -------- | -------- | ------------------------ |
| lista de 50 quadros                  | 50  | 2,85     | 3,64     | 4 / 5                    |
| detalhe de um sonho do quadro grande | 50  | 3,53     | 5,41     | 17 / 18                  |

A lista de quadros lê os quadros, as contagens e os papéis em lote. O detalhe do sonho lê o sonho, as
tags, os quadros, a nota, as ligações e as leituras dos três tipos de alvo presentes.

## 4. Atendimento das metas

| Meta (9.6, pista M)                   | Antes     | Depois    | Veredito                   |
| ------------------------------------- | --------- | --------- | -------------------------- |
| Quadro com 300 itens, < 100 ms p95    | 21,39 ms  | 17,76 ms  | **passou** (folga de 5,6×) |
| Biblioteca, primeira página, < 100 ms | 17,60 ms  | 16,37 ms  | **passou** (folga de 6,1×) |
| Biblioteca, página do meio, < 100 ms  | 17,46 ms  | 12,58 ms  | **passou** (folga de 8×)   |
| Layout de 300 itens, < 80 ms p95      | 172,28 ms | 44,39 ms  | **passou** (era estouro)   |
| Sonho do dia, < 30 ms p95             | 10,33 ms  | 8,24 ms   | **passou** (folga de 3,6×) |
| Quadro em quatro consultas + leituras | 54        | 15        | **passou** (4 + 11)        |
| Biblioteca sem N+1                    | 16–52     | 16 sempre | **passou**                 |

O conjunto semeado também foi verificado pelo script na rodada final: 1 000 sonhos, 50 quadros e 300
itens no quadro grande, exatamente os tetos do contrato.

## 5. Correções (antes e depois)

### 5.1 `PUT` do layout: uma consulta por item resolvido e uma por item gravado

**Antes:** 662 consultas e p95 de 172,28 ms, acima da meta de 80 ms. O caminho resolvia cada um dos
300 itens com um `SELECT` próprio, gravava cada um com um `UPDATE` próprio e lia o retrato do desfazer
duas vezes.

**Causa:** laço por item na resolução e na gravação. O `EXPLAIN` mostra que cada `SELECT` já usava
`dream_board_items_board_idx`; o custo era a quantidade de idas ao banco, não falta de índice.

**Correção, no menor ajuste:** a resolução virou uma consulta com `inArray` (o mapa por id preserva o
404 de item de outro quadro) e a gravação virou **uma** instrução `UPDATE … FROM json_each(?)` que
sobe `revision` e `updated_at` de cada item. O retrato anterior e o posterior continuam vindo de
`dreamBoardLayoutSnapshot`, a atividade continua agrupada e a saída do `PUT` é a mesma.

**Depois:** 25 consultas e p95 de 44,39 ms.

**Teste:** `grava o layout de 300 itens numa chamada, sem uma consulta por item` (610 consultas antes,
menos de 30 depois), mais o teste existente que recusa item de outro quadro no layout.

### 5.2 Quadro em quatro consultas: tags, quadros e nota na consulta dos sonhos

**Antes:** 7 consultas para um quadro com tags, nota e o mesmo sonho em outro quadro — quadro, itens,
sonhos, tags, quadros, páginas e ligações.

**Causa:** as três relações de cada sonho eram consultas separadas (a de páginas já era condicional ao
`pageId`, como a revisão R9-22 pediu).

**Correção:** a consulta dos sonhos passou a trazer as tags (`json_group_array` ordenado por
`tag_id`), os quadros (`json_object` com id, nome e principal, ordenados por posição) e o título da
nota (subconsulta escalar). A consulta de ligações continua própria, e o `buildDreams` passou a
receber as relações já lidas, sem repetir as três. As páginas continuam só quando há `pageId`.

**Depois:** **4 consultas** de base: quadro, itens, sonhos com as relações e ligações.

**Teste:** `lê o quadro, os itens, os sonhos e as ligações em quatro consultas`.

### 5.3 `goals.readMany`: 4 consultas por meta viraram 4 no total

**Antes:** o quadro fazia 54 consultas e a biblioteca variava de 16 a 52 conforme a página. A causa
medida com a instrumentação do `prepare` era o `GoalsService.readMany`: ele lia cada meta num laço,
com quatro consultas por meta (linha da meta, fuso do dono, marcos e check-ins). Com 10 metas, 40 das
54 consultas do quadro vinham daí.

**Correção:** o `readMany` passou a ler as linhas com `inArray` e a reusar os helpers em lote que o
próprio `list` já usava (`milestonesOfMany`, `financeLinksOfMany` e `readSources`), agrupando por dono
para preservar o fuso de cada um; a avaliação de cada meta continua sendo o mesmo `evaluateGoal`, então
o percentual, o "cumprido" e a gravação de `completed_at` não mudam. É o único arquivo fora da lista
desta pista (`packages/domain/src/services/goals.ts`), editado depois de autorização do orquestrador,
com a suíte de metas das rotas (10 testes) e as telas de metas (75 testes) reverdes.

**Depois:** 5 consultas de leitura de metas, qualquer que seja o número de metas ligadas. O quadro
caiu de 54 para 15 e a biblioteca ficou constante em 16.

**Testes:** `lê muitas metas numa chamada, sem uma consulta por meta` (24 consultas antes, 4 depois),
`não repete a leitura de metas a cada meta ligada ao quadro` (25 antes, 9 depois) e
`lista a biblioteca com o mesmo número de consultas em qualquer página` (23 antes, 11 depois).

### 5.4 Sonho do dia: quadro e candidatos numa consulta

**Antes:** 6 consultas — o quadro principal, os candidatos, as tags, os quadros, a nota e as ligações,
mais o fuso.

**Correção:** uma consulta junta o quadro principal, os itens e os sonhos candidatos, já com as
relações; `dreamOfDay` escolhe e o `buildDreams` recebe as relações prontas. Sobraram o fuso e as
ligações do sonho escolhido.

**Depois:** 3 consultas.

**Teste:** `lê o quadro principal e os candidatos do dia numa consulta só`.

## 6. Diagnóstico (20 repetições, fora das metas)

Rodada 5, o código final, sobre o conjunto de 1 000 sonhos, 50 quadros e 1 020 itens.

| Peça isolada                                      | p50 (ms) | p95 (ms) |
| ------------------------------------------------- | -------- | -------- |
| SQL: select dos 1 000 sonhos                      | 5,35     | 6,66     |
| SQL: select dos 50 quadros                        | 0,20     | 0,22     |
| SQL: select dos 300 itens do quadro grande        | 1,61     | 1,75     |
| serviço `boards.get`, quadro grande (sem a rota)  | 12,55    | 13,91    |
| serviço `dreams.list`, primeira página (sem rota) | 10,05    | 11,77    |
| serviço `dreams.today` (sem a rota)               | 6,61     | 7,52     |

**O que os números mostram:**

1. **O custo do quadro é o volume de linhas, não o índice.** O select dos 300 itens custa 1,39 ms no
   `p50` e o `EXPLAIN` mostra `SEARCH dream_board_items USING INDEX dream_board_items_board_idx
(board_id=?)`; as relações vêm na mesma consulta dos sonhos, por índice (`taggings_entity_idx`,
   `dream_board_items_dream_idx` e a chave de `pages`).
2. **A biblioteca ainda monta a página em JS.** O plano é `SCAN dreams USING INDEX dreams_status_idx`
   - `USE TEMP B-TREE FOR ORDER BY`: o `list` lê todos os sonhos que casam com o filtro e fatia a
     página em memória (é o que permite o cursor por nome em bytes UTF-8 da R9-21). Com 1 000 sonhos o
     `p50` é 10,05 ms e cabe com folga na meta; trocar por `LIMIT`/`OFFSET` no SQL é mudança de desenho,
     fora do menor ajuste.
3. **O HTTP e o Zod pesam de 1 a 9 ms no p95.** O quadro devolve 300 itens e 280 sonhos completos:
   13,27 ms no serviço contra 17,76 ms na rota. A biblioteca devolve 50 sonhos completos: 12,59 contra
   16,37 ms.
4. **As leituras por tipo são constantes.** 4 de metas, 2 de projetos e 4 de viagens no quadro, com o
   número de metas e projetos do conjunto; o que cresce com o número de sonhos é só o tamanho da
   consulta de sonhos.

## 7. O que ficou de fora

- **As leituras em lote por tipo** (metas, projetos, viagens e lugares) não entram nas quatro: o
  contrato as descreve ao lado delas. Ficam medidas na composição do quadro (5 + 2 + 4) e na
  biblioteca (a mesma soma, constante).
- **A paginação da biblioteca no SQL.** O `list` lê todas as linhas do filtro e fatia em JS; com o teto
  de 1 000 sonhos a meta é atendida com folga, e mudar para `LIMIT` no SQL mexeria no cursor e na
  ordem por nome da R9-21.
- **O caminho das imagens** (upload, redução no navegador, Openverse e repasse): não é meta do 9.6 e
  já foi medido nas fases 8 e 9 pelas pistas de imagem; o conjunto aqui reutiliza 8 pares.
- **A renderização da área livre (Konva) e a exportação PNG**: são do navegador; o e2e da F7 é quem as
  exercita.
- **Nenhum índice novo e nenhuma migração.** O `EXPLAIN` mostra os índices do contrato servindo todas
  as consultas, então não houve `0017`.

## 8. Como reproduzir

```sh
npm run bench:dreams                     # todos os cenários (~10 s de semeadura nesta máquina)
node scripts/bench-dreams.ts biblioteca  # um cenário: quadro|biblioteca|layout|hoje|apoio|diagnostico
npx vitest run packages/domain packages/db
npx vitest run apps/server/src/routes/goals.test.ts
npx vitest run apps/web/src/pages/goals
npx tsc -p tsconfig.json --noEmit
npx prettier --check scripts/bench-dreams.ts docs/medicoes/fase-9.md
npx eslint scripts/bench-dreams.ts
```

Cada execução cria e apaga o cofre temporário sozinha; não usa `data/`, não abre porta e não toca a
rede (o `fetch` fica bloqueado). O script imprime, no fim, o veredito de cada meta do contrato e a
linha `Tudo em cofre temporário com os serviços reais: nenhuma rede, nada em data/`.
