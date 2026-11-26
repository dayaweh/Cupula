# Auditoria de segurança: fase 9 (Quadro dos Sonhos)

Data: 25/11/2026. Escopo: o código de Sonhos commitado até `2209cb1` (HEAD na hora da auditoria), com a superfície de contratos, banco, domínio, servidor e a inspeção das telas da fase. A árvore tinha alterações em andamento de outras pistas; nenhuma delas foi tocada nem contou como superfície desta auditoria. A superfície principal é:

- `packages/domain/src/dreams/**` (`access.ts`, `horizon.ts`, `status.ts`, `layout.ts`, `today.ts`, `contrast.ts`, `credit.ts`, `revisit.ts`);
- `packages/domain/src/services/{dreams,dream-boards,dream-links,dream-images,dream-mentions,file-refs,files,settings,search,life-areas,reminder-horizon,pages,pages-content,page-versions,note-templates}.ts`;
- `packages/domain/src/external/{openverse,http,parse,types}.ts` e `test-support/dreams-fake-openverse.ts`;
- `packages/contracts/src/{dreams,notes-doc,pages,settings,reminders,goals,projects,travel,life-wheel,activity,search,common}.ts`;
- `packages/db/src/{schema/dreams,export,index}.ts` e `drizzle/0016_dreams.sql`;
- `packages/domain/src/{vault,entities,core}.ts`;
- `apps/server/src/routes/{dreams,dream-boards,dream-images,core,life-wheel,files}.ts` e `apps/server/src/security.ts`;
- as telas em `apps/web/src/pages/dreams` e o cartão da Início (inspeção, sem edição).

Referências: `docs/contratos/fase-9.md` (seções 2.10 a 2.16, 3.3, 5.8, 6.1 a 6.10 e 9.6 inteiras), `SECURITY.md`, `docs/seguranca/fase-8.md` (formato e régua), `docs/adr/0014-cupulas-e-projetos.md`, `docs/adr/0015-mencao-como-vinculo.md`, `docs/adr/0016-viagens-recursos-online-e-repasse.md`, OWASP ASVS nível 2 e OWASP Top 10 adaptados a um app local de um usuário. A pergunta da cúpula da 2.14, o repasse do Openverse da 6.2 e o "nada ao Google/IA" da 6.3/6.7 foram tratados como requisitos de segurança, não só de produto.

Método: leitura do código sem confiar em comentários e ataque pela porta que as rotas chamam (Hono + serviço de domínio + banco temporário real), no molde das auditorias anteriores. Cada teste novo prova um vetor da 9.6 nos arquivos de teste da própria camada: `apps/server/src/routes/dreams-security.test.ts`, `dreams-integration.test.ts`, `dream-images.test.ts`, `apps/server/src/security.test.ts`, `packages/domain/src/external/openverse.test.ts` e os testes de serviço existentes. Nenhuma sonda abriu socket para a internet; o Openverse é o fake injetável do `test-support` (e o cliente real é exercitado com um `fetch` falso em memória), o Google é o servidor falso de loopback e o `network-guard` do Vitest continua valendo. A pasta `data/` do repositório **não** foi tocada e a porta 4317 não foi usada como servidor.

## 1. Resumo

| Severidade  | Quantidade |
| ----------- | ---------- |
| Crítica     | 0          |
| Alta        | 0          |
| Média       | 0          |
| Baixa       | 1          |
| Informativo | 5          |

Veredito de segurança: **pode avançar de fase**. A única baixa (o filtro adulto do Openverse só descartava `mature === true` booleano, e uma resposta hostil ou malformada com `mature: "true"` passava) foi corrigida pela causa, com teste de regressão na fronteira do cliente externo. Nenhum achado crítico, alto ou médio ficou aberto.

O que os testes provam, em resumo: a matriz 404/403 cobre as rotas de sonho, quadro, item, layout, mosaico, ligação, imagem, impacto, realizados, hoje, Trazer de Viagens e o `GET /files/:id`, com sonho/quadro pessoal de outro dono, cúpula alheia, não membro, membro removido e papel abaixo do exigido (`viewer` escrevendo, `editor` apagando quadro ou sonho de outro); a ligação pessoal (meta e lugar) de um membro não aparece para o outro; o arquivo de sonho, fundo e item de cúpula abre para o leitor, mas o arquivo pessoal do outro membro e o anexo de nota continuam 404. O repasse do Openverse só chama o host fixo e os dois caminhos, exige o UUID no cache do mesmo usuário, recusa `..`, barra codificada, UUID inválido e id de outra pessoa sem chamar o cliente, não segue redirecionamento, corta resposta acima de 15 MiB, fecha timeout e rede em 502 e converte o 429 em 502 `rate_limited`. O que sai da máquina é só o termo e o UUID, com `User-Agent` genérico e sem cookie, `Referer` ou `Authorization`; com "Recursos online" desligado há zero requisição; nenhum dado de sonho chega ao Google nem à IA. A CSP não mudou, não cita `api.openverse.org` e mantém `img-src 'self' blob: data:` e `connect-src 'self'`; o repasse responde `nosniff`, `no-store` e CSP `sandbox`. As imagens recusam SVG, HTML, poliglota, MIME mentiroso, 15 MiB, 12 MP, 4 096 px e miniatura acima de 480 px, e o par incompleto é 400. A cópia entre escopos recifra com ids novos, o destino não reaproveita o arquivo da origem e o `viewer` não copia para a cúpula. A menção é recusada fora do escopo da nota e o `POST /links` recusa `mentions` com sonho. A importação de backup recusa escopo trocado, geometria fora da faixa, crédito fora do Openverse e dois principais. Nenhum título, frase, termo, nome de arquivo ou URL aparece no log. As licenças ficam em `cc0`, `by` e `by-sa`, o `mature` é descartado e o crédito vem sempre do cache do servidor, nunca do navegador.

## 2. Tabela de achados

| Id       | Severidade  | Título                                                                                                              | Onde                                                                 | Estado    |
| -------- | ----------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | --------- |
| SEG-9-01 | Baixa       | O filtro adulto só descartava `mature === true`; `mature: "true"` vindo do Openverse passava                        | `packages/domain/src/external/openverse.ts:74`                       | corrigido |
| SEG-9-02 | Informativo | Marcação ativa depois dos primeiros 64 KiB de um raster não é vista pela checagem de poliglota; a resposta é inerte | `packages/domain/src/services/file-type.ts:15-24`; `dream-images.ts` | aceito    |
| SEG-9-03 | Informativo | O `user_id` do arquivo de sonho é quem envia ou copia, não o dono dos dados do escopo (divergência literal da 2.10) | `packages/domain/src/services/dream-images.ts:275-278`               | aceito    |
| SEG-9-04 | Informativo | A busca de cúpula continua sendo por dono dos dados: o membro não acha o sonho ou o quadro do outro no Ctrl+K       | `packages/domain/src/services/search.ts:149-160`                     | aceito    |
| SEG-9-05 | Informativo | A rota do repasse ignora query extra (`?url=…`); o cliente externo recebe só o UUID do cache                        | `apps/server/src/routes/dream-images.ts:171-191`                     | aceito    |
| SEG-9-06 | Informativo | Apagar arquivo de sonho pela rota genérica só alcança quem enviou; o caminho normal é pelo sonho, com desfazer      | `packages/domain/src/services/files.ts:136-235`                      | aceito    |

## 3. Achados

### SEG-9-01 (Baixa): `mature: "true"` passava pelo filtro adulto

**Descrição.** A 2.11 e a 6.8 mandam manter o filtro adulto sempre ligado e descartar resultado com `mature = true`. `toItem` em `external/openverse.ts` só recusava o booleano `true` (`value['mature'] === true`). O cliente então normalizava o item com `mature: false`, e o serviço (`dream-images.ts`) filtrava por esse valor já normalizado. Uma resposta do Openverse com `mature` como texto (`"true"`), número (`1`) ou qualquer valor diferente de `false` era aceita e aparecia na busca. O Openverse é parte do modelo de ameaça da 6.1 ("devolvem JSON, texto e bytes hostis") e o filtro adulto é requisito de produto e de segurança.

**Como reproduzir (antes da correção).** Teste `descarta mature, licença fora da lista, id inválido e corta os textos`, em `packages/domain/src/external/openverse.test.ts`: a resposta mistura `mature: true` e `mature: 'true'` e espera só os itens seguros. Antes, o item com `'true'` sobrevivia e a lista vinha com 3 itens em vez de 2.

**Impacto.** Conteúdo adulto podia ser exibido mesmo com o filtro ligado, dependendo apenas da forma do JSON devolvido pelo serviço externo. Não havia execução de código, escrita nem vazamento de dado do dono; por isso a severidade é baixa.

**Correção.** O campo passou a ser tratado por lista fechada: qualquer valor presente diferente de `false` (booleano) descarta o resultado. `undefined` e `null` seguem aceitos como ausência do campo.

### SEG-9-02 (Informativo): poliglota além dos 64 KiB

**Descrição.** A checagem de marcação ativa de `file-type.ts` olha os primeiros 64 KiB. Um PNG válido com `<!doctype html>` anexado depois desse trecho passa pelo `rasterMimeFromMagic` e pela geometria de `prepareImage`. O arquivo não vira HTML: `GET /files/:id` responde o tipo decidido pelo servidor, `nosniff`, `Content-Disposition` inline só para raster seguro e CSP `sandbox; default-src 'none'`; o repasse do Openverse tem o mesmo tratamento, com `Cache-Control: no-store`. É o mesmo risco aceito das fases 7 e 8.

**Evidência.** `recusa PNG poliglota e MIME mentiroso` (serviço e rota) prova a recusa do poliglota dentro da janela de sniff; `GET /files/:id` e o repasse saem com `nosniff` e CSP `sandbox` (`dream-images.test.ts` e `dreams.test.ts`).

**Recomendação.** Se uma fase futura abrir imagem de terceiro em volume, trocar o sniff por verificação do arquivo inteiro ou re-encode no servidor. Hoje não há caminho de execução.

### SEG-9-03 (Informativo): dono do arquivo é quem envia

**Descrição.** A 2.10 diz que o par de arquivos nasce com `user_id` = dono dos dados do escopo. `dreamImages.upload` grava com `ctx.userId` (quem envia) e `copyPair` com quem copia; em cúpula, o `editor` que envia é o dono do arquivo, mesmo que o sonho pertença a outro membro. A nota da pista B registra a escolha. Não há ganho de ataque: a leitura continua passando pela referência viva e pelo papel (`dreamReferencesFile` + `requireDream`/`requireBoard`), e o arquivo pessoal de um membro não é copiado automaticamente para o escopo compartilhado; "Copiar para…" recifra no destino (2.12). O efeito é operacional: quem apaga o arquivo pela rota genérica é o dono da linha, e o sonho usa exclusão lógica própria.

**Evidência.** `files-cupola.test.ts` (leitor lê os três arquivos de cúpula, não membro 404), `dream-images.test.ts` (upload e cópia no dono de quem envia/copia) e `dreams-security.test.ts` (`o membro lê os três arquivos de cúpula e não lê arquivo pessoal nem anexo de nota`).

**Recomendação.** A pista D registra a divergência no `SECURITY.md`/ADR 0017; uma fase futura pode gravar `user_id` do dono dos dados e uma coluna de autoria.

### SEG-9-04 (Informativo): busca de cúpula por dono dos dados

**Descrição.** `searchIndex.query` filtra por `search_docs.user_id`, e o documento de sonho/quadro é gravado com o `user_id` do dono dos dados. O membro da cúpula consulta com o próprio `user_id` e não acha o sonho nem o quadro do outro, mesmo com `stillVisible` conferindo o papel. É restrição, não vazamento: `stillVisible` para `dream` e `dream_board` resolve a linha viva e o papel, e sonho/quadro apagados saem do resultado.

**Evidência.** `search-dreams.test.ts` (documento com título, frase, tags e horizonte; `stillVisible`), `dreams-integration.test.ts` (`a busca acha sonho e quadro com o escopo do leitor`) e inspeção de `services/search.ts:149-160`.

### SEG-9-05 (Informativo): query extra no repasse é ignorada

**Descrição.** A rota `GET /dreams/openverse/:imageId/thumb` não declara validação de query. Um `?url=https://exemplo.org/x` chega, é ignorado e a resposta continua sendo a miniatura do UUID que está no cache do usuário. O cliente externo recebe apenas `id` e `fullSize`; nenhuma URL, host ou caminho vem do parâmetro. Não é proxy aberto nem SSRF, mas fica registrado que a rota aceita query desconhecida em vez de recusá-la.

**Evidência.** `id de outra pessoa, uuid inválido, travessia e barra codificada não chamam o Openverse`, em `dreams-security.test.ts`: a chamada com `?url=` responde 200 e o fake registra exatamente `{ id, fullSize: false }`, sem URL.

### SEG-9-06 (Informativo): apagar arquivo pela rota genérica

**Descrição.** `GET /files/:id` autoriza leitura por referência de sonho/quadro (`dreamReferencesFile`) e por nota (`page-access`), mas `DELETE /files/:id` usa `minimum = 'write'` e não considera a referência de sonho. Na prática, um `editor` que enviou a imagem de um sonho de cúpula consegue apagá-la pela rota genérica (é o dono da linha), enquanto outro membro recebe 404, e o caminho normal é trocar/apagar a imagem pelo sonho, que faz exclusão lógica com desfazer. Não há escrita em conteúdo alheio nem vazamento.

**Evidência.** `dreams-security.test.ts` (matriz de papéis e arquivos) e `dream-images.test.ts` (upload e cópia por membro); `files.ts` inspeção de `authorizeFile`.

## 4. Testes obrigatórios da 9.6 e do escopo da pista

| Vetor                                                                                                                                | Status  | Evidência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Matriz 404/403 em todas as rotas; sonho/quadro pessoal de outro dono; membro removido; papel abaixo do exigido                       | Coberto | `dreams-security.test.ts`: `todas as rotas com id devolvem 404 e não vazam nada` (25 rotas), `a matriz de papéis do quadro e do sonho` (`viewer` escrevendo 403, `editor` apagando quadro/sonho e trocando principal 403, não membro 404), `membro removido volta a 404 no sonho, no quadro e no arquivo` (leitura, escrita e arquivo 404 depois da remoção), `desfazer o sonho depois de removido da cúpula responde 409 e nada volta` (desfazer revalidado), `a ligação pessoal de outro membro não aparece no sonho de cúpula` (`progress: []`, `links: []`, `realizedSuggestion: null`).                                                                                                                                                                                                                                                                                                                                                                 |
| Ligação pessoal (meta e lugar) invisível; arquivo de sonho, fundo e item abre para o leitor; outra área 404                          | Coberto | `dreams-security.test.ts` (`a ligação pessoal...`, `o membro lê os três arquivos de cúpula e não lê arquivo pessoal nem anexo de nota`), `files-cupola.test.ts` (sonho, fundo e item lidos pelo `viewer`; não membro 404), `dreams.test.ts` (progresso e sugestão só de quem ligou).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| SSRF e proxy aberto: host fixo, dois caminhos, cache do usuário, `..`, barra codificada, UUID inválido, redirect, teto, timeout, 429 | Coberto | `openverse.test.ts`: URL fixa `https://api.openverse.org/v1/images/` com `q`, `license=cc0,by,by-sa`, `mature=false`, `page_size=20`, `page`; `thumb` em `…/<uuid>/thumb/` com `full_size=true` e fallback `compressed=false`; `redirect: 'error'`, `credentials: 'omit'`, `cache: 'no-store'`, `AbortSignal`; `recusa o redirecionamento sem seguir para outro host`; `recusa id inválido, imagem acima de 15 MiB e 429`; `429 vira rate_limited e 500 vira network`; `timeout e falha de rede fecham no código externo certo`. `dream-images.test.ts`: `responde 404 para id desconhecido, de outra pessoa, vencido ou malformado`, `recusa resposta que não é raster, acima do teto ou que falha`; `dreams-security.test.ts`: `id de outra pessoa, uuid inválido, travessia e barra codificada não chamam o Openverse` e `timeout vira 502 timeout e falha de rede vira 502 network`; `dream-images.test.ts`: `o 429 do Openverse vira 502 rate_limited`. |
| Privacidade: só termo e UUID, sem cabeçalho do usuário, `User-Agent` genérico, online desligado = zero requisição, nada ao Google/IA | Coberto | `openverse.test.ts` exige os cabeçalhos exatamente `accept` e `user-agent` (valor `Cupula/0.0 (app local)`) e a URL só com termo/página/licença/filtro; `dream-images.test.ts` `com recursos online desligados a busca e o repasse respondem 409 e o fake não é chamado` e `recusa busca e repasse com online.enabled = false sem chamar o fake`; `dreams-security.test.ts` `sonho, quadro e imagem não geram requisição nem entram no envio` (Google falso conectado: 0 requisição nas escritas e nenhum título, frase, nome de quadro ou arquivo no `sync`); `dreams-integration.test.ts` `sonho, quadro e horizonte não criam evento na agenda`; inspeção: nenhum módulo `dream*` importa `google`, `googleAccounts` ou qualquer cliente de IA, e o app não tem módulo de IA nesta fase.                                                                                                                                                                  |
| CSP: sem mudança, sem host externo em `img-src`/`connect-src`, repasse com `nosniff`, `no-store` e CSP `sandbox`                     | Coberto | `dreams-security.test.ts` `a política entregue não cita o Openverse e mantém as duas diretivas fechadas` (`img-src 'self' blob: data:`, `connect-src 'self'`, nenhuma diretiva com `http(s)`/`ws(s)`); `security.test.ts` `fase 9: a CSP não cita o host do Openverse` (as três CSPs e documento/API/erro/arquivo); `dream-images.test.ts` `repassa miniatura e original só do cache do usuário, com nosniff, no-store e CSP sandbox`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Imagens: poliglota, MIME mentiroso, SVG, HTML, 15 MiB, 12 MP, 4 096 px, miniatura acima de 480 px, par incompleto, órfãos            | Coberto | `dream-images.test.ts`: `recusa arquivo grande, miniatura grande, vazio, SVG, HTML e poliglota`, `recusa imagem acima de 12 MP ou 4096 px e miniatura acima de 480 px`; `dreams-security.test.ts`: `recusa SVG e HTML pelos magic bytes`, `recusa poliglota com marcação ativa depois do PNG`, `recusa a imagem acima de 15 MiB e a miniatura acima de 1 MiB com 413`, `envio sem miniatura, troca com um só arquivo, crédito do navegador e par alheio são recusados`; `file-refs.test.ts` `conta os oito campos de arquivo das tabelas de sonhos`; `dreams.test.ts` cobre troca com exclusão lógica e desfazer.                                                                                                                                                                                                                                                                                                                                            |
| Cópia entre escopos: recifra com ids novos, destino não reaproveita o arquivo, `viewer` não copia                                    | Coberto | `dream-images.test.ts` `recifra o par com ids novos no dono do destino e deixa o original intacto` (blobs diferentes e original intacto), `copia de cúpula para pessoal no dono de quem copiou e exige editor no destino` (`viewer` 403, não membro 404); `dreams.test.ts` `copia entre escopos recifrando os arquivos`, `viewer da cúpula não copia para a cúpula, mas copia para o pessoal`; `dreams-security.test.ts` `a cópia ganha arquivos novos que o leitor abre; o original pessoal segue 404 para ele` (ids novos, `viewer` lê a cópia e não o original, `viewer` 403 no destino, não membro 404).                                                                                                                                                                                                                                                                                                                                                 |
| Menção: nota pessoal não menciona sonho de cúpula e vice-versa; `POST /links` recusa `mentions` com sonho                            | Coberto | `dream-mentions.test.ts`: `nota pessoal recusa sonho de cúpula e não grava o documento`, `nota de cúpula recusa sonho pessoal e sonho de outra cúpula`, `nota de cúpula menciona sonho da mesma cúpula, inclusive de outro membro`; `dreams-security.test.ts` `recusa mentions com sonho e aceita as outras relações` (400 `validation_error` e `related` 201).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Exportação e importação: escopo trocado, geometria fora da faixa, crédito fora do Openverse e dois principais recusados              | Coberto | `packages/db/src/export.test.ts`: `recusa lista fechada, dia irreal, par de arquivos e geometria na importação` (horizonte, status, par, `credit_license` `by-nc`, crédito sem `openverse`, fundo, `is_main`, `x=20001`, `width=39`, `rotation=181`, texto), `recusa dois principais no mesmo escopo na importação` (pessoal e cúpula), `recusa item de sonho de outro escopo e descarta ligação órfã com aviso`; o export/import redondo das 4 tabelas e das linhas de `files` também passa.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Log: nenhum título, frase, termo de busca ou URL                                                                                     | Coberto | `dreams-security.test.ts` `o registro HTTP não carrega o conteúdo do sonho nem o termo do Openverse` (título, frase, termo, título do resultado do Openverse, `exemplo.org` e nome de arquivo fora do log); inspeção: `services/dream*`, `external/openverse.ts` e as rotas de Sonhos não chamam `logger`/`console`; o log de requisição guarda método, template de rota, status, duração e `requestId`, sem query nem corpo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Licenças: só `cc0`, `by`, `by-sa`; `mature` descartado; crédito sempre do cache, nunca do navegador                                  | Coberto | `openverse.test.ts` (licença fora da lista e `mature` booleano e textual descartados), `dream-images.test.ts` `filtra mature e licença fora da lista, corta em 20 e devolve a página` (ids `by`, `cc0`, `by-sa`), `com openverse grava o crédito que está no cache da busca, não o do navegador`; `dreams-security.test.ts` `envio sem miniatura, troca com um só arquivo, crédito do navegador e par alheio são recusados` (campo `credit` no multipart é 400).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

## 5. CSP

Texto exato entregue por `apps/server/src/security.ts` e afirmado pelos testes:

```
default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

- **Sem mudança** em relação à fase 8. O Konva desenha em `<canvas>` e não injeta `<style>`, worker nem `eval`; a exportação usa `blob:`, já liberado em `img-src`.
- `img-src` e `connect-src` continuam fechados: as imagens do Openverse passam pelo repasse da própria origem (`/api/v1/dreams/openverse/...`) e as do cofre por `/api/v1/files/:id`.
- A política **não** cita `api.openverse.org` (nem qualquer outro host externo). O teste da fase 9 varre as três CSPs e as respostas de documento, API, erro, arquivo e busca.
- O repasse sai com `Content-Type` do raster detectado, `nosniff`, `Cache-Control: no-store` e `Content-Security-Policy: sandbox; default-src 'none'`; o arquivo do cofre sai com a CSP de conteúdo do usuário e inline só para raster seguro.

## 6. O que foi atacado e resistiu

### 6.1 Matriz 404 e isolamento por dono/cúpula (6.6)

- Toda leitura/escrita de sonho, quadro e item passa por `dreams/access.ts` (`requireDream`, `requireBoard`, `requireItem`): não membro e membro removido recebem **404**; membro abaixo do papel recebe **403**; sonho/quadro pessoal só abre para o dono. A matriz exercita 25 rotas com id e mais criação, layout, mosaico, Trazer de Viagens, imagem, impacto, realizados e arquivo.
- O membro removido deixa de ler o sonho, o quadro e o arquivo na mesma hora (o teste remove a linha de `cupola_members` e repete as chamadas).
- Desfazer revalidado: `assertUndoDestination` cobre `dream_delete`, `dream_transform`, `dream_board_delete` e `dream_board_layout` com `assertDreamScopeAccess` no papel atual; membro removido que tenta desfazer o próprio sonho recebe **409** e nada volta.
- Filho no pai errado do mesmo dono responde 404: item confere o `board_id` do quadro resolvido; link confere o `dream_id`; `GET /dreams/boards/:boardId/items/:itemId` de outro quadro é 404.
- A ligação pessoal (meta e lugar) de um membro não aparece para o outro: `progress` vem vazio, `links` vem `{ items: [] }` e `realizedSuggestion` é `null`; o dono da ligação vê a linha.
- O arquivo de sonho de cúpula (imagem, miniatura, fundo e item decorativo) abre para o `viewer` por `GET /files/:id`; o arquivo pessoal de outro membro, o anexo de nota pessoal e o arquivo de outra cúpula respondem 404.
- `viewer` não cria nem edita sonho/item/layout/fundo, não realiza e não copia para a cúpula (403); `editor` não apaga quadro, não troca o principal e não apaga sonho de outro membro (403); `owner` faz o que a matriz permite.

### 6.2 SSRF, repasse e proxy aberto (6.2)

- O cliente monta a URL a partir de `EXTERNAL_HOSTS.openverse` e de um UUID validado; nenhuma URL, host, porta ou esquema vem de parâmetro, banco ou resposta. O `imageId` é validado pelo contrato (`idSchema`), de novo pelo serviço (`UUID`) e de novo pelo cliente (`UUID`).
- O repasse só atende UUID presente no cache da busca **do mesmo usuário** nas últimas 24 h; id desconhecido, de outra pessoa, vencido, `mature`, de licença fora da lista, `..`, barra codificada, UUID inválido ou maiúsculo respondem 400/404 **sem chamar o cliente externo**. Uma query extra (`?url=`) é ignorada; o cliente recebe só o UUID e `fullSize`.
- `redirect: 'error'`, `cache: 'no-store'`, `credentials: 'omit'`, `AbortSignal.timeout(8 s)`, `User-Agent` fixo e teto de 256 KiB no JSON e 15 MiB na imagem, com corte por streaming. Resposta não-2xx, redirect, excesso e timeout fecham em `502 network`/`502 timeout`; o 429 vira `502 rate_limited`, sem ecoar a URL.
- O servidor nunca busca `url`, `thumbnail`, `foreign_landing_url` nem `creator_url` da resposta; só o endpoint `/v1/images/<uuid>/thumb/` do próprio Openverse. Se `full_size=true` falha ou redireciona, cai para `compressed=false` e a tela avisa "imagem em resolução menor".
- A fila global de 1 pedido por segundo serializa busca e repasse de todos os usuários; o cache é em memória, com 200 buscas e 24 h, e some ao reiniciar.

### 6.3 Privacidade (6.3)

- O que sai para o Openverse é o termo digitado, a página, o UUID da imagem e o `User-Agent` `Cupula/0.0 (app local)`. Não saem id de usuário, sessão, cookie, `Referer`, `Authorization`, título, frase, imagem enviada ou IP do navegador — o pedido sai do processo local.
- Os cabeçalhos do pedido externo são exatamente `accept` e `user-agent`; o teste do cliente falha se aparecer qualquer outro.
- Com `settings.online.enabled = false`, busca e repasse respondem **409 `invalid_state`** e o fake/cliente externo fica em **0 chamadas**; o cache existente continua legível e as imagens já guardadas continuam sendo servidas por `/files/:id`.
- Nada de sonho vai ao Google: o motor de envio não conhece `dream*`, nenhum módulo de Sonhos importa `google`/`googleAccounts`, e o teste com o servidor falso do Google conectado prova **0 requisição** nas escritas de sonho, quadro e imagem e nenhum título, frase, nome de quadro ou nome de arquivo no `sync`. Nada vai à IA: não há cliente de IA nesta fase e nenhum módulo de Sonhos o importa.
- O log de requisição guarda método, template de rota, status, duração e `requestId`; não guarda query, corpo, id, título, frase, termo, crédito, nome de arquivo ou URL. O log de erro usa mensagem fechada de `DomainError` ou só nome/código de erro inesperado.

### 6.4 Imagens, poliglota e órfãos (6.5)

- Upload: 15 MiB no principal e 1 MiB na miniatura (413 acima), PNG/JPEG/WEBP decididos por magic bytes, raster de até 12 MP e 4 096 px, miniatura de até 480 px; SVG, GIF, AVIF, HTML, poliglota e MIME mentiroso são recusados. O par incompleto é 400 no contrato e no multipart.
- A imagem do Openverse é baixada pelo repasse, decodificada, reduzida e enviada pelo mesmo caminho do upload; o servidor confere de novo os magic bytes, as dimensões e a marcação ativa nos dois arquivos do par.
- Os arquivos são cifrados em AES-256-GCM com AAD do id; `GET /files/:id` responde o tipo do servidor, `nosniff`, `Cache-Control: private, no-store`, CSP de conteúdo do usuário e inline só para raster seguro.
- `fileHasLiveReference` conta os oito campos de arquivo (imagem e miniatura do sonho, foto e miniatura do realizado, fundo e miniatura do quadro, imagem e miniatura do item) e libera a limpeza de órfãos; trocar a imagem é exclusão lógica do par anterior com desfazer.

### 6.5 Cópia entre escopos (2.12)

- "Copiar para…" lê a origem pelo papel de leitura e exige `editor` no destino (403 para `viewer` no destino; 404 para não membro).
- O par é decifrado e cifrado de novo com ids novos no dono do destino; o destino não reaproveita o arquivo da origem (blobs diferentes), e o original pessoal continua privado: o `viewer` da cúpula lê a cópia e recebe 404 no original.
- A cópia não leva ligações, nota nem status realizado e nasce "sonhando".

### 6.6 Menção, nota e busca (2.16)

- O nó `dreamMention` é validado por contrato (UUID e título de uma linha); a nota pessoal só menciona sonho pessoal do dono, a nota de cúpula só menciona sonho da mesma cúpula, e os outros casos respondem 400 sem gravar o documento.
- `POST /links` recusa `relation = 'mentions'` com `targetType = 'dream'` (400); as outras relações continuam aceitas.
- O painel de conexões e o `stillVisible` conferem o escopo e a linha viva.
- A busca de cúpula segue por dono dos dados (SEG-9-04); o `stillVisible` novo já barra sonho/quadro apagado.

### 6.7 Exportação, importação e backup (3.3)

- O backup leva as 4 tabelas e as linhas de `files`; a importação valida dono e escopo (sonho e quadro do mesmo `cupola_id`), listas fechadas, dias reais, faixas de geometria, par de arquivos, crédito só em `openverse`, um principal por escopo e ligação com alvo vivo (ligação órfã é descartada com aviso).
- Uma exportação anterior à fase 9 importa sem criar quadro nem sonho.
- Um arquivo hostil derruba a importação inteira com mensagem fechada, sem citar o dado.

### 6.8 Termos do Openverse e das licenças (6.8)

- Openverse: API pública anônima, 1 pedido por segundo numa fila global, cache de 24 h, `User-Agent` do app, sem raspagem em massa e sem chamada ao provedor original.
- Licenças: só `cc0`, `by` e `by-sa`; a lista fechada é aplicada no cliente, no serviço e no contrato; `mature` é descartado; o crédito guardado vem do cache do servidor, nunca do navegador, e o campo `credit` no multipart é recusado.
- A tela e o PNG exportado mostram o crédito (a exportação é no navegador, sem servidor e sem link público).

## 7. Herdados e riscos aceitos

- **Poliglota depois dos 64 KiB** (SEG-9-02): aceito como raster/octet-stream, com `nosniff` e CSP `sandbox`; sem execução. A recomendação de sniff do arquivo inteiro fica para uma fase que abra imagem de terceiro em volume.
- **Dono do arquivo é quem envia** (SEG-9-03): sem ganho de ataque; a leitura continua pela referência e pelo papel. A D registra a divergência.
- **Busca de cúpula por dono** (SEG-9-04): `searchIndex.query` filtra o `user_id` do dono dos dados; o membro não acha o sonho do outro. Restrição, não vazamento.
- **Query extra ignorada** (SEG-9-05): a rota não recusa `?url=`, mas o cliente só recebe UUID e `fullSize`; não há proxy aberto.
- **Exclusão de arquivo pela rota genérica** (SEG-9-06): o caminho normal é pelo sonho, com desfazer; a rota genérica só alcança a linha de quem envia.
- **Retratos da atividade**: `dream_delete`, `dream_board_delete`, `dream_board_layout` e `dream_transform` guardam título, frase, geometria, ligações e menções necessários ao desfazer, no banco cifrado e na exportação a pedido. Nunca vão para o log.
- **Exportação em claro**: a exportação leva as 4 tabelas, os vínculos e as linhas de `files`; quem exporta assume guardar o arquivo, o mesmo risco aceito das fases 1–8.
- **Multiusuário**: o app é de um usuário; a matriz de cúpula é provada com usuário sintético no mesmo banco (linha em `users` + `cupola_members`, sessão própria no teste). A fase 13.5 troca autenticação, chave e transporte, não a regra de Sonhos.
- **Custo do repasse**: a fila é global e serializa buscas de todos os usuários; o cache é em memória e tem teto. Um único usuário pode ocupar o cache com 200 buscas — é o teto desenhado, não vazamento.

## 8. Fora do escopo de segurança (pendências de implementação)

1. **`apps/web` e `e2e`** são da F7; a inspeção cobriu o uso de `/files/:id` e do repasse nas telas, o canvas sem `<style>` e a ausência de host externo, sem editar as telas. O aceite visual e o "zero requisição externa" do e2e ficam com a F7/Q.
2. **`docs/revisao/fase-9.md`** é da R; esta auditoria não reabre contrato nem mede duplicação.
3. **`docs/medicoes/fase-9.md`** é da M; nenhum número de quadro, biblioteca, layout ou sonho do dia foi medido aqui.
4. **`SECURITY.md`, `PROGRESSO.md` e o ADR 0017** são da D; a linha da fase 9, o `User-Agent`, o host fixo do Openverse e as limitações (SEG-9-02 a SEG-9-06) devem ser atualizados lá.
5. **`scripts` e `seeds`** não foram tocados; a pasta `data/` e a porta 4317 não foram usadas.
6. `apps/server/src/routes/templates.test.ts` espera 7 modelos embutidos e recebe 8 por causa do modelo "Sonho" (2.16, pista B5/F6). É um teste de outra pista e não foi alterado aqui; a falha é de contagem, não de segurança.

## 9. Verificações

Execução em 25/11/2026, com a árvore contendo alterações de outras pistas (não tocadas):

- `npx vitest run apps/server/src/routes/dreams-security.test.ts apps/server/src/routes/dreams-integration.test.ts apps/server/src/routes/dream-images.test.ts packages/domain/src/external/openverse.test.ts packages/domain/src/services/dream-images.test.ts packages/domain/src/services/files-cupola.test.ts apps/server/src/security.test.ts`:
  **7 arquivos, 182 testes, verdes** (21,3 s).
- `npx vitest run packages/domain packages/contracts apps/server`:
  **242 arquivos, 4 032 testes, 3 falhas** — duas em `templates.test.ts` (contagem de modelos embutidos por causa do modelo "Sonho", outra pista; ver 8.6) e uma em `projects-security.test.ts` (`recusa a 1 001ª tarefa...`) que estourou o `testTimeout` de 20 s sob carga e passa isolada (`--testTimeout=60000`, 7 testes verdes). Nenhum arquivo de Sonhos falhou.
- `npx vitest run apps/server/src/routes/dreams-security.test.ts`: **1 arquivo, 20 testes, verdes**.
- `npx tsc -p tsconfig.json --noEmit`: **passou** (nenhum erro em `packages/domain`, `packages/contracts` ou `apps/server`).
- `npx prettier --write` e `npx eslint` nos arquivos alterados: aplicados, sem aviso.
- Nenhum `git add`, `commit`, `stash`, `checkout` ou `reset` foi executado; `data/` não foi tocada e a porta 4317 não foi usada como servidor. Nenhum teste abriu socket fora de loopback; os clientes externos são fakes e o servidor falso do Google é loopback.

## 10. Arquivos lidos

Integralmente ou por trechos relevantes: `docs/contratos/fase-9.md`; `SECURITY.md`; `docs/seguranca/fase-8.md`; `packages/contracts/src/{dreams,common,notes-doc,pages,settings,reminders,goals,projects,travel,life-wheel,activity,search}.ts`; `packages/db/src/{schema/dreams,export,index}.ts` e `drizzle/0016_dreams.sql`; `packages/domain/src/dreams/**`; `packages/domain/src/services/{dreams,dream-boards,dream-links,dream-images,dream-mentions,file-refs,files,settings,search,life-areas,reminder-horizon,pages,pages-content,page-versions,note-templates,exporter}.ts`; `packages/domain/src/external/{openverse,http,parse,types}.ts` e `test-support/dreams-fake-openverse.ts`; `packages/domain/src/{vault,entities,core}.ts`; `apps/server/src/routes/{dreams,dream-boards,dream-images,core,life-wheel,files}.ts`; `apps/server/src/{app,security,errors,test-helpers}.ts`; as telas em `apps/web/src/pages/dreams` e o cartão da Início (nomes e asserções, sem edição).

## 11. Status depois das correções

| Id       | Estado    | Correção / teste                                                                                                                                                                        |
| -------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEG-9-01 | Corrigido | `openverse.ts` trata `mature` por lista fechada (só `false` ou ausente é seguro); teste `descarta mature, licença fora da lista, id inválido e corta os textos` cobre `mature: 'true'`. |
| SEG-9-02 | Aceito    | Risco informativo com `nosniff` + CSP `sandbox`; evidência em `recusa arquivo grande, miniatura grande, vazio, SVG, HTML e poliglota` e no teste de rota de imagens.                    |
| SEG-9-03 | Aceito    | Dono do arquivo é quem envia/copia; leitura pela referência viva e papel; D registra a divergência da 2.10.                                                                             |
| SEG-9-04 | Aceito    | Busca de cúpula por dono dos dados; `stillVisible` já barra sonho/quadro apagados e fora do papel.                                                                                      |
| SEG-9-05 | Aceito    | Query extra é ignorada; o cliente externo só recebe UUID e `fullSize`; teste prova a chamada sem URL.                                                                                   |
| SEG-9-06 | Aceito    | Exclusão genérica de arquivo só alcança a linha de quem envia; o caminho normal é pelo sonho, com desfazer.                                                                             |

Arquivos alterados nesta pista: `docs/seguranca/fase-9.md`; `packages/domain/src/external/openverse.ts`; `packages/domain/src/external/openverse.test.ts`; `apps/server/src/routes/dreams-security.test.ts`; `apps/server/src/routes/dreams-integration.test.ts`; `apps/server/src/security.test.ts`. Nenhum arquivo de outra pista foi alterado.
