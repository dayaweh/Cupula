# ADR 0017: Duas visões do quadro, geometria por quadro e imagens de fora

Data: 26/11/2026. Estado: aceito.

## Contexto

A fase 9 traz o Quadro dos Sonhos para dentro do produto: o sonho com título, frase, imagem, área da vida, horizonte e status; o quadro em que ele aparece; a área livre com cartões, frases e imagens decorativas; o mosaico; o caminho do sonho até virar meta, projeto, viagem ou lugar; os realizados; o cartão da Início; a menção nas notas; o lembrete de revisitar; e a exportação em PNG. Três partes da fase pedem uma decisão que sobrevive a ela:

- **A tela.** O pedido do dono é uma área livre de verdade — arrastar, girar, redimensionar e sobrepor cartões — **e** uma visão em mosaico para o celular, o teclado e o leitor de tela, sobre os mesmos sonhos. Um canvas não é acessível, e uma grade não tem a espontaneidade do quadro. Nenhum dos dois pode ser uma cópia do outro, ou o dono mantém dois quadros.
- **As imagens.** O sonho precisa de imagem vinda de três lugares: do computador, de fotos que já estão no app (galeria das viagens e anexos de notas) e de uma busca de imagens livres no Openverse. As duas últimas atravessam escopos e fronteiras de privacidade: a foto pessoal de um membro não pode vazar para a cúpula, e a busca externa não pode virar um proxy aberto nem entregar ao serviço o que o dono sonha.
- **O quadro compartilhado.** Um quadro de casal ou de família é conteúdo do grupo, mas a meta e o lugar em que o sonho vira são pessoais de quem transformou. A fase precisa responder à pergunta da cúpula do ADR 0014 sem fingir que tudo é pessoal.

Em volta disso há as forças de sempre: o app é local e privado, o navegador não deve falar com terceiros, o dono precisa poder desligar o que sai da máquina, e o undo e a revisão otimista não podem perder o trabalho de quem está editando.

O contrato da fase 9 fixa o resultado nas seções 2.2 a 2.16, 3, 6 e 8; as 30 decisões do dono de 25/11/2026 estão na seção 11, as escolhas do contrato na 11.31 e os ajustes da construção na 11.32. Este ADR registra as decisões estruturais que sobrevivem à fase.

## Decisão

### 1. Duas visões sobre os mesmos itens, não duas cópias do quadro

O quadro é uma linha de `dream_boards`, e o que está nele é uma linha de `dream_board_items` por item. **A área livre e o mosaico leem a mesma tabela**: a área livre usa a geometria (`x`, `y`, `width`, `height`, `rotation` e `z`) e o mosaico usa a ordem (`mosaic_position`). O mesmo sonho aparece nos dois, e o mesmo sonho pode estar em vários quadros — uma linha de item por quadro, com a geometria própria, **sem copiar o sonho**.

As duas visões são equivalentes em conteúdo e diferentes em uso:

- **Área livre** é o desenho: Konva com `react-konva`, carregado **só** no chunk lazy da tela do quadro na visão livre, com arrastar, alças de redimensionar e girar, zoom de 25% a 400%, panorâmica e teclado completo. O canvas é `aria-hidden`, e o link "Ver como mosaico" fica sempre visível no topo.
- **Mosaico** é a leitura: grade masonry, cartões focáveis com `aria-label` inteiro, reordenação por arrastar ou pelo menu "Mover para cima/baixo/topo/fim", com desfazer. É o padrão no celular, onde a área livre abre **só para olhar** e diz "Edite a área livre no computador".

Itens soltos (`text` e `image`) são do quadro, não da biblioteca: não entram na busca como sonho e não aparecem na Início. O sonho realizado **sai da leitura do quadro ativo** (a linha fica, com a geometria), e "Levar de volta" o devolve ao mesmo lugar.

O preço é que todo comportamento novo da área livre precisa de um equivalente no mosaico — o teste de tela e o e2e cobrem os dois caminhos —, e o ganho é que o quadro continua um só, com a mesma lista de sonhos em qualquer largura de tela.

### 2. Geometria e ordem por quadro, com revisão própria

Posição, tamanho, rotação, camada e ordem no mosaico ficam **no item do quadro**, não no sonho. A geometria é presa nas faixas do contrato no serviço e no front (`clampGeometry`: `x`/`y` de −20 000 a 20 000, `width`/`height` de 40 a 4 000, `rotation` de −180 a 180), e o item novo entra no centro da vista, com `z` no topo; no mosaico, no fim.

A gravação do movimento tem duas defesas:

- **Só o diff:** o `PUT /dreams/boards/:id/layout` leva os itens que mudaram (`diffLayout`), com debounce de 400 ms. Mandar a lista inteira faria o desfazer de um editor devolver o item que o outro acabou de mover.
- **Revisão do layout:** `dream_boards.layout_revision` é separada da `revision` dos campos. Quem grava manda a revisão que leu; se outro editor gravou antes, a resposta é **409**, a tela recarrega e **zera a pilha do Ctrl+Z**, reancorada no estado do servidor. O desfazer local tem 100 passos por quadro, vive no navegador e zera ao sair.

O histórico de atividade do layout é **agrupado**: movimentos seguidos do mesmo ator no mesmo quadro em até 60 s viram um registro só, com a geometria de antes do primeiro movimento e a de depois do último. Sem isso, arrastar um cartão encheria o histórico.

### 3. Arquivo nunca é compartilhado: toda imagem que cruza escopo vira cópia recifrada

Toda imagem de sonho, item, fundo ou foto de realizado é um **par de arquivos cifrados** — o principal de até 2 560 px no maior lado e a miniatura de 480 px —, pelas regras da galeria da fase 8: PNG/JPEG/WEBP, magic bytes, raster de até 12 MP e 4 096 px, miniatura de até 480 px, AES-256-GCM com AAD do id.

- **Upload** é sempre arquivo novo, reduzido pelo navegador (WEBP 0,9) e conferido pelo servidor.
- **Foto do app** (galeria das viagens e anexos de notas) é **sempre copiada**, mesmo no mesmo escopo: o sonho não depende da vida da foto de origem, e a cúpula nunca enxerga o arquivo pessoal.
- **"Copiar para…"** decifra e cifra **no servidor** (`copyPair`), com ids novos e `user_id` do destino. O destino não reaproveita o blob da origem, e o original pessoal continua privado: o membro da cúpula lê a cópia e recebe 404 no original.
- **Openverse** baixa pelo repasse, reduz no navegador e envia pelo mesmo caminho; o crédito guardado vem do cache do servidor.

**Dono do arquivo = quem envia ou copia (`ctx.userId`).** A 2.10 dizia "dono dos dados do escopo"; o código grava quem enviou ou copiou. Não há ganho de ataque — a leitura continua passando pela referência viva (`dreamReferencesFile`) e pelo papel (`requireDream`/`requireBoard`), e a exclusão lógica é a do sonho, com desfazer —, mas o efeito é operacional: em cúpula, o `editor` que envia é o dono da linha `files`, e é ele quem consegue apagá-la pela rota genérica. A divergência literal fica registrada aqui e na 11.32 do contrato (SEG-9-03).

**O servidor não reduz imagem.** A redução é do navegador, e o servidor confere o resultado. Por isso a capa trazida de Viagens e as fotos do app usam o **arquivo original como miniatura** — os dois ids são válidos, mas a "miniatura" pode ter 2 560 px. É o achado R9-17, aceito: não quebra dado nem privacidade, custa bytes na grade do seletor e no cartão, e a correção natural é reduzir no mesmo caminho do navegador no próximo "trocar imagem" (ou, numa fase futura, re-encodar no servidor).

### 4. O repasse do Openverse é fechado ao cache da busca do mesmo usuário

A busca de imagem externa é a primeira superfície que recebe **bytes de terceiros para exibir**. O desenho a trata como hostil, no molde dos clientes da fase 8 e do ADR 0016:

- **Host fixo** `api.openverse.org`; nenhuma URL, host, porta ou esquema vem de parâmetro, banco ou resposta. O caminho do repasse é montado só com um **UUID validado**.
- **Repasse fechado:** `GET /dreams/openverse/:imageId/thumb` e `/image` só atendem um id que esteja no **cache da busca daquele usuário** (24 h). Id desconhecido, de outra pessoa, vencido, `..`, barra codificada ou UUID inválido responde 400/404 **sem chamar o cliente**. Sem isso, a rota seria um proxy aberto e um SSRF de um salto.
- **Só o endpoint do próprio Openverse:** o servidor chama `/v1/images/<uuid>/thumb/` (com `full_size=true` na original), nunca `url`, `thumbnail`, `foreign_landing_url` ou `creator_url` da resposta. Se a original falha ou redireciona, cai para a miniatura grande em **outra passagem da fila** e a rota marca `X-Dream-Image-Full-Size: 0`.
- **Só raster pelos bytes:** a resposta só passa se for PNG/JPEG/WEBP pelos magic bytes, e sai com `nosniff`, `Cache-Control: no-store` e CSP `sandbox; default-src 'none'`.
- **Termos de uso:** fila global de **1 pedido por segundo**, cache em memória de 200 buscas por 24 h, `User-Agent` `Cupula/0.0 (app local)`, `redirect: 'error'`, `credentials: 'omit'`, timeout de 8 s e teto de 256 KiB no JSON e 15 MiB na imagem. O 429 vira 502 `rate_limited`. Nenhum dado do usuário além do termo e do UUID sai da máquina — não sai quem buscou, sonho, título, imagem enviada, cookie, `Referer` ou `Authorization`.
- **Licenças e crédito:** só CC0, BY e BY-SA; `mature` presente e diferente de `false` descarta o resultado (SEG-9-01). O crédito é gravado **do cache do servidor**, nunca do navegador (o campo `credit` no multipart é recusado), aparece no detalhe e no rodapé do PNG.
- **Desligável:** com "Recursos online" desligado, a busca e o repasse respondem 409 e nenhum cliente externo é chamado; o cache existente e as imagens já guardadas continuam legíveis por `/files/:id`.

O navegador continua sem falar com terceiros: as miniaturas do Openverse chegam pelo repasse da própria origem, `connect-src 'self'` e `img-src` sem host externo seguem fechados, a CSP não mudou e o `dist` não cita `api.openverse.org`.

### 5. A ligação pessoal em sonho de cúpula é de quem ligou

Um sonho de cúpula é compartilhado, mas o que ele **virou** nem sempre pode ser. A regra da 2.6/2.14:

- **Meta e lugar são pessoais de quem transformou ou ligou.** Metas não têm cúpula (fase 4) e lugares são sempre pessoais (fase 8), então transformar um sonho de cúpula em meta cria a meta **pessoal de quem transformou**, e a ligação (`dream_links.user_id`) só aparece para essa pessoa. O outro membro lê o sonho, mas não a meta, o progresso nem a sugestão do colega.
- **Projeto e viagem nascem na cúpula do sonho**, e a ligação é visível a quem lê o sonho.
- **A área da vida do sonho de cúpula é do dono dos dados**, como na viagem. Por isso, quando **outro membro** transforma o sonho em meta, o alvo sai **com área nula**: aquela área não pertence a ele e o `assertOwnArea` a recusaria. O mesmo vale para o projeto, a viagem e o lugar criados na transformação.
- **A viagem criada com datas sai "planejando"**: o alvo nasce com `status = 'dream'` (a coluna gravável), mas a derivação de status da fase 8 lê as datas e devolve `planning`. O cartão do sonho mostra "viagem: planejando", que é o que o dono vê.

**Apagar o alvo desliga a ligação, e o desfazer religa.** Projeto e viagem já faziam isso na fase 8; meta e lugar não. A fase 9 corrigiu pela causa: apagar meta e lugar passou a gravar **`goal_delete`** e **`travel_place_delete`**, que guardam o retrato do alvo **e das ligações** e as religam no desfazer. As entradas antigas `goal` continuam desfazendo, para o histórico e os backups anteriores à fase não quebrarem. Sem isso, uma ligação órfã continuava ocupando o teto de 10 ligações do sonho e o 11º "Ligar a…" respondia 409 sem nada visível no cartão.

## Alternativas consideradas

- **tldraw ou outro canvas pronto**: descartada no ADR 0007 e confirmada aqui. O tldraw exige licença comercial; o Konva é MIT, sem chave, sem rede e desenha em `<canvas>` sem `<style>` nem worker, o que mantém a CSP intacta.
- **Só a área livre**: descartada. O canvas não é acessível por teclado nem por leitor de tela, e o dono pediu o celular. O mosaico é o equivalente completo, não um extra.
- **Só o mosaico**: descartada pelo pedido: a espontaneidade de arrastar, girar e sobrepor é a metade do efeito de um quadro dos sonhos.
- **Guardar a posição no sonho**: descartada. O mesmo sonho em dois quadros teria uma posição só, e o sonho deixaria de ser independente do quadro. A linha de item por quadro é o que permite o mesmo sonho em "Meu quadro" e no quadro da família.
- **Duplicar o sonho ao pôr em outro quadro**: descartada. Seriam dois sonhos para manter, e a decisão 3 é explícita: o mesmo sonho aparece em mais de um quadro sem ser copiado; a cópia existe só entre **escopos** ("Copiar para…"), onde é necessária.
- **Compartilhar o arquivo entre escopos**: descartada. Um `file_id` compartilhado daria ao membro da cúpula um caminho para o arquivo pessoal (pela referência do sonho de cúpula) e faria a vida de um sonho depender do outro. A cópia recifrada custa bytes e é a única forma de manter o original privado.
- **Gravar o crédito que o navegador mandasse**: descartada. O crédito é declaração de licença; aceitar o do cliente permitiria forjar autor e licença. O servidor grava o que está no cache da busca para aquele id, e o navegador só manda o `imageId`.
- **Repasse aberto por URL**: descartada. Seria proxy aberto e SSRF; o id precisa ter vindo de uma busca do mesmo usuário nas últimas 24 h.
- **Cache de busca sem dono**: descartada. O cache é por usuário; um id de outra pessoa responde 404, para a busca de um não servir de repasse para o outro.
- **Ligação de meta/lugar visível para a cúpula**: descartada. A meta e o lugar são pessoais, e a leitura do sonho de cúpula mostraria o percentual e o alvo do colega. A ligação é ausente, não vazia.
- **Mover sonho ou quadro entre cúpulas**: fora de escopo (2.14). O caminho é "Copiar para…", e mover entra na 13.5.

## Consequências

- **Duas visões custam dois conjuntos de teste e um equivalente acessível para cada gesto.** O ganho é um quadro só, com o mesmo conteúdo no computador e no celular, e a possibilidade de editar no canvas e revisar no mosaico.
- **A geometria por quadro exige revisão própria e diff no `PUT`.** O 409 com a pilha zerada é o que impede o desfazer de um editor apagar o movimento do outro; o preço é que o desfazer local recomeça depois de um conflito, e isso é dito na tela.
- **`konva` e `react-konva` são duas dependências de runtime novas**, e elas trazem **`its-fine`, `scheduler` e `react-reconciler`** como dependências de execução — mais do que o contrato previa ("nada além do `react`"). Todas são MIT, sem `postinstall` e sem rede; o `package-lock.json` muda só por elas, e o chunk do Konva é lazy, então a Início e as outras áreas não pagam o peso.
- **O servidor não reduz imagem**, então a capa trazida de Viagens e as fotos do app usam a original como miniatura (R9-17, aceito). O par de 2 560/480 fica completo nos caminhos de upload e de Openverse, e a correção dos outros dois é reduzir no navegador.
- **O dono do arquivo é quem envia ou copia.** A leitura e a escrita continuam pela referência e pelo papel; o efeito é operacional, e uma fase futura que queira autoria separada acrescenta a coluna.
- **A ligação pessoal em sonho de cúpula é ausente para o outro membro**, e a transformação por outro membro cria o alvo **sem área**; a viagem com datas sai `planejando`. São três consequências do mesmo princípio: o que é pessoal não viaja com o sonho compartilhado.
- **`goal_delete` e `travel_place_delete` entram no registro de atividades** para guardar o retrato das ligações, com as entradas antigas `goal` mantidas para o desfazer do histórico e dos backups anteriores. É mais um tipo de atividade para a tela e a exportação, e o preço de o teto de ligações contar a verdade.
- **O repasse é a maior superfície nova da fase.** Ele busca uma URL por causa de um pedido do navegador, então a defesa é host fixo, UUID do cache do usuário, sem redirect, só raster, timeout, teto e CSP sandbox; a auditoria da fase 9 atacou host, caminho, travessia, id alheio, redirect, teto, 429 e o interruptor.
- **A busca de cúpula continua por dono dos dados** (SEG-9-04): o membro não acha no Ctrl+K o sonho ou o quadro do outro. É restrição funcional, não vazamento, e fica para a 13.5.
- **A exportação é no navegador e não cria link nem chamada ao servidor.** O preço é o canvas carregado na tela do quadro e o teto de 8 000 px; o ganho é que nada do quadro sai da máquina, e o crédito do Openverse viaja no rodapé do PNG.
- **As divergências de contrato ficam registradas, não escondidas** na 11.32 e em `docs/arquitetura.md`, "Quadro dos Sonhos (fase 9)": `pageId` na criação, herança de escopo pelo quadro, `DELETE` devolvendo `mainBoardId`, principal e teto por cúpula, área da cópia, `dream_revisit` fora da janela de 30 dias, rota `GET /life-wheel`, decisão 25 resolvida por construção, cabeçalho de resolução menor, título herdado no "Transformar em" e a leitura do quadro em quatro consultas de base mais as leituras em lote.
