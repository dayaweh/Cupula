# Contrato da fase 1 — Anotações

Data: 14/11/2026. Estado: proposto ao dono do produto. Complementa `docs/arquitetura.md` (fase 0), que continua valendo: convenções de tabela, serviços com `ctx`, `Core.mutate` + `activity_log`, registro de entidades, desfazer, arquivos cifrados, busca FTS, `/api/v1` e segurança HTTP. O que este documento acrescenta são as decisões da fase 1; o que ele contradiz está marcado como **desvio** e precisa de ADR.

Quem implementa segue o que está aqui. Dúvida que mude o resultado volta ao dono do produto (seção 11); ajuste pequeno se resolve no código com teste.

## 1. Escopo e critério de pronto

Entra: árvore de páginas (páginas dentro de páginas) com ícone, capa, favoritos e fixados; editor em blocos (títulos, texto, listas, checklist, citação, código, tabela, divisor, callout, toggle, colunas, imagem/arquivo, banco de dados simples); atalho `/`, markdown ao digitar, arrastar blocos; anexos por arrastar e colar (imagem embutida, PDF com pré-visualização, o resto como cartão), tudo cifrado na pasta local; lembrete preso a um bloco; tags; links `[[ ]]` com backlinks e grafo; Caixa de Entrada; modelos embutidos e próprios; busca global; lixeira com restauração e esvaziamento, histórico de versões, exportação Markdown; saneamento de SVG, dimensões de imagem e exclusão definitiva (itens adiados da fase 0).

Não entra: diário automático e revisão semanal automática (fase 10; os dois existem só como modelo), calendário (fase 2 — o vínculo com `reminders` já fica pronto), PDF texto para busca (dependência pesada, seção 2.13), colaboração, IA.

**Critério de pronto:** editor com todos os blocos, anexos, `[[ ]]` com backlinks, versões, lixeira e busca funcionando no app real, e os testes de segurança da seção 6.6 verdes — upload malicioso e XSS barrados por teste automatizado.

## 2. Decisões

### 2.1 Conteúdo da nota: JSON do editor como fonte da verdade, texto plano derivado

**Decisão.** `page_contents.content_json` guarda o documento do editor (JSON no formato ProseMirror) e é a única fonte da verdade. `page_contents.content_text` guarda o texto plano derivado (`docToPlainText`, função pura em `@cupula/contracts`), usado no índice FTS, em contagens e em prévia. `page_contents.content_hash` (SHA-256 do JSON canônico) permite recusar gravação que não mudou nada.

**Descartado.** (a) HTML como fonte: perde estrutura (colunas, banco de dados, toggle), obriga a sanitizar na leitura e cria superfície de XSS em toda renderização. (b) Markdown como fonte: não representa banco de dados, callout, colunas e checklist sem dialeto próprio; e a ida e volta perde formatação. (c) Guardar os dois e sincronizar: duas verdades, sempre divergindo.

**Consequência.** O servidor valida o JSON contra um schema Zod fechado (2.2) e nunca o interpreta como HTML. O cliente é o único que monta DOM, e monta a partir do JSON via TipTap — sem `dangerouslySetInnerHTML` em nenhum ponto novo.

**Tamanho.** JSON até 512 KiB (`NOTE_LIMITS.contentBytes`), 5 000 nós, profundidade 8, texto somado até 300 000 caracteres; `content_text` é gravado truncado em 100 000 caracteres e entra no FTS até `LIMITS.body` (20 000), como as outras entidades.

**Por que em `page_contents` e não em `pages`.** `Core.mutate` grava o retrato antes e depois da linha inteira em `activity_log`. Com o documento dentro de `pages`, cada renomear ou favoritar gravaria duas cópias da nota no histórico. Separando metadados (linha pequena) de conteúdo (payload grande, fora do `mutate`), o log de metadados fica barato e o histórico de conteúdo fica na tabela de versões, onde é para estar.

### 2.2 Vocabulário do documento mora em `contracts`

**Decisão.** `packages/contracts/src/notes-doc.ts` define, sem depender de TipTap: a lista fechada de nós e marcas (`EDITOR_NODES`, `EDITOR_MARKS`), o schema recursivo com profundidade limitada, `docToPlainText` e `docToMarkdown`.

Isso permite três coisas que a alternativa não permite: o servidor valida o documento sem dependência de DOM; o domínio exporta Markdown e indexa texto; e `packages/editor` mapeia um-para-um o vocabulário para extensões TipTap, com um teste que falha se um nó do contrato não tiver extensão (e vice-versa).

**Descartado.** Validar com `prosemirror-model` no servidor: `prosemirror-model` não precisa de DOM, mas exigiria duplicar o schema (o do editor vive em `packages/editor`) e o domínio passaria a depender de pacote de UI. Validar "por cima" (só tamanho e tipo) e confiar no cliente não é aceitável: o servidor é a fronteira de confiança.

### 2.3 Bloco "banco de dados": configuração no documento, linhas em tabelas próprias

**Decisão.** O bloco `databaseBlock` guarda no documento apenas a configuração de exibição (`blockId`, `view`: tabela/lista/galeria/quadro, `title`, `groupField`, `sortField`, `sortDir`). Campos e linhas ficam em `note_db_fields` e `note_db_rows`, ligados por `(page_id, block_id)`. Editar célula não regrava o documento; apagar o bloco marca as linhas como excluídas (recuperáveis por 30 dias por um job de limpeza).

**Descartado.** (a) Linhas dentro do JSON do bloco: toda edição de célula regravaria o documento inteiro, estouraria o teto de 512 KiB em bases médias, e cada gravação mexeria em versão, hash e índice de busca. (b) "Banco de dados" como entidade de topo com página própria: escopo de fase 3+ (Projetos), não de Anotações.

**Consequência.** O texto das células não entra na busca nesta fase (limitação declarada em 2.13). Ordenar e filtrar é do cliente, sobre a página de linhas carregada; acima de 2 000 linhas por bloco o servidor recusa criar mais.

### 2.4 Uma hierarquia só: a árvore de páginas é a pasta

**Decisão.** Não existe tabela de pastas. "Pasta" é uma página com filhas (`pages.parent_id`); a barra lateral mostra a árvore, e uma página com filhas ganha o comportamento de pasta (seta, contagem, arrastar para dentro). Ordenação por `position` entre irmãos. Profundidade máxima 32.

**Descartado.** Tabela `folders` separada: duas hierarquias redundantes criam três problemas imediatos — uma nota pode estar em uma pasta e em uma subárvore diferente; mover deixa de ter uma resposta só; e busca, lixeira, permissões e o grafo teriam de varrer as duas. Tags e favoritos já cobrem o recorte transversal que pastas resolveriam.

**Consequência.** "Mover para pasta" e "mover para dentro de uma página" são a mesma operação (`PUT /pages/:id/move`), com a mesma checagem de ciclo. A interface chama as duas de "mover".

### 2.5 `[[ ]]` vira linha em `links`, com resolução por título

**Decisão.** Ao salvar conteúdo, o serviço extrai as referências do documento e reconcilia `links` com `source_type='page'`, `source_id=página`, `relation='mentions'`, `target_type='page'`:

- alvo existe (título normalizado igual ao de exatamente uma página viva): `target_id` preenchida, `target_title_key` guarda o título normalizado do momento;
- alvo não existe, ou o título é ambíguo (mais de uma página com o mesmo título): `target_id` nula e `target_title_key` guarda o título normalizado — é o que permite, ao criar ou renomear uma página, resolver todas as referências pendentes com um `UPDATE` indexado, em vez de varrer notas.

Título normalizado usa a mesma função de `tags` (`tagNameKey`: sem acento, sem caixa). Título ambíguo fica pendente de propósito: escolher "a primeira" seria adivinhação silenciosa.

**Desvio da fase 0.** `links.target_id` passa a aceitar nulo e ganha `target_title_key` (seção 3). O índice único atual não serve para linhas pendentes (em SQLite `NULL` não colide com `NULL`), então entra um índice parcial próprio. `GET /links`, `POST /links` e `DELETE /links/:id` continuam com o mesmo contrato; só a nota escreve linhas pendentes, pelo serviço de páginas.

**Consequência.** Renomear uma página **não** quebra links que já apontavam para ela (o vínculo é por id); só referências ainda não resolvidas dependem do título. Apagar uma página deixa os backlinks apontando para uma página na lixeira; a lista mostra "na lixeira" e volta ao normal na restauração. Ao esvaziar a lixeira, as linhas de `links` que apontavam para ela são apagadas de vez.

### 2.6 Versões: automáticas por janela, manuais por escolha

**Decisão.** Tabela `page_versions` com `kind` (`auto`, `manual`, `pre_restore`) e `revision` de origem.

- **Automática:** no máximo uma a cada 10 minutos por página, e só se o texto mudou pelo menos 200 caracteres desde a última (ignora salvamento de ajuste fino). Mais uma ao sair da tela com alteração não versionada ("fim de sessão"), pedida pelo cliente em `POST /pages/:id/versions/session-end` (REV-1-09).
- **Manual:** botão "Salvar versão", com rótulo opcional.
- **`pre_restore`:** criada automaticamente antes de aplicar qualquer restauração, para que restaurar seja reversível.
- **Poda:** mantém 50 automáticas e até 100 manuais por página, com teto de 150 linhas; poda sempre as automáticas mais antigas primeiro e nunca apaga manual.
- **Conteúdo:** cópia do documento inteiro. `data_json` guarda, quando couber em 64 KiB, os campos e linhas dos blocos de banco de dados da página; acima disso grava `null` e a versão é marcada `partial: true`, o que a interface avisa antes de restaurar.

**Descartado.** Diff por bloco (economia de espaço que complica restauração e teste) e versionar a cada gravação (o autosave gera uma versão a cada 800 ms).

### 2.7 Concorrência entre abas: revisão otimista com 409

**Decisão.** `page_contents.revision` (inteiro, começa em 1) sobe a cada gravação de conteúdo efetiva. O salvamento envia `baseRevision`; se não coincidir com a atual, a resposta é `409 conflict` com `details: { currentRevision, updatedAt }` e **nada** é gravado. O cliente então busca a versão do servidor e mostra uma barra de resolução: manter a minha (reenvia com a revisão nova), usar a do servidor, ou salvar a minha como versão manual "cópia em conflito" e ficar com a do servidor.

**Descartado.** (a) Último a escrever vence com base em `updatedAt`: perde digitação sem avisar, e `updatedAt` no mesmo milissegundo não distingue duas gravações. (b) Fusão automática/CRDT: complexidade desproporcional para um app de um usuário com duas abas.

**Consequência.** Metadados (título, ícone, capa, favorito, fixado) continuam com última escrita vencendo — o conflito ali é visível e barato de refazer. Só conteúdo é protegido por revisão.

### 2.8 Atividade e desfazer: conteúdo não enche o log

**Decisão.** Gravação de conteúdo **não** passa por `Core.mutate`. O serviço de páginas faz `core.transaction`, atualiza `page_contents`, chama `core.syncSearch` e, quando a janela de agrupamento venceu, insere **uma** linha em `activity_log` com `action='update'`, `summary='Nota editada'` e `undoable=false`. Janela: no máximo uma linha a cada 10 minutos por página. `before_json`/`after_json` ficam nulos nessa linha — o retrato de conteúdo é a tabela de versões.

Vão ao log normalmente, via `mutate`, desfazíveis: criação, renomear, ícone/capa, favoritar/fixar, mover (manipulador próprio), mover para a lixeira (manipulador próprio), restaurar da lixeira (manipulador próprio), tags (o log de `tagging` já existe), modelos (criar/editar/apagar). Não são desfazíveis: excluir de vez, restaurar versão (a versão `pre_restore` é o caminho de volta), criar/editar linhas de banco de dados, e o disparo de lembrete pelo agendador (padrão da fase 0, REV-0-05).

**Justificativa.** `mutate` grava o retrato antes e depois da linha inteira. Com o conteúdo em `page_contents` (3.1), o retrato de metadados é pequeno; e o conteúdo, se passasse por `mutate`, gravaria duas cópias do documento a cada 800 ms de digitação.

**Desvio da fase 0 (precisa de ADR 0008).** É a primeira escrita de dado do usuário que não passa por `mutate`. Regra: só conteúdo de página e linhas de banco de dados podem usar esse caminho; qualquer campo que a pessoa espere desfazer passa por `mutate`. O `activity_log` continua sendo a lista do que aconteceu; o histórico de uma nota fica na aba de versões.

**Exceção de implementação permitida:** `Core.syncSearch` e o registro de entidades ganham acesso ao banco (`searchDoc(row, db)`), porque o texto da página mora em `page_contents` e o registro só recebe a linha de `pages` (seção 4.1).

### 2.9 Exclusão, lixeira e exclusão definitiva

**Decisão.** Apagar uma página move para a lixeira a página **e a subárvore** (uma entrada de atividade, um manipulador de desfazer). Restaurar restaura a subárvore, menos as páginas cujo pai continua na lixeira.

**Exclusão definitiva (`DELETE /pages/:id/purge`)** apaga de vez, nesta ordem e em transações separadas:

1. conteúdos e versões da página e da subárvore;
2. linhas e campos de banco de dados dessas páginas;
3. `taggings`, `attachments` e `links` (como origem e como destino);
4. as linhas de `activity_log` dessas entidades (senão o `before_json` guardaria o conteúdo apagado — SEG-0-08);
5. as linhas de `pages`;
6. **depois do commit**, os blobs dos arquivos que ficaram sem nenhum `attachments` vivo e sem nenhuma capa apontando para eles.

Falha ao apagar blob não desfaz a exclusão: o job `files.orphans` (novo) varre blobs sem linha em `files` há mais de 24 h e os apaga, cobrindo também REV-0-16. A interface avisa que backups antigos ainda contêm o dado até saírem da rotação de 14 dias.

**Descartado.** Purga assíncrona por job (o usuário fica sem resposta) e purga "tudo junto" em uma transação (SQLite não tem transação entre banco e disco; o blob sempre fica fora).

### 2.10 Anexos: um caminho só, o da fase 0

**Decisão.** Reaproveita `POST /files` e `GET /files/:id` sem mudar o formato de armazenamento (AES-256-GCM, AAD = id). O que muda:

- **Dimensões:** `image-size@2.1.0` (MIT) lê os cabeçalhos no upload e preenche `files.width/height` (PNG, JPEG, WebP, GIF, AVIF). Recusa imagem acima de 40 megapixels (`ValidationError`) — proteção contra descompressão no navegador, não no servidor, que nunca decodifica.
- **Texto extraído:** `text/plain`, `text/markdown` e `text/csv` até 1 MiB viram `files.extracted_text` (primeiros 100 000 caracteres) e entram na busca pelo `searchDoc` de `file`, que já existe. PDF, DOCX e afins ficam de fora (2.13).
- **SVG:** continua `attachment`, **nunca** `inline`, e o bloco de imagem recusa SVG mostrando cartão de download. Não entra dependência de sanitizador (decisão explícita: a opção "servido só como download" foi a escolhida). Teste obrigatório em 6.6.
- **Limites por entidade:** até 200 anexos por página (`attachments`), 50 MiB por arquivo (fase 0).
- **Renderização de imagem:** `<img>` aponta para `/api/v1/files/:id` (mesma origem, `img-src 'self'`), com `loading="lazy"` e `decoding="async"`. Como a rota responde `Cache-Control: private, no-store`, o editor guarda um cache LRU de `blob:` (50 entradas ou 100 MB) para não rebaixar a mesma foto a cada rolagem; `img-src` já permite `blob:`.
- **Colar e arrastar:** `handlePaste`/`handleDrop` do ProseMirror pegam `clipboardData.files`/`dataTransfer.files`, sobem cada arquivo por `POST /files` e inserem o bloco (imagem → `imageBlock`; PDF → `fileBlock` com prévia; resto → `fileBlock`). Imagem vinda de HTML colado com `src` remoto é descartada (nunca baixamos URL externa); se vier como arquivo no clipboard, sobe normal.

### 2.11 Lembrete preso a um bloco

**Decisão.** Todo nó de bloco carrega `attrs.blockId` (UUID, gerado no cliente, único no documento). "Lembrar deste bloco" cria uma linha em `reminders` com `entity_type='page'`, `entity_id=página`, `block_id=blockId` (coluna nova) e título sugerido do texto do bloco. O bloco **não** guarda o lembrete no JSON: o estado vem de `GET /reminders?entityType=page&entityId=...`, que já existe e passa a aceitar `blockId` como filtro. Assim não há duas verdades e o agendador da fase 0 continua sendo o único que dispara.

A notificação ganha `link` montado pelo servidor (nunca por entrada do usuário): `/anotacoes/<pageId>#b-<blockId>`. O calendário da fase 2 lerá `reminders` sem mudança de modelo.

**Descartado.** Nó `reminder` no documento (duas verdades, e apagar o bloco deixaria lembrete órfão invisível) e tabela nova de "lembretes de nota" (duplicaria status, adiamento e agendador).

### 2.12 Modelos: embutidos em código, próprios em tabela

**Decisão.** Os sete modelos embutidos (reunião, projeto, viagem, planejamento do mês, revisão semanal, diário, leitura) são constantes de código em `packages/domain/src/note-templates.ts`, com `ref` estável (`b.meeting`, `b.project`, `b.trip`, `b.month`, `b.weekly`, `b.journal`, `b.reading`), títulos em pt-BR e conteúdo já no formato do contrato. Modelos do usuário ficam em `note_templates` e são CRUD normal. "Usar modelo" é `POST /pages` com `templateRef`; para editar um embutido, a pessoa duplica (vira modelo próprio).

**Descartado.** Semear os embutidos no banco no primeiro login: cria estado que precisa de migração a cada ajuste de texto, e o usuário não deve poder quebrar o modelo de fábrica.

### 2.13 Busca

**Decisão.** `page` e `file` entram no índice FTS existente pelo registro de entidades; nada muda em `search_fts` nem em `search_docs` (a correção REV-0-04 já está aplicada: `search_docs` + remoção por `rowid`). Documento de página = título + `content_text`; documento de arquivo = nome original + `extracted_text`.

Índice sincronizado em toda gravação de conteúdo (custo medido: FTS5 com ~3 000 palavras leva poucos milissegundos; se o p95 do salvamento passar de 50 ms, a sincronização passa a ser limitada a uma por 5 s com sincronização final na ociosidade — decisão medida, não preventiva).

**Fora nesta fase:** texto de PDF (exige `pdfjs-dist`, ~2 MB + worker, e extração cara) e texto de células de banco de dados. A busca acha a nota pelo título e pelo corpo; o anexo PDF é achado pelo nome do arquivo. Isso está dito na interface ("busca dentro de PDF chega depois").

### 2.14 Exportação

**Decisão.** Markdown gerado no servidor (`docToMarkdown`), uma nota por vez: `GET /api/v1/pages/:id/export.md`. Cabeçalho YAML com título, ícone, criado/atualizado e tags; anexos aparecem como links relativos `anexos/<nome seguro>` (os arquivos **não** vão no download nesta fase; a exportação completa em JSON da fase 0 continua sendo o caminho para levar tudo). Arquivos de banco de dados viram tabela Markdown; callout vira citação com marcador; toggle vira título em negrito e conteúdo indentado; nada de HTML cru no `.md`.

Resposta: `text/markdown; charset=utf-8`, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` e CSP `sandbox; default-src 'none'`.

PDF de uma nota: impressão do navegador com folha de estilo de impressão (sem dependência). Opcional depois: "exportar nota + anexos" em zip.

**Injeção.** Título, nome de arquivo, rótulo de campo e texto passam por escape (`\`, `<`, quebras de linha) e por `sanitizeFileName`; `href` já chega validado da seção 6. Teste obrigatório com título `---\n"x"` e nome `</script>.png`.

### 2.15 Grafo

**Decisão.** `GET /pages/graph` devolve nós e arestas das relações `mentions` resolvidas, com filtros `pageId` (vizinhança em 1–2 saltos) e `tagId`. Limite de 500 nós e 2 000 arestas; acima disso a resposta traz `truncated: true` e a tela pede um filtro. Layout de força simples em SVG, escrito no app (sem dependência): repulsão O(n²) é aceitável até 500 nós com 300 iterações, roda uma vez e para.

**Descartado.** `d3-force` (uma dependência a mais por um resultado parecido) e biblioteca de grafo (d3/cytoscape/cosmograph: peso desproporcional). Se o resultado visual não convencer, a decisão volta com um spike, não com dependência escondida.

### 2.16 Caixa de Entrada

**Decisão.** `pages.inboxed_at` marca a captura rápida: `POST /pages` com `inbox: true` cria a página sem pai e com `inboxed_at = agora`. Organizar é `PUT /pages/:id/move` (ou `PATCH` com `parentId`), que zera `inboxed_at`. A tela `/anotacoes` mostra a captura no topo (um campo, Enter salva e mantém o foco), a lista da Caixa de Entrada, Favoritos, Recentes e a árvore.

**Descartado.** Tabela `inbox_items`: captura rápida é uma nota sem pai; duplicar o modelo de conteúdo só criaria conversão.

## 3. Esquema

Tudo segue a convenção: `id` UUIDv7 em texto, `user_id`, `created_at`/`updated_at` em milissegundos UTC, `deleted_at` para exclusão lógica, nomes em inglês `snake_case`, índices parciais `WHERE deleted_at IS NULL`, consultas parametrizadas pelo Drizzle, leitura sempre por `scoped()`.

### 3.1 Tabelas novas

Tags não ganham tabela: `tags`/`taggings` da fase 0 atendem com `entity_type = 'page'`, e o serviço de tags já valida o tipo pelo registro. O mesmo vale para anexos (`attachments`, `file_id`), lembretes (`entity_type='page'` + `block_id`) e busca.

**`pages`** — metadados da página (linha pequena de propósito, para o retrato do `activity_log` ser barato).

| Coluna               | Tipo              | Regra                                                      |
| -------------------- | ----------------- | ---------------------------------------------------------- |
| padrão               |                   | `id`, `user_id`, `created_at`, `updated_at`, `deleted_at`  |
| `parent_id`          | texto, nulo       | página-mãe; nulo = raiz                                    |
| `title`              | texto, não nulo   | até 300; vazio permitido ("Sem título")                    |
| `title_key`          | texto, não nulo   | título normalizado (`tagNameKey`), para `[[ ]]`            |
| `icon`               | texto, nulo       | emoji ou nome curto, até 64                                |
| `cover_file_id`      | texto, nulo       | FK `files(id)`; capa é anexo cifrado                       |
| `cover_color`        | texto, nulo       | `#RRGGBB` quando a capa é cor                              |
| `position`           | inteiro, não nulo | ordem entre irmãos, começa em 0                            |
| `is_favorite`        | inteiro booleano  | padrão 0                                                   |
| `is_pinned`          | inteiro booleano  | padrão 0                                                   |
| `inboxed_at`         | inteiro, nulo     | captura rápida ainda não organizada                        |
| `content_updated_at` | inteiro, nulo     | última edição de conteúdo (≠ metadados), para "editado há" |

Índices: `pages_parent_idx (user_id, parent_id, position) WHERE deleted_at IS NULL`; `pages_title_idx (user_id, title_key) WHERE deleted_at IS NULL`; `pages_favorite_idx (user_id, is_favorite) WHERE is_favorite = 1 AND deleted_at IS NULL`; `pages_inbox_idx (user_id, inboxed_at) WHERE inboxed_at IS NOT NULL AND deleted_at IS NULL`; `pages_updated_idx (user_id, updated_at) WHERE deleted_at IS NULL`; `pages_content_updated_idx (user_id, content_updated_at, id) WHERE content_updated_at IS NOT NULL AND deleted_at IS NULL` (recentes, REV-1-11).

**`page_contents`** — 1:1 com `pages`, o payload grande.

| Coluna          | Tipo              | Regra                                                     |
| --------------- | ----------------- | --------------------------------------------------------- |
| padrão          |                   | `id`, `user_id`, `created_at`, `updated_at`, `deleted_at` |
| `page_id`       | texto, não nulo   | FK `pages(id)`; **único** por usuário                     |
| `content_json`  | texto JSON        | documento do editor, até 512 KiB                          |
| `content_text`  | texto, não nulo   | texto derivado, truncado em 100 000 caracteres            |
| `content_bytes` | inteiro, não nulo | tamanho do JSON serializado                               |
| `content_hash`  | texto, não nulo   | SHA-256 do JSON canônico                                  |
| `revision`      | inteiro, não nulo | começa em 1; sobe a cada gravação efetiva                 |

Índice: `page_contents_page_uq (user_id, page_id) WHERE deleted_at IS NULL`.

**`page_versions`**

| Coluna         | Tipo         | Regra                                                          |
| -------------- | ------------ | -------------------------------------------------------------- |
| padrão         |              | `id`, `user_id`, `created_at`, `updated_at`, `deleted_at`      |
| `page_id`      | texto        | FK `pages(id)`                                                 |
| `title`        | texto        | título no momento do retrato                                   |
| `content_json` | texto JSON   | documento inteiro                                              |
| `data_json`    | texto JSON   | campos e linhas de banco de dados, quando ≤ 64 KiB; senão nulo |
| `kind`         | texto        | `auto`, `manual`, `pre_restore` (`CHECK`)                      |
| `label`        | texto, nulo  | rótulo do usuário (só manual), até 120                         |
| `actor_type`   | texto        | `user`, `agent`, `mcp`, `system` (`CHECK`)                     |
| `revision`     | inteiro      | revisão de origem                                              |
| `size`         | inteiro      | bytes do JSON                                                  |
| `partial`      | inteiro bool | verdadeiro quando `data_json` não coube                        |

Índice: `page_versions_page_idx (user_id, page_id, created_at) WHERE deleted_at IS NULL`.

**`note_db_fields`**

| Coluna         | Tipo       | Regra                                                                       |
| -------------- | ---------- | --------------------------------------------------------------------------- |
| padrão         |            | colunas padrão                                                              |
| `page_id`      | texto      | FK `pages(id)`                                                              |
| `block_id`     | texto      | `blockId` do nó `databaseBlock`; UUID                                       |
| `key`          | texto      | `^[a-z][a-z0-9_]{0,39}$`, único no bloco                                    |
| `label`        | texto      | até 120                                                                     |
| `field_type`   | texto      | `text`, `number`, `date`, `checkbox`, `select`, `url`, `file`               |
| `options_json` | JSON, nulo | `select`: `{ "options": [{ id, label, color }] }`, até 50 opções (REV-1-21) |
| `position`     | inteiro    | ordem                                                                       |

Índices: `note_db_fields_uq (user_id, page_id, block_id, key) WHERE deleted_at IS NULL`; `note_db_fields_pos_idx (user_id, page_id, block_id, position) WHERE deleted_at IS NULL`.

**`note_db_rows`**

| Coluna        | Tipo    | Regra                                                  |
| ------------- | ------- | ------------------------------------------------------ |
| padrão        |         | colunas padrão                                         |
| `page_id`     | texto   | FK `pages(id)`                                         |
| `block_id`    | texto   | UUID do bloco                                          |
| `values_json` | JSON    | `{ campo: valor }`; validado contra os campos do bloco |
| `position`    | inteiro | ordem; a galeria/quadro usa para ordenar               |

Índice: `note_db_rows_pos_idx (user_id, page_id, block_id, position) WHERE deleted_at IS NULL`.

**`note_templates`**

| Coluna         | Tipo       | Regra                          |
| -------------- | ---------- | ------------------------------ |
| padrão         |            | colunas padrão                 |
| `name`         | texto      | até 120                        |
| `name_key`     | texto      | normalizado, único por usuário |
| `description`  | texto      | até 300, pode ser vazio        |
| `icon`         | texto      | até 64, nulo permitido         |
| `content_json` | texto JSON | documento inicial              |

Índice: `note_templates_name_uq (user_id, name_key) WHERE deleted_at IS NULL`.

### 3.2 Colunas novas em tabelas existentes

| Tabela      | Mudança                                                                                                                                                                                                                 | Motivo                                                    |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `links`     | `target_id` passa a aceitar nulo; nova `target_title_key` (texto, nulo); índice parcial `links_pending_uq (user_id, source_type, source_id, relation, target_title_key) WHERE target_id IS NULL AND deleted_at IS NULL` | referência `[[ ]]` para página que ainda não existe (2.5) |
| `reminders` | nova `block_id` (texto, nulo); índice `reminders_block_idx (user_id, entity_type, entity_id, block_id)`                                                                                                                 | lembrete preso a bloco (2.11)                             |

`files` não muda: `width`, `height` e `extracted_text` já existem e passam a ser preenchidos.

### 3.3 Migração

Uma migração incremental nova: `packages/db/drizzle/0004_notes.sql` + `meta/0004_snapshot.json` + entrada no `_journal.json`, geradas por `npm run db:generate` e revisadas à mão (o drizzle-kit não modela FTS; aqui não há DDL de FTS, mas a mudança de nulidade em `links` **obriga a reconstruir a tabela** — copiar, dropar, renomear — e é o ponto mais delicado da fase). A correção REV-1-11 acrescenta a migração `0005_pages_content_updated_idx.sql` (só o índice de recentes, sem dado a migrar) com o journal e o snapshot coerentes.

Regras para essa migração:

- `ALTER TABLE links` via reconstrução, preservando os dois índices existentes e recriando o novo; `PRAGMA foreign_keys` desligado só na transação da migração, como o SQLite exige.
- Nenhum backfill: todas as tabelas novas nascem vazias; `pages` não tem dados antigos.
- O servidor já faz backup `pre_migration` antes de aplicar (fase 0).
- Teste obrigatório: criar banco com migrações 0000–0003, inserir tags, links, arquivos, lembretes, atividades e um arquivo em disco, aplicar 0004, e conferir que nada sumiu e que os índices existem (`packages/db/src/migrate.test.ts`).

### 3.4 Registro de entidades

| Tipo            | Tabela           | `linkable` | `undoable` | `searchDoc`                                      |
| --------------- | ---------------- | ---------- | ---------- | ------------------------------------------------ |
| `page`          | `pages`          | sim        | sim        | título + `page_contents.content_text` (via `db`) |
| `note_template` | `note_templates` | não        | sim        | —                                                |
| `page_version`  | `page_versions`  | não        | não        | —                                                |
| `note_db_row`   | `note_db_rows`   | não        | não        | —                                                |

Manipuladores de desfazer sem tabela (`registerUndoHandler`), no padrão de `lifeAreaOrderUndo`:

- `page_move` — retrato `{ pageId, parentId, position, siblings: [{ id, position }] }`, restaura a posição do nó e a dos irmãos;
- `page_trash` — retrato `{ pageId, trashed: boolean, ids: string[] }` (subárvore ordenada, incluindo excluídas), restaura `deleted_at` de todos os ids listados.

As entradas de `page_version`, `note_db_row` e banco de dados existem para o caso de um futuro desfazer; nesta fase elas nascem com `undoable: false` e o registro serve para que `entity_type` desconhecido continue sendo erro de validação.

### 3.5 Busca

Nada muda em `search_fts` nem em `search_docs`. `page` e `file` já são tipos pesquisáveis pelo registro; o índice de página é sincronizado em toda gravação de conteúdo (2.13).

## 4. Serviços de domínio

Todos os métodos recebem `ctx` (`{ userId, actor, requestId, now() }`), entrada já validada pelo contrato, filtram por `user_id` e respondem com os erros tipados da fase 0 (`NotFoundError`, `ValidationError`, `ConflictError`, `ForbiddenError`, `PayloadTooLargeError`).

### 4.1 Ajuste no registro e no `Core` (pequeno, compartilhado)

- `EntityDefinition.searchDoc` passa a `(row: JsonObject, db: CupulaDatabase) => SearchDoc | null`; `Core.syncSearch` passa `this.db`. Compatível com as definições atuais (parâmetro a mais é ignorado).
- Nada mais em `core.ts`. Conteúdo usa `core.transaction` + `core.syncSearch` (2.8).

### 4.2 `PagesService` (`packages/domain/src/services/pages.ts`)

```ts
interface PagesService {
  list(ctx, query: PageListQuery): PageList; // parentId ausente = raízes
  get(ctx, id): PageDetail; // metadados + conteúdo + revisão + ancestrais
  create(ctx, input: PageCreateInput): PageDetail;
  update(ctx, id, input: PageUpdateInput): PageSummary; // título, ícone, capa, favorito, fixado
  move(ctx, id, input: PageMoveInput): PageSummary; // parentId + position, anti-ciclo
  saveContent(ctx, id, input: PageContentInput): PageContentResult; // revisão otimista
  trash(ctx, id): { trashed: number }; // subárvore
  restore(ctx, id): void;
  purge(ctx, id): PurgeResult;
  emptyTrash(ctx): PurgeResult;
  backlinks(ctx, id, query): PageLinkList;
  graph(ctx, query: PageGraphQuery): PageGraph;
  linkTargets(ctx, q: string): PageLinkTargetList; // autocomplete do [[ ]]
  exportMarkdown(ctx, id): { fileName: string; markdown: string };
}
```

Detalhes que valem teste:

- `create`: `parentId` (se houver) precisa existir e estar vivo; `position` ausente = fim da lista de irmãos; `templateRef` aplica o documento do modelo; `inbox: true` grava `inboxed_at` e ignora `parentId`. Cria `pages` + `page_contents` (documento vazio válido, revisão 1) na mesma transação, com **uma** entrada `page`/`create`. Teto: 20 000 páginas vivas por usuário (`assertBelowLimit`).
- `saveContent`: valida documento (contrato), teto de tamanho, `blockId`s únicos, `fileId`s existentes e do usuário; compara `content_hash` (igual → devolve estado atual sem tocar em nada); confere `baseRevision` (diferente → `ConflictError` com `currentRevision`); grava conteúdo, `content_updated_at`, `revision + 1`; reconcilia `[[ ]]`; marca campos/linhas de blocos que sumiram do documento como excluídos; sincroniza busca; registra atividade agrupada quando a janela venceu; decide se cria versão automática (2.6).
- `move`: recusa mover para dentro da própria subárvore (`ConflictError`), recusa profundidade > 32, usa o manipulador `page_move`.
- `trash`: recusa se já está na lixeira; um `mutate` com `page_trash`; devolve a lista de ids afetados no resultado para a interface mostrar "N notas".
- `purge`: exige que a página esteja na lixeira (`ConflictError` se não estiver — evita apagar sem querer pelo caminho da API); executa 2.9; devolve `{ pages, files, blobs, links }` com as contagens.
- `backlinks`: lista as páginas com link resolvido para esta (`links.target_id`), paginada por cursor de `created_at`, mais as pendentes cujo `title_key` é o desta página (outras notas que escreveram `[[este título]]` antes de ela existir).
- `linkTargets`: busca por título normalizado, até 10 itens, só páginas vivas.

### 4.3 `PageVersionsService` (`services/page-versions.ts`)

```ts
interface PageVersionsService {
  list(ctx, pageId, query): PageVersionList; // resumos, sem content_json
  get(ctx, pageId, versionId): PageVersionDetail;
  create(ctx, pageId, input: { label?: string }): PageVersionSummary; // manual
  restore(ctx, pageId, versionId): PageDetail; // cria pre_restore e aplica
  maybeSnapshot(ctx, pageId, options: { trigger: 'interval' | 'session_end' }): void;
  prune(ctx, pageId): void;
}
```

Regras: 2.6; `restore` respeita `baseRevision` (restaurar por cima de digitação de outra aba também dá 409); `restore` de versão `partial` devolve aviso no resultado (`restoredData: false`); versões de página na lixeira não podem ser restauradas (`ConflictError`).

### 4.4 `PageLinksService` (`services/page-links.ts`)

```ts
interface PageLinksService {
  reconcile(ctx, pageId, doc): { resolved: number; pending: number };
  resolvePending(ctx, titleKey: string, pageId: string): number; // chamado no create/rename
}
```

`reconcile` é idempotente: calcula o conjunto desejado (título normalizado → alvo) e o atual, cria, atualiza e marca como excluídos os que sumiram. Roda dentro da transação do `saveContent`. `resolvePending` roda no `create` e no `update` quando o título muda, e faz um `UPDATE` indexado em `links` de `target_id IS NULL` com o mesmo `target_title_key`.

### 4.5 `NoteDatabasesService` (`services/note-databases.ts`)

```ts
interface NoteDatabasesService {
  listFields(ctx, pageId, blockId): NoteDbFieldList;
  replaceFields(ctx, pageId, blockId, input): NoteDbFieldList; // ordem + definição, um mutate
  listRows(ctx, pageId, blockId, query): NoteDbRowList; // cursor por position
  createRow(ctx, pageId, blockId, input): NoteDbRow;
  updateRow(ctx, pageId, blockId, rowId, input): NoteDbRow;
  deleteRow(ctx, pageId, blockId, rowId): void;
}
```

Validações: o `blockId` precisa existir no documento atual da página e ser do tipo `databaseBlock` (`ValidationError`); `values` só aceita chaves de campos existentes e valores compatíveis com `field_type` (`number` finito; `date` em `AAAA-MM-DD`; `checkbox` booleano; `select` id presente em `options`; `url` só `http/https/mailto`; `file` id de arquivo do usuário); `position` reordenado no fim. Teto de 30 campos e 2 000 linhas por bloco. Nenhuma dessas operações entra no `activity_log`.

### 4.6 `NoteTemplatesService` (`services/note-templates.ts`)

`list` (embutidos + próprios), `get(ref)`, `create`, `update`, `delete`. `ref` é `b.<slug>` para embutido ou UUID para próprio. Nome próprio é único por usuário (`name_key`). Teto de 100 próprios. Conteúdo do modelo passa pela mesma validação de documento.

### 4.7 Ajustes em serviços existentes

| Serviço     | Ajuste                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------- |
| `reminders` | `create` e `list` aceitam `blockId`; disparo grava `notifications.link` montado pelo servidor     |
| `files`     | preenche `width`/`height` e `extracted_text`; recusa > 40 MP; novo `purgeOrphans` usado por job   |
| `links`     | tipos com `targetId` nulo e `targetTitleKey`; `list` ignora pendentes quando consulta por destino |
| `search`    | nada além de registrar `page` no reindex                                                          |

### 4.8 Jobs novos (`services/index.ts`)

| Kind                  | Frequência | O que faz                                                                                                                  |
| --------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------- |
| `files.orphans`       | 1×/dia     | apaga blobs sem linha em `files` há mais de 24 h; apaga blobs sem referência após purga                                    |
| `notes.purge_deleted` | 1×/dia     | apaga definitivamente linhas/versões de banco de dados e `links` mortos há mais de 30 dias (blocos removidos do documento) |

Nenhum dos dois é desfazível e ambos registram falha em `jobs.last_error` sem caminho nem nome de arquivo.

## 5. API

Prefixo `/api/v1`, corpos e respostas com schema Zod em `packages/contracts/src/notes.ts` (e ajustes em `links.ts`, `reminders.ts`, `files.ts`), OpenAPI gerado como hoje. Erros padrão de toda rota autenticada: `400 validation_error`, `401 unauthorized`, `423 locked`, `500 internal_error`; a tabela lista só os erros específicos. Listas paginam por cursor (`limit` padrão 50, teto 100); listas curtas declaram o teto e são devolvidas inteiras.

Ordem de registro importa: rotas estáticas (`/pages/trash`, `/pages/favorites`, `/pages/inbox`, `/pages/recent`, `/pages/graph`, `/pages/link-targets`, `/pages/:id/export.md`) antes de `/pages/:id`.

### 5.1 Páginas

| Método e rota              | Corpo / query                                                                                     | Resposta                                                 | Erros específicos                                |
| -------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------ |
| `GET /pages`               | `parentId?`, `cursor`, `limit`                                                                    | `PageList` (resumos com `hasChildren`, `childCount`)     | `404` pai inexistente                            |
| `GET /pages/favorites`     | `cursor`, `limit`                                                                                 | `PageList`                                               | —                                                |
| `GET /pages/recent`        | `limit`                                                                                           | `PageList` (por `content_updated_at`)                    | —                                                |
| `GET /pages/inbox`         | `cursor`, `limit`                                                                                 | `PageList`                                               | —                                                |
| `GET /pages/trash`         | `cursor`, `limit`                                                                                 | `PageList` (com `deletedAt`, `parentId`)                 | —                                                |
| `GET /pages/graph`         | `pageId?`, `tagId?`, `depth?` (1–2)                                                               | `PageGraph`                                              | `404` página inexistente                         |
| `GET /pages/link-targets`  | `q` (1–120)                                                                                       | `{ items: PageLinkTarget[] }` (≤ 10)                     | —                                                |
| `POST /pages`              | `PageCreateInput` (`title?`, `parentId?`, `position?`, `icon?`, `inbox?`, `templateRef?`, `doc?`) | `PageDetail` (201)                                       | `404` pai/modelo; `409` teto de páginas          |
| `GET /pages/:id`           | —                                                                                                 | `PageDetail` (metadados, `doc`, `revision`, `ancestors`) | `404`                                            |
| `PATCH /pages/:id`         | `PageUpdateInput` (`title?`, `icon?`, `coverFileId?`, `coverColor?`, `isFavorite?`, `isPinned?`)  | `PageSummary`                                            | `404`                                            |
| `PUT /pages/:id/move`      | `{ parentId: uuid \| null, position: int }`                                                       | `PageSummary`                                            | `404`; `409` ciclo/profundidade                  |
| `PATCH /pages/:id/content` | `{ baseRevision: int, doc: EditorDoc }`                                                           | `{ revision, updatedAt, versionId \| null }`             | `409` revisão; `413` tamanho; `400` doc/`fileId` |
| `DELETE /pages/:id`        | —                                                                                                 | `{ ok: true, trashed: number }`                          | `404`; `409` já na lixeira                       |
| `POST /pages/:id/restore`  | —                                                                                                 | `PageDetail`                                             | `404`; `409` pai na lixeira                      |
| `DELETE /pages/:id/purge`  | —                                                                                                 | `{ pages, files, blobs, links }`                         | `404`; `409` não está na lixeira                 |
| `DELETE /pages/trash`      | —                                                                                                 | `{ pages, files, blobs, links }`                         | —                                                |
| `GET /pages/:id/export.md` | —                                                                                                 | `text/markdown` (download)                               | `404`                                            |

`PageDetail` inclui `ancestors: [{ id, title, icon }]` (até 32) para a trilha da interface. Título repetido é permitido (só `[[ ]]` fica pendente, 2.5); o que não pode repetir é `templateRef` de modelo próprio, por nome.

### 5.2 Versões e vínculos

| Método e rota                                 | Corpo / query      | Resposta                                   | Erros específicos            |
| --------------------------------------------- | ------------------ | ------------------------------------------ | ---------------------------- |
| `GET /pages/:id/versions`                     | `cursor`, `limit`  | `PageVersionList` (resumos)                | `404`                        |
| `POST /pages/:id/versions`                    | `{ label? }`       | `PageVersionSummary` (201)                 | `404`; `409` teto de versões |
| `POST /pages/:id/versions/session-end`        | —                  | `{ version: PageVersionSummary \| null }`  | `404`                        |
| `GET /pages/:id/versions/:versionId`          | —                  | `PageVersionDetail` (`doc` + `data`)       | `404`                        |
| `POST /pages/:id/versions/:versionId/restore` | `{ baseRevision }` | `PageDetail` + `{ restoredData, partial }` | `404`; `409` revisão         |
| `GET /pages/:id/backlinks`                    | `cursor`, `limit`  | `PageLinkList`                             | `404`                        |

### 5.3 Banco de dados do bloco

| Método e rota                                      | Corpo / query                    | Resposta          | Erros específicos         |
| -------------------------------------------------- | -------------------------------- | ----------------- | ------------------------- |
| `GET /pages/:id/databases/:blockId/fields`         | —                                | `NoteDbFieldList` | `404` bloco/campo         |
| `PUT /pages/:id/databases/:blockId/fields`         | `{ fields: NoteDbFieldInput[] }` | `NoteDbFieldList` | `400` campo/`409` limite  |
| `GET /pages/:id/databases/:blockId/rows`           | `cursor`, `limit`                | `NoteDbRowList`   | `404` bloco               |
| `POST /pages/:id/databases/:blockId/rows`          | `{ values, position? }`          | `NoteDbRow` (201) | `400` valor; `409` limite |
| `PATCH /pages/:id/databases/:blockId/rows/:rowId`  | `{ values, position? }`          | `NoteDbRow`       | `400`; `404`              |
| `DELETE /pages/:id/databases/:blockId/rows/:rowId` | —                                | `{ ok: true }`    | `404`                     |

### 5.4 Modelos

| Método e rota            | Corpo / query                          | Resposta                                                  | Erros específicos            |
| ------------------------ | -------------------------------------- | --------------------------------------------------------- | ---------------------------- |
| `GET /templates`         | —                                      | `{ items: NoteTemplateSummary[] }` (embutidos + próprios) | —                            |
| `GET /templates/:ref`    | —                                      | `NoteTemplateDetail`                                      | `404`                        |
| `POST /templates`        | `{ name, description?, icon?, doc }`   | `NoteTemplateSummary` (201)                               | `409` nome/teto              |
| `PATCH /templates/:ref`  | `{ name?, description?, icon?, doc? }` | `NoteTemplateSummary`                                     | `404`; `409`; `403` embutido |
| `DELETE /templates/:ref` | —                                      | `{ ok: true }`                                            | `404`; `403` embutido        |

### 5.5 Rotas existentes que mudam de contrato

| Rota                       | Mudança                                                               |
| -------------------------- | --------------------------------------------------------------------- |
| `POST /reminders`          | aceita `blockId?` (só com `entityType: 'page'`)                       |
| `GET /reminders`           | aceita `blockId` como filtro                                          |
| `GET /links`               | resposta passa a trazer `targetTitleKey: string \| null`              |
| `GET /files/:id/meta`      | `width`/`height` passam a vir preenchidos para imagem                 |
| `GET /search`              | `entityTypes=page,file` passa a ser útil (sem mudança de contrato)    |
| `PATCH /pages/:id/content` | exige `X-Cupula-Request` e `Origin` como toda alteração (já é global) |

### 5.6 Schemas a criar em `packages/contracts`

`notes-doc.ts`: `EDITOR_NODES`, `EDITOR_MARKS`, `editorDocSchema`, `safeHref`, `docToPlainText`, `docToMarkdown`, `NOTE_LIMITS`.

`notes.ts`: `pageSummarySchema`, `pageDetailSchema`, `pageListSchema`, `pageCreateInputSchema`, `pageCreateRequestSchema` (corpo da rota, `doc` cru), `pageUpdateInputSchema`, `pageMoveInputSchema`, `pageContentInputSchema`, `pageContentRequestSchema` (corpo da rota, `doc` cru), `pageContentResultSchema`, `pageListQuerySchema`, `pageTrashQuerySchema`, `pageVersionSummarySchema`, `pageVersionDetailSchema`, `pageVersionListSchema`, `pageVersionCreateInputSchema`, `pageVersionRestoreInputSchema`, `pageVersionSessionEndResultSchema`, `pageLinkSchema`, `pageLinkListSchema`, `pageGraphSchema`, `pageLinkTargetSchema`, `noteDbFieldSchema` (+input/list), `noteDbRowSchema` (+input/list), `noteTemplateSummarySchema`, `noteTemplateDetailSchema`, `noteTemplateRefSchema`, `noteTemplateInputSchema`.

`common.ts`: `NOTE_LIMITS` pode morar em `notes-doc.ts`; `LIMITS` ganha `pageTitle`, `pageIcon`, `versionLabel`, `templateName`, `templateDescription`, `dbFieldKey`, `dbFieldLabel`, `dbSelectOptions`, `graphNodes`.

## 6. Segurança

O modelo de ameaça não muda: conteúdo hostil que entra no app é adversário declarado em `SECURITY.md`. A diferença da fase 1 é que agora existe conteúdo rico, e ele vem de colagem, de arquivo e do próprio editor.

### 6.1 Vocabulário permitido do documento

Lista fechada. Nome fora dela é `400 validation_error`; atributo fora da lista, `strictObject` recusa.

| Nó (bloco)                   | Conteúdo                        | Atributos e validação                                                                                                                      |
| ---------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `doc`                        | `block+`                        | `version: 1`                                                                                                                               |
| `paragraph`                  | `inline*`                       | `blockId`                                                                                                                                  |
| `heading`                    | `inline*`                       | `level` ∈ {1,2,3}, `blockId`                                                                                                               |
| `bulletList` / `orderedList` | `listItem+`                     | `start` 1–999 no ordenado, `blockId`                                                                                                       |
| `taskList`                   | `taskItem+`                     | `blockId`                                                                                                                                  |
| `listItem` / `taskItem`      | `paragraph block*`              | `taskItem.checked` booleano                                                                                                                |
| `blockquote`                 | `block+`                        | `blockId`                                                                                                                                  |
| `codeBlock`                  | `text*`                         | `language` ∈ lista de 12, `blockId`                                                                                                        |
| `horizontalRule`             | —                               | `blockId`                                                                                                                                  |
| `callout`                    | `block+`                        | `tone` ∈ {info, warning, success, danger}, `emoji` ≤ 8 caracteres, `blockId`                                                               |
| `details` (toggle)           | `detailsSummary detailsContent` | `open` booleano, `blockId` (nomes do `@tiptap/extension-details`, decisão de D2)                                                           |
| `detailsSummary`             | `inline*`                       | —                                                                                                                                          |
| `detailsContent`             | `block+`                        | —                                                                                                                                          |
| `columns`                    | `column{2,3}`                   | `blockId`                                                                                                                                  |
| `column`                     | `block+`                        | `width` 1–12 (proporção)                                                                                                                   |
| `table`                      | `tableRow+`                     | `blockId`                                                                                                                                  |
| `tableRow`                   | `tableCell+`                    | —                                                                                                                                          |
| `tableCell` / `tableHeader`  | `block+`                        | `colspan`/`rowspan` 1–10, `colwidth` lista de ≤ 12 inteiros 20–2000                                                                        |
| `imageBlock`                 | —                               | `blockId`, `fileId` UUID, `alt` ≤ 300, `caption` ≤ 300, `width`/`height` relativos (limites em `NOTE_LIMITS`) ou nulos                     |
| `fileBlock`                  | —                               | `blockId`, `fileId` UUID, `caption` ≤ 300                                                                                                  |
| `databaseBlock`              | —                               | `blockId`, `view` ∈ {table, list, gallery, board}, `title` ≤ 120, `groupField`/`sortField` chave de campo ou nulo, `sortDir` ∈ {asc, desc} |
| `wikilink`                   | —                               | `target` 1–300 (texto digitado), `pageId` UUID ou nulo                                                                                     |
| `text`                       | —                               | marcas abaixo                                                                                                                              |
| `hardBreak`                  | —                               | —                                                                                                                                          |

Marcas: `bold`, `italic`, `strike`, `underline`, `code`, `highlight` e `link` com `href` (≤ 2 048) e `title` (≤ 300). Nada de `style`, `class`, `id` arbitrário, cor, fonte ou tamanho — o visual vem dos tokens do design system.

Regras transversais validadas no schema (e testadas):

- `blockId` único no documento e no formato UUID; obrigatório em todo nó de bloco.
- Nós totais ≤ 5 000; profundidade ≤ 8; texto somado ≤ 300 000 caracteres; JSON ≤ 512 KiB.
- `href` de `link` só `http:`, `https:` ou `mailto:` (`safeHref`); recusa `javascript:`, `data:`, `vbscript:`, `file:`, `blob:`, protocolo relativo (`//`), caractere de controle e espaço no esquema. `mailto:` é validado por `URL` e tem o corpo limitado a 2 048.
- `wikilink.target` é título, não URL: nada de `://`, `javascript:`, quebra de linha.
- `fileId` é validado no servidor contra `files` do usuário (existência e dono); `src` de imagem **nunca** vem de atributo livre.
- `language` do código vem de lista fechada: `plaintext`, `ts`, `js`, `tsx`, `json`, `sql`, `bash`, `css`, `html`, `md`, `python`, `yaml`.

**Profundidade no Zod.** Em vez de `z.lazy` sem limite (que permite documento profundo derrubar a validação), o schema é construído por uma fábrica que gera `blockSchema(n)` para `n = 0..8`, cada nível referenciando o próximo. Documento mais fundo que 8 falha na validação estrutural, antes de qualquer percurso.

### 6.2 Onde o HTML é sanitizado

O app **não renderiza HTML de usuário**. O editor monta DOM a partir do JSON, e a interface usa React (que escapa texto por padrão). Ainda assim, três pontos tocam HTML e recebem tratamento explícito:

1. **Colagem de HTML** (`editorProps.transformPastedHTML`): o HTML do clipboard passa por DOMPurify (configuração restrita: sem `style`, `script`, `iframe`, `object`, `embed`, `form`, `link`, `meta`, `base`, `svg`, `math`; sem atributos `on*` e sem `href` fora da lista) e só depois pelo parser do ProseMirror, que é um filtro por construção — nó ou marca fora do schema é descartado. Duas barreiras, e a de baixo (schema) é a que vale.
2. **Importação de documento pronto** (`POST /pages` com `doc`, `PATCH /pages/:id/content`): o servidor valida com o schema da seção 6.1; nada de HTML.
3. **Nomes de arquivo** exibidos: sempre por React, com `<bdi>` no nome original (SEG-0-13) e `safeName` em qualquer lugar que vire cabeçalho ou nome de download.

**Por que DOMPurify mesmo assim:** é a defesa em profundidade prometida no `SECURITY.md` e cobre o caso de alguém, no futuro, renderizar HTML de nota. Fica confinado ao caminho da colagem, no cliente; o servidor nunca confia nele.

### 6.3 SVG, uploads e magic bytes

- Tipo do arquivo continua decidido pelos magic bytes (`detectMime`, fase 0); extensão e `Content-Type` do cliente são ignorados.
- SVG, HTML, XML e qualquer poliglota continuam indo como `attachment` com `CSP: sandbox; default-src 'none'` e `nosniff`. No editor, SVG não é exibido: vira cartão "Baixar".
- Capa de página só aceita `image/png`, `image/jpeg`, `image/webp`, `image/avif` (o serviço recusa o resto, mesmo com `fileId` válido).
- `fileBlock` de PDF usa `<iframe sandbox>` (sem `allow-scripts`, `allow-same-origin` ou `allow-popups`) apontando para `/api/v1/files/:id`. Para isso funcionar:

  - a rota `GET /files/:id` passa a responder `X-Frame-Options: SAMEORIGIN` (hoje o middleware manda `DENY` em tudo) e a CSP dela ganha `frame-ancestors 'self'`;
  - o resto continua como está: `sandbox`, `nosniff`, `Content-Disposition` do servidor.

  **A confirmar no navegador** (spike P1 do plano): o visualizador nativo de PDF do Chrome aceitar o documento sob CSP `sandbox` dentro de iframe. Se não aceitar, a fase 1 entrega o cartão de PDF com "baixar" e "abrir em nova aba" — sem `pdfjs-dist`.

- Qualquer arquivo acima de 50 MiB é recusado antes de ler o corpo (limite global já existente, `MAX_UPLOAD_BODY_BYTES`).

### 6.4 Limites

| Limite                    | Valor                         | Onde é aplicado           |
| ------------------------- | ----------------------------- | ------------------------- |
| Documento da nota         | 512 KiB / 5 000 nós / prof. 8 | contrato + serviço        |
| Texto indexado            | 20 000 caracteres             | `searchDoc`               |
| Texto derivado gravado    | 100 000 caracteres            | serviço de páginas        |
| Título / ícone / rótulo   | 300 / 64 / 120                | contrato                  |
| Anexos por página         | 200                           | serviço de arquivos       |
| Arquivo                   | 50 MiB                        | fase 0                    |
| Imagem                    | 40 megapixels                 | upload                    |
| Linhas / campos por bloco | 2 000 / 30                    | serviço de banco de dados |
| Páginas por usuário       | 20 000                        | `assertBelowLimit`        |
| Modelos próprios          | 100                           | serviço de modelos        |
| Versões por página        | 150 (50 auto + 100 manual)    | poda                      |
| Nós do grafo              | 500                           | rota do grafo             |
| Corpo JSON                | 1 MiB                         | middleware (fase 0)       |

### 6.5 CSP: o ponto que precisa de decisão técnica

A CSP atual (`style-src 'self'; style-src-attr 'unsafe-inline'`) não permite elemento `<style>`. O `prosemirror-view` injeta a folha base do editor em um `<style>` no `<head>` (via `style-mod`) — **a confirmar na versão instalada**, porque o pacote ainda não está no `node_modules`. Se confirmado, o editor funciona sem estilo base (quebrado na aparência, não na segurança).

Opções, em ordem de preferência:

1. **Hash**: `style-src 'self' 'sha256-<hash>'`. Requer que o CSS injetado seja byte a byte estável — depende de quais extensões carregam e da ordem, então é frágil; só vale se o spike P2 mostrar um bloco único e fixo.
2. **`'unsafe-inline'` só em `style-src`** (mantendo `style-src-attr 'unsafe-inline'`): a decisão de reserva. Risco aceitável porque `script-src 'self'`, `connect-src 'self'` e `img-src 'self' blob: data:` continuam fechados — CSS injetado não consegue exfiltrar (`url()` externo é bloqueado por `img-src`/`connect-src`/`font-src`) nem executar script. O que se perde é a barreira contra "CSS injection", que só importa se houver injeção de HTML — e não há (6.2).
3. **Nonce por requisição**: rejeitado. Exigiria montar `index.html` por requisição e quebra o cache do `index.html` (REV-0-08), com ganho pequeno sobre a opção 2.

Spike P2 mede e decide; a decisão entra em `docs/seguranca/fase-1.md` com o texto exato da CSP final. O `security.test.ts` precisa afirmar a CSP nova, não a antiga.

Demais pontos conferidos, sem mudança: `frame-src` cai em `default-src 'self'` (permite o iframe de PDF da própria origem); `object-src 'none'` continua; imagens usam `'self'` e `blob:`.

### 6.6 Testes de segurança obrigatórios

Devem existir como teste automatizado, com nome pelo achado, e nenhum pode ser `it.fails`:

| #   | Teste                                                                                                                    | Onde                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| S1  | Colar HTML com `<img onerror>`, `<script>`, `javascript:` em `href` e `<style>` não produz nó nem atributo perigoso      | `packages/editor` (jsdom)                |
| S2  | Colar Markdown/HTML com link `javascript:alert(1)` é rejeitado pelo schema e pelo `safeHref`                             | `packages/contracts`                     |
| S3  | Documento enviado à API com nó desconhecido, `style` no nó, `href` `data:` ou `fileId` de outro usuário → `400`/`404`    | `apps/server`                            |
| S4  | Documento acima de 512 KiB, com 5 001 nós ou profundidade 9 → `413`/`400`                                                | `apps/server` + domínio                  |
| S5  | Nome de arquivo com `</script>`, CRLF, RTL e `..` é exibido escapado, baixado com `filename*` correto e não vira caminho | `apps/server`                            |
| S6  | Upload poliglota (GIF+HTML, PDF+HTML, HTML em UTF-16, WebM falso) continua `attachment` e nunca `inline`                 | `apps/server`                            |
| S7  | SVG com `<script>` e `onload` nunca é servido `inline`, nunca entra como imagem e não é renderizado no editor            | `apps/server` + `packages/editor`        |
| S8  | Path traversal em `fileId` (`../`, `%2e%2e`, NUL, UUID maiúsculo) → `400`/`404`, sem tocar disco fora de `files/`        | `apps/server`                            |
| S9  | Exportação Markdown com título `---\n"x"`, nome `</script>.png` e link hostil não gera HTML nem quebra o front matter    | `packages/domain`                        |
| S10 | Conflito de revisão: duas gravações com a mesma `baseRevision` → a segunda recebe `409` e nada é sobrescrito             | `packages/domain`                        |
| S11 | `[[ ]]` com título contendo `javascript:`, `<`, quebra de linha não vira link nem HTML                                   | `packages/contracts` + `packages/editor` |
| S12 | Purga apaga conteúdo, versões, linhas de banco, vínculos, tags, anexos e histórico; backup antigo é o único resquício    | `packages/domain`                        |
| S13 | CSP final da resposta de documento e da resposta de arquivo do usuário (incluindo `X-Frame-Options` da rota de PDF)      | `apps/server`                            |

## 7. Front

### 7.1 Rotas

| Rota                 | Tela                                                                                |
| -------------------- | ----------------------------------------------------------------------------------- |
| `/anotacoes`         | Visão geral: captura rápida, Caixa de Entrada, Favoritos, Recentes, árvore, modelos |
| `/anotacoes/:pageId` | Nota aberta (editor, ícone, capa, trilha, tags, lembretes, painéis)                 |
| `/anotacoes/lixeira` | Lixeira com restauração, esvaziamento e purga individual                            |
| `/anotacoes/modelos` | Galeria de modelos (embutidos + próprios), criar/editar/duplicar                    |
| `/anotacoes/grafo`   | Grafo de links, com filtro por página ou tag                                        |

Todas em bloco lazy próprio (`React.lazy` + `Suspense`, como o `router.tsx` já faz), porque o editor é o maior pacote do app. `areaForPath` já devolve `notes` para `/anotacoes/*` — sem mudança em `areas.ts`.

### 7.2 Componentes e onde reutilizar `packages/ui`

| Novo                                         | Reaproveita                                                                     |
| -------------------------------------------- | ------------------------------------------------------------------------------- |
| `pages/notes/notes-shell.tsx` (duas colunas) | `AreaAtmosphere area="notes"`, `ScrollArea`, `Separator`                        |
| `pages/notes/page-tree.tsx`                  | `Button`/`IconButton`, `DropdownMenu` (menu do nó), `Skeleton`, `EmptyState`    |
| `pages/notes/capture-box.tsx`                | `Textarea`, `Button`, `Kbd`                                                     |
| `pages/notes/page-view.tsx`                  | `PageHeader`, `Badge` (tags/estado), `Field`, `Input`, `Tabs`, `Toast`          |
| `pages/notes/version-panel.tsx`              | `DrawerContent`/`ScreenLayer`, `AlertDialog` (restaurar), `EmptyState`          |
| `pages/notes/backlinks-panel.tsx`            | `Card`, `Badge` ("pendente", "na lixeira")                                      |
| `pages/notes/graph-view.tsx`                 | `EmptyState`, `Tooltip`                                                         |
| `pages/notes/trash-page.tsx`                 | `Card`, `AlertDialog` (esvaziar), `EmptyState`                                  |
| `pages/notes/templates-page.tsx`             | `Card`, `Dialog`, `Input`, `Textarea`                                           |
| `pages/notes/cover-picker.tsx`               | `Popover`, `Tabs` (cores/fotos), `Button`                                       |
| `pages/notes/tag-picker.tsx`                 | `Popover`, `Input`, `Badge` (o `CommandPalette` só se couber dentro do popover) |
| `pages/notes/reminder-picker.tsx`            | `Popover`, `Input type="datetime-local"`, `Button`                              |
| `packages/editor/src/editor.tsx`             | (pacote novo) `cn`, tokens                                                      |
| `packages/editor/src/toolbar.tsx`            | (pacote novo) `IconButton`, `Separator`, `Tooltip`                              |
| `packages/editor/src/slash-menu.tsx`         | lista própria `role="listbox"` (o foco é do editor; Radix atrapalha)            |
| `packages/editor/src/block-handle.tsx`       | `DropdownMenu`                                                                  |

Cor de assinatura: Anotações é creme-âmbar, e os tokens já existem — `--area-notes-soft/mid/deep/wash` (claro e escuro). Usar `AreaSeal` na casca e `AreaAtmosphere` no fundo. Nenhum token novo.

Tipografia: título da nota em Fraunces (display, como o resto do app), corpo em Figtree com medida de 68 caracteres; código em fonte monoespaçada do sistema (sem dependência nova).

### 7.3 Estados vazios e de erro

- Anotações sem nada: `EmptyState size="lg"` com a captura em destaque e o botão "Criar nota" (nada de lista vazia muda).
- Página sem conteúdo: título grande "Sem título" e o placeholder do editor ("Digite, ou use / para blocos").
- Busca sem resultado: diz o que foi procurado e o que fica fora nesta fase ("ainda não busca dentro de PDF").
- Lixeira vazia, grafo sem links, lista de modelos vazia (com o convite a criar), backlinks vazios: `EmptyState` curto.
- Erro de carregamento: `ErrorState` com "tentar de novo" (padrão das listas da fase 0); 409 de revisão tem barra própria (7.4), não é `ErrorState`.

### 7.4 Salvamento e conflito

- Autosave com debounce de 800 ms após a última tecla; `flush` ao trocar de nota, ao esconder a aba (`visibilitychange`) e ao fechar o diálogo de saída; indicador "Salvando…"/"Salvo" em `aria-live="polite"`.
- Se o `PATCH` voltar `409`: congela o autosave, mostra barra fixa acima do editor com as três opções de 2.7 e mantém o texto do usuário intacto na tela até a escolha.
- Se voltar `423`: o `session-gate` já trata globalmente.
- Falha de rede/500: barra "Não consegui salvar" com "tentar de novo" e o texto preservado; nada é descartado.

### 7.5 Acessibilidade do editor

- O contêiner do editor recebe `role="textbox"`, `aria-multiline="true"`, `aria-labelledby` apontando para o título da nota e `aria-describedby` para o estado de salvamento.
- Estrutura real de títulos: `h1` da nota é o título da página; `heading` do documento usa `h2`/`h3`/`h4` no DOM (nunca `div` estilizada).
- Menu `/`: `role="listbox"`, `aria-activedescendant`, setas/Enter/Escape, e o foco nunca sai do editor; anunciado por `aria-live` ao abrir ("Menu de blocos, 14 opções").
- Alça de arrastar: `aria-label="Mover bloco"`, abre menu com "Mover para cima/baixo", "Duplicar", "Transformar em", "Excluir" — arrastar é atalho, nunca o único caminho.
- Checklist usa `aria-checked` no item e texto visível, não só cor; callout tem ícone + rótulo; cor nunca é o único indicador (contraste dos tokens conferido no `/styleguide`).
- Atalhos documentados em `Ctrl+/`: `Ctrl/Cmd+B/I/U`, `Ctrl/Cmd+K` (link), `Ctrl/Cmd+Alt+1..3` (título), `Ctrl/Cmd+Shift+7/8/9` (listas), `Tab`/`Shift+Tab` (indentar em listas), `/` no início de bloco vazio.
- Tabelas e banco de dados: navegação por `Tab` célula a célula, `role="grid"`/`aria-rowcount`/`aria-colcount`, cabeçalhos reais; no cartão do banco, cada célula é um controle rotulado pelo campo.
- Movimento reduzido: `prefers-reduced-motion` desliga a animação do grafo e o realce de inserção.

### 7.6 Celular

- A partir de 768 px: barra lateral da árvore vira gaveta (`ScreenLayer`), editor em largura total, toolbar fixa no topo com os comandos essenciais e o resto no menu "⋯".
- Menu `/` abre como folha inferior (mesmo `role="listbox"`, alvo de 44 px).
- Alça de arrastar aparece no toque longo (não no hover); o menu de bloco é o caminho principal.
- Upload por botão (`input type=file` com `accept` amplo) além de arrastar; colar imagem funciona pelo menu do teclado.
- Tabela e quadro rolam horizontalmente dentro do próprio bloco (nunca a página).
- Teclado virtual: barra de ferramentas não cobre o cursor; `scrollIntoView` no bloco ativo ao abrir o teclado.
- Sem gesto exclusivo, sem hover obrigatório, sem menu que só abre com botão direito.

## 8. Dependências novas propostas

Versões e licenças conferidas com `npm view` em 14/11/2026 (pacotes ainda **não** instalados; API exata de cada um é "a confirmar" na instalação). Regra da casa: versão exata, `ignore-scripts=true`, licença na lista permitida de `scripts/check-licenses.mjs` (já aceita MIT, Apache-2.0, MPL-2.0 e ISC).

### 8.1 Obrigatórias

| Pacote                                | Versão | Licença               | Por quê                                                                                 | Alternativa descartada                               |
| ------------------------------------- | ------ | --------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `@tiptap/react`                       | 3.34.0 | MIT                   | editor em blocos com React (o pedido é TipTap)                                          | Lexical (menos extensões prontas para tabela/toggle) |
| `@tiptap/pm`                          | 3.34.0 | MIT                   | dependência de modelo/view do TipTap                                                    | ProseMirror direto (muito mais código próprio)       |
| `@tiptap/starter-kit`                 | 3.34.0 | MIT                   | base: doc, parágrafo, título, listas, citação, código, histórico                        | montar extensão por extensão (mais arquivos)         |
| `@tiptap/extension-list`              | 3.34.0 | MIT                   | listas e checklist (`taskList`/`taskItem`)                                              | —                                                    |
| `@tiptap/extension-table`             | 3.34.0 | MIT                   | tabela (linhas, células, cabeçalho)                                                     | tabela própria sobre ProseMirror (retrabalho)        |
| `@tiptap/extension-link`              | 3.34.0 | MIT                   | marca de link com validação de `href`                                                   | marca própria (mais uma coisa para errar)            |
| `@tiptap/extension-underline`         | 3.34.0 | MIT                   | marca exigida pelo pedido ("negrito, itálico, sublinhado")                              | —                                                    |
| `@tiptap/extension-highlight`         | 3.34.0 | MIT                   | realce de texto (marca)                                                                 | —                                                    |
| `@tiptap/extension-placeholder`       | 3.34.0 | MIT                   | placeholder do editor vazio                                                             | CSS com `:empty` (não funciona com bloco inicial)    |
| `@tiptap/extension-details`           | 3.34.0 | MIT                   | bloco toggle (resumo + conteúdo recolhível)                                             | nó próprio com `open` (o oficial já resolve)         |
| `@tiptap/extension-drag-handle-react` | 3.34.0 | MIT                   | arrastar blocos e menu do bloco (traz `@tiptap/extension-drag-handle` como dependência) | implementação própria com `handleDrop` (frágil)      |
| `@tiptap/extension-unique-id`         | 3.34.0 | MIT                   | `blockId` em todo nó de bloco                                                           | plugin próprio (30 linhas, mas sem teste alheio)     |
| `dompurify`                           | 3.4.17 | MPL-2.0 OR Apache-2.0 | sanitização da colagem de HTML (6.2)                                                    | confiar só no schema do ProseMirror (uma barreira)   |
| `image-size`                          | 2.1.0  | MIT                   | largura/altura da imagem no upload (item adiado da fase 0)                              | ler cabeçalho à mão para 5 formatos                  |

`@tiptap/extension-table` substitui as sub-extensões `extension-table-row/cell/header` quando a versão as exportar; se não exportar, elas entram como pacotes separados, na mesma versão. Confirmar na instalação antes de declarar as três.

### 8.2 Opcionais, decididas por spike

| Pacote                                               | Versão         | Licença | Quando entra                                                                                                       |
| ---------------------------------------------------- | -------------- | ------- | ------------------------------------------------------------------------------------------------------------------ |
| `@tiptap/extension-code-block-lowlight` + `lowlight` | 3.34.0 / 3.3.0 | MIT     | só se o realce de código valer ~80 kB gzip a mais com 12 linguagens. Sem ele, bloco de código é texto monoespaçado |
| `d3-force`                                           | a confirmar    | —       | só se o layout próprio do grafo não convencer (2.15)                                                               |

### 8.3 Não entram

`pdfjs-dist` (texto/prévia de PDF: fase 1.1 ou 10), `sharp` (redimensionar imagem: binário nativo, desnecessário), `@tiptap-pro/*` e qualquer extensão paga (licença incompatível com o projeto), `sanitize-html` (DOMPurify já cobre), `markdown-it`/`prosemirror-markdown` (exportação própria em `contracts`, sem importação de Markdown nesta fase).

### 8.4 Impacto no build

O editor vira um bloco lazy próprio. Estimativa: 180–260 kB gzip no bloco de `/anotacoes/*` (TipTap + extensões + DOMPurify), sem contar realce de código. A tela Inicial não paga esse custo. O limite de aviso de chunk do Vite (REV-0-07) deve ser ajustado **por bloco**, não global.

## 9. Plano de implementação

Cinco pistas (A–E) e o fechamento (F). Cada tarefa lista arquivos próprios: duas tarefas da mesma pista não tocam o mesmo arquivo. As pistas rodam em paralelo nos pontos indicados; os pontos de integração (IP) são os únicos momentos de espera.

### 9.1 Pista A — fundação (bloqueia todo o resto)

**A1. Vocabulário do documento em `contracts`** — sem dependência.
Arquivos: `packages/contracts/src/notes-doc.ts` (novo), `notes-doc.test.ts` (novo), `packages/contracts/src/index.ts` (uma linha).
Aceite: `editorDocSchema` valida os sete modelos embutidos; recusa profundidade 9, 5 001 nós, nó fora da lista, `style`, `href` `javascript:`; `docToPlainText` e `docToMarkdown` determinísticos. Testes: S2, S9 (parte de markdown), S11 (parte de contrato), tabela de nós válidos.

**A2. Esquema e migração** — sem dependência (paralelo com A1).
Arquivos: `packages/db/src/schema/notes.ts` (novo), `schema/index.ts` (exporta o novo), `schema/relations.ts` (mudança de `links`), `schema/system.ts` (`reminders.block_id`), `drizzle/0004_notes.sql`, `meta/0004_snapshot.json`, `meta/_journal.json`, `migrate.test.ts`.
Aceite: banco novo aplica 0000–0004; banco em 0003 com dados aplica 0004 sem perder linha; índices parciais existem; reconstrução de `links` preserva as linhas. Teste de migração com dados é obrigatório.

**A3. Contratos das rotas** — depende de A1.
Arquivos: `packages/contracts/src/notes.ts` (novo), `notes.test.ts` (novo), `links.ts`, `reminders.ts`, `files.ts`, `common.ts`, `index.ts`.
Aceite: todo schema da seção 5.6 existe, é `strictObject`/`strict` onde cabe, e a lista de erros específica de cada rota é representável. Testes de contrato (extras recusados, `fileId` malformado, `blockId` inválido, `templateRef`).

**A4. Ripple no domínio compartilhado** — depende de A2 + A3.
Arquivos: `packages/domain/src/registry.ts` (`searchDoc(row, db)`), `core.ts` (uma linha), `entities.ts` (novos tipos), `services/links.ts` (alvo nulo + `target_title_key`), `services/reminders.ts` (`blockId` + link da notificação), `services/files.ts`? **não** (fica em B6), testes dos três.
Aceite: fase 0 continua verde; links pendentes não aparecem como destino; lembrete com `blockId` gera notificação com link `/anotacoes/<id>#b-<blockId>`.

**IP1**: A1–A4 verdes em `npm run check` + migração aplicada. Libera B, D e o começo de E (com fake-api).

### 9.2 Pista B — domínio (depende de IP1)

**B1. `PagesService`, parte 1** — depende de A4.
Arquivos: `services/pages.ts` (novo), `services/pages.test.ts` (novo), `services/index.ts` (registro).
Escopo: `list/get/create/update/move/trash/restore` + manipuladores `page_move` e `page_trash` + `ancestors` + tetos.
Aceite: ciclo recusado; profundidade 32; mover reordena irmãos em uma entrada; lixeira e restauração de subárvore; isolamento por usuário (teste com dois usuários).

**B2. `PagesService`, parte 2: conteúdo, purga e lixeira cheia** — depende de B1 (mesmo arquivo, mesma pessoa).
Arquivos: `services/pages-content.ts` (novo, importado por `pages.ts`), testes.
Escopo: `saveContent` (validação, hash, revisão, agrupamento de atividade, reconciliação de links, limpeza de blocos sumidos, sincronização de busca, gatilho de versão), `purge`, `emptyTrash`, `exportMarkdown`.
Aceite: S3, S4, S10, S12 verdes; gravar 100 vezes em 10 minutos gera 1 linha de atividade; `content_hash` igual não mexe em revisão nem em busca.

**B3. Versões** — depende de B2.
Arquivos: `services/page-versions.ts` (novo), `page-versions.test.ts` (novo).
Aceite: uma automática por janela de 10 min e só com 200 caracteres de diferença; poda 50 auto/100 manual/150 total, nunca apaga manual; `pre_restore` antes de restaurar; `partial` quando `data_json` passa de 64 KiB; restaurar com `baseRevision` velho dá `409`.

**B4. Banco de dados do bloco** — depende de B1.
Arquivos: `services/note-databases.ts` (novo) + teste.
Aceite: `blockId` precisa existir no documento como `databaseBlock`; valores por tipo; 30 campos/2 000 linhas; nada no `activity_log`; exclusão lógica ao remover bloco.

**B5. Modelos, vínculos e grafo** — depende de B2.
Arquivos: `note-templates.ts` (novo, com os 7 embutidos), `services/note-templates.ts` (novo), `services/page-links.ts` (novo), testes; `services/search.ts` (nada além de teste de reindex com página).
Aceite: 7 embutidos válidos pelo schema; `[[ ]]` resolvido em 1 gravação; título ambíguo fica pendente; criar/renomear resolve pendentes; grafo respeita 500 nós e `truncated`.

**B6. Anexos** — depende de A4 (pode começar junto com B1, mas só toca `services/index.ts` depois que B1 fechar o dele).
Arquivos: `services/files.ts`, `services/file-type.ts` (se preciso), `services/files.test.ts`, `services/index.ts` (jobs `files.orphans`, `notes.purge_deleted`).
Aceite: dimensões preenchidas para PNG/JPEG/WebP/GIF/AVIF; 40 MP recusado; texto extraído de `text/plain` e `text/markdown`; SVG nunca `inline`; blob órfão apagado pelo job.

### 9.3 Pista C — servidor (depende de IP1; rotas esperam a interface de B)

**C1. Rotas de páginas e versões** — depende de B1/B2/B3.
Arquivos: `apps/server/src/routes/pages.ts` (novo), `routes/page-versions.ts` (novo), `app.ts` (registro), `routes.test.ts`.
Aceite: ordem de registro com estáticas antes de `/:id`; OpenAPI com todas as rotas; `409` de revisão com `details.currentRevision`.

**C2. Rotas de vínculos, grafo, banco, modelos e exportação** — depende de B4/B5.
Arquivos: `routes/page-links.ts`, `routes/note-databases.ts`, `routes/templates.ts` (novos), `app.ts` (bloco de registro), testes.
Aceite: exportação `.md` com `Content-Disposition: attachment`, `text/markdown`, CSP `sandbox`; paginação por cursor em todas as listas.

**C3. Segurança e arquivos** — depende de P1/P2 (spikes) e de B6.
Arquivos: `security.ts` (CSP final), `routes/files.ts` (`X-Frame-Options: SAMEORIGIN` + `frame-ancestors 'self'`), `security.test.ts`, `files.test.ts`.
Aceite: S5, S6, S7, S8, S13 verdes; nenhuma outra rota ganha `SAMEORIGIN`.

### 9.4 Pista D — editor (depende só de A1; roda em paralelo com B e C)

**D1. Pacote e extensões** — `packages/editor` (novo): `package.json`, `tsconfig`, `src/index.ts`, `src/extensions.ts`, `src/schema-map.test.ts`.
Aceite: um teste falha se `EDITOR_NODES`/`EDITOR_MARKS` e as extensões divergirem; `NoteEditor` monta com documento vazio válido e com cada modelo embutido.

**D2. Nós próprios** — `src/nodes/callout.ts`, `toggle` (via details), `columns.ts`, `image-block.ts`, `file-block.ts`, `database-block.tsx`, `wikilink.ts`, `block-id.ts`.
Aceite: cada nó serializa e reparseia para o mesmo JSON; `imageBlock` de SVG não renderiza `<img>`; `wikilink` com `pageId` navega, sem `pageId` oferece criar.

**D3. Comandos** — `src/slash-menu.tsx`, `src/block-handle.tsx`, `src/input-rules.ts`, `src/shortcuts.ts`.
Aceite: `/` no bloco vazio abre e filtra por português ("tabela", "imagem"); markdown ao digitar (`# `, `- `, `[] `, `> `, ` ``` `, `---`); arrastar bloco move e solta; teclado do menu (setas/Enter/Escape) sem tirar o foco do editor.

**D4. Colagem e anexos** — `src/paste.ts`, `src/media/blob-cache.ts`, `src/media/upload.ts`.
Aceite: S1 verde; colar imagem do clipboard sobe e insere bloco; arrastar arquivo para dentro insere no ponto; `src` remoto em HTML colado é descartado.

**D5. Acessibilidade, estado e leitura** — `src/editor-toolbar.tsx`, `src/save-status.tsx`, `src/a11y.test.tsx`, `src/preview.ts`.
Aceite: `role="textbox"` + `aria-labelledby`; `aria-live` do salvamento; menu do bloco acessível por teclado; contagem de palavras por `docToPlainText`.

**IP2**: `packages/editor` exporta `<NoteEditor doc revision onSave onUpload readOnly />` com testes verdes. Libera E3.

### 9.5 Pista E — telas (depende de A3; começa com fake-api)

**E1. Cliente e hooks** — `apps/web/src/api/notes.ts` (novo), `apps/web/src/api/notes-hooks.ts` (novo), `apps/web/src/test/fake-api.ts` (extensão).
Aceite: uma função por rota da seção 5, resposta validada por schema; chaves de cache separadas (`['pages', 'children', parentId]`, `['page', id]`, `['page-versions', id]`, …); invalidação após salvar só do que mudou.

**E2. Casca, árvore e início** — `pages/notes/notes-shell.tsx`, `page-tree.tsx`, `capture-box.tsx`, `notes-home.tsx`, `router.tsx` (rotas), `apps/web/src/pages/notes/index.ts` (novo).
Aceite: árvore com expandir/recolher, teclado (setas, Enter, F2 renomear), arrastar para mover, Favoritos/Recentes/Caixa de Entrada; `AreaAtmosphere` creme-âmbar; estados vazios da 7.3.

**E3. Nota aberta** — `page-view.tsx`, `use-note-autosave.ts`, `conflict-bar.tsx`, `cover-picker.tsx`, `tag-picker.tsx`, `reminder-picker.tsx`.
Aceite: autosave com debounce + flush; `409` mostra a barra com as três saídas; ícone/capa/favorito/fixado/tags/lembrete de bloco funcionando; título editável inline com `aria-label`.

**E4. Painéis e telas secundárias** — `version-panel.tsx`, `backlinks-panel.tsx`, `graph-view.tsx`, `trash-page.tsx`, `templates-page.tsx`.
Aceite: restaurar versão pede confirmação e avisa quando `partial`; lixeira restaura e esvazia com confirmação; grafo filtra e para em 500 nós; modelos criam nota.

**E5. Celular e acessibilidade de tela** — ajustes nos arquivos de E2–E4 (mesma pessoa).
Aceite: checklist da 7.6 e 7.5 conferida em 360 px e 768 px, com teclado e leitor de tela (VoiceOver/NVDA quando houver).

**IP3**: todas as rotas de E apontando para a API real, fake-api só nos testes.

### 9.6 Fechamento

**F1. Testes de segurança** (S1–S13) distribuídos entre as pistas, com o inventário conferido no fim.

**F2. e2e** — depende de REV-0-03 (Playwright não configurado hoje): fluxo de criar nota, editar, subir imagem, linkar, restaurar versão, apagar e restaurar.

**F3. Medições** — p95 do `PATCH /pages/:id/content` (meta < 50 ms local; é o gatilho de R5), custo do FTS por gravação, primeira renderização do bloco de Anotações, 500 nós do grafo.

**F4. Documentação** — `docs/arquitetura.md` ganha a seção da fase 1, ADR 0008 (conteúdo fora do `mutate`), `PROGRESSO.md`, `SECURITY.md` (SVG só download, CSP final, exclusão definitiva). Quem fecha é o coordenador, não uma pista.

### 9.7 Ordem e paralelismo

| Onda | Em paralelo            | Espera de       |
| ---- | ---------------------- | --------------- |
| 1    | A1 · A2                | —               |
| 2    | A3 · D1                | A1 · A2         |
| 3    | A4                     | A3              |
| 4    | **IP1** → B1 · D2      | A4              |
| 5    | B2 · B4 · B5 · B6 · D3 | B1              |
| 6    | B3 · D4                | B2 · D3         |
| 7    | C1 · C2 · E1 · D5      | B1–B5 · A3      |
| 8    | C3 · E2                | P1/P2 · B6 · E1 |
| 9    | **IP3** → E3           | IP2 · C1        |
| 10   | E4                     | E3              |
| 11   | E5 · F1–F4             | E4              |

D1 não espera B nem C: o editor só conhece o vocabulário de `contracts`. E1 começa junto com C1, contra o fake-api, e troca para a API real em IP3. C3 é a única tarefa que fica bloqueada por um spike de navegador (P1/P2).

Regras práticas para vários agentes ao mesmo tempo:

- `packages/contracts`, `packages/db` e a migração são de **um** agente até IP1. Migração não se resolve em merge: quem chegar depois espera.
- `services/index.ts`, `entities.ts` e `app.ts` são arquivos de encontro: cada pista avisa antes de tocar, e o acréscimo é sempre no fim do bloco.
- Pista D não importa nada de `domain` nem de `server`; pista E não importa `db`. Se precisar, o contrato está errado.
- `packages/ui` não muda nesta fase (a não ser um token que falte — e aí para e pergunta).
- Testes de segurança nascem junto com a tarefa que os torna possíveis, não no fim (S1 em D4, S3/S4 em C1, S5–S8 em C3, etc.).

## 10. Riscos

| #   | Risco                                                                                       | Mitigação / gatilho                                                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R1  | Reconstrução de `links` na migração (nulidade de `target_id`) corrompe ou perde vínculo     | teste com banco populado em 0003 antes do merge; se o drizzle-kit gerar SQL duvidoso, escrever o `CREATE/INSERT/DROP/RENAME` à mão com `FOREIGN KEY` desligada só na transação |
| R2  | API do TipTap v3 diferente do esperado (DragHandle, Details, UniqueID, BubbleMenu, colagem) | D1 valida cada extensão com um teste mínimo antes de D2; API incerta marcada "a confirmar" neste contrato                                                                      |
| R3  | CSP `style-src 'self'` bloquear o `<style>` injetado pelo ProseMirror                       | spike P2 antes de C3; reserva = `'unsafe-inline'` só em `style-src`, registrada na auditoria                                                                                   |
| R4  | Prévia de PDF em `<iframe sandbox>` bloqueada pelo visualizador nativo                      | spike P1; reserva = cartão com download/abrir (sem dependência nova)                                                                                                           |
| R5  | Custo do FTS a cada gravação de nota                                                        | medir em F3; acima de 50 ms p95, sincronizar no máximo 1×/5 s com sincronização final na ociosidade                                                                            |
| R6  | Autosave fora do `mutate` virar exceção que se espalha                                      | ADR 0008 + regra escrita (2.8) + teste que falha se outro serviço usar `core.transaction` para dado de usuário sem comentário de exceção                                       |
| R7  | Conflito entre abas mal resolvido apaga texto                                               | S10 + a barra de conflito nunca descarta o texto local antes da escolha                                                                                                        |
| R8  | Bloco de banco de dados virar produto dentro do produto (fórmulas, relações, automações)    | escopo travado em 7 tipos de campo e 4 visões; qualquer coisa além volta como pergunta                                                                                         |
| R9  | Tamanho do bloco de Anotações (TipTap + extensões)                                          | rota lazy + `chunkSizeWarningLimit` por bloco; realce de código só se o spike aprovar                                                                                          |
| R10 | Exclusão definitiva dar falsa sensação de "apagou tudo" (backups guardam até 14 dias)       | aviso explícito na lixeira e no `SECURITY.md`                                                                                                                                  |
| R11 | Grafo com 500 nós travando o navegador                                                      | limite no servidor + layout calculado uma vez, sem animação contínua, e `prefers-reduced-motion`                                                                               |
| R12 | Mover página para dentro de si mesma por corrida entre duas abas                            | checagem dentro da transação de `move` (não só antes) e `409` no caso                                                                                                          |

## 11. Perguntas para o dono do produto

Só as que mudam o resultado. As demais estão decididas acima com o motivo.

1. **Pastas = páginas.** A hierarquia é uma só: pasta é uma página com filhas, e a barra lateral mostra a árvore. Você quer mesmo assim, ou imagina uma pasta "de verdade" que não abre como nota?
2. **Lixeira.** Esvaziar exige confirmação simples ou digitar o título da nota? E a lixeira se esvazia sozinha depois de 30 dias, ou fica até você mandar?
3. **Versões.** 50 automáticas por nota (uma a cada 10 min de edição, podando as antigas) é suficiente? Versão manual pode ser ilimitada (até 100 por nota) mesmo ocupando espaço?
4. **`[[ ]]` para nota que não existe.** Ao clicar, crio a nota na hora (com o título digitado) ou pergunto antes?
5. **Anexos.** 50 MiB por arquivo e 200 anexos por nota bastam? Vídeo grande fica fora, ou precisa entrar já nesta fase?
6. **PDF.** A prévia usa o visualizador do próprio navegador dentro da página. Se ele não funcionar sob a nossa CSP, a fase 1 entrega o cartão com "baixar/abrir" — aceita, ou prefere que eu avalie uma biblioteca de PDF (pesada) só para isso?
7. **Banco de dados na nota.** 7 tipos de campo (texto, número, data, caixa, seleção, link, arquivo) e 4 visões (tabela, lista, galeria, quadro), sem fórmula nem relação entre bases — é o suficiente para a fase 1?

### Respostas do dono do produto (14/11/2026)

Aceitas as recomendações do coordenador. Estas respostas valem sobre qualquer texto anterior deste contrato:

1. Pasta é página com filhas; uma hierarquia só.
2. Esvaziar a lixeira pede confirmação simples. Itens na lixeira há mais de 30 dias são purgados automaticamente por job (`notes.purge_deleted`).
3. Até 50 versões automáticas por nota (no máximo uma a cada 10 min de edição) e até 100 manuais.
4. Clicar em `[[ ]]` de nota inexistente cria a nota na hora, com o título digitado.
5. Anexos: 50 MiB por arquivo e 200 por nota. Vídeo grande fica para depois.
6. PDF: se o visualizador do navegador não funcionar sob a CSP, entra o cartão "baixar/abrir". Biblioteca de PDF fica para depois.
7. Banco de dados na nota: 7 tipos de campo e 4 visões, sem fórmula nem relação.

## 12. Anexo — o que foi conferido

Conferido no repositório, nesta data:

- `docs/arquitetura.md`, ADRs 0001–0007, `SECURITY.md`, `PROGRESSO.md`, `docs/revisao/fase-0.md`, `docs/seguranca/fase-0.md`.
- `packages/db/src/schema/*` (convenções, `baseColumns`, `notDeletedSql`, `enumCheck`, `search_docs`), `drizzle/0000–0003` e `_journal.json` (próxima migração é a 0004), `search.ts` (remoção por `rowid`, REV-0-04 já aplicada), `scope.ts`, `migrate.ts`.
- `packages/contracts/src/*` (`LIMITS`, `pageSchema`, `cursorQuerySchema`, `errorCodeSchema`, `ERROR_HTTP_STATUS`, `INLINE_SAFE_MIME_TYPES`, `MAX_FILE_BYTES`).
- `packages/domain/src/{core,registry,entities,errors,ctx}.ts` e `services/{files,links,tags,search,activity,reminders,index,file-type}.ts`.
- `apps/server/src/{security,static}.ts`, `routes/files.ts` (CSP `sandbox`, `Content-Disposition`, `X-Frame-Options: DENY` global).
- `apps/web/src/{router,areas}.ts`, `shell/`, `api/{client,hooks,resources}.ts`, `pages/area-placeholder.tsx`.
- `packages/ui/src/index.tsx` e os componentes exportados; `styles/tokens.css` (tokens `--area-notes-*` em claro e escuro).
- `packages/i18n/src/locales/pt-BR.ts` (chaves por área e por tela; as novas seguem o mesmo padrão).
- `scripts/check-licenses.mjs` (MIT, ISC, BSD, Apache-2.0, MPL-2.0 aceitos).

Não conferido (e por isso marcado "a confirmar"): API exata de `@tiptap/*` 3.34.0, `dompurify` 3.4.17 e `image-size` 2.1.0 — os pacotes **não** estão no `node_modules` (conferido: não há `@tiptap` nem `prosemirror-*` instalados). Versão e licença de cada um foram conferidas com `npm view`. Comportamento do visualizador de PDF sob CSP `sandbox` e do `<style>` injetado pelo ProseMirror só se confirma em navegador (spikes P1 e P2).
