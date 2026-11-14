# Auditoria de segurança: fase 1 (Anotações)

Data: 14/11/2026. Escopo: cabeça `2fd9d73` (`perf(notes): salvar conteúdo com p95 de 110 para 10 ms`), com o código da fase 1 de `packages/contracts`, `packages/domain`, `packages/db`, `packages/editor` e `apps/server`, e o front de `apps/web` apenas onde ele exibe dado vindo da API. A árvore de trabalho tinha outras pistas da fase 1 em andamento (arquivos de `apps/web/src/pages/notes` alterados por outros agentes); os números de linha citados são os do arquivo lido nesta auditoria.

Referências: seção "Segurança HTTP" de `docs/arquitetura.md` (itens 1–8), `SECURITY.md`, contrato da fase 1 (`docs/contratos/fase-1.md`, seções 2.5–2.16, 5, 6 e S1–S13), `docs/seguranca/fase-0.md` (formato e régua de severidade), ADRs 0002–0006 e OWASP ASVS nível 2/Top 10 adaptados a um app local de um usuário.

Método: leitura do código (sem confiar em comentários) e ataque ao servidor montado com `createApp` + `app.request`, passando pela pilha real (Host, Origin, CSRF, limite de corpo, tipo de conteúdo, sessão, Zod da rota, serviço, SQLite e FTS). Cofre real em pasta temporária (`os.tmpdir()` + `mkdtemp`) e limpeza no fim; a pasta `data/` do repositório não foi tocada. Os scripts de sonda ficaram em `%TEMP%\opencode\` (fora do repositório) e estão listados na seção 10. Navegador real não foi usado (ver seção 9).

## 1. Resumo

| Severidade  | Quantidade |
| ----------- | ---------- |
| Crítico     | 0          |
| Alto        | 0          |
| Médio       | 1          |
| Baixo       | 3          |
| Informativo | 9          |

Veredito: **pode avançar de fase**. A regra é não ter achado Crítico ou Alto aberto, e não há nenhum. As defesas centrais da fase 1 resistiram: isolamento por usuário e por recurso em todas as rotas novas, vocabulário fechado do documento, `safeHref`, colagem saneada, CSP e cabeçalhos em toda resposta nova, CSRF/Origin nas alterações, upload decidido por assinatura, purga de página (conteúdo, versões, banco, vínculos, marcações, anexos, blobs e busca) e ausência de conteúdo de nota nos logs do servidor.

Recomendação: corrigir SEG-1-01 e SEG-1-02 antes de guardar anexos sensíveis (diário, documentos de terceiros), porque o texto extraído de um arquivo e o documento de um modelo ficam no histórico e na exportação em claro mesmo depois de a pessoa apagar o arquivo e purgar a nota. Corrigir SEG-1-03 antes de a fase multiusuário entrar (ADR 0006).

## 2. Tabela de achados

| Id       | Severidade  | Título                                                                                                                        | Onde                                                                                                          | Estado                    |
| -------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------- |
| SEG-1-01 | Médio       | Texto extraído de arquivo e documento de modelo são gravados no histórico (`activity_log`) e saem na exportação em claro      | `packages/domain/src/core.ts:90-113`, `registry.ts:191-204`, `services/files.ts:346-358`, `note-templates.ts` | confirmado por exploração |
| SEG-1-02 | Baixo       | Purga definitiva não apaga o histórico das entidades `file` que ela própria apaga                                             | `packages/domain/src/services/pages-content.ts:768-832`                                                       | confirmado por exploração |
| SEG-1-03 | Baixo       | `POST /pages` e `POST/PATCH /templates` aceitam `fileId` inexistente/de outro dono e ignoram o teto de 200 anexos             | `packages/domain/src/services/pages.ts:826-909`, `note-templates.ts:176-251`                                  | confirmado por exploração |
| SEG-1-04 | Baixo       | Nome de arquivo com marca de direção (U+202E) é exibido sem `<bdi>`/isolamento; título, rótulo e tag também aceitam           | `services/files.ts:100-104`, `apps/web/src/pages/notes/page-view.tsx:123`, `editor/src/nodes/file-card.ts:45` | confirmado por exploração |
| SEG-1-05 | Informativo | `blockId` que o editor gera é UUID v4, mas `isId` do domínio só aceita v7: a API do banco do bloco responde 400 sempre        | `packages/editor/src/extensions.ts:145-148,304-309`, `packages/db/src/id.ts:3`                                | confirmado por exploração |
| SEG-1-06 | Informativo | Rota `GET /pages/link-targets` do contrato não existe; a chamada cai em `/pages/{id}` e dá 400                                | `docs/contratos/fase-1.md:428`, `apps/server/src/routes/pages.ts`                                             | confirmado por exploração |
| SEG-1-07 | Informativo | Consulta de vizinhos do grafo não tem teto; só a seleção de nós é limitada a 500                                              | `packages/domain/src/services/page-links.ts:598-641,685-707`                                                  | medido                    |
| SEG-1-08 | Informativo | `pageSearchDoc` lê `page_contents` por `page_id` sem `user_id`, fora da regra de `scoped()`                                   | `packages/domain/src/entities.ts:29-40`                                                                       | confirmado por leitura    |
| SEG-1-09 | Informativo | CSP do conteúdo do usuário (`sandbox; default-src 'none'`) não tem `frame-ancestors 'none'`; só `X-Frame-Options: DENY`       | `apps/server/src/routes/files.ts:18`, `apps/server/src/files.test.ts:179`                                     | confirmado por leitura    |
| SEG-1-10 | Informativo | `413` prometido para documento grande é inalcançável por HTTP: a validação da rota responde `400` antes do serviço            | `packages/contracts/src/notes.ts:176-180`, `services/pages-content.ts:1025-1033`                              | confirmado por exploração |
| SEG-1-11 | Informativo | Exportação `.md` mantém `<script>`/`<iframe>` literais dentro do bloco de código (cerca protege; contrato diz "sem HTML cru") | `packages/contracts/src/notes-doc.ts:740-754,970-978`                                                         | confirmado por exploração |
| SEG-1-12 | Informativo | `SECURITY.md` continua dizendo que excluir é só exclusão lógica, mas a fase 1 tem purga e limpeza automática em 30 dias       | `SECURITY.md:50`                                                                                              | confirmado por leitura    |
| SEG-1-13 | Informativo | Campo multipart `__proto__` continua aceito em silêncio (herdado de SEG-0-13)                                                 | `apps/server/src/routes/files.ts:123-128`                                                                     | confirmado por exploração |

## 3. Achados

### SEG-1-01 (Médio): texto extraído de arquivo e documento de modelo entram no histórico e na exportação em claro

**Descrição.** O caminho padrão de `Core.mutate` grava em `activity_log.before_json`/`after_json` a **linha inteira** da tabela da entidade (`registry.snapshot`). Na fase 0 isso era metadado pequeno; na fase 1 duas tabelas passaram a ter coluna de conteúdo:

- `files.extracted_text`: os primeiros 100 000 caracteres de um `text/plain`, `text/markdown` ou `text/csv` de até 1 MiB (`services/file-type.ts:141-147`). O upload se protege: passa um `snapshot` próprio que troca `extractedText` por `null` (`services/files.ts:249-266`). A **exclusão lógica** (`DELETE /files/:id`) não passa: usa o retrato padrão (`services/files.ts:346-358`), então grava o texto inteiro no `before_json` e de novo no `after_json`.
- `note_templates.content_json`: o documento inteiro do modelo (até 512 KiB) em `create`, `update` e `delete` (`note-templates.ts:176-277`), sempre por `core.mutate` sem retrato próprio.

`GET /api/v1/activity` devolve `before`/`after` sem filtro (`apps/server/src/routes/core.ts` + `packages/contracts/src/activity.ts:50-61`), e a exportação em claro grava todas as tabelas menos `sessions` e `search_docs` (`services/exporter.ts:17-33,74-89`) — portanto `activity_log` vai para o `data.json` legível.

**Como reproduzir** (sonda `seg1-purge-content.mjs`, servidor real em pasta temporária):

1. Enviar `diario.txt` (texto `linha 1\nCONTEUDO-PRIVADO-QUE-DEVERIA-SUMIR-7d1e\nlinha 3`) com `pageId` de uma nota.
2. `DELETE /api/v1/files/<id>` → 200.
3. `GET /api/v1/activity` → a entrada `entityType: "file"`, `action: "delete"` traz
   `before.extractedText: "linha 1\nCONTEUDO-PRIVADO-QUE-DEVERIA-SUMIR-7d1e\nlinha 3"`.
4. Depois de `DELETE /pages/<id>` + `DELETE /pages/<id>/purge` (`pages:1, files:1, blobs:1`), o mesmo `GET /activity` ainda devolve o texto: a nota e o arquivo respondem 404, o conteúdo não.

Um modelo de 435 KiB criado por `POST /templates` faz `GET /activity?limit=20` responder **437 KiB**; depois de `DELETE /templates/<ref>`, **1 307 KiB** (o `create`, o `delete` e os dois retratos). No teto de 100 modelos de 512 KiB, dois retratos por modelo em `limit=100` chegam à casa de 100 MB de resposta.

**Impacto no modelo.** Não há leitura por terceiro: o histórico é do próprio usuário e o banco é cifrado. O problema é a **promessa de exclusão** e o **vazamento para onde o projeto disse que conteúdo não vai**: `SECURITY.md` promete "logs sem conteúdo sensível" e o próprio código de upload comenta que "o texto extraído não entra no histórico". Um diário ou documento de terceiro apagado continua legível na tela de atividade (e em `data.json`, em claro, se a pessoa exportar); a purga da nota não o remove. A resposta sem teto do `/activity` também é um travamento de tela auto-infligido.

**Correção recomendada.**

- Criar um retrato de atividade que **nunca** inclua colunas de conteúdo: por exemplo `core.mutate` receber `contentColumns` por entidade (`files: ['extractedText']`, `note_templates: ['contentJson']`) e tirá-las do `before`/`after` (guardando só tamanho e hash, que bastam para detectar mudança).
- Aplicar o mesmo retrato em `files.delete` e nos três caminhos de `note-templates`.
- Ajustar `sameSnapshot`/`activity.undo` para comparar sem as colunas removidas (senão desfazer a exclusão de um `.txt` passa a dar `409` por diferença falsa).
- Migrar/limpar as linhas já gravadas: um `UPDATE` que remova `extractedText`/`contentJson` de `activity_log` (dado derivado, seguro apagar).

### SEG-1-02 (Baixo): a purga definitiva não apaga o histórico das entidades `file`

**Descrição.** `purgePages` apaga `activity_log` de `page`, `tagging`, `page_move`, `page_trash`, `page_version`, `link` e `reminder` (`pages-content.ts:768-792`), mas nunca de `entityType = 'file'` para os `fileId` que ela apaga no passo 6 (`pages-content.ts:801-832`). O resultado é que, depois de a nota e o arquivo sumirem (`GET /pages` e `GET /files` dão 404, o blob sai do disco), `GET /activity` continua com o `create` e o `delete` do arquivo — nome original, `sha256`, `storageKey`, `mime`, `size` e, por SEG-1-01, o texto extraído.

**Como reproduzir.** A mesma sonda de SEG-1-01, passo 4: `purge` responde `{"pages":1,"files":1,"blobs":1,"links":0}`, a página e o arquivo dão 404, e `GET /activity?limit=100` ainda contém `diario.txt`, o id do arquivo e o texto. O teste S12 existente (`pages-content.test.ts:874`) confere `page`, `child`, `versionId` e o texto do retrato antigo, mas não as entradas de `file`.

**Impacto no modelo.** O mesmo de SEG-1-01, restrito ao arquivo: a exclusão definitiva que a tela promete ("a nota e tudo dentro dela saem do banco") deixa rastro do anexo. O contrato (2.9, passo 4) diz "as linhas de `activity_log` dessas entidades"; o anexo é uma delas.

**Correção recomendada.** Em `purgePages`, depois de decidir quais arquivos serão realmente apagados (o mesmo conjunto de `deletedFiles`), apagar `activity_log` com `entityType = 'file'` e `entityId` nesse conjunto, dentro da transação do passo 4. Manter o histórico dos arquivos que continuam referenciados por outra nota.

### SEG-1-03 (Baixo): criação de página e modelos aceitam `fileId` sem dono e furam o teto de 200 anexos

**Descrição.** O `PATCH /pages/:id/content` valida cada `fileId` do documento contra `files` do usuário (existência e dono) e o teto de 200 anexos distintos (`pages-content.ts:1035-1040`). Os outros caminhos que recebem documento **não** fazem isso:

- `POST /pages` com `doc` (`pages.ts:826-909`): `initialDoc` só passa pelo `editorDocSchema`; não chama `assertFilesOwned` nem confere `MAX_ATTACHMENTS_PER_PAGE`, e também não cria as linhas de `attachments` do documento.
- `POST /templates` e `PATCH /templates/:ref` (`note-templates.ts:176-251`): só `parseDoc`.
- `POST /pages` com `templateRef` copia o documento do modelo (próprio ou embutido) para a página pelo mesmo `create`, sem a validação.

**Como reproduzir** (sonda `seg1-e.mjs`):

```
POST /pages    {"title":"x","doc":{... imageBlock com fileId aleatório ...}}  -> 201
PATCH /pages/<id>/content (o MESMO documento, baseRevision 1)               -> 404 "Arquivo do anexo não encontrado."
POST /pages    (201 imageBlock com 201 fileIds distintos)                   -> 201
POST /templates {"doc":{... imageBlock com fileId aleatório ...}}            -> 201
POST /pages    {"templateRef":"<id do modelo>"}                              -> 201, doc cita o id
```

O teste S3 (`apps/server/src/routes/pages.test.ts:481`) e o de domínio (`pages-content.test.ts:191`) cobrem só o `saveContent`; por isso o critério S3 passa sem cobrir a criação.

**Impacto no modelo.** Hoje, um só usuário: a nota criada fica com referência a um arquivo que não existe ou está apagado — o editor mostra o cartão "indisponível" e o `GET /files/:id` responde 404, sem vazar bytes. O teto de 200 também fica inconsistente (a criação aceita 201; o primeiro `PATCH` recusa com `409` até a pessoa remover um). No caminho multiusuário do ADR 0006, a checagem que falta é de **autorização**: um documento poderia citar o `fileId` de outro cofre, e a trava global de blobs (`fileStillReferenced`, `pages-content.ts:537-574`) passaria a impedir a exclusão definitiva do arquivo do outro usuário. É por isso que a recomendação é corrigir antes do multiusuário.

**Correção recomendada.** Extrair de `saveContent` uma função `assertDocumentFiles(ctx, doc)` (dono + teto) e chamá-la em `PagesService.create`, `NoteTemplatesService.create`/`update` e `createPage`; no `create`, criar as linhas de `attachments` como o `saveContent` faz (ou documentar que só nascem no primeiro salvamento). Aplicar o mesmo teto na criação de modelo, para o documento não ficar impossível de salvar depois.

### SEG-1-04 (Baixo): marca de direção em nome de arquivo chega à tela sem `<bdi>`

**Descrição.** `storedName` remove só `\p{Cc}` (`services/files.ts:100-104`), então `originalName` guarda U+202E e outros `\p{Cf}`. O `safeName` (usado no `Content-Disposition`) remove tudo isso (`file-type.ts:165-189`), mas o editor não usa `safeName`: a tela manda `originalName` para o `resolveFile` (`apps/web/src/pages/notes/page-view.tsx:123`) e o cartão do anexo o escreve com `textContent`, sem `<bdi>` nem `unicode-bidi: isolate` (`packages/editor/src/nodes/file-card.ts:45-53`). O contrato (6.2, item 3) exige "sempre por React, com `<bdi>` no nome original".

**Como reproduzir** (sonda `seg1-bidi.mjs`): enviar `fatura\u202Egnp.exe`. A resposta traz
`originalName` com `202e` e `safeName` `faturagnp.exe`; o `Content-Disposition` está correto
(`filename="faturagnp.exe"`), mas a tela desenha o nome com a marca de direção, que inverte a
ordem visual do trecho seguinte e pode exibir a extensão trocada. O mesmo vale para título de
página, ícone, tag e rótulo de campo (todos usam `\p{Cc}` e não `\p{Cf}` na validação:
`notes.ts:45-61`, `common.ts:79-86`), exibidos como texto puro em vários pontos da interface.

**Impacto no modelo.** Spoofing visual: o arquivo baixado é o de verdade (`safeName`/tipo por
assinatura), mas a pessoa pode achar que está abrindo `.png` quando o nome é `.exe`, ou ler um
título invertido. Não executa nada. É a continuação de SEG-0-13, que a fase 1 deveria ter
fechado.

**Correção recomendada.** Envolver todo nome vindo do servidor em `<bdi>` (ou aplicar
`unicode-bidi: isolate` na classe do cartão e das listas) e, na escrita, recusar `\p{Cf}` nos
campos de exibição que não precisam de ZWJ (nome de arquivo, título, tag, rótulo). Para emoji,
manter U+200D e remover só as marcas de direção (`\u202A-\u202E`, `\u2066-\u2069`).

### Achados informativos (SEG-1-05 a SEG-1-13)

**SEG-1-05 — `blockId` v4 × `isId` v7.** Cenário: criar uma nota pelo editor (o `UniqueID` gera
`crypto.randomUUID()`, v4), inserir um `databaseBlock` e chamar `GET/PUT/POST` de
`/pages/:id/databases/:blockId/...`; a resposta é sempre `400 "Identificador de bloco inválido."`
(`note-databases.ts:236`), embora o documento tenha sido aceito no `PATCH` (`idSchema` aceita
qualquer versão de UUID). Sonda `seg1-ids2.mjs`: três `randomUUID()` → `idSchema: true`,
`isId: false`. Não é vulnerabilidade (falha fechada), mas a função D6 fica inutilizável pelo
editor. Recomendação: uma só definição de id (ou `isId` aceitar as versões 4 e 7, ou
`newBlockId()` gerar v7) e um teste de integração que use o id do editor, não `newId()`.

**SEG-1-06 — `GET /pages/link-targets` ausente.** Cenário: o autocomplete do `[[ ]]` no front
(`apps/web/src/api/notes.ts:169`) chama a rota; ela cai em `/pages/{id}` e responde
`400 target: param, path: id`. Recomendação: registrar a rota estática antes de `/pages/{id}` e
cobrir com teste de contrato. Não há impacto de segurança (não devolve dado).

**SEG-1-07 — grafo sem teto na consulta de vizinhos.** Cenário: 200 páginas com 199 wikilinks
cada (~40 mil vínculos); `graph?pageId=<hub>&depth=2` busca **todos** os vínculos que tocam a
fronteira (`page-links.ts:604-624`) e só depois corta em 500 nós. Medido: 216 ms e ~15 MiB de
heap a mais; cresce com o número de vínculos, não com o teto de nós. Recomendação: `LIMIT` por
consulta (por exemplo `graphEdges + 1`) ou buscar arestas por nó com limite e marcar `truncated`.

**SEG-1-08 — `pageSearchDoc` sem `user_id`.** Cenário: `syncSearch` de uma página lê
`pageContents` só por `pageId` (`entities.ts:29-40`), fora da convenção `scoped()`. Hoje é seguro
porque `pages.id` é único no banco e o `pageId` só vem de linha do próprio usuário; num banco
mesclado ou num bug futuro de reuso de id, a leitura poderia pegar conteúdo alheio.
Recomendação: acrescentar `eq(pageContents.userId, userId)` (o `searchDoc` já recebe o banco; falta
o usuário na assinatura).

**SEG-1-09 — CSP do conteúdo sem `frame-ancestors`.** Cenário: o conteúdo do usuário responde
`sandbox; default-src 'none'`, sem `frame-ancestors 'none'`; quem impede a moldura é só o
`X-Frame-Options: DENY`, que é legado. O teste atual **afirma a ausência** da diretiva
(`files.test.ts:179`). Recomendação: acrescentar `frame-ancestors 'none'` e ajustar o teste;
manter `SAMEORIGIN`/`frame-ancestors 'self'` só no PDF.

**SEG-1-10 — `413` inalcançável.** Cenário: documento acima de 512 KiB no `PATCH` responde `400`
(pelo `editorDocSchema`), não o `413` da tabela 5.1; o pré-cheque `documentBytes` do serviço
(`pages-content.ts:1027-1029`) nunca roda por HTTP. A S4 aceita `413`/`400`, então não bloqueia.
Recomendação: alinhar a tabela 5.1 (dizer `400`) ou fazer a rota medir os bytes antes do Zod e
responder `413`, deixando o teste estrito.

**SEG-1-11 — bloco de código na exportação.** Cenário: um `codeBlock` com
`</script><script>alert(1)</script>` sai literal no `.md`, dentro da cerca; `codeFence` escolhe
uma cerca maior que qualquer sequência de backticks, então CommonMark e GitHub renderizam como
texto, e a resposta é `attachment` com CSP `sandbox`. Ainda assim, o contrato 2.14 diz "nada de
HTML cru no `.md`". Recomendação: escapar `<`/`>` do texto de `codeBlock` como `&lt;`/`&gt;`
(com teste no `docToMarkdown`) ou documentar que o código é literal.

**SEG-1-12 — `SECURITY.md` desatualizado.** Cenário: o documento de riscos ainda diz "Excluir é
exclusão lógica nesta fase" e que a remoção definitiva "entra com a Lixeira na fase 1"; a fase 1
já entrega `DELETE /pages/:id/purge`, `DELETE /pages/trash` e a limpeza automática de 30 dias.
Recomendação: atualizar o risco aceito para falar de purga, do prazo de 30 dias, da exportação em
claro e dos backups de 14 dias (como já faz a tela da Lixeira).

**SEG-1-13 — `__proto__` no multipart.** Cenário: `POST /files` com um campo de texto
`__proto__` é aceito (201), enquanto `constructor` e campo extra dão 400; o valor string não cria
chave nem altera protótipo. Recomendação: montar `fields` com `Object.create(null)` ou
`Object.fromEntries(form.entries())` para que o `strictObject` veja o campo e recuse — herdado de
SEG-0-13.

## 4. S1–S13

| #   | Status  | Cobertura                                                                                                                                                                                                                                                                                         |
| --- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | Coberto | `packages/editor/src/paste.test.tsx:133` (describe S1; `onerror`, `script`, `javascript:`, `<style>`, `img` remoto, `data:`), sonda `sanitizePastedHtml`                                                                                                                                          |
| S2  | Coberto | `packages/contracts/src/notes-doc.test.ts:549` (`javascript:`, `data:`, `vbscript:`, esquema em maiúsculas) e sondas de `safeHref`                                                                                                                                                                |
| S3  | Parcial | `apps/server/src/routes/pages.test.ts:481` e `packages/domain/src/services/pages-content.test.ts:191` cobrem nó desconhecido, `style`, `href` hostil e `fileId` no **PATCH**; a **criação** e os **modelos** não são validados (SEG-1-03)                                                         |
| S4  | Coberto | `apps/server/src/routes/pages.test.ts:534` (profundidade 9 → 400, 5 001 nós → 400, > 512 KiB → 400/413) e `packages/domain/src/services/pages-content.test.ts:249`; sonda: 5001 → 400, profundidade 10 → 400, texto > 300 000 → 400                                                               |
| S5  | Coberto | `apps/server/src/files.test.ts:222` (`</script>`, CRLF, RTL, `..`, `filename*` exato) e sonda com 6 nomes hostis (sem CR/LF no cabeçalho)                                                                                                                                                         |
| S6  | Coberto | `apps/server/src/files.test.ts:142` (GIF+HTML, PDF+HTML, HTML UTF-16, WebM falso → `attachment`) e sonda homóloga                                                                                                                                                                                 |
| S7  | Coberto | `apps/server/src/files.test.ts:160` (SVG com `script`/`onload` → `attachment`, sem dimensões) e `packages/editor/src/nodes/image-block.test.tsx` (SVG nunca vira `<img>`)                                                                                                                         |
| S8  | Coberto | `apps/server/src/files.test.ts:328` (`..`, `%2e%2e`, `%5C`, NUL, UUID maiúsculo → 400/404, sem tocar no disco)                                                                                                                                                                                    |
| S9  | Coberto | `packages/contracts/src/notes-doc.test.ts:769` (título `---\n"x"`, `</script>.png`, link hostil), `packages/domain/src/services/pages-content.test.ts:780` e `apps/server/src/routes/page-export.test.ts:121`; sonda confirma `Content-Disposition` e ausência de `<img>/<svg>/<b>`               |
| S10 | Coberto | `packages/domain/src/services/pages-content.test.ts:393` e `apps/server/src/routes/pages.test.ts:462` (segunda gravação com a mesma `baseRevision` → 409 e nada muda)                                                                                                                             |
| S11 | Coberto | `packages/contracts/src/notes-doc.test.ts:825` (schema recusa `javascript:`, `data:`, `<`, quebra de linha) e `packages/editor/src/nodes/wikilink.test.tsx:108` (texto, nunca HTML)                                                                                                               |
| S12 | Coberto | `packages/domain/src/services/pages-content.test.ts:874` (conteúdo, versões, banco, vínculos, marcações, anexos, blobs, histórico; backup antigo fica) + sonda de **FTS** (a busca deixa de achar o texto) e de **atividade** (que revelou SEG-1-02). Falta asserção de FTS no teste automatizado |
| S13 | Coberto | `apps/server/src/security.test.ts:724` (CSP do contrato, `SAMEORIGIN` só no PDF, `DENY` no resto) e sondas de cabeçalho em todas as rotas novas                                                                                                                                                   |

## 5. CSP e cabeçalhos finais

Decisão da seção 6.5: **não** entrou hash nem `'unsafe-inline'` em `style-src`. O editor é criado
com `injectCSS: false` (`packages/editor/src/note-editor.tsx:184`) e a folha base virou
`editor.css`; `style-src 'self'` continua valendo, e só `style-src-attr` permite o `unsafe-inline`
(necessário aos `--note-image-*` e às medidas do menu). O `security.test.ts` afirma exatamente a
CSP abaixo, não a antiga.

**Documento, API, erros, 404 e estáticos** (`apps/server/src/security.ts:20-23`):

```
default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

**Conteúdo de arquivo do usuário, exceto PDF, e exportação `.md`** (`apps/server/src/routes/files.ts:18`):

```
sandbox; default-src 'none'
```

**Conteúdo de PDF** (`apps/server/src/routes/files.ts:24`, única exceção de moldura):

```
sandbox; default-src 'none'; frame-ancestors 'self'
```

Cabeçalhos que acompanham as respostas novas (verificados em 200, 400, 404, 409 e 413):

| Cabeçalho                      | Valor                                                                  | Onde                                     |
| ------------------------------ | ---------------------------------------------------------------------- | ---------------------------------------- |
| `Content-Security-Policy`      | uma das três acima                                                     | middleware, rota de arquivo e exportação |
| `X-Content-Type-Options`       | `nosniff`                                                              | todo o servidor                          |
| `X-Frame-Options`              | `DENY`; `SAMEORIGIN` só no conteúdo de PDF                             | middleware + rota de arquivo             |
| `Referrer-Policy`              | `no-referrer`                                                          | todo o servidor                          |
| `Cross-Origin-Opener-Policy`   | `same-origin`                                                          | todo o servidor                          |
| `Cross-Origin-Resource-Policy` | `same-origin`                                                          | todo o servidor                          |
| `Permissions-Policy`           | lista fechada com `feature=()`                                         | todo o servidor                          |
| `Cache-Control`                | `no-store` na `/api`; `private, no-store` no conteúdo de arquivo/`.md` | middleware e rotas                       |
| `Content-Disposition`          | `attachment` no `.md`; `inline`/`attachment` por tipo de arquivo       | `routes/files.ts:96-104`                 |

`Content-Disposition` do arquivo e da exportação reusa o mesmo montador RFC 5987; o `filename=`
de reserva só tem ASCII imprimível sem aspas/barra invertida e o `filename*` leva o nome completo
percent-encoded. Nenhuma injeção de cabeçalho foi possível com CRLF, `"`, `;`, RTL ou `..`.

## 6. Risco residual da moldura de PDF (sem `sandbox`)

O `fileBlock` de PDF usa `<iframe>` **sem** o atributo `sandbox` (`packages/editor/src/nodes/pdf-preview.ts:54-61`), porque o spike P1 mostrou que o visualizador nativo do Chrome cai em
`chrome-error` sob qualquer `sandbox`. O que segura a resposta é: `Content-Type: application/pdf`
decidido por magic bytes, `nosniff`, `Content-Disposition: inline`, CSP
`sandbox; default-src 'none'; frame-ancestors 'self'` e `X-Frame-Options: SAMEORIGIN`.

Avaliação: **risco residual baixo, aceito com ressalvas.**

- O documento PDF é servido só para a própria origem (`frame-ancestors 'self'` + `SAMEORIGIN`); uma página de outro host em `127.0.0.1` não consegue embutir e, mesmo que conseguisse, o cookie `SameSite=Strict`/`__Host-` não vai junto.
- Se o `sandbox` da resposta **não** for aplicado pelo visualizador nativo (é o ponto que o spike sugere), o PDF roda numa moldura de mesma origem sem sandbox. O visualizador do Chrome não executa JavaScript de PDF e não carrega sub-recursos do documento; o que sobra é um link/ação de PDF que, clicado, navega a moldura — não a página de cima.
- O risco aumentaria se um dia entrar `pdfjs-dist` ou um visualizador próprio: aí o `sandbox` deixa de ser opcional.
- `<iframe>` sem `allow`/`Permissions-Policy` específica herda a política restritiva do app (câmera, microfone, geolocalização etc. negados por padrão).

Recomendação: manter a decisão documentada e reexercitar o spike a cada versão maior do Chrome;
se o visualizador passar a aceitar `sandbox="allow-same-origin"` (sem scripts), migrar para isso;
não remover `X-Frame-Options: SAMEORIGIN` nem `frame-ancestors 'self'`.

## 7. O que foi atacado e resistiu

Isolamento e IDOR (HTTP e domínio):

- Versão de outra página sob a página A: `GET` e `POST .../restore` dão 404, e A continua na revisão 1.
- Bloco de banco de dados de outra página: `GET fields`, `GET rows`, `PATCH` e `DELETE row` sob A dão 404; a linha de B continua intacta. `blockId` inexistente dá 404; `blockId` fora do formato dá 400.
- `rowId` de B sob o bloco de A não é alcançado (a consulta compõe `user_id + page_id + block_id + row_id`).
- Modelo próprio de outro cofre, `templateRef` inexistente e `parentId` inexistente dão 404; `PATCH`/`DELETE` de modelo embutido dão 403.
- Cofre B (domínio): `pages.get/list`, `pageVersions.get/restore`, `noteDatabases.listFields/listRows/updateRow`, `pageLinks.backlinks/graph`, `files.getMeta`, `noteTemplates.get`, `exportMarkdown`, `saveContent` e `purge` respondem `NotFoundError`; `search` do outro usuário vem vazio e `search.reindex` do outro não indexa nem apaga o índice do dono.
- Página na lixeira: `GET`, `PATCH content`, `export.md`, `backlinks`, `graph?pageId`, `upload pageId` dão 404; versões continuam legíveis (200), mas restaurar/criar versão dão 409.
- Árvore: mover para si mesma, para descendente e `parentId` inexistente dão 409/409/404; o 33º nível é recusado com 409 (limite 32).

S4 e limites:

- 5 001 blocos → 400; profundidade 10 → 400; texto somado > 300 000 → 400; nó desconhecido, `style` no nó, `href javascript:` e `blockId` repetido → 400; > 512 KiB → 400 (ver SEG-1-10); `fileId` inexistente no PATCH → 404; 201 anexos distintos no PATCH → 409 ("máximo 200").
- Documento de 454 KiB com 4 800 nós: `PATCH content` 200 em ~68 ms; `GET /pages/:id` ~8 ms; `GET export.md` ~8 ms; `GET fields` do bloco ~10 ms. Salvar o mesmo documento de novo devolve a mesma revisão e `versionId: null` (caminho de hash igual da R5), em ~35 ms — sem revalidar o vocabulário, mas o documento de entrada continua validado uma vez.
- Upload com `Content-Length` de 60 MiB → 413 antes de ler o corpo.

XSS e conteúdo:

- `PATCH content` recusa nó/atributo fora do vocabulário, `href` `javascript:`/`data:`, `wikilink` com esquema ou `<`/quebra de linha.
- Exportação `.md`: título `---\n"x"` (fora do HTTP, via `docToMarkdown`) fica entre aspas no YAML; título com `<img onerror>`, `</script>`, `"`, `'`, `;` e `%` vai escapado (`&lt;`, `\u003c`) e o `Content-Disposition` vira `b_.md` sem CR/LF; texto, rótulo de campo, célula e nome de anexo passam por escape/percent-encoding; link fora de `safeHref` vira texto.
- Colagem: DOMPurify com lista fechada + parser do ProseMirror (S1); `<img>`, `data:` e `javascript:` não produzem nó nem atributo.
- `wikilink`, `callout`, `imageBlock`, `fileBlock` e `databaseBlock` montam DOM com `textContent`/React e `fileId`/`pageId` só viram URL por `/api/v1/files/<id>` e `/anotacoes/<id>` com `encodeURIComponent`.

Upload e armazenamento:

- HTML, SVG, poliglotas (GIF+HTML, PDF+HTML), HTML em UTF-16 e WebM falso: tipo por assinatura, `attachment`, CSP `sandbox`, `nosniff`, `DENY`; nenhum vira `inline` (exceto PDF, que é `inline` com `SAMEORIGIN`).
- 6 nomes hostis (`..\..\win.ini`, CRLF com `X-Injected`, U+202E, `CON`, `%00`, 600 caracteres): `safeName` saneado, `filename*` correto, nenhum cabeçalho extra.
- Armazenamento só aceita UUID minúsculo e confere o caminho final (`packages/storage/src/disk-file-store.ts:26-38`); `../`, `%2e%2e`, NUL e maiúsculo em `fileId` não tocam o disco.

CSRF, Host, Origin e sessão:

- 12 rotas que alteram (criar página, patch, move, versões, fields, rows, templates, delete, purge, lixeira, arquivo, restore), cada uma sem `X-Cupula-Request`, sem `Origin`, com `Origin` hostil e com `Sec-Fetch-Site: cross-site` → 403; `text/plain` com cabeçalhos válidos → 415; preflight → 403 sem `Access-Control-*`.
- `GET /pages` (lista), `GET /pages/:id` (200 e 404), versões, backlinks, grafo, templates, campos, linhas, meta de arquivo, conteúdo (PNG/PDF) e `export.md`: CSP, `nosniff`, `no-referrer`, COOP, CORP, `Permissions-Policy`, `X-Frame-Options` e `Cache-Control` corretos; só o conteúdo de PDF tem `SAMEORIGIN`.

Purga (S12) e busca:

- Página A com filha B, anexo próprio, citação de C, versão manual, campo+linha de banco, tag e lembrete de bloco: depois de `DELETE` + `purge` (`pages:2, files:1, blobs:1, links:2`), `GET` de A/B/versões/campos dão 404; a busca por dois marcadores exclusivos volta vazia; o backlink de A sumiu de C; o grafo não tem A; o arquivo de A dá 404 e o blob saiu do disco; a tag e o lembrete sumiram; o anexo de C (outra nota) continua 200 e no disco.
- O arquivo citado só por versão de outra página ou por modelo fica protegido por `fileStillReferenced` (conferência global deliberada, documentada em `services/files.ts:127-171`).

Logs e erros:

- `requestLog` grava método, padrão da rota, status, duração e `requestId`; não grava URL crua, query, corpo, cookie nem caminho da pasta. Sonda com marcador no título/corpo, na query de uma rota inexistente, na query de uma rota válida e em id inválido: nenhum marcador nos logs; token de sessão ausente; caminho da pasta ausente.
- JSON malformado → 400 com mensagem fixa, sem repetir o corpo; campo extra → 400 sem repetir a chave; chave de célula hostil → 400 com `path: "values.?"`; erro interno → `Erro interno. Tente de novo.` sem pilha (`apps/server/src/errors.ts:111-155`).
- Violação de integridade/corrupção registrada vira `IntegrityError` controlado, não `SyntaxError` com pilha (`pages-content.ts:265-278`, `page-versions.ts:152-165`).

Grafo e custo por requisição:

- 200 páginas com 199 wikilinks cada (≈ 40 000 vínculos): `graph?depth=1` ~159 ms, `depth=2` ~216 ms, sem filtro ~60 ms, resposta de 214 KiB e Δheap ~15 MiB; `GET /pages?limit=100` ~2 ms. `truncated` respeita 500 nós/2 000 arestas.

## 8. Herdados e riscos aceitos

- **SEG-0-13** continua: campo multipart `__proto__` com valor texto é aceito em silêncio (201), enquanto `constructor` e campo extra dão 400; o valor string não altera protótipo nem fura o `strictObject`, mas a assimetria permanece. Sonda `seg1-proto.mjs`.
- **SEG-0-08** mudou de figura, não sumiu: a purga agora apaga muita coisa (ver seção 7), mas backups antigos, a exportação em claro e o histórico de arquivos (SEG-1-01/02) continuam guardando o que foi "apagado".
- **SEG-0-06**: limite de senha global; inalterado.
- **SEG-0-12**: `npm audit --omit=dev` = 0 vulnerabilidades; `image-size@2.1.0` (novo) e `file-type@22.3.0` leem bytes do usuário, só cabeçalhos, sem decodificar imagem.
- **Desfazer com retrato importado**: `activity.undo` reaplica as colunas do `before` sem revalidar profundidade/ciclo da árvore (`registry.applySnapshot`). Só alcançável por importação adulterada (o import não valida linha a linha), e o dano é local; o `depthOf` transforma ciclo em `409` na próxima escrita. Registrado como risco aceito, não como achado.
- **`GET /activity` sem teto de resposta**: consequência de SEG-1-01; com o retrato corrigido, o tamanho volta a ser o de metadados.

## 9. O que não foi auditado

- **Navegador real**: CSP efetiva, `Sec-Fetch-*` reais, comportamento do visualizador de PDF sob `sandbox` dentro de `<iframe>` sem sandbox, `blob:` do cache de imagem e `unicode-bidi`. As conclusões vêm da especificação, dos cabeçalhos e do spike P1 citado em `pdf-preview.ts`.
- **Decodificação de imagem/PDF/áudio/vídeo** no navegador: o servidor não decodifica imagem (só lê cabeçalho) e não extrai PDF; a superfície é a do próprio navegador.
- **Cofre selado/bloqueado nas rotas novas**: o `sessionGuard` é global e a fase 0 já exercitou 401/423; não repeti o ciclo de bloqueio por inatividade.
- **Concorrência real** entre duas abas salvando, restaurando versão e purgando ao mesmo tempo: a revisão otimista e as transações foram lidas e o teste S10 cobre o caso sequencial; corrida sob carga não foi medida.
- **Importação adulterada** (`data.json`): analisada pelo código (`IMPORT_EXCLUDED_TABLES`) e pelos riscos da fase 0; não foi executada nesta auditoria com um arquivo hostil novo.
- **Firefox/Edge/Safari**, `npm ci` em Linux/macOS e o CI: não executados aqui.

## 10. Sondas e números

| Script (em `%TEMP%\opencode\`)                       | O que cobre                                                                            |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `seg1-a2.mjs`                                        | IDOR, árvore, lixeira, CSRF (12 rotas × 4 variações), cabeçalhos, limites, grafo, logs |
| `seg1-b.mjs`                                         | upload (poliglotas/SVG/nomes hostis), purga completa, custo no teto                    |
| `seg1-c.mjs`                                         | exportação `.md` hostil, `Content-Disposition`, bloco de código                        |
| `seg1-d.mjs` / `seg1-d2.mjs` / `seg1-d3.mjs`         | isolamento por usuário no domínio (15 operações) e reindex                             |
| `seg1-e.mjs`                                         | criação/modelos com `fileId` inexistente e 201 anexos                                  |
| `seg1-bidi.mjs`                                      | U+202E em `originalName`, título e tag                                                 |
| `seg1-extracted.mjs` / `seg1-purge-content.mjs`      | texto extraído no `activity_log` e resíduo depois da purga                             |
| `seg1-template-log.mjs`                              | documento de modelo no `activity_log` e tamanho de `/activity`                         |
| `seg1-graph.mjs`                                     | custo do grafo com 40 000 vínculos                                                     |
| `seg1-ids2.mjs` / `seg1-logs.mjs` / `seg1-proto.mjs` | v4 × v7, logs e `__proto__`                                                            |

Verificação do repositório (14/11/2026; nenhum código foi alterado por esta tarefa, só este documento):

- `npm run typecheck`: sem erros (três projetos do `tsconfig`).
- `npx vitest run packages/editor packages/contracts`: 24 arquivos, 351 testes, todos verdes.
- `npx vitest run`: com o paralelismo padrão, a máquina derrubou workers nativos em execuções diferentes (`page-links.test.ts` exit 134, `routes/pages.test.ts` exit 3221226505, `packages/crypto/src/keystore.test.ts` exit 3221225477) e numa delas houve também 1 falha de teste que não se reproduziu isolada nem nas duas execuções com 4 workers. Os três arquivos passam sozinhos (12, 16 e 41 testes); a causa provável é a carga da máquina (outras pistas em paralelo, 83 workers, argon2/SQLCipher nativos), não asserção. Repetição com `--maxWorkers=4`, duas vezes: **83 arquivos, 1 344 testes, todos verdes**, em 56,99 s e 57,47 s.
- `npx prettier --check docs/seguranca/fase-1.md`: aprovado; `npx eslint docs/seguranca/fase-1.md`: ignorado por não haver configuração para Markdown (0 erros).

## Corre��es aplicadas

Data: 14/11/2026. Feitas pelo agente SEGFIX da fase 1, sem alterar o relat�rio do auditor acima. Verifica��o na raiz: `npm run typecheck` sem erros; `npx eslint` nos arquivos alterados, sem avisos; `npx prettier --write` nos mesmos arquivos; `npx vitest run --maxWorkers=4`: **85 arquivos, 1 375 testes, todos verdes** (61,48 s). N�o houve altera��o de decis�o de contrato: `GET /pages/link-targets`, o `413` de tamanho e o teto de 200 anexos j� estavam em `docs/contratos/fase-1.md`; `blockIdSchema` � um auxiliar interno com a mesma regra de UUID can�nico em min�sculas que o contrato j� descrevia.

### SEG-1-01: conte�do de arquivo e de modelo fora do hist�rico e da exporta��o

- `EntityDefinition.contentColumns` (`packages/domain/src/registry.ts`) marca as colunas que nunca entram no retrato de atividade: `files.extractedText` e `note_templates.contentJson`. `EntityRegistry.snapshot` troca o valor por `<coluna>Bytes` e `<coluna>Sha256`, ent�o o retrato continua compar�vel e detecta mudan�a sem guardar o conte�do. O upload de arquivo passou a omitir `extractedText` do retrato.
- `ActivityService.list` aplica a mesma limpeza ao devolver `before`/`after` e `ExporterService.exportAll` limpa as linhas de `activity_log` antes de gravar o `data.json`: hist�rico gravado antes da corre��o tamb�m n�o reaparece em claro na tela nem na exporta��o. O arquivo e o modelo em si continuam na exporta��o, como dados que s�o.
- Desfazer: exclus�o/restaura��o e altera��o de metadados continuam desfaz�veis; o desfazer da exclus�o de um `.txt` s� precisa de `deletedAt`. Trocar **s� o documento** de um modelo deixou de ser oferecido como desfazer (`undoable: false`), porque sem o conte�do no retrato o desfazer devolveria apenas os metadados e deixaria o documento novo no lugar.
- Testes: `packages/domain/src/services/files.test.ts` (exclus�o de texto n�o leva o texto, segue desfaz�vel, hist�rico antigo � servido sem o texto), `note-templates.test.ts` (create/update/delete sem conte�do no `activity_log`, `undoable` falso na troca de documento) e `packages/domain/src/backup.test.ts` (exporta��o sem o texto do arquivo, do modelo e de uma linha antiga).

### SEG-1-02: a purga apaga o hist�rico dos arquivos que apaga

- `purgePages` decide o conjunto de arquivos sem refer�ncia depois de apagar as linhas de `pages` e, na mesma transa��o que remove cada `files`, apaga `activity_log` com `entity_type = 'file'` e `entity_id` nesse conjunto. Arquivo ainda citado por outra nota continua com linha, blob e hist�rico.
- Teste: `packages/domain/src/services/pages-content.test.ts` (S12) com upload de `diario.txt`, exclus�o l�gica, lixeira e purga: a linha de `files`, o hist�rico `file` e o texto somem.

### SEG-1-03: cria��o de p�gina e modelos validam o documento

- `assertDocumentFileRefs(db, userId, doc)` em `pages-content.ts` � a fun��o �nica do `saveContent`: teto de 200 `fileId` distintos e exist�ncia/dono de cada um. `PagesService.create` (inclusive por `templateRef` e por `doc`) e `NoteTemplatesService.create`/`update` chamam essa fun��o antes de gravar.
- Testes: `note-templates.test.ts` (modelo e p�gina com `fileId` inexistente ? 404; 201 anexos ? 409; PATCH de modelo) e rotas em `apps/server/src/routes/pages.test.ts` e `templates.test.ts`.

### SEG-1-04 (parte do editor): nome do cart�o em `<bdi>`

- `packages/editor/src/nodes/file-card.ts` envolve o nome exibido em `<bdi>`, ent�o U+202E e outras marcas de dire��o n�o invertem a ordem visual do trecho seguinte. A parte das telas (`apps/web`) fica com o outro agente.
- Teste novo: `packages/editor/src/nodes/file-card.test.tsx` com `fatura\u202Egnp.exe`.

### SEG-1-05: `blockId` � validado por schema pr�prio

- `blockIdSchema` em `packages/contracts/src/common.ts`: UUID can�nico em min�sculas, qualquer vers�o. Substitui `idSchema` nos campos de `blockId` de `notes.ts`, `reminders.ts` e `notes-doc.ts`; `note-databases.ts` deixa de usar `isId` (v7) e usa o schema.
- O teste de ponta a ponta `apps/server/src/routes/note-databases.test.ts` passou a gerar todos os `blockId` com `crypto.randomUUID()` (v4), como o editor faz: campos, linhas, PATCH e DELETE deixam de responder 400.

### SEG-1-06: `GET /pages/link-targets`

- `PageLinksService.linkTargets` busca por t�tulo normalizado (`instr` em `pages.title_key`, sem curinga), s� p�ginas vivas do usu�rio, at� 10 itens. A rota est� em `routes/page-links.ts` e � registrada antes de `/pages/{id}` (o m�dulo j� era chamado antes de `registerPageRoutes` em `app.ts`). Entrou em `CONTRACT_ROUTES`.
- Testes: dom�nio (`page-links.test.ts`: busca, teto de 10, lixeira e outro usu�rio) e HTTP (`routes/page-links.test.ts`: 200 com t�tulos, 400 para `q` vazio/longo; a rota n�o cai em `/pages/{id}`).

### SEG-1-07: teto na consulta de vizinhos do grafo

- As consultas de vizinhan�a e de arestas em `page-links.ts` ganharam `limit(LIMITS.graphEdges + 1)` e ordem determin�stica; ao passar de 2 000 linhas a resposta marca `truncated`. O grafo continua limitado a 500 n�s/2 000 arestas.
- Teste: `page-links.test.ts` com um hub e mais de 2 000 v�nculos: a resposta trunca em vez de ler todos.

### SEG-1-08: `pageSearchDoc` filtra por usu�rio

- A leitura de `page_contents` no documento de busca agora comp�e `user_id` al�m de `page_id` (`entities.ts`).
- Teste: `services/services.test.ts` insere uma linha de conte�do de outro usu�rio com o mesmo `page_id`, reindexa e confirma que o marcador alheio n�o entra na busca.

### SEG-1-09: CSP do conte�do do usu�rio com `frame-ancestors 'none'`

- `USER_CONTENT_CSP` virou `sandbox; default-src 'none'; frame-ancestors 'none'`. O PDF continua com `sandbox; default-src 'none'; frame-ancestors 'self'` e `X-Frame-Options: SAMEORIGIN`; o resto segue `DENY`.
- Testes S13 ajustados em `apps/server/src/files.test.ts` (afirmava a aus�ncia da diretiva), `security.test.ts` e `routes/page-export.test.ts`.

### SEG-1-10: documento grande responde 413 de verdade

- `registerPageRoutes` registra um middleware em `/pages/:id/content` que l� o corpo j� cacheado e, quando ele passa de 512 KiB, mede o `doc` com `pageDocumentBytes` antes do Zod; acima do teto responde `PayloadTooLargeError` (413). Abaixo do teto nada muda e o servi�o continua conferindo o tamanho.
- Teste S4 em `apps/server/src/routes/pages.test.ts` agora exige **413** com `payload_too_large` (antes aceitava 400/413). O caso de 5 001 n�s foi ajustado para n�o passar tamb�m do teto de bytes, preservando a asser��o de 400 por n�s.

### SEG-1-11: bloco de c�digo sem HTML cru na exporta��o

- `docToMarkdown` escapa `<` e `>` do texto de `codeBlock` (`&lt;`/`&gt;`) al�m de manter a cerca mais longa que qualquer sequ�ncia de crases do conte�do.
- Teste em `packages/contracts/src/notes-doc.test.ts`: `</script><script>alert(1)</script>` n�o sai literal e o bloco continua cercado.

### SEG-1-13: campo multipart desconhecido vira 400

- `apps/server/src/routes/files.ts` monta os campos com `Object.fromEntries`, que cria propriedade pr�pria para `__proto__`; o `strictObject` do contrato passa a v�-lo e recusa, como j� fazia com `constructor` e campo extra.
- Teste em `apps/server/src/files.test.ts` para `__proto__`, `constructor` e `campoExtra` (todos 400).

### O que ficou de fora

- **SEG-1-12** (`SECURITY.md`): � do coordenador, por instru��o da tarefa.
- **SEG-1-04 nas telas** (`apps/web`): `page-view`, listas, t�tulo, tag e r�tulo continuam com o outro agente.
- **Linhas antigas de `activity_log`**: n�o houve migra��o de dados nem varredura de escrita (a tarefa proibia migra��o nova sem perguntar). O conte�do j� gravado deixa de sair pela API e pela exporta��o porque as duas leituras aplicam a limpeza; a linha cifrada s� desaparece com a purga da entidade ou um `UPDATE` de limpeza, se o coordenador quiser.
- **Navegador real**: a CSP nova e o `unicode-bidi` n�o foram exercitados em Chrome nesta tarefa.
