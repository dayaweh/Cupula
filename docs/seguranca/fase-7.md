# Auditoria de segurança: fase 7 (Pessoas)

Data: 21/11/2026. Escopo: o código de Pessoas já commitado em `353af73` (HEAD na hora da auditoria),
com a superfície de contratos, banco, domínio, servidor e front da fase. A árvore tinha alterações
em andamento de outras pistas (E5 em `apps/web/src/pages/calendar/**`, M em `scripts/` e
`package.json`, D em `packages/i18n`); nenhuma delas foi tocada nem contou como superfície desta
auditoria. A superfície principal é
`packages/domain/src/people/**`, `services/{people,circles,person-import,person-mentions}.ts`,
`packages/domain/src/{entities,core,registry}.ts`, os acréscimos em
`services/{tasks,events,pages-content,page-versions,search,reminder-horizon,life-areas}.ts` e
`agenda/providers/people.ts`, `apps/server/src/routes/{people,circles,people-import}.ts`, os
acréscimos de `personIds` em `routes/{tasks,events}.ts`, `packages/contracts/src/{people,circles,
people-import,notes-doc}.ts` e as telas em `apps/web/src/pages/people/**` (inspeção, sem edição).

Referências: `docs/contratos/fase-7.md` (seções 2, 4, 5, 6, 9.6 e 9.8 inteiras), `SECURITY.md`,
`docs/seguranca/fase-6.md` (formato e régua), `docs/adr/0014-cupulas-e-projetos.md`, OWASP ASVS
nível 2 e OWASP Top 10 adaptados a um app local de um usuário, com Pessoas sempre pessoal (2.13).

Método: leitura do código sem confiar em comentários e ataque pela porta que as rotas chamam
(serviços de domínio e rotas Hono), com cofres temporários em `os.tmpdir()`, no molde das
auditorias anteriores. Cada teste novo prova um vetor da 9.8 nos arquivos de teste da própria
camada: `apps/server/src/routes/people-security.test.ts` para a fronteira HTTP e os testes de
serviço (`people.test.ts`, `vcard/parse.test.ts` e `people-integration.test.ts`) para o domínio e
o motor do Google. Nenhuma sonda abriu socket; o `network-guard` do `test-support` continua valendo.
A pasta `data/` do repositório **não** foi tocada e a porta 4317 não foi usada.

## 1. Resumo

| Severidade  | Quantidade |
| ----------- | ---------- |
| Crítica     | 0          |
| Alta        | 0          |
| Média       | 0          |
| Baixa       | 4          |
| Informativo | 2          |

Veredito de segurança: **pode avançar de fase**. Os quatro baixos foram corrigidos pela causa,
cada um com teste de regressão na fronteira pública; os dois informativos são limitações
conhecidas e mitigadas, sem caminho de execução, vazamento entre usuários ou escrita sem dono.
Nenhum achado crítico ou alto ficou aberto.

O que os testes provam, em resumo: a matriz de 404 de outro dono cobre pessoa, interação, data,
círculo, foto, nota, tarefa e evento (com `personIds`), os filtros de exportação, o lote de
importação e o `taggings`; a menção só nasce em nota pessoal e o id de outro dono vira texto; o
vCard hostil é recusado ou vira erro de linha fechado; a exportação escapa `\`, `;`, `,` e quebra
de linha e sai como anexo com CSP `sandbox`; a foto decide o tipo por magic bytes e recusa
poliglota, SVG, HTML, GIF, AVIF e MIME mentiroso; nada de Pessoas chega ao Google, nem com evento
espelhado e sincronizado; nenhum nome, e-mail, telefone, data, nota ou caminho de foto aparece no
log; e todos os tetos respondem 400 (entrada), 409 (lista cheia) ou 413 (tamanho).

## 2. Tabela de achados

| Id       | Severidade  | Título                                                                                                                                                                                           | Onde                                                                                                                                        | Estado    |
| -------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| SEG-7-01 | Baixa       | Vínculo `mentions` criado pela rota genérica `/links` numa nota de cúpula aparecia em `GET /people/:id/notes`, nos contadores e no impacto; a rota também aceitava a menção de pessoa do cliente | `packages/domain/src/services/people.ts:826-880,1413-1460,1551-1590`; `services/links.ts:124-176`; `apps/server/src/routes/core.ts:192-206` | corrigido |
| SEG-7-02 | Baixa       | O teto de 5 000 pessoas não era aplicado na criação manual; só a importação o conferia                                                                                                           | `packages/domain/src/services/people.ts:1695-1766,1839`; `services/person-import.ts:489`                                                    | corrigido |
| SEG-7-03 | Baixa       | `QUOTED-PRINTABLE` com quebra de linha literal (`=0A`/`=0D`) era aceito como valor válido, contra a 6.2                                                                                          | `packages/domain/src/people/vcard/parse.ts:122,358-371`                                                                                     | corrigido |
| SEG-7-04 | Baixa       | O parâmetro `TYPE` do vCard não limpava controle nem marca de direção; o rótulo chegava ao banco e à tela                                                                                        | `packages/domain/src/people/vcard/parse.ts:520-537`                                                                                         | corrigido |
| SEG-7-05 | Informativo | Marcação ativa depois dos primeiros 64 KiB de um raster não é vista pela checagem de poliglota; a resposta é inerte                                                                              | `packages/domain/src/services/file-type.ts:15-24`; `services/people.ts:466-492`; `people/vcard/parse.ts:381-387`                            | aceito    |
| SEG-7-06 | Informativo | A exportação não neutraliza fórmula como o CSV da fase 5; o `.vcf` não tem motor de fórmula e o valor sai literal e escapado                                                                     | `packages/domain/src/people/vcard/write.ts:54-62`; `services/person-import.ts:884-907`                                                      | aceito    |

## 3. Achados

### SEG-7-01 (Baixa): menção de cupola criada por `/links` entrava na aba de Pessoas

**Descrição.** A 2.7 e a 6.4 dizem que a menção nasce só em nota pessoal e que uma nota de cúpula
com menção é recusada (400). O caminho do editor cumpre a regra (`pages-content.ts:862-864`), e o
`GET /pages/:id/mentions` devolve lista vazia para nota de cúpula (`person-mentions.ts:330-336`).
O `PeopleService` não repetia a regra: `notesOf`, `countersOf` e `impactOf` liam `links` de
`relation = 'mentions'` e juntavam `pages` só por `id` e `deletedAt`, sem `cupola_id`. A rota
genérica `POST /links` aceita `relation: 'mentions'` (`links.ts:124-176`) e grava a linha com o
dono dos dados da página. O dono da nota de cúpula que criasse esse vínculo via a nota
compartilhada listada em `GET /people/:id/notes`, contada em `counters.mentions/notes` e no
diálogo de exclusão. Não havia leitura de outra pessoa: o alvo do vínculo é validado como pessoa
do chamador e a lista filtra `links.user_id`; o desvio é da fronteira pessoal × cúpula, não de
inquilino.

**Como reproduzir (antes da correção).** Teste
`vínculo de menção numa nota de cúpula não entra nas notas, nos contadores nem no impacto`, em
`apps/server/src/routes/people-security.test.ts`: cria pessoa, cúpula, nota e projeto que a anexa,
faz `POST /links` com `relation: 'mentions'` e lê `GET /people/:id/notes`. Antes, a resposta era
`200` com a nota "Nota compartilhada"; agora é `{ items: [], nextCursor: null }`, e o detalhe e o
impacto contam zero.

**Impacto.** Um conteúdo compartilhado aparecia como se fosse uma menção pessoal, contra a 2.7 e a
2.13, e o diálogo de exclusão contava uma menção que o editor nunca criou. Não havia exposição de
dado de pessoa a outro membro nem HTML/script.

**Correção.** `notesOf`, `countersOf` (menções e notas) e `impactOf` passaram a exigir a página
pessoal viva do próprio dono (`pages.user_id`, `pages.cupola_id is null`, `pages.deleted_at is
null`), o mesmo filtro que `person-mentions.listPersonNotes` já usava. Além disso, o
`POST /links` passou a recusar `relation: 'mentions'` quando uma das pontas é pessoa (400
`validation_error`), então a menção de pessoa só nasce pelo `saveContent`; vínculo `related` e
`mentions` entre páginas (o `[[ ]]` da nota) continuam aceitos. A rota e o contrato genérico de
vínculo não mudaram para os demais tipos.

### SEG-7-02 (Baixa): o teto de 5 000 pessoas faltava na criação manual

**Descrição.** A 6.6 fixa 5 000 pessoas e manda responder 409 ao estourar. A importação conferia
(`person-import.ts:489`), mas `PeopleService.create` inseria sem `assertBelowLimit`. Um cliente
autenticado podia criar além do teto, crescendo lista, busca, agenda e o custo das leituras
agregadas sem o limite de produto.

**Como reproduzir.** Teste `recusa a criação acima do teto de 5 000 pessoas`, em
`packages/domain/src/services/people.test.ts`: prepara as 5 000 linhas e chama `people.create`; a
expectativa é `ConflictError` (409 na rota). Antes, a criação passava.

**Impacto.** Integridade e disponibilidade do próprio cofre (custo crescente de lista, busca e
horizonte), sem vazamento e sem escrita em dado de outro dono.

**Correção.** `create` chama `assertBelowLimit(db, people, ctx.userId, LIMITS.people, …)` dentro da
transação, antes do insert; a mensagem é fechada e não ecoa nome. O teste ficou verde e os tetos
de data (50) e interação (1 000) foram conferidos no mesmo molde no teste
`recusa a 51ª data e a 1.001ª interação`.

### SEG-7-03 (Baixa): quebra de linha literal de QUOTED-PRINTABLE não virava erro de linha

**Descrição.** A 6.2 manda recusar valor com controle literal, "inclusive `\n` fora de escape".
`CONTROL_TEST` excluía `\n` e `\r` de propósito, então um `FN;ENCODING=QUOTED-PRINTABLE:Helena=0APrado`
decodificava para uma quebra real e o cartão continuava válido. O `singleLine` colapsava para
espaço antes de gravar, então não havia injeção de propriedade nem de HTML; o desvio é de
validação e de contrato.

**Como reproduzir.** Testes `marca quebra de linha literal vinda de QUOTED-PRINTABLE como valor
inválido` (`packages/domain/src/people/vcard/parse.test.ts`) e o caso correspondente em
`recusa dobra infinita e 10 MiB + 1, e lê QP/charset malformados sem quebrar`
(`people-security.test.ts`): a prévia responde `200` com `error: 'invalid_value'` e
`include: false`, e o nome exibido fica "Helena Prado". Antes, o erro era `null`.

**Impacto.** Um arquivo hostil entrava na prévia como cartão importável com valor que o contrato
manda recusar. Não havia execução, injeção nem escrita além dos tetos.

**Correção.** `CONTROL_TEST` passou a incluir `\n` e `\r`; a limpeza do texto exibido continua
trocando a quebra por espaço, e o cartão vira erro de linha em vez de ser importado.

### SEG-7-04 (Baixa): `TYPE` do vCard levava controle e marca de direção para o rótulo

**Descrição.** Os valores (`FN`, `EMAIL`, `TEL`, `URL`) passavam por limpeza de controle e bidi,
mas o rótulo vindo de `TYPE` era só `unquote`. Um cartão com `EMAIL;TYPE=tra\x01ba\u202Elho:…`
gravava o rótulo com controle e marca de direção; a tela de contato exibe o rótulo como texto, e
a marca podia inverter visualmente o texto ao lado.

**Como reproduzir.** Teste `limpa caractere de controle e marca de direção do rótulo TYPE`
(`vcard/parse.test.ts`): espera `label: 'trabalho'` e `label: 'celular'`. Antes, vinha
`traba\u202Elho`.

**Impacto.** Spoofing visual e dado sujo no banco; nenhum script, nenhuma leitura de outro dono.

**Correção.** `typeLabel` remove `CONTROL_CHARS` e `BIDI_MARKS` do valor antes de aceitar o rótulo;
se ficar vazio ou acima de 40, cai no próximo ou no rótulo padrão, como antes.

### SEG-7-05 (Informativo): marcação ativa depois de 64 KiB não é vista pelo sniff

**Descrição.** A checagem de poliglota de `file-type.ts` olha os primeiros 64 KiB. Um PNG válido
com `<!doctype html>` anexado **depois** desse trecho passa pelo `detectMime` como `image/png` e
pela validação de geometria de `preparePhoto`; o vCard segue o mesmo desenho no parse. O arquivo
não vira HTML: `GET /files/:id` responde `Content-Type: image/png`, `X-Content-Type-Options:
nosniff`, `Content-Disposition: inline` (raster seguro) e CSP `sandbox; default-src 'none'`, e o
navegador desenha a imagem; não há script, iframe nem origem nova. A mitigação é a mesma da fase 1,
e o custo de varrer 5 MiB com regex a cada upload não se justifica para o ganho marginal.

**Evidência.** `recusa PNG com HTML, SVG, HTML e não serve inline o que não é raster`
(`people-security.test.ts`) prova a recusa do poliglota dentro da janela de sniff; `people.test.ts`
prova os cabeçalhos da resposta raster. O caso com marcação além dos 64 KiB fica registrado como
risco aceito, sem achado de execução.

**Recomendação.** Se a fase 12/13.5 abrir upload de imagem de terceiro em volume, trocar o sniff
por uma verificação do arquivo inteiro ou por re-encode no servidor; hoje não há caminho de
execução.

### SEG-7-06 (Informativo): fórmula no valor exportado

**Descrição.** A exportação `.vcf` escapa `\`, `;`, `,` e quebra de linha e remove controle e bidi
(`write.ts:54-62`), mas não prefixa `=`, `+`, `-` ou `@` como o CSV de Finanças faz. vCard não é
planilha e não tem motor de fórmula; o valor continua texto e não cria propriedade nova. O teste
`exporta fórmula como texto literal, com anexo, nosniff e CSP sandbox` cria `=1+1`, `+55` e
`@soma` e confere que saem literais em `FN`, `ORG` e `NOTE`, que há uma única linha `FN:` e que a
resposta é `attachment` com CSP `sandbox`. A neutralização de fórmula da fase 5 não se aplica.

**Recomendação.** Nenhuma nesta fase; se algum consumidor futuro abrir `.vcf` como planilha, a
decisão passa a ser dele.

## 4. Testes obrigatórios da 6.8 e do escopo da pista

| Item                                                                                                  | Status         | Cobertura                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pessoa, interação, data, círculo, foto e nota de outro dono respondem 404 em toda rota com id         | Coberto        | `people-security.test.ts`: matriz com 34 casos de rota (`GET/PATCH/DELETE` de pessoa, impacto, tarefas, eventos, notas, interações, contato, adiar, cadência, nota, datas, foto), `PATCH/DELETE` de círculo e `PUT /circles/order`, `GET /files/:id` e `/meta`, `DELETE /people/imports/:id`, filtros de exportação, `PUT /taggings`, `PATCH` de tarefa/evento com `personIds`. Usuário de outro cofre (vault separado), todos `404 not_found`. |
| Tarefa e evento com `personIds` de outro dono respondem 404                                           | Coberto        | `POST /tasks`, `POST /events`, `PATCH /tasks/:id` e `PATCH /events/:id` com pessoa alheia: `404 not_found`; `PATCH` de id de tarefa/evento com pessoa alheia também entra na matriz.                                                                                                                                                                                                                                                            |
| Filho no pai errado do mesmo dono responde 404 (interação/data) e nota de outra pessoa 409            | Coberto        | Teste `interação e data de outra pessoa respondem 404, e a nota de outra pessoa responde 409`; o `PATCH /people/:id` com `pageId` já ligado a outra pessoa também responde 409.                                                                                                                                                                                                                                                                 |
| Filtros e busca não confirmam item alheio                                                             | Coberto        | `devolvem lista vazia sem expor o item alheio`: `circleId`, `tagId`, `areaId` e `q` de outro cofre devolvem `200 []`, e `mention-targets` não acha o nome alheio.                                                                                                                                                                                                                                                                               |
| Nota de cúpula recusa menção (400) e não resolve menções                                              | Coberto        | `a nota de cúpula recusa a menção com 400 e não resolve menções` (rota) e `nota de cúpula com menção responde 400 e não grava o documento` (serviço).                                                                                                                                                                                                                                                                                           |
| Documento com `personId` forjado ou de outro dono não cria link; a nota continua salvável             | Coberto        | `menção a id forjado responde 400 e a id de outro cofre vira texto sem link`, `menção a id desconhecido não cria link e a nota continua salvável` e o teste de serviço com id morto/desconhecido/de outro dono.                                                                                                                                                                                                                                 |
| Menção vira texto ao apagar a pessoa e o desfazer religa                                              | Coberto        | `apagar a pessoa deixa a menção como texto e a nota continua salvável`; o serviço `person-mentions.test.ts` cobre o desfazer e a volta do link.                                                                                                                                                                                                                                                                                                 |
| Vínculo genérico não vira menção na aba de Pessoas; `POST /links` recusa pessoa/`mentions` (SEG-7-01) | Coberto        | `vínculo de menção numa nota de cúpula não entra nas notas, nos contadores nem no impacto` (a rota responde 400, `relation: 'related'` e página→página `mentions` continuam 201, e as leituras ficam zeradas) e `POST /links recusa menção de pessoa também em nota pessoal, e o saveContent continua criando`.                                                                                                                                 |
| vCard 2.1, linha gigante, dobra infinita, 2 001 cartões, 10 MiB + 1                                   | Coberto        | `recusa 2.1, linha gigante, cartões demais e foto em data URI ativo` e `recusa dobra infinita e 10 MiB + 1, e lê QP/charset malformados sem quebrar` (413 no corpo de 10 MiB + 1; 409 na dobra acima de 10 000; 409 em 2 001).                                                                                                                                                                                                                  |
| base64 inválido, foto SVG/HTML/600 px e `data:text/html` recusados                                    | Coberto        | O teste hostil cobre `data:text/html`, base64 inválido e `data:image/svg+xml` (foto ignorada `not_image`); o parse cobre 600 px (`too_large`) e não quadrada (`not_square`).                                                                                                                                                                                                                                                                    |
| QUOTED-PRINTABLE e CHARSET malformados não derrubam o cartão                                          | Coberto        | `recusa dobra infinita e 10 MiB + 1, e lê QP/charset malformados sem quebrar` e `lê QUOTED-PRINTABLE e CHARSET malformados sem quebrar o cartão` (teste de parser).                                                                                                                                                                                                                                                                             |
| Campo com controle literal é erro de linha, inclusive quebra de linha literal (SEG-7-03)              | Coberto        | `marca valor com caractere de controle literal`, `marca quebra de linha literal vinda de QUOTED-PRINTABLE como valor inválido` e o caso de rota com `\u0001`.                                                                                                                                                                                                                                                                                   |
| `TYPE` com controle/bidi é limpo (SEG-7-04)                                                           | Coberto        | `limpa caractere de controle e marca de direção do rótulo TYPE`.                                                                                                                                                                                                                                                                                                                                                                                |
| Exportação escapa `\`, `;`, `,` e CRLF e não cria propriedade nova                                    | Coberto        | `a exportação escapa ...` (nome com `\r\nEMAIL:` é 400 na criação e, na escrita, o nome com CRLF vira `\n` escapado, sem linha nova); `write.test.ts` cobre a dobra em 75 octetos e o round-trip.                                                                                                                                                                                                                                               |
| Exportação sai como anexo com nome sanitizado e CSP sandbox; fórmula é literal (SEG-7-06)             | Coberto        | `exporta fórmula como texto literal, com anexo, nosniff e CSP sandbox`.                                                                                                                                                                                                                                                                                                                                                                         |
| Foto poliglota/MIME mentiroso não sobe e não é servida inline                                         | Coberto        | `recusa PNG com HTML, SVG, HTML e não serve inline o que não é raster`, `decide o tipo pelos magic bytes e recusa GIF, AVIF e MIME mentiroso` e `não aceita multipart em rota humana de JSON`; `people.test.ts` confere `image/png`, `nosniff` e CSP na resposta.                                                                                                                                                                               |
| Evento com pessoa sincronizado não leva `attendees`, nome, e-mail, telefone ou data                   | Coberto        | `o evento com pessoa sai sem attendees e sem nome, e-mail ou telefone` (`people-integration.test.ts`, servidor falso): body sem `attendees`, sem `personIds` e sem `Casamento Secreto`; `people` no detalhe do evento continua.                                                                                                                                                                                                                 |
| Criar pessoa com aniversário e data não fala com o Google                                             | Coberto        | `criar a pessoa sozinha não fala com o Google`: pessoa com aniversário e data anual, `countRequests() === 0`.                                                                                                                                                                                                                                                                                                                                   |
| Nenhum nome, e-mail, telefone, data, nota ou caminho de foto no log                                   | Coberto        | `nenhum nome, e-mail, telefone ou nota vai para o log`, agora incluindo círculo e prévia de vCard com nome e e-mail; varredura de `logger.`/`console.` em people/circles/person-import/person-mentions e em `people/**`: nenhum.                                                                                                                                                                                                                |
| Tetos respondem 400/409/413 fechado                                                                   | Coberto        | `recusa listas e números acima do contrato com 400 ou 409` (e-mails, cadência, 21 pessoas na tarefa, 51 no evento, 51 datas, 21 círculos, `limit`), `recusa a criação acima do teto de 5 000 pessoas` e `recusa a 51ª data e a 1.001ª interação`; os tetos de círculo (30), importação (2 000) e exportação (1 000/50 MiB) já eram cobertos por `circles.test.ts` e `person-import.test.ts`.                                                    |
| Prévia de vCard presa a dono e sessão                                                                 | Coberto        | `token de outra sessão do mesmo cofre responde 404` (rota, duas sessões no mesmo cofre) e `prévia de outra sessão ou de outro dono responde 404`, `prévia expirada ... invalid_state` e tetos de prévia no serviço.                                                                                                                                                                                                                             |
| Nada de Pessoas vai à IA                                                                              | Fora de escopo | A fase 7 não tem caminho de IA; nenhum serviço de Pessoas chama provedor. A regra da 6.1 fica para a fase 11.                                                                                                                                                                                                                                                                                                                                   |

## 5. CSP

Texto exato, inalterado em `apps/server/src/security.ts` e afirmado por `security.test.ts`:

```
default-src 'self'; script-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

A fase 7 não injeta `<style>`, `style=` novo nem cor fixa nas telas de Pessoas; o nome e o rótulo
saem como nó de texto (React) e as listas usam `<bdi>`. O arquivo da foto é raster com `nosniff` e
CSP `sandbox`; a exportação `.vcf` sai com `Content-Disposition: attachment` e a mesma CSP de
conteúdo do usuário (`sandbox; default-src 'none'; frame-ancestors 'none'`). `connect-src 'self'`
continua fechado e nenhuma dependência nova entrou na fase.

## 6. O que foi atacado e resistiu

### 6.1 Matriz 404 e isolamento por dono (6.4)

- Toda leitura/escrita de pessoa usa `scoped(people, ctx.userId)`; interação e data são procuradas
  com `personId` + `id` + dono, então o id de outra pessoa não atravessa
  (`people.ts:1268-1288,2453-2558`). Círculo, foto, nota, tarefa, evento, tag e área seguem a
  mesma porta. O teste cobre 34 casos de rota com id alheio e quatro rotas com `personIds` alheio.
- `PUT /circles/order` só aceita ids vivos do dono (`circles.ts:374-399`); a ordem com id alheio é 404.
- A nota ligada exige página pessoal viva, sem outra pessoa e sem projeto
  (`people.ts:964-996`); o teste de filho no pai errado cobre o 409.
- `GET /people/:id/notes` só lê `links` do dono com página pessoal viva, e o cursor não muda o
  filtro. O desfazer da pessoa passa por `assertUndoDestination` (`entities.ts:1040-1147,1625`),
  que confere nota pessoal, área, círculos, tags, foto e filhos do mesmo dono.
- Filtros e busca alheios devolvem lista vazia, sem 404 que confirme existência; o autocomplete da
  menção só varre pessoas vivas do dono.

### 6.2 Menção (2.7/6.4)

- O documento é validado inteiro (`notes-doc`), o nó `personMention` é estrito (UUID + nome 1–120
  de uma linha, sem atributo extra); id forjado é 400.
- `reconcilePersonMentions` resolve pessoa viva do mesmo dono e só então cria/restaura `links`;
  id morto, desconhecido ou de outro dono não gera link e vira texto (`deleted: true` na leitura,
  documento intacto). A nota continua salvando com o nó morto.
- Nota de cúpula com menção é 400 no `saveContent` e `GET /pages/:id/mentions` devolve vazio; o
  caminho genérico de `/links` não cria menção visível em Pessoas depois do SEG-7-01.
- Apagar a pessoa desliga os `links` de menção numa transação e o desfazer religa; o diálogo conta
  menções e notas (impacto) sem vazar conteúdo.

### 6.3 vCard hostil (2.9/6.2)

- Tamanho antes de decodificar: 10 MiB na rota e no serviço (413); 2 000 cartões (409); 200
  propriedades por cartão e linha desdobrada de 10 000 (erro de linha/409 conforme o caso); dobra
  infinita para no teto da linha sem consumir memória além do arquivo.
- Gramática fechada: 3.0/4.0, `BEGIN`/`END` casados, texto fora de cartão recusado; propriedade
  desconhecida ignorada; `PHOTO` só `BASE64`/`data:image/(png|jpeg|webp)`, magic bytes decidem,
  SVG/HTML/poliglota/base64 inválido/600 px/não quadrada são ignorados com motivo; nada de URL
  remota (sem SSRF).
- Controle literal (inclusive quebra de linha de QP) é erro de linha; bidi é removido do valor e
  do `TYPE`; `QUOTED-PRINTABLE` e `CHARSET` malformados não derrubam o cartão.
- A exportação escapa `\`, `;`, `,` e quebra de linha, remove controle/bidi, dobra em 75 octetos
  sem partir UTF-8, sai como anexo com nome fixo sanitizado e CSP `sandbox`; CRLF no nome não cria
  propriedade.

### 6.4 Foto e poliglota (2.10/6.3)

- O tipo é decidido pelos magic bytes; SVG, HTML, GIF, AVIF e MIME mentiroso são 400. A geometria
  exige raster quadrado, 64–512 px e ≤ 40 MP; acima de 5 MiB é 413; o arquivo é cifrado com AAD do
  id e a troca/apagar é soft delete com desfazer.
- A resposta de `GET /files/:id` sai com `image/png`/`image/jpeg`/`image/webp`, `nosniff`,
  `Content-Disposition: inline` e CSP `sandbox`; arquivo de outro dono é 404 (conteúdo e meta).
- O recorte no navegador remove EXIF/GPS de brinde; o servidor não reprocessa imagem e não tem
  dependência nova.

### 6.5 Google (2.8/6.5)

- Participantes nunca viram convidados: o mapa do Google só envia os campos modelados e não tem
  `attendees`; um evento espelhado com pessoa é criado, sincronizado e o servidor falso não recebe
  `attendees`, `personIds`, nome, e-mail, telefone, aniversário ou rótulo de data.
- Criar pessoa (com aniversário e data anual) não faz requisição; importar do Google não cria
  pessoa nem vínculo. A fonte "Pessoas" da agenda é local e não fala com o Google.

### 6.6 Log e tetos (6.1/6.6)

- Nenhum nome, apelido, e-mail, telefone, data, nota, rótulo de círculo ou caminho de foto vai para
  o log; erro de importação cita linha e código fechado, nunca o valor. A varredura de
  `logger.`/`console.` nos arquivos de Pessoas não encontra chamada.
- Os tetos de campos, listas e números estão nos contratos (`strictObject`), repetidos no serviço
  onde a rota pode ser contornada, e respondem 400 (entrada), 409 (lista cheia) ou 413 (tamanho).
  O teto de 5 000 pessoas passou a valer também na criação manual (SEG-7-02).

## 7. Herdados e riscos aceitos

- **Custo agregado do feed (SEG-2-01)** continua; a fonte `people` e o horizonte de Pessoas
  consomem o mesmo orçamento de candidatos.
- **Prévia de vCard em memória**: fechar o cofre, reiniciar ou trocar de sessão perde a prévia e a
  tela pede o arquivo de novo (risco aceito da fase 5, repetido na 2.9). O arquivo não é gravado
  em disco.
- **Exportação em claro**: o `.vcf` é local e a pedido; quem exporta assume guardar o arquivo, o
  mesmo risco aceito das fases 1–6.
- **Foto poliglota além dos 64 KiB (SEG-7-05)**: aceita como raster, servida com `nosniff` e CSP
  `sandbox`; não há execução de HTML. Se a fase 12/13.5 abrir imagem de terceiro em volume, o sniff
  deve cobrir o arquivo inteiro ou haver re-encode no servidor.
- **Retrato da atividade**: `person_delete` e o lote importado levam os dados necessários ao
  desfazer (nome, filhos, ids de vínculo e foto), no banco cifrado e na exportação a pedido. Nunca
  vão para o log.
- **Multiusuário**: o app é de um usuário; o isolamento é provado com usuário sintético/cofre
  separado, sem sessão. A fase 13.5 troca autenticação, chave e transporte, não a regra de Pessoas.

## 8. Fora do escopo de segurança (pendências de implementação)

1. **O comportamento visual do gatilho de menção em nota de cúpula** é da pista E4 e não foi medido
   aqui; a auditoria confirmou o 400 no servidor e a lista vazia em `GET /pages/:id/mentions`.
2. **`SECURITY.md` e `PROGRESSO.md` não foram atualizados** com a linha da fase 7; é pendência da
   pista D. Esta auditoria só podia criar `docs/seguranca/fase-7.md`.
3. **`docs/medicoes/fase-7.md`** é da pista M; nenhum número de custo foi medido aqui.
4. **Nenhum `npm run build`, `npm run e2e` ou suíte inteira** foi rodado, como a tarefa pediu. O
   typecheck e os testes de área estão na seção 9.

## 9. Verificações

Execução em 21/11/2026, com a árvore contendo alterações de outras pistas (não tocadas):

- `npx vitest run packages/domain packages/contracts apps/server`: **174 arquivos, 3 164 testes,
  verdes** (96,8 s na última execução). É a verificação de área pedida pela tarefa.
- `npx vitest run packages/domain/src/services/people.test.ts packages/domain/src/services/circles.test.ts packages/domain/src/services/person-import.test.ts packages/domain/src/services/person-mentions.test.ts packages/domain/src/people apps/server/src/routes/people.test.ts apps/server/src/routes/circles.test.ts apps/server/src/routes/people-import.test.ts apps/server/src/routes/people-security.test.ts apps/server/src/routes/people-integration.test.ts`:
  **16 arquivos, 277 testes, verdes** (19,6 s). Antes das mudanças eram 16 arquivos/262 testes; os
  15 testes novos são os das seções 3 e 4.
- `npx vitest run apps/server/src/routes/people-security.test.ts`: **1 arquivo, 19 testes, verdes**.
- `npx vitest run packages/domain/src/people/vcard/parse.test.ts packages/domain/src/people/vcard/write.test.ts`:
  **2 arquivos, 62 testes, verdes**.
- `npx tsc -p tsconfig.json --noEmit`: **passou** (nenhum erro em `packages/domain`,
  `packages/contracts` ou `apps/server`).
- `npx tsc -p tsconfig.web.json --noEmit`: **passou** (nenhuma tela desta pista foi alterada; as
  alterações em andamento da E5 também compilam no estado atual).
- `npx prettier --write` e `npx eslint` nos seis arquivos alterados: aplicados, sem aviso.
- Nenhum `git add`, `commit`, `stash`, `checkout` ou `reset` foi executado; `data/` não foi tocada e
  a porta 4317 não foi usada.

## 10. Arquivos lidos

Integralmente: `docs/contratos/fase-7.md`; `SECURITY.md`; `docs/seguranca/fase-6.md`;
`packages/contracts/src/{people,circles,people-import,notes-doc,links,tags,life-areas,common}.ts`;
`packages/domain/src/people/**` (todos os módulos e testes);
`packages/domain/src/services/{people,circles,person-import,person-mentions,links,tags,file-type,files,file-refs,pages,pages-content,page-versions,search,reminder-horizon,tasks,events,life-areas}.ts`;
`packages/domain/src/{entities,core,registry}.ts`; `packages/domain/src/agenda/providers/people.ts`;
`packages/domain/src/finance/import/decode.ts`; `packages/db/src/{scope,schema/people}.ts`;
`apps/server/src/routes/{people,circles,people-import,files,core,people-security.test,people.test,people-import.test,people-integration.test}.ts`;
`apps/server/src/{app,security,test-helpers}.ts`.

Consultados por trechos ou busca: `packages/db/src/schema/{agenda,notes,relations}.ts`;
`packages/domain/src/services/{reminders,google-sync-push,page-access}.ts`;
`apps/server/src/routes/{tasks,events,pages,auth}.ts`; `apps/web/src/pages/people/**` (nomes e
asserções, sem edição).

## 11. Status depois das correções

| Id       | Estado    | Correção / teste                                                                                                                                                                                                                                                             |
| -------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEG-7-01 | Corrigido | `PeopleService.notes/counters/impact` passaram a exigir página pessoal viva do dono ao ler menções; `POST /links` recusa `mentions` com pessoa (400). Testes `vínculo de menção numa nota de cúpula ...` e `POST /links recusa menção de pessoa também em nota pessoal ...`. |
| SEG-7-02 | Corrigido | `PeopleService.create` usa `assertBelowLimit(..., LIMITS.people, ...)`; teste de serviço com 5 000 linhas (`recusa a criação acima do teto de 5 000 pessoas`).                                                                                                               |
| SEG-7-03 | Corrigido | `CONTROL_TEST` inclui `\n` e `\r`; testes de parser e de rota com `=0A` (`marca quebra de linha literal ...` e o caso no teste hostil).                                                                                                                                      |
| SEG-7-04 | Corrigido | `typeLabel` remove controle e bidi; teste `limpa caractere de controle e marca de direção do rótulo TYPE`.                                                                                                                                                                   |
| SEG-7-05 | Aceito    | Risco informativo com `nosniff` + CSP `sandbox`; sem ação nesta fase (recomendação registrada).                                                                                                                                                                              |
| SEG-7-06 | Aceito    | Fórmula não se aplica a vCard; teste prova valor literal, escape, anexo e CSP; sem ação.                                                                                                                                                                                     |

Fechamento do último ponto (21/11/2026): o `POST /links` valida no corpo que `relation: 'mentions'`
com pessoa em qualquer ponta é `400 validation_error`; `related` e `mentions` entre páginas
continuam aceitos, e a menção de pessoa segue nascendo só pelo `saveContent`. A recusa fica na
fronteira HTTP (`apps/server/src/routes/core.ts`) porque o serviço `links.create` é usado pelos
seeds internos dos testes de Pessoas que a pista M carrega (`people.test.ts`); nenhuma rota de
cliente chama o serviço sem passar por essa validação. Teste de rota:
`POST /links recusa menção de pessoa também em nota pessoal, e o saveContent continua criando`.

Arquivos alterados nesta pista: `docs/seguranca/fase-7.md`;
`packages/domain/src/services/people.ts` e `people.test.ts`;
`packages/domain/src/people/vcard/parse.ts` e `parse.test.ts`;
`apps/server/src/routes/people-security.test.ts`, `people-integration.test.ts` e `core.ts`.
Nenhum arquivo de outra pista foi alterado.
