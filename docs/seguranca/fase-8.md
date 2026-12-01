# Auditoria de segurança: fase 8 (Viagens)

Data: 22/11/2026. Escopo: o código de Viagens já commitado em `0a47079` (HEAD na hora da auditoria), com a superfície de contratos, banco, domínio, servidor e a inspeção das telas da fase. A árvore tinha alterações em andamento de outras pistas (probes não versionados em `apps/web` e `.tmp-probe/`); nenhuma delas foi tocada nem contou como superfície desta auditoria. A superfície principal é:

- `packages/domain/src/travel/**` (puros, `access.ts` e `status.ts`);
- `packages/domain/src/external/{http,parse,awesomeapi,frankfurter,nominatim,openfreemap,map-rules}.ts`;
- `packages/domain/src/services/{travel-trips,travel-itinerary,travel-reservations,travel-money,travel-places,travel-photos,travel-checklists,travel-companions,travel-geocoding,map-proxy,map-cache,file-type,file-refs,search,finance-transactions,finance-categories,finance-accounts,people}.ts`;
- `packages/domain/src/{entities,core,registry}.ts` e `packages/contracts/src/{travel,travel-money,travel-geo,activity,finance,settings}.ts`;
- `apps/server/src/routes/{travel,travel-reservations,travel-money,travel-places,map,files,people}.ts` e `apps/server/src/security.ts`;
- as telas em `apps/web/src/pages/travel/**` (inspeção, sem edição).

Referências: `docs/contratos/fase-8.md` (seções 2, 3, 4, 5.10, 6 e 9.6/9.8 inteiras), `SECURITY.md`, `docs/seguranca/fase-7.md` (formato e régua), `docs/adr/0014-cupulas-e-projetos.md`, OWASP ASVS nível 2 e OWASP Top 10 adaptados a um app local de um usuário. A pergunta da cúpula da 2.14 e o "nada ao Google" da 2.4 foram tratados como requisitos de segurança, não só de produto.

Método: leitura do código sem confiar em comentários e ataque pela porta que as rotas chamam (Hono + serviço de domínio + banco temporário real), no molde das auditorias anteriores. Cada teste novo prova um vetor da 9.8 nos arquivos de teste da própria camada: `apps/server/src/routes/travel-security.test.ts`, `map.test.ts`, `travel-money.test.ts`, `packages/domain/src/services/{map-proxy,travel-photos}.test.ts` e `packages/domain/src/external/http.test.ts`. Nenhuma sonda abriu socket para a internet; os clientes externos são os fakes do `test-support` e o `network-guard` continua valendo. A pasta `data/` do repositório **não** foi tocada e a porta 4317 não foi usada como servidor.

## 1. Resumo

| Severidade  | Quantidade |
| ----------- | ---------- |
| Crítica     | 0          |
| Alta        | 0          |
| Média       | 1          |
| Baixa       | 2          |
| Informativo | 4          |

Veredito de segurança: **pode avançar de fase**. A única média (desfazer de reserva sem revalidar o papel atual na cúpula) e as duas baixas (busca devolvendo reserva apagada e estilo de mapa aceitando URL absoluta com barra invertida) foram corrigidas pela causa, cada uma com teste de regressão na fronteira pública. Nenhum achado crítico ou alto ficou aberto.

O que os testes provam, em resumo: a matriz 404/403 cobre as rotas de viagem, roteiro, reserva, gasto, foto, checklist, companheiro, orçamento, impacto e mapa, com viagem pessoal de outro dono, cúpula alheia, membro removido, `viewer` escrevendo e `editor` apagando ou trocando a conta padrão; companheiros são pessoais de quem ligou e o outro membro recebe lista vazia; o arquivo de viagem de cúpula abre para o membro por `GET /files/:id`, mas não abre foto de viagem pessoal, de outra cúpula nem anexo de nota; o repasse só fala com os quatro hosts fixos, recusa `z/x/y` fora da faixa, travessia codificada, fonte/sprite/style estranhos, redirecionamento, resposta acima do teto e timeout, e o estilo servido não cita host externo; com "Recursos online" desligado não há nenhuma chamada a cotação, busca ou mapa; a CSP tem `worker-src 'self'` sem `blob:` e `connect-src 'self'`; foto e anexo decidem o tipo pelos bytes e recusam SVG, HTML, poliglota e MIME mentiroso; o estouro de conversão responde 409 sem gravar gasto nem lançamento; o lançamento da viagem é só leitura no Finanças e não nasce pela rota genérica; membro não vê o Finanças do outro; reserva, viagem e item não geram nenhuma requisição ao Google, nem com evento no mesmo dia; e nenhum nome, local, código, valor, taxa, coordenada ou termo de busca aparece no log.

## 2. Tabela de achados

| Id       | Severidade  | Título                                                                                                                                           | Onde                                                                                   | Estado    |
| -------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | --------- |
| SEG-8-01 | Baixa       | `stillVisible` não conferia viagem, reserva e lugar; uma reserva apagada continuava aparecendo no Ctrl+K                                         | `packages/domain/src/services/search.ts:119-181`                                       | corrigido |
| SEG-8-02 | Média       | Desfazer de reserva paga ou excluída não revalidava o papel atual na cúpula; membro removido restaurava a reserva                                | `packages/domain/src/entities.ts:2825-2841`; `services/travel-reservations.ts:439-575` | corrigido |
| SEG-8-03 | Baixa       | A reescrita do estilo descartava `https://` mas deixava passar `https:\\host` e a variante que o parser do navegador normaliza para URL absoluta | `packages/domain/src/services/map-proxy.ts:19-45`                                      | corrigido |
| SEG-8-04 | Informativo | Marcação ativa depois dos primeiros 64 KiB de um raster não é vista pela checagem de poliglota; a resposta é inerte                              | `packages/domain/src/services/file-type.ts:15-24`; `travel-photos.ts:59-82`            | aceito    |
| SEG-8-05 | Informativo | A CSP entregue usa `worker-src 'self'` sem `blob:`, mais restritiva que o texto da 6.4 do contrato                                               | `apps/server/src/security.ts:34-39`                                                    | aceito    |
| SEG-8-06 | Informativo | A busca de viagem de cúpula continua sendo por dono dos dados: o membro não acha a viagem do outro, e `stillVisible` sozinho não muda a consulta | `services/search.ts:154-181`; `packages/db/src/search.ts`                              | aceito    |
| SEG-8-07 | Informativo | Apagar foto de viagem exige `owner` mesmo para a foto enviada pelo próprio `editor`, porque `travel_photos` não guarda o autor                   | `services/travel-photos.ts:280-314`                                                    | aceito    |

## 3. Achados

### SEG-8-01 (Baixa): reserva apagada continuava no Ctrl+K

**Descrição.** A 4.10 do contrato manda `search.ts` conferir, em `stillVisible`, a viagem viva do mesmo dono (ou membro vivo da cúpula), a reserva viva da viagem visível e o lugar vivo do dono. A função cobria apenas página, projeto e pessoa e devolvia `true` para qualquer outro tipo. A viagem apagava o documento no `remove` (`travel-trips.ts:2317-2320`), mas a reserva não: o `remove` da reserva grava atividade com retrato e o `core.mutate` só sincroniza a busca quando não há retrato (`core.ts:107-109`). O documento de `travel_reservation` ficava no índice e `GET /search?q=<código>` devolvia a reserva já apagada. O filtro de `searchIndex.query` é por `user_id`, então o vazamento era do próprio dono; não havia leitura por outro usuário.

**Como reproduzir (antes da correção).** Teste `viagem, reserva e lugar apagados saem do resultado do Ctrl+K`, em `apps/server/src/routes/travel-security.test.ts`: cria viagem, reserva e lugar, confirma que os três aparecem em `GET /search`, apaga na ordem reserva → lugar → viagem e consulta de novo. Antes, a reserva continuava na resposta; agora `GET /search?q=AT77` volta sem o id.

**Impacto.** Dado apagado reaparecia no Ctrl+K e abria um destino que responde 404, contra a 4.10 e a higiene de exclusão lógica. Sem confidencialidade quebrada e sem escrita.

**Correção.** `stillVisible` passou a resolver `travel_trip` (linha viva e `travelRoleOf` não nulo), `travel_reservation` (reserva viva, viagem viva e papel não nulo) e `travel_place` (linha viva do próprio dono por `scoped`). A consulta continua escopada pelo `user_id` do dono dos dados; o caso de cúpula está registrado em SEG-8-06.

### SEG-8-02 (Média): desfazer de reserva não revalidava o papel na cúpula

**Descrição.** A 2.14 manda todo desfazer de viagem em cúpula passar por `assertUndoDestination`: o ator precisa do papel **atual** na cúpula e o destino tem de continuar coerente. O roteiro (`travel_itinerary_move`), a foto, o gasto, a checklist aplicada e a exclusão da viagem tinham caso próprio; `travel_reservation_delete` e `travel_reservation_paid` caíam no `default: return` de `assertUndoDestination`. Os retratos desses dois handlers (`deleteSnapshot` e `paidSnapshot`) leem a reserva **sem** filtrar o dono, então o `snapshot` do desfazer continuava batendo mesmo depois de o ator ser removido da cúpula. O `activity.undo` restaurava a reserva (e, no caso de “pago”, apagava o gasto e o lançamento) com o membro já removido. Ele não conseguia ler a viagem, mas escrevia nela.

**Como reproduzir (antes da correção).** Teste `desfazer a reserva depois de removido da cúpula responde 409 e nada volta`, em `travel-security.test.ts`: dono cria cúpula e viagem; `editor` cria e apaga uma reserva; o dono remove o `editor` da cúpula; o `editor` chama `POST /activity/:id/undo`. Antes, a resposta era `200` e a reserva voltava; agora é `409 conflict` e `GET` da reserva segue `404`.

**Impacto.** Escrita em conteúdo compartilhado depois da revogação de acesso, contra o ADR 0014 e a 2.14. O ator só podia desfazer uma ação que ele mesmo tinha feito antes (não escolhe outra reserva nem lê a viagem), por isso a severidade é média, não alta. No caso de “pago”, o desfazer também mexia no gasto e no lançamento de Finanças.

**Correção.** `assertUndoDestination` ganhou o caso conjunto `travel_reservation_delete`/`travel_reservation_paid`: lê `snapshot.reservation`, exige `tripId` e chama `assertTravelTripAccess(..., 'editor')`, que responde 409 quando a viagem sumiu, quando é pessoal de outro dono ou quando o ator não é mais `editor`/`owner` da cúpula. O retrato e os handlers não mudaram; a recusa é antes de qualquer restauração.

### SEG-8-03 (Baixa): estilo aceitava URL absoluta com barra invertida

**Descrição.** A 6.2 manda descartar do estilo qualquer chave que traga URL absoluta e falhar se a resposta citar host externo. `sanitize` testava `/(?:https?:)?\/\//` no valor cru. `HTTPS://host` era descartado por conter `//`, mas `https:\\host` (barras invertidas) passava. O parser de URL do navegador e do `fetch` trata `\` como `/` em esquemas especiais, então o valor podia virar uma URL externa quando a MapLibre o interpretasse. A CSP (`connect-src 'self'`, `img-src 'self' blob: data:`, `font-src 'self'`) bloquearia a requisição, mas a garantia do contrato ("o estilo servido não cita host externo") ficava furada e dependia só da CSP.

**Como reproduzir (antes da correção).** Teste `descarta URL absoluta com esquema em maiúsculas ou barra invertida`, em `packages/domain/src/services/map-proxy.test.ts`: entrega um estilo com `metadata.note = https:\\evil.example\\nota`, `metadata.icon = HTTPS://evil.example/...` e `sources.openmaptiles.url` absoluto. Antes, `evil.example` sobrevivia no JSON servido; agora o campo é descartado e a atribuição em texto continua.

**Impacto.** Um estilo externo comprometido (ou um cache envenenado) poderia tentar apontar para outro host, sem execução de script e sem saída real por causa da CSP. Baixa.

**Correção.** `sanitize` normaliza `\` para `/` antes do teste (`BACKSLASH`), de modo que `https:\\`, `https://`, `HTTPS://` e `//` são todos descartados; a atribuição em texto (`© OpenFreeMap © OpenStreetMap`) é preservada e o teste exige que ela apareça.

### SEG-8-04 (Informativo): poliglota além dos 64 KiB

**Descrição.** A checagem de marcação ativa de `file-type.ts` olha os primeiros 64 KiB. Um PNG válido com `<!doctype html>` anexado depois desse trecho passa pelo `detectMime` como `image/png` e pela geometria de `preparePhoto`; um anexo de reserva com a mesma forma passa como raster/octet-stream. O arquivo não vira HTML: `GET /files/:id` responde o tipo detectado, `nosniff`, `Content-Disposition: inline` só para raster seguro/PDF e CSP `sandbox; default-src 'none'`; não há script, iframe nem origem nova. É o mesmo risco aceito da fase 7.

**Evidência.** `recusa PNG poliglota e MIME mentiroso` (`packages/domain/src/services/travel-photos.test.ts`) prova a recusa do poliglota dentro da janela de sniff; o teste de rota `anexo SVG, HTML e poliglota ...` prova que o anexo sai como `attachment` com `nosniff` e CSP `sandbox`.

**Recomendação.** Se uma fase futura abrir imagem de terceiro em volume, trocar o sniff por verificação do arquivo inteiro ou re-encode no servidor. Hoje não há caminho de execução.

### SEG-8-05 (Informativo): `worker-src 'self'` sem `blob:`

**Descrição.** A 6.4 do contrato previa `worker-src 'self' blob:` porque a MapLibre montaria o worker a partir de um `Blob`. A pista F5 resolveu o worker por asset (`?url` + `setWorkerUrl`) e a pista C entregou `worker-src 'self'`, sem `blob:`. É mais restritivo que o contrato e o teste de CSP exige essa forma. Não é regressão de segurança; a divergência fica registrada para a pista D atualizar `SECURITY.md`/ADR.

### SEG-8-06 (Informativo): busca de cúpula não acha a viagem de outro membro

**Descrição.** `searchIndex.query` filtra por `search_docs.user_id`, e o documento da viagem é gravado com o `user_id` do dono dos dados. O membro da cúpula consulta com o próprio `user_id` e não vê a viagem do outro, mesmo com `stillVisible` aceitando membro vivo. Não é vazamento (a consulta é mais restritiva); é lacuna funcional do Ctrl+K para cúpula, já anotada como pendência da R/F6. Se a consulta passar a considerar cúpulas, o `stillVisible` novo já cobre viagem, reserva e lugar apagados.

### SEG-8-07 (Informativo): apagar foto exige `owner`

**Descrição.** A 2.14 permite ao `editor` criar/editar conteúdo e reserva ao `owner` apagar foto “de outro”. Como `travel_photos` não guarda quem enviou, o serviço exige `owner` para apagar qualquer foto. É mais restritivo que o contrato (não há caminho para o `editor` apagar a foto alheia nem a própria), sem ganho de ataque. Fica registrado para uma fase futura que acrescente autoria à foto.

## 4. Testes obrigatórios da 9.8 e do escopo da pista

| Vetor                                                                                                        | Status  | Evidência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Matriz 404/403 em todas as rotas; viagem pessoal; companheiros; arquivo de viagem de cúpula                  | Coberto | `travel-security.test.ts`: `viagem pessoal de outro dono responde 404 em todas as rotas com id` (12 rotas), `viewer lê, não escreve e não apaga; editor escreve mas não apaga a viagem`, `papel abaixo do exigido...` (reserva, gasto, foto, checklist, capa, conta, área e criação em cúpula), `membro removido volta a 404`, `companheiros são pessoais...`, `arquivo da viagem de cúpula não abre arquivo de outra viagem nem de outra área`, `id de outro dono responde 404 em viagem, roteiro, reserva, gasto, foto, lugar, modelo e checklist`. |
| SSRF: hosts fixos, `z/x/y`, travessia, `%2e%2e`, barra codificada, redirect, teto, timeout, estilo sem host  | Coberto | `map.test.ts` (`recusa caminho de fora da faixa...`, `recusa travessia codificada, barra codificada e query de host...`, estilo sem `https?`), `map-proxy.test.ts` (estilo reescrito, atribuição, URL com barra invertida), `external/http.test.ts` (host fora da lista, caminho `..`, `//`, URL absoluta, redirect `error`, timeout, teto de resposta), `openfreemap.test.ts` (estilo/tile/glifo/sprite fechados), `nominatim.test.ts` (host/caminho/termo fechados).                                                                                |
| Privacidade: só par, termo e tile; sem cabeçalho do usuário; UA genérico; online desligado = zero requisição | Coberto | `external/http.test.ts` (`User-Agent genérico...` com cabeçalhos exatamente `accept`/`user-agent`, sem cookie/referer/authorization, `redirect`/`credentials`/`cache` e `AbortSignal`); `awesomeapi.test.ts`/`frankfurter.test.ts` (só par e dia); `travel-security.test.ts` `com recursos online desligados...` (rates, refresh, geocode, style, tile, font e sprite respondem 409 e os três fakes têm 0 chamadas).                                                                                                                                  |
| CSP: `worker-src 'self'`, sem `blob:`, `connect-src 'self'` sem host externo                                 | Coberto | `travel-security.test.ts` `libera o worker da própria origem e mantém o connect-src fechado`: exige `worker-src 'self'`, proíbe `worker-src 'self' blob:` e `blob:` em `connect-src`, e varre os quatro hosts (OpenFreeMap, AwesomeAPI, Frankfurter e Nominatim).                                                                                                                                                                                                                                                                                     |
| Arquivos: foto/anexo poliglota, MIME mentiroso, SVG, HTML e tetos                                            | Coberto | `travel-photos.test.ts`: `recusa arquivo grande, raster acima do teto, SVG e HTML`, `recusa PNG poliglota e MIME mentiroso`, `recusa a 201ª foto...`; `travel-security.test.ts` `anexo SVG, HTML e poliglota...` (SVG/HTML/poliglota saem como `attachment`, `nosniff`, CSP `sandbox`; sexto anexo 409; foto poliglota 400); `travel-reservations.test.ts` cobre 50 MiB e sexto anexo; o 10 MiB, 12 MP, 200 fotos e 5 anexos estão nos testes de serviço.                                                                                             |
| Dinheiro: estouro 409, lançamento só leitura, `travelExpenseId` recusado, Finanças entre membros             | Coberto | `travel-money.test.ts`: `estouro de conversão responde 409 sem gravar gasto nem lançamento` (lista e extrato vazios), `o lançamento da viagem é só leitura...` (`PATCH`/`DELETE` 409 com `Edite esse gasto na viagem.` e `details.tripId`, `POST /finance/transactions` com `travelExpenseId` 400); `travel-security.test.ts` `companheiro de outro membro...` (extrato do dono vazio e do pagador com um lançamento).                                                                                                                                |
| Nada vai ao Google: reserva, viagem e item                                                                   | Coberto | `travel-security.test.ts` `viagem, reserva e item do mesmo dia não entram no envio nem geram requisição`: servidor falso do Google, evento conectado e sincronizado, viagem + reserva + item no mesmo dia; as escritas de viagem fazem 0 requisição, `sync` não leva `travel`, nome, local, código, número de voo nem `travelId`, e o evento remoto continua só com “Consulta”.                                                                                                                                                                       |
| Log sem dado de viagem, código ou termo de busca                                                             | Coberto | `travel-security.test.ts` `nenhum nome, local, código, valor, taxa, coordenada ou termo de busca vai para o log`: varre nome da viagem, item, local, reserva, código, descrição, termo de busca, taxa e centavos no `logs`; `travel-integration.test.ts` também confere `Lisboa`/`ABC123`. Varredura de `logger.`/`console.` em `services/travel-*`, `external/*`, `map-*` e nas rotas não encontra chamada.                                                                                                                                          |
| Termos: Nominatim 1/s, cache e sem autocompletar; OpenFreeMap                                                | Coberto | `travel-geocoding.test.ts` (fila global de 1 s com relógio injetado, pedidos simultâneos em série, cache de 30 dias por consulta normalizada, teto de 500, entrada fechada, offline); `map.test.ts` (segunda busca idêntica não chama o cliente); `map-proxy.test.ts` (atribuição em texto preservada); `apps/web/.../globe-view.test.tsx` (links de atribuição © OpenFreeMap/© OpenStreetMap, da F5, inspeção).                                                                                                                                      |
| Isolamento por `user_id`/cúpula em toda leitura/escrita                                                      | Coberto | A matriz acima, mais `desfazer a reserva depois de removido da cúpula responde 409` (undo revalidado), `companheiros são pessoais`, e os testes de serviço de acesso/papel já existentes (`travel-trips.test.ts`, `travel-photos.test.ts`, `travel-reservations.test.ts`, `travel-money.test.ts`).                                                                                                                                                                                                                                                    |

## 5. CSP

Texto exato entregue por `apps/server/src/security.ts` e afirmado pelos testes:

```
default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

- `worker-src 'self'` é a única diretiva nova; **não** há `blob:` (SEG-8-05) e `child-src` não voltou.
- `connect-src 'self'` continua fechado: estilo, tiles, glifos, sprites, cotação e busca passam pelo próprio app.
- O tile, o glifo e o sprite saem com `nosniff` e CSP de conteúdo do usuário (`sandbox; default-src 'none'; frame-ancestors 'none'`). O estilo é JSON e não é emoldurável.
- O CSS da MapLibre entra pelo bundle; a tela do globo não injeta `<style>` (F5). O `<style>` vazio do FullCalendar continua coberto pelo hash.
- A política não cita `openfreemap.org`, `economia.awesomeapi.com.br`, `api.frankfurter.app` nem `nominatim.openstreetmap.org`.

## 6. O que foi atacado e resistiu

### 6.1 Matriz 404 e isolamento por dono/cúpula (6.6)

- Toda leitura/escrita de viagem passa por `requireTrip`/`loadTripFor*` (`travel/access.ts`): não-membro e membro removido recebem 404, membro abaixo do papel recebe 403, e viagem pessoal só abre para o dono. A viagem pessoal de outro cofre responde 404 nas 12 rotas exercitadas, inclusive `impact`, `map`, `itinerary`, `reservations`, `expenses`, `photos`, `checklists`, `companions` e `budget`.
- Filho no pai errado do mesmo dono responde 404: item, reserva, gasto, foto, checklist e anexo sempre conferem o `trip_id` da viagem resolvida.
- Companheiros: a linha tem `user_id` de quem ligou; a lista e o detalhe filtram por ele. O outro membro recebe `[]` e não remove nem liga pessoa alheia (404). O detalhe da pessoa usa `people.trips` com o mesmo `scoped`.
- Cúpula: `PATCH` com `cupolaId` diferente responde 409 (sem mover viagem nesta fase); `editor` não troca `defaultAccountId` (403); `viewer` não cria viagem em cúpula (403); `editor` não apaga a viagem (403).
- O arquivo de viagem de cúpula é servido ao membro por `GET /files/:id`, mas o caminho de viagem só considera viagens de cúpula visíveis ao chamador, e só arquivos referenciados por aquela viagem (galeria, capa e anexo de reserva). Foto de viagem pessoal, foto de outra cúpula e anexo de nota do dono respondem 404. O mesmo `GET` para um não-membro segue 404.
- Desfazer revalidado: reserva excluída ou paga agora exige o papel atual (SEG-8-02); viagem apagada, foto, gasto, checklist aplicada e movimento de roteiro já tinham caso próprio e `assertTravelTripAccess`.

### 6.2 SSRF, repasse e geocodificação (6.2)

- Os quatro clientes montam a URL a partir de um host constante e de peças validadas; nenhuma URL, host, porta ou esquema vem de parâmetro, banco ou resposta. `fetchBytes` recusa host fora da lista e caminho com URL absoluta, `//`, `..`, `.`, barra invertida, `?`, `#`, controle ou espaço.
- `z ≤ 14`, `x/y` dentro de `2^z`; `fontstack` em `[A-Za-z0-9 _,-]{1,64}`; `range` em blocos de 256 até 512; `sprite` em `basic`/`basic@2x`; `style` em `liberty`/`bright`/`positron`; moeda na lista fechada e dia real. Fora disso é 400 antes de qualquer `fetch`; a rota confirma 0 chamadas ao fake.
- `redirect: 'error'`, `cache: 'no-store'`, `credentials: 'omit'`, `AbortSignal.timeout(8 s)`, `User-Agent` fixo e teto por tipo (tile/glifo 512 KiB; estilo/sprite 2 MiB) com corte por streaming. Resposta não-2xx, redirect, corpo acima do teto e timeout fecham em `502 network`/`502 timeout`, sem ecoar a URL.
- O estilo é reconstruído: `sources.*.tiles`, `glyphs` e `sprite` apontam para `/api/v1/map/...`; chaves desconhecidas com URL absoluta (inclusive `\`) são descartadas; `attribution` em texto é preservada. O teste de rota exige ausência de `https?:`/host e o teste de serviço entrega a variante com barra invertida.
- O cache de mapas usa nome derivado de SHA-256 da chave (sem caminho do usuário), teto de 256 MiB, TTL de 30 dias e LRU; em teste recusa pasta relativa e a pasta `data/` do repositório. A geocodificação tem fila global de 1/s, cache de 30 dias por consulta normalizada, teto de 500 entradas e nenhum autocompletar no servidor.

### 6.3 Privacidade (6.3)

- AwesomeAPI recebe só o par e a quantidade de dias; Frankfurter, o par e a data; Nominatim, o texto digitado e parâmetros fixos (`format`, `addressdetails`, `limit`); OpenFreeMap, o z/x/y, o estilo, a fonte/faixa e o sprite. Nenhum id, nome, valor, local, coordenada de viagem, sessão ou IP do navegador sai do processo.
- Os pedidos externos não levam cookie, `Referer` ou `Authorization`; o único `User-Agent` é `Cupula/0.0 (app local)`; `credentials: 'omit'`. O teste de cabeçalhos exige exatamente `accept` e `user-agent`.
- Com `settings.online.enabled = false`, cotação, atualização de cotação, busca, estilo, tile, glifo e sprite respondem 409 `invalid_state` e os três clientes ficam em 0 chamadas. O cache existente continua legível e o gasto em moeda estrangeira exige taxa manual.
- Os resultados do Nominatim são lidos com campos fechados, texto cortado no teto, `country_code` na lista e coordenadas na faixa; o termo é limpo de controle e `<`/`>`.

### 6.4 Fotos, anexos e poliglota (6.5)

- Foto: 10 MiB, PNG/JPEG/WEBP decididos por magic bytes, raster de até 12 MP e 4096 px, recusa de SVG, GIF, AVIF, HTML, poliglota e MIME mentiroso; cifra AES-256-GCM com AAD do id; `GET /files/:id` responde `image/*` com `nosniff`, `Content-Disposition` inline só para raster seguro e CSP `sandbox`.
- Anexo: 50 MiB, 5 por reserva, tipo pelos magic bytes, cifrado; SVG, HTML e poliglota são servidos como `attachment` com `nosniff` e CSP `sandbox`; o sexto anexo responde 409 e o arquivo vazio 400.
- A limpeza de órfãos conta `travel_photos.file_id` e `travel_trips.cover_file_id` como referência viva; apagar foto/capa é exclusão lógica com desfazer.

### 6.5 Dinheiro e Finanças (2.7/6.6)

- Toda conversão passa por `travel/money.ts`/`convertToBrlCents`, com inteiros seguros; estourar responde 409 sem gravar gasto nem lançamento. A entrada é `strictObject` e recusa campo calculado.
- O lançamento espelho tem `travel_expense_id`; `PATCH`/`DELETE` genéricos respondem 409 com `Edite esse gasto na viagem.` e `details.tripId`; `POST /finance/transactions` recusa `travelExpenseId` (400); o `moveTo` de categoria recusa tirar um lançamento de viagem da árvore “Viagem”; apagar conta com gasto responde 409 com a contagem.
- O gasto de um membro usa a conta e a árvore “Viagem” do próprio pagador, e o lançamento nasce com `user_id = paid_by_user_id`; o extrato é `scoped`, então o outro membro não vê o Finanças dele, mas o orçamento soma todos e mostra “quem pagou”.

### 6.6 Google, IA e log (6.4/6.7)

- Nenhuma tabela `travel_*` é lida pelo motor de envio. O teste de integração conecta o Google falso, cria evento e, no mesmo dia, viagem, reserva e item; as escritas de viagem fazem **zero** requisição, e o `sync` não leva dado de viagem no caminho nem no corpo. O evento remoto continua só com o título do evento.
- Nada de viagem vai à IA nesta fase; não há chamada de provedor no código de Viagens.
- O log de requisição guarda método, template de rota, status, duração e `requestId`; não guarda query, corpo, id ou termo. O log de erro usa mensagem fechada de `DomainError` ou só nome/código de erro inesperado (`sanitizeError`). Nome, local, código, valor, taxa, coordenada e termo ficam fora. `travel-*`, `external/*`, `map-*` e as rotas de viagem não chamam `logger`/`console`.

### 6.7 Termos de uso (6.8)

- Nominatim: 1 pedido por segundo numa fila global, 5 resultados, cache de 30 dias por consulta normalizada, `User-Agent` identificando o app, sem autocompletar e sem geocodificação reversa; a rota só aceita `q` (Enter). Nenhum teste chama o serviço real.
- OpenFreeMap: tiles públicos com cache local de 256 MiB e TTL de 30 dias, servidos por repasse; a atribuição “© OpenFreeMap © OpenStreetMap” aparece em texto com link no globo (F5) e a atribuição vinda no estilo é preservada quando é texto. O app não redistribui tiles nem os usa fora das telas de viagem.
- Natural Earth 110m é domínio público e o GeoJSON é um asset versionado; `GET /travel/world` serve sem rede.

## 7. Herdados e riscos aceitos

- **Poliglota depois dos 64 KiB** (SEG-8-04): aceito como raster/octet-stream, com `nosniff` e CSP `sandbox`; sem execução. A recomendação de sniff do arquivo inteiro fica para uma fase que abra imagem de terceiro em volume.
- **`worker-src 'self'` sem `blob:`** (SEG-8-05): mais restritivo que a 6.4; o worker é um asset do bundle. A pista D deve atualizar o texto do `SECURITY.md`/ADR.
- **Busca de cúpula por dono** (SEG-8-06): `searchIndex.query` filtra o `user_id` do dono dos dados; o membro não acha a viagem do outro. É restrição, não vazamento. A R/F6 pode expor a cúpula na busca sem mudar esta auditoria; o `stillVisible` novo já barra item apagado.
- **Foto sem autor** (SEG-8-07): apagar foto exige `owner`; mais restritivo que a matriz, sem caminho de ataque.
- **Retrato da atividade**: os retratos de viagem, reserva, gasto, foto e checklist levam os dados necessários ao desfazer (nome, local, código, valor, ids e contadores), no banco cifrado e na exportação a pedido. Nunca vão para o log.
- **Exportação em claro**: a exportação leva as 14 tabelas, a coluna nova e as linhas de `files`; quem exporta assume guardar o arquivo, o mesmo risco aceito das fases 1–7.
- **Multiusuário**: o app é de um usuário; a matriz de cúpula é provada com usuário sintético no mesmo banco (linha em `users` + `cupola_members`, sessão própria no teste). A fase 13.5 troca autenticação, chave e transporte, não a regra de Viagens.
- **Custo do repasse e da geocodificação**: a fila do Nominatim é global e serializa buscas de todos os usuários; o cache de mapa tem teto e LRU. Um único usuário pode encher o cache com 256 MiB de tiles — é o teto desenhado, não vazamento.
- **`GET /files/:id` no fallback de viagem percorre até 500 viagens visíveis** para achar a referência; é custo local de leitura, não caminho de outro dono. A M pode medir se necessário.

## 8. Fora do escopo de segurança (pendências de implementação)

1. **`apps/web` e `e2e`** são da F7; a inspeção cobriu o uso de URL externa na atribuição e a ausência de host de mapa no estilo, sem editar as telas. O aceite visual do globo e o “zero requisição externa” do e2e ficam com a F7/Q.
2. **`docs/revisao/fase-8.md`** é da R; esta auditoria não reabre contrato nem mede duplicação.
3. **`docs/medicoes/fase-8.md`** é da M; nenhum número de lista, detalhe, orçamento ou tile foi medido aqui.
4. **`SECURITY.md`, `PROGRESSO.md` e o ADR 0016** são da D; a linha da fase 8, a CSP efetiva (`worker-src 'self'` sem `blob:`) e as limitações devem ser atualizadas lá.
5. **`seeds`/`scripts`** não foram tocados; o cache de mapa em teste já recusa a pasta `data/` e o typecheck confirma.

## 9. Verificações

Execução em 22/11/2026, com a árvore contendo alterações de outras pistas (não tocadas):

- `npx vitest run apps/server/src/routes/travel-security.test.ts apps/server/src/routes/map.test.ts apps/server/src/routes/travel-money.test.ts packages/domain/src/services/map-proxy.test.ts packages/domain/src/services/travel-photos.test.ts packages/domain/src/external`:
  **10 arquivos, 74 testes, verdes** (21,1 s).
- `npx vitest run apps/server/src/routes/travel-security.test.ts`: **1 arquivo, 16 testes, verdes**.
- `npx vitest run packages/domain packages/contracts apps/server`: **217 arquivos, 3 588 testes, verdes** (178,6 s). Numa primeira execução, sob carga de outras pistas, três testes pesados de outros escopos estouraram o `testTimeout` de 20 s (`finance-import.test.ts`, `projects-security.test.ts` e `main.process.test.ts`); os três passaram isolados (o de projetos com `--testTimeout=60000`) e a execução seguinte terminou verde, sem nenhum arquivo de Viagens falhando.
- `npx vitest run packages/domain/src/services/search.test.ts packages/domain/src/services/search-cupola.test.ts apps/server/src/routes/core.test.ts`: **3 arquivos, 22 testes, verdes** (regressão da mudança em `stillVisible`).
- `npx tsc -p tsconfig.json --noEmit`: **passou** (nenhum erro em `packages/domain`, `packages/contracts` ou `apps/server`).
- `npx prettier --write` e `npx eslint` nos arquivos alterados: aplicados, sem aviso depois de remover um `?? ''` desnecessário no teste.
- Nenhum `git add`, `commit`, `stash`, `checkout` ou `reset` foi executado; `data/` não foi tocada e a porta 4317 não foi usada como servidor. Nenhum teste abriu socket fora de loopback; os clientes externos são fakes e o servidor falso do Google é loopback.

## 10. Arquivos lidos

Integralmente ou por trechos relevantes: `docs/contratos/fase-8.md`; `SECURITY.md`; `docs/seguranca/fase-7.md`; `packages/contracts/src/{travel,travel-money,travel-geo,activity,finance,settings,files,notes,cupolas}.ts`; `packages/domain/src/travel/**`; `packages/domain/src/external/**`; `packages/domain/src/services/{travel-trips,travel-itinerary,travel-reservations,travel-money,travel-places,travel-photos,travel-checklists,travel-companions,travel-geocoding,map-proxy,map-cache,file-type,files,file-refs,search,finance-transactions,finance-categories,finance-accounts,people,google-accounts}.ts`; `packages/domain/src/{entities,core,registry}.ts`; `packages/db/src/{scope,search,schema/finance}.ts`; `apps/server/src/routes/{travel,travel-reservations,travel-money,travel-places,map,files,people,cupolas,google,core}.ts`; `apps/server/src/{app,security,errors,test-helpers}.ts`; `test-support/google-fake-server.ts`; as telas de `apps/web/src/pages/travel/globe` (nomes e asserções, sem edição).

## 11. Status depois das correções

| Id       | Estado    | Correção / teste                                                                                                                                                                                                    |
| -------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEG-8-01 | Corrigido | `stillVisible` confere `travel_trip`, `travel_reservation` e `travel_place` vivos, com papel na cúpula; teste `viagem, reserva e lugar apagados saem do resultado do Ctrl+K`.                                       |
| SEG-8-02 | Corrigido | `assertUndoDestination` cobre `travel_reservation_delete`/`travel_reservation_paid` com `assertTravelTripAccess(..., 'editor')`; teste `desfazer a reserva depois de removido da cúpula responde 409 e nada volta`. |
| SEG-8-03 | Corrigido | `sanitize` normaliza `\` para `/` antes de descartar URL absoluta; teste `descarta URL absoluta com esquema em maiúsculas ou barra invertida`.                                                                      |
| SEG-8-04 | Aceito    | Risco informativo com `nosniff` + CSP `sandbox`; evidência em `recusa PNG poliglota e MIME mentiroso` e no teste de rota de anexos.                                                                                 |
| SEG-8-05 | Aceito    | `worker-src 'self'` sem `blob:` é mais restritivo; teste de CSP exige a forma; D registra a divergência.                                                                                                            |
| SEG-8-06 | Aceito    | Busca de cúpula segue por dono dos dados; `stillVisible` novo já barra item apagado.                                                                                                                                |
| SEG-8-07 | Aceito    | Apagar foto exige `owner` por falta de autoria; sem caminho de ataque.                                                                                                                                              |

Arquivos alterados nesta pista: `docs/seguranca/fase-8.md`; `packages/domain/src/services/search.ts`; `packages/domain/src/services/map-proxy.ts`; `packages/domain/src/entities.ts`; `packages/domain/src/services/map-proxy.test.ts`; `packages/domain/src/services/travel-photos.test.ts`; `packages/domain/src/external/http.test.ts`; `apps/server/src/routes/travel-security.test.ts`; `apps/server/src/routes/map.test.ts`; `apps/server/src/routes/travel-money.test.ts`. Nenhum arquivo de outra pista foi alterado.
