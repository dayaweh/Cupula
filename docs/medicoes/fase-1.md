# Medições de desempenho — Anotações (fase 1, seção 9.6 F3)

Data: 14/11/2026. Contrato: `docs/contratos/fase-1.md`, seção 9.6 F3 e risco R5.
Commit medido: `dd7784b15d7b02daf0725a96acbeebeab00c9bb8` (`main`), com outras pistas da fase 1
em andamento na árvore de trabalho (nada em `src` foi alterado por esta tarefa).

Script: `node scripts/bench-notes.ts`. Ele imprime a tabela com os números abaixo e não toca
`data/`: cada cenário abre um cofre novo em pasta temporária (`os.tmpdir()` + `mkdtemp`) e a
pasta é removida no fim.

## 1. Máquina e ambiente

| Item         | Valor                                                              |
| ------------ | ------------------------------------------------------------------ |
| CPU          | AMD Ryzen 7 5700U with Radeon Graphics (8 núcleos, 16 threads)     |
| RAM          | 15,35 GiB                                                          |
| Sistema      | Windows 11 (build 26300), x64, disco local NTFS                    |
| Node         | v26.13.0 (V8 14.6.202.34-node.40), SQLite via `node:sqlite`        |
| Concorrência | outras pistas da fase 1 rodando na mesma máquina durante a medição |

A concorrência de outros agentes aparece no p99 e no máximo (a cauda tem picos de 200 ms em
alguns cenários). As medianas ficaram na mesma faixa em três execuções; a conclusão não muda.

## 2. Método

- Cofre real criado com `createCupula` em pasta temporária, senha de teste qualquer e
  `testKdf` mínimo (o KDF só pesa no login, não na gravação medida).
- Aplicação montada com `createApp` e chamada por `app.request(...)`, **sem abrir porta**:
  passa por toda a pilha real (Host, Origin, CSRF, limite de corpo, tipo de conteúdo, sessão,
  validação Zod da rota, serviço de domínio, SQLite e índice FTS).
- Cada gravação do `PATCH /api/v1/pages/:id/content` é cronometrada da chamada até o corpo da
  resposta ser lido; a `baseRevision` enviada é sempre a revisão devolvida pela gravação
  anterior, e o script confere que a revisão sobe exatamente 1 por gravação (300 seguidas no
  cenário realista). Nada de concorrência: uma gravação por vez.
- 15 gravações de aquecimento por cenário, fora dos percentis. Percentis por posto mais
  próximo: `ceil(p/100 × n) − 1`, com `n` indicado em cada linha.
- Documentos montados no vocabulário fechado do contrato (`editorDocSchema`):
  - **realista**: 1 977 palavras, 11 183 caracteres de texto, 21 266 bytes de JSON; títulos
    (níveis 1–3), 24 parágrafos de corpo, listas com marcadores e numerada, citação e tabela 4×4;
  - **perto do teto**: 520 010 bytes de JSON (512 KiB = 524 288), 256 149 caracteres de
    preenchimento `ã` (2 bytes cada em UTF-8; abaixo do teto de 300 000 caracteres);
  - **corpo mínimo**: um parágrafo de 12 caracteres (baseline do custo fixo da rota);
  - **realista sem tabela**: o mesmo texto do realista, 18 498 bytes, sem o nó `table` — serve
    para isolar o custo do índice FTS da validação cara da tabela.
- Cada gravação altera um marcador de 14 caracteres no documento, então o hash sempre muda e
  o caminho completo (gravar, indexar, versão automática) é exercitado.
- Grafo: 500 páginas criadas por `POST /pages` e 2 000 menções `[[ ]]` gravadas pelo
  `saveContent` (4 por página; a resposta de `GET /pages/graph` confirma 500 nós e 2 000
  arestas, `truncated: false`). Leitura repetida 30 vezes, com cache quente — é o regime de
  uso da tela.
- Árvore: uma raiz e 1 000 filhas criadas por `POST /pages`; mede-se a primeira página com o
  `limit` padrão (50) 20 vezes e a caminhada completa com `limit=100` (cursor até o fim).

## 3. Resultados

### 3.1 `PATCH /api/v1/pages/:id/content` (1 e 2)

| Cenário                             | JSON      | Texto        | n   | p50 (ms)  | p95 (ms)   | p99 (ms) | máx (ms) |
| ----------------------------------- | --------- | ------------ | --- | --------- | ---------- | -------- | -------- |
| Documento realista (com tabela 4×4) | 21 266 B  | 11 183 car.  | 300 | **89,98** | **110,60** | 127,09   | 204,02   |
| Documento perto do teto (512 KiB)   | 520 010 B | 256 149 car. | 100 | **49,68** | **68,28**  | 76,45    | 84,36    |

Meta do contrato: p95 < 50 ms. **Não atendida nos dois cenários.** No realista, que é o caso de
uso normal, o p95 é 110,60 ms (mais que o dobro da meta) e o p50 é 89,98 ms.

### 3.2 Custo do FTS por gravação (3)

Sem alterar código não há acesso ao `Core`/banco pelo script (o `Vault` não expõe `db`), então o
custo foi estimado pela diferença entre um corpo com texto e um corpo mínimo — o limite
superior de "derivação de texto + upsert no FTS + JSON maior":

| Cenário                                              | n   | p50 (ms) | p95 (ms) |
| ---------------------------------------------------- | --- | -------- | -------- |
| Corpo mínimo (12 caracteres)                         | 100 | 3,50     | 5,87     |
| Realista **sem tabela** (11 061 caracteres de texto) | 100 | 9,15     | 11,48    |
| **Diferença (estimativa do FTS + texto + JSON)**     | —   | **5,65** | —        |

O documento perto do teto custa 46,18 ms a mais que o corpo mínimo (p50), mas o índice FTS só
recebe até `NOTE_LIMITS.indexedTextLength` (20 000 caracteres) e `content_text` é truncado em
100 000; o grosso dessa diferença é o manuseio do JSON de 520 KiB e da coluna de 100 000
caracteres, não o FTS.

**Leitura:** o FTS custa poucos milissegundos por gravação — 5,65 ms é um teto que ainda inclui
a derivação do texto plano e a gravação de um JSON 100× maior. O índice não explica os 110 ms do
documento realista.

### 3.3 Diagnóstico do gargalo: validação Zod do documento (3b)

`editorDocSchema.safeParse` puro, sem HTTP, sobre os mesmos documentos:

| Documento                       | n   | p50 (ms)  | p95 (ms) |
| ------------------------------- | --- | --------- | -------- |
| Realista **com** tabela 4×4     | 30  | **17,23** | 25,65    |
| Realista **sem** tabela         | 30  | **0,29**  | 0,44     |
| Tabela 8×8 isolada (64 células) | 30  | **74,98** | 95,12    |

O efeito da tabela 4×4 no mesmo texto, medido no endpoint completo, é de **80,83 ms no p50**
(realista com tabela − realista sem tabela). O custo cresce com o número de células: nas sondas
de diagnóstico, uma tabela 1×1 valida em ~1,7 ms, 2×2 em ~4,9 ms, 4×4 em ~18 ms e 8×8 em ~75 ms
— cerca de 1,2 ms por célula, contra ~2 µs por parágrafo no topo do documento. Um `table` dentro
do schema recursivo (`z.union` de blocos em cada nível) é o nó patológico.

E o mesmo documento é validado **quatro vezes** por gravação (três, na primeira gravação da
página, antes de existir versão automática):

1. documento recebido — `validatePageContentDoc(input.doc)`
   (`packages/domain/src/services/pages-content.ts:970`);
2. documento atual gravado — `parseStoredDoc(current)`
   (`packages/domain/src/services/pages-content.ts:1012`);
3. documento gravado dentro do gancho de versão automática — `parseStoredDoc(content.contentJson)`
   (`packages/domain/src/services/page-versions.ts:688`);
4. documento da última versão, para a regra dos 200 caracteres — `versionTextLength(latest)`
   (`packages/domain/src/services/page-versions.ts:697`).

Quatro validações × ~17 ms = ~69 ms só de Zod, o que explica a maior parte dos ~90 ms de p50.
O restante vem de serialização/hash repetidos do JSON maior e da pressão de GC (não medidos
isoladamente). A gravação com hash igual (documento inalterado) sai antes dos passos 2–4 e
pagaria só uma validação; o cenário medido é o de autosave com texto novo.

### 3.4 `GET /api/v1/pages/graph` com 500 páginas e 2 000 vínculos (4)

| Cenário                                 | n   | p50 (ms)  | p95 (ms)  | p99 (ms) | máx (ms) |
| --------------------------------------- | --- | --------- | --------- | -------- | -------- |
| Grafo completo (500 nós, 2 000 arestas) | 30  | **10,53** | **12,53** | 14,25    | 14,25    |

`truncated: false`, como esperado: o teto é 500 nós/2 000 arestas e o conjunto tem exatamente
500 e 2 000. Leitura dentro do orçamento de uma interação de tela.

### 3.5 Árvore: `GET /api/v1/pages?parentId=` com 1 000 filhas (5)

| Cenário                                  | n   | p50 (ms) | p95 (ms) | p99 (ms) |
| ---------------------------------------- | --- | -------- | -------- | -------- |
| Primeira página (limit padrão, 50 itens) | 20  | **1,63** | **2,17** | 2,91     |
| Páginas da caminhada (limit=100)         | 10  | **2,32** | **3,44** | 3,44     |

Caminhada completa: 10 requisições, **1 000 itens devolvidos** (a contagem bate com as 1 000
filhas criadas), **25,20 ms no total**, e o cursor fecha em `null` na última página.

## 4. Conclusão

- **R5 dispara pela letra do contrato:** o p95 do salvamento de um documento realista é
  **110,60 ms**, acima dos 50 ms. A mitigação prevista (sincronizar o FTS no máximo 1×/5 s) não
  resolve o problema medido: o FTS responde por no máximo ~5,65 ms; mesmo zerando-o o p95
  continuaria perto de 100 ms.
- **Causa provável do estouro:** a validação do documento, não a busca. O schema fechado valida
  um nó `table` a ~1,2 ms por célula (uma tabela 4×4 custa ~17 ms sozinha, contra 0,29 ms do
  mesmo documento sem tabela), e o caminho de `saveContent` valida o mesmo documento quatro
  vezes por gravação (entrada, documento gravado, gancho da versão automática e última versão).
  São duas causas somadas: schema caro para tabela e repetição da validação.
- **Não corrigido nesta tarefa**, de propósito: `src` não podia mudar. As alavancas prováveis,
  para quem for tratar o risco, são (a) não revalidar o mesmo documento nos passos 2 e 3
  (reusar o documento já tipado) e reduzir o trabalho do passo 4, e (b) revisar o schema do nó
  `table`/célula, que hoje é o único nó com custo por célula na casa do milissegundo.
- **Sem problema nos outros cenários:** grafo (p95 12,53 ms) e árvore paginada (p95 2,17 ms por
  página; 25,20 ms para 1 000 filhas) estão folgados para a interface. O documento perto do teto
  (p95 68,28 ms) é um extremo de 512 KiB; o custo ali é o volume de JSON/`content_text`, não a
  validação, e não representa o autosave de uma nota normal.

## 5. O que ficou de fora

- **Primeira renderização do bloco de Anotações** (também citada em F3, seção 9.6): é medida de
  navegador e não estava na lista desta tarefa; depende do e2e do REV-0-03, ainda não
  configurado. Não foi medida aqui.
- **Separação exata do FTS:** exigiria acesso ao banco ou um ponto de instrumentação no
  `saveContent`; sem mudar `src`, ficou a estimativa por diferença de corpos (seção 3.2), que é
  um limite superior.
- **Variação entre execuções:** os valores absolutos mudam alguns por cento com a carga da
  máquina (outras pistas rodando). A ordem de grandeza e o veredito de R5 se repetiram em três
  execuções; os números acima são de uma execução completa.
