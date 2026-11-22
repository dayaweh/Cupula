# ADR 0016: Globo próprio, repasse de mapas e dinheiro em moeda estrangeira

Data: 22/11/2026. Estado: aceito.

## Contexto

A fase 8 traz Viagens para dentro do produto: viagem com paradas, roteiro dia a dia, reservas com fuso, orçamento e gastos em qualquer moeda, ligação com o Finanças, diário, galeria, checklists, "Quero conhecer" e "Por onde andei". Duas partes da fase tocam o mundo fora do cofre pela primeira vez em volume:

- **O mapa.** O pedido do dono é um globo que, de longe, gira devagar e, ao aproximar, vira mapa plano detalhado, com a busca de lugar por Enter, o pino solto e os países visitados pintados. Um mapa detalhado exige tiles vetoriais de um serviço de terceiro; um globo bonito exige uma biblioteca de renderização 3D. Nenhum dos dois pode virar uma dependência de chave, conta ou CDN que o app local não controla.
- **O câmbio.** O gasto de viagem é em qualquer moeda e o orçamento é em reais. A cotação do dia é um dado externo que muda todo dia, some quando a rede cai e não pode sobrescrever a taxa real do cartão que o dono digitou.

Em volta disso há duas forças de produto:

- **O app é local e privado.** O navegador nunca deve falar com terceiros; o que sai da máquina precisa ser o mínimo possível, e o dono precisa poder desligar tudo com um interruptor.
- **O app precisa funcionar sem rede.** Viagem é justamente quando a rede é ruim ou cara. Um globo que só existe online, ou um gasto que não fecha sem cotação, quebra no pior momento.

O contrato da fase 8 fixa o resultado nas seções 2.5, 2.8, 2.13, 6.2 a 6.8 e 8; as 19 decisões do dono de 22/11/2026 estão na seção 11, e os ajustes da construção na 11.21. Este ADR registra as decisões estruturais que sobrevivem à fase.

## Decisão

### 1. O mapa é um globo MapLibre alimentado por tiles do OpenFreeMap através do servidor

A biblioteca é a **MapLibre GL** (6.19.0, BSD-3-Clause, sem chave), importada **só** no bloco lazy do globo e com o CSS pelo bundle do Vite. A projeção é `globe`: de longe, a Terra girando devagar; ao aproximar, a projeção vira mapa plano detalhado pela própria biblioteca. Os tiles vetoriais são do **OpenFreeMap**, sempre por um **repasse** em `/api/v1/map/...`:

- o servidor busca `style.json`, tiles, glifos e sprites no host fixo `tiles.openfreemap.org`;
- reescreve o estilo para apontar para si mesmo (`sources.*.tiles`, `glyphs`, `sprite`) e descarta qualquer valor que traga URL absoluta, inclusive com barra invertida;
- serve cada objeto com o tipo certo e `nosniff`, e o binário com CSP de conteúdo do usuário (`sandbox; default-src 'none'`);
- guarda o resultado em `<dataDir>/map-cache/`, com teto de 256 MiB, TTL de 30 dias e LRU.

Com isso o navegador **nunca conhece o host de origem**: `connect-src 'self'` continua fechado e `img-src` segue sem host externo, e nenhum host de mapa entra na CSP ou no bundle. O worker da MapLibre é um **asset do próprio bundle** (`?url` + `setWorkerUrl`), então a CSP nova é só `worker-src 'self'`, **sem** `blob:`.

**Contornos embutidos.** Os contornos dos países são um GeoJSON Natural Earth 110m (domínio público, 175 países, ~189 KB) versionado no front e servido também por `GET /travel/world`. Sem rede, o globo mostra os contornos e avisa "detalhe do mapa indisponível"; com rede e cache, aparece o detalhe de ruas. É o que permite abrir a tela no avião e ainda ver o mapa-múndi, os pinos e os arcos.

**Busca de lugar.** O usuário digita e aperta **Enter**; não há autocompletar, por regra de uso do Nominatim. O servidor consulta `nominatim.openstreetmap.org/search` numa **fila global de 1 pedido por segundo**, com 5 resultados, `User-Agent` genérico (`Cupula/0.0 (app local)`), timeout de 8 s e cache de 30 dias por consulta normalizada. O que sai é o texto digitado e parâmetros fixos — nunca quem buscou, a viagem, as datas ou o IP do navegador.

### 2. Os quatro hosts externos são fixos, injetáveis e desligáveis

Toda saída para a internet passa por `external/http.ts`, com uma lista fechada de hosts (`tiles.openfreemap.org`, `economia.awesomeapi.com.br`, `api.frankfurter.app` e `nominatim.openstreetmap.org`), URL montada de host + caminho validado, `redirect: 'error'`, `cache: 'no-store'`, `credentials: 'omit'`, timeout de 8 s e teto de resposta por tipo. Nenhuma URL, host, porta ou esquema vem de parâmetro, banco ou resposta.

Os clientes são **interfaces injetáveis** (`TravelRateClient`, `PlaceSearchClient`, `MapTileClient`) entregues em `createServices(core, { external })`. A produção monta AwesomeAPI com Frankfurter de reserva, Nominatim e OpenFreeMap; os testes montam fakes determinísticos que contam chamadas. Nenhum teste abre socket para fora, e nenhum caminho de produção aceita host de fora.

### 3. A cotação é online, com cache por dia e correção manual que manda

O valor de viagem é guardado na **menor unidade** da moeda (centavo para EUR/USD, unidade para JPY/KRW/CLP/PYG), numa lista fechada de 30 moedas, e a taxa é **BRL por 1 unidade maior** escalada por `RATE_SCALE = 100_000_000` (8 casas). A conversão é um módulo puro único (`travel/money.ts`), com inteiros seguros em cada passo.

- **Quem chama é o servidor**: a AwesomeAPI (`<MOEDA>-BRL`) como fonte e o **Frankfurter** (dados do Banco Central Europeu) como reserva quando a primeira falha ou não tem o dia. O navegador nunca fala com nenhum dos dois, e o que sai é só o par de moedas (`EUR-BRL`) e, quando a fonte exige, a data.
- **Cache por dia e por moeda** em `travel_rates`, único por `(user_id, currency, day)`. Antes de chamar, o serviço lê o cache; depois grava. Sem internet, vale a **última cotação guardada** (dia exato → maior dia ≤ alvo → menor dia > alvo), com aviso de "cotação de outro dia".
- **Cada gasto usa a cotação do dia do gasto** (o dia local no fuso do usuário), e o `rate_day` mostra quando a cotação é de outro dia. `BRL` entra com taxa 1 e não chama rede.
- **A taxa manual manda.** O dono pode digitar a taxa real do cartão; ela fica `rate_source = 'manual'` e **nunca** é sobrescrita por escrita automática, por mudança de data ou por recarga do cache. Só o dono (ou quem tem o papel) a troca de volta para `api` explicitamente.
- **O gasto é a fonte da verdade**: cada gasto vira um lançamento em reais no Finanças, com a categoria "Viagem", ligado por `travel_expense_id`; o lançamento é só de leitura no Finanças e o desfazer devolve os dois juntos.

### 4. Um interruptor desliga tudo de uma vez

`settings.online = { enabled }`, **por usuário** e ligado por padrão, desliga de uma vez o globo detalhado, a busca de lugar e a cotação online. No servidor, a atualização de cotação, a cotação sem nenhuma taxa guardada, a busca e as quatro rotas de mapa respondem **409 `invalid_state`** e nenhum cliente externo é chamado; a cotação já guardada continua sendo servida (a do dia exato, ou a última com `stale`). Na tela, o globo usa só os contornos, a busca some, cada local ganha "Abrir no mapa" (link externo em nova aba, sem carregar nada no app) e o gasto em moeda estrangeira exige taxa manual. Desligar não apaga a última cotação nem impede um gasto em real.

## Alternativas consideradas

- **Mapa de terceiro embutido (Google Maps, Mapbox ou um iframe de OpenStreetMap)**: descartada. Exigiria chave, conta e termos de uso de terceiro; o iframe carregaria scripts e tiles direto no navegador, furando `connect-src 'self'` e entregando ao serviço o IP do usuário, a tela aberta e o padrão de navegação. Nada disso combina com um app local que promete que o navegador não fala com fora.
- **Tiles do OpenStreetMap direto no navegador, sem repasse**: descartada pelo mesmo motivo, mais a política de uso dos tiles públicos, que exige identificação do app e desencoraja uso em volume sem cache. O repasse com cache local reduz o volume e mantém o host fora do navegador.
- **Mapa plano (Leaflet ou MapLibre sem globo)**: descartada pelo pedido do dono: o globo é a metade do efeito. A MapLibre 6 já traz projeção globo e worker em arquivo próprio, então não foi preciso motor 3D separado.
- **Contornos buscados online**: descartada. O globo precisa funcionar sem rede e o contorno é um asset público de ~189 KB; versioná-lo custa menos que uma tela vazia no avião.
- **Autocompletar a busca de lugar**: descartada pela política do Nominatim, que proíbe autocomplete na instância pública. O caminho é Enter, com 1 pedido por segundo e cache.
- **Geocodificação reversa por clique**: descartada nesta fase. O pino solto guarda as coordenadas que o usuário escolheu, sem transformar cada clique numa consulta externa.
- **Cotação só manual**: descartada. O dono quer o valor em reais sem digitar taxa todo dia; a cotação do dia é o padrão e a manual é a exceção explícita.
- **Cotação só online, sem cache nem manual**: descartada. Viagem sem rede é o caso normal, e a taxa do cartão pode diferir da cotação de mercado; sem cache e sem correção manual o orçamento mentiria.
- **Um interruptor por recurso (mapa, busca, câmbio)**: descartada nesta fase. O pedido é desligar "de uma vez"; a chave fica pronta para um desdobramento futuro sem migração.
- **Conversão em ponto flutuante**: descartada. O ADR 0013 já fixou inteiro na menor unidade; a taxa escalada por 1e8 mantém a precisão de 8 casas sem `float` e a mesma regra no domínio, nas rotas e nas telas.

## Consequências

- **O navegador não fala com terceiros.** Estilo, tiles, glifos, sprites, cotação e busca passam pelo processo local; a CSP continua com `connect-src 'self'` e a única diretiva nova é `worker-src 'self'`. O IP que os serviços veem é o da máquina, como no Google da fase 3, e nenhum deles recebe usuário, viagem, valor, local ou coordenada.
- **O globo funciona sem rede e não depende de chave.** Os contornos são um asset versionado; o detalhe é cache. O preço é o contorno grosseiro (110m) e a atribuição obrigatória "© OpenFreeMap © OpenStreetMap" em texto.
- **O repasse é a maior superfície nova.** Ele busca uma URL por causa de um pedido do navegador, então a defesa é lista fechada de hosts, caminho validado, sem redirect, timeout, teto e cache com nome de hash; a auditoria da fase 8 atacou host, caminho, travessia, sprite, estilo, redirect e teto.
- **O câmbio não prende o app à rede.** O cache por dia, a última cotação guardada, o Frankfurter de reserva, a taxa manual e o interruptor cobrem os quatro modos de falha (fonte fora, sem rede, dia sem cotação e taxa do cartão diferente). O preço é um cache permanente por dia/moeda que entra na exportação e um `rate_day` que a tela precisa mostrar sem esconder.
- **A taxa manual é imutável para a máquina.** Nenhuma escrita automática a sobrescreve; o dono a troca de volta para `api` se quiser. O preço é que o histórico pode ficar com uma taxa "velha" de propósito, e a tela diz isso.
- **O interruptor é a saída de emergência.** Desligado, nada sai da máquina e o app continua utilizável com contornos, cotação manual e "Abrir no mapa"; o custo é que o detalhe do mapa e a busca somem até religar.
- **As divergências de contrato ficam registradas, não escondidas:** a MapLibre entrou na 6.19.0 (o texto dizia `^5`), a CSP ficou em `worker-src 'self'` sem `blob:` porque o worker é asset, e o DELETE das rotas devolve `{ ok: true }` com o impacto em rota própria. Todas estão na 11.21 do contrato e em `docs/arquitetura.md`, "Viagens (fase 8)".
