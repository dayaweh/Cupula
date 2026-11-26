# Contrato da fase 9 — Quadro dos Sonhos

Status: fechado em 25/11/2026. As 30 decisões do dono estão na seção 11 e não se reabrem. As escolhas que o contrato fez onde não havia decisão estão em 11.31 e esperam o aceite do dono junto com o protótipo (pista P); os ajustes da construção estão em 11.32.

Fontes:

- **Pedido original:** o "Quadro dos Sonhos" do roteiro.
- **Decisões do `PROGRESSO.md`:** 10 (áreas integradas) e 19 (todo contrato da 7 em diante responde à pergunta da cúpula).
- **ADRs:**
  - 0007: o Konva para a área livre, porque o tldraw exige licença comercial;
  - 0014: cúpulas e papéis;
  - 0015: menção como vínculo em `links`;
  - 0016: Viagens, recursos online e repasse de serviço externo pelo servidor.
- **Contratos anteriores:**
  - fase 1: notas, anexos e arquivos cifrados;
  - fase 4: metas e roda da vida;
  - fase 6: projetos e cúpula;
  - fase 8: viagem sonho, "Quero conhecer", galeria cifrada e interruptor "Recursos online".
- **Protótipos:**
  - Ateliê: `data-area="sonhos"`, `#i-sonhos` e o cartão `cartao--sonho` da Início;
  - Névoa: a paisagem em camadas e o véu de contraste sobre imagem do usuário;
  - Jardim: o degradê lavanda › rosa › pêssego.
- **Tokens:** `--area-dreams-*`.

## 1. Escopo e critério de pronto

Entra:

- **Sonho**: título, frase ("por que eu quero isso"), imagem, área da vida, horizonte, tags, nota ligada opcional e status.
  - O horizonte pode ser um ano ("2027"), "algum dia" ou uma data.
  - Os status são sonhando, a caminho e realizado.
  - A **biblioteca "Todos os sonhos"** lista todos, inclusive os que não estão em nenhum quadro.
- **Quadros**:
  - Vários, com um **principal** por dono: um pessoal e um por cúpula.
  - O mesmo sonho aparece em mais de um quadro sem ser copiado.
  - Apagar um quadro não apaga os sonhos. Apagar um sonho tira ele de todos os quadros.
- **Área livre** (Konva) no computador:
  - aceita cartões de sonho, **frases soltas** (título de seção ou frase) e **imagens decorativas**;
  - posição, tamanho, rotação e camada ficam **por quadro**;
  - Ctrl+Z e Ctrl+Shift+Z desfazem e refazem mover, girar, redimensionar e apagar itens;
  - itens soltos são do quadro: não entram na busca como sonho e não aparecem na Início.
- **Mosaico acessível**:
  - os mesmos sonhos e itens do quadro, com ordem própria;
  - a ordem muda arrastando ou pelo teclado ("Mover para cima/baixo/topo/fim");
  - é o padrão no celular, onde a área livre só abre para olhar, com zoom de pinça.
- **Fundo do quadro**:
  - quatro prontos: papel, lavanda, céu da noite e a paisagem em camadas do Névoa;
  - ou **imagem do usuário**, com véu de contraste automático que garante a leitura.
- **Imagens**, de três fontes:
  - (a) **upload** do computador;
  - (b) **fotos que já estão no app**: galeria das viagens e anexos de imagem das notas, sempre **copiadas**;
  - (c) **busca no Openverse**, pelo servidor, só com "Recursos online" ligado:
    - mostra só as licenças CC0, CC BY e CC BY-SA, com o filtro adulto sempre ligado;
    - a imagem escolhida é **baixada e cifrada**;
    - o crédito (autor, licença e link de origem) fica guardado e aparece no detalhe e na exportação.
  - Até 15 MiB por arquivo escolhido. A imagem é reduzida a 2560 px no maior lado, com miniatura de 480 px, cifrada e incluída no backup.
- **Do sonho à realização**:
  - "Transformar em" **meta** (fase 4), **projeto** (fase 6), **viagem sonho** (fase 8) ou **lugar em "Quero conhecer"** (fase 8), com ligação nos dois sentidos e progresso no cartão ("meta 40%", "viagem: planejando").
  - Ao transformar, o sonho passa sozinho de "sonhando" para **"a caminho"**.
  - Quando a meta é concluída, o projeto fecha, a viagem termina ou o lugar é visitado, o app **sugere** marcar o sonho como realizado, pelo sino e por um botão no cartão. Nunca marca sozinho.
- **"Trazer de Viagens"**: lista as viagens sonho e os lugares em "Quero conhecer" que ainda não viraram sonho. Cada um escolhido vira um sonho já ligado. Nada entra sozinho.
- **Realizados**:
  - marcar como realizado pede data, foto opcional e "como foi";
  - os realizados vão para o mural **"Realizados"**, com linha do tempo por ano, e saem do quadro ativo (a posição fica guardada);
  - "Levar de volta" devolve o sonho ao quadro, no mesmo lugar.
- **Integração**:
  - notas mencionam um sonho com o mesmo `@` das pessoas, no grupo "Sonhos";
  - o painel de conexões da nota ganha o grupo "Sonhos";
  - a **roda da vida** mostra quantos sonhos cada área tem, com link para a biblioteca filtrada (11.31: não existe página de área da vida);
  - busca e Ctrl+K acham sonhos (título, frase e tags) e quadros;
  - criar, realizar e apagar entram no histórico de atividade;
  - exportação e backup levam tudo.
  - **Finanças** só por meio da meta ou da viagem. **Agenda** não muda.
- **Início**:
  - o cartão "Do Quadro dos Sonhos" mostra o sonho do dia, vindo do quadro principal pessoal, entre os não realizados com imagem ou frase;
  - o sonho troca à meia-noite, no fuso do usuário;
  - mostra imagem, frase, horizonte e "Ver quadro". Sem sonho, o cartão não aparece.
- **Sino**:
  - lembrete para revisitar o quadro ("Faz um mês que você não visita seu quadro"), mensal ou trimestral, **desligado por padrão**, configurável nos Ajustes;
  - a sugestão de "realizado" (acima).
- **Exportar PNG**, sem link público:
  - o **quadro inteiro** em alta resolução;
  - ou **papel de parede** 16:9 (3840 × 2160) ou 9:16 (2160 × 3840), com recorte escolhido;
  - o crédito das imagens do Openverse vai num rodapé discreto.
- **Cúpula**:
  - um quadro (e seus sonhos) pode ser pessoal ou de uma cúpula: `owner` e `editor` criam e mexem, e `viewer` só vê;
  - os quadros pessoais continuam só de quem os fez;
  - uma imagem pessoal usada num quadro de cúpula vira **cópia** (2.12).
- **Telas**: `/sonhos`, `/sonhos/quadros`, `/sonhos/quadros/:boardId`, `/sonhos/todos`, `/sonhos/realizados` e `/sonhos/sonho/:dreamId`. Também o cartão da Início, o Ctrl+K, o sino, o bloco dos Ajustes e a contagem na roda da vida. Tudo por teclado, em claro e escuro, em 1280 e 360 px.
- **Testes**: na fronteira das rotas HTTP (Hono, domínio e banco temporário reais), e2e nas jornadas e uma regressão visual nova. Os testes de tela com a `fake-api` ficam só para regra visual. **Nenhum teste chama o Openverse**: o cliente fica atrás de uma interface injetável, com fake.

Não entra:

- geração de imagem por IA;
- quadro público ou compartilhado por link;
- colaboração em tempo real na área livre (duas pessoas mexendo ao mesmo tempo);
- desenho à mão livre;
- vídeo e áudio no quadro;
- ligação direta com Finanças;
- evento de agenda para o horizonte do sonho;
- mover sonho ou quadro entre cúpulas (o caminho é "Copiar para…");
- busca de imagem em outro serviço além do Openverse;
- edição de imagem: recorte livre, filtro ou texto sobre a foto.

**Ideias futuras** (sem promessa de desenho):

- quadro por estação ou ano com "fechamento" anual;
- sonho compartilhado em tempo real;
- vídeo curto do quadro ("passeio");
- sugestão de sonho a partir da roda da vida, na fase 11.

**Critério de pronto**:

1. **Quadro e primeiro sonho**:
   1. Abrir `/sonhos` pela primeira vez e ver o quadro principal "Meu quadro" vazio, com "Criar o primeiro sonho".
   2. Criar o sonho "Casa de pedra com vista para o mar":
      - frase "Acordar com o mar ao fundo e a manhã inteira pela frente.";
      - área "Lar", horizonte 2027, duas tags;
      - imagem enviada do computador (6 MiB, reduzida a 2560 px).
   3. Ver o cartão na área livre e no mosaico.
2. **Área livre**:
   1. Arrastar, girar 8° e aumentar o cartão.
   2. Apertar Ctrl+Z três vezes e voltar ao estado inicial; Ctrl+Shift+Z refaz.
   3. Acrescentar a frase solta "2027 é o ano da casa" e uma imagem decorativa da galeria de uma viagem, que vira cópia.
3. **Fundo e mosaico**:
   1. Trocar o fundo para "céu da noite".
   2. Depois trocar para uma imagem própria e ver o véu de contraste.
   3. No mosaico, mover a frase para o topo pelo teclado.
4. **Openverse**:
   1. Com a rede (fake no teste), buscar "lighthouse", escolher uma imagem CC BY e criar o sonho "Morar perto de um farol".
   2. Ver o crédito (autor, licença e link) no detalhe.
   3. Desligar "Recursos online" e ver a busca sumir, com o aviso.
5. **Transformar em meta**:
   1. Transformar "Casa de pedra" em meta "Juntar a entrada da casa", do tipo financeiro.
   2. Ver o sonho virar "a caminho", com "meta 0%" no cartão, e a meta mostrar o sonho de origem.
   3. Concluir a meta e ver a sugestão "Marcar como realizado?" no cartão e no sino.
   4. Marcar como realizado com data, uma foto e "como foi".
   5. Ver o sonho sair do quadro ativo e aparecer em "Realizados", na linha do tempo de 2027.
   6. "Levar de volta" e ver o sonho no mesmo lugar do quadro.
6. **Viagens**:
   1. Em "Trazer de Viagens", escolher o lugar "Sintra" de "Quero conhecer" e ver o sonho ligado ao lugar.
   2. Marcar Sintra como visitada em Viagens e ver a sugestão de realizado.
7. **Vários quadros e biblioteca**:
   1. Criar o quadro "Família" e pôr nele o mesmo sonho "Casa de pedra", em outra posição.
   2. Apagar o quadro "Família" e ver o sonho continuar na biblioteca e no quadro principal; desfazer.
8. **Nota e roda da vida**:
   1. Numa nota pessoal, digitar `@` e mencionar o sonho.
   2. Ver o sonho no painel de conexões da nota, e a contagem "Lar: 2 sonhos" na roda da vida.
9. **Início e sino**:
   1. Abrir a Início e ver o cartão com o sonho do dia.
   2. Mudar o relógio injetado para o dia seguinte e ver outro sonho.
   3. Ligar o lembrete mensal, avançar 31 dias sem visitar e ver o aviso no sino.
10. **Exportação**:
    1. Exportar o quadro como papel de parede 9:16 e receber um PNG de 2160 × 3840.
    2. Ver o rodapé com o crédito da imagem do Openverse.
11. **Cúpula**:
    1. Criar o quadro "Casa" na cúpula "Casa" e pôr nele um sonho com foto pessoal: o arquivo é copiado para a cúpula.
    2. Um usuário sintético `viewer` lê e recebe 403 ao mover.
12. **Fechamento**:
    - tudo em claro e escuro, em 1280 e 360 px, por teclado;
    - console sem erro de CSP e nenhuma requisição do navegador para fora do app;
    - app sobe, testes e e2e verdes, nenhum achado crítico ou alto aberto.

## 2. Decisões

### 2.1 Sonho: campos, horizonte e status

**Decisão.** O sonho é uma linha de `dreams`. Ele pode ser pessoal (`cupola_id` nulo) ou de uma cúpula (2.14).

**Campos:**

- **Título**: 1 a 120 caracteres.
- **Frase**: até 280 caracteres.
- **Imagem** (2.10): o arquivo, a miniatura, a fonte e o crédito.
- **Área da vida**: a do dono dos dados.
- **Tags**: as tags do app, até 20.
- **Nota ligada**: opcional, uma por sonho.
- **Status** (gravados como `dreaming`, `on_the_way` e `realized`):
  - **sonhando** é o padrão;
  - **a caminho** é marcado à mão ou automaticamente ao transformar (2.6);
  - **realizado** exige `realized_day` (2.7).
- **Horizonte**, um de três tipos:

  | Tipo      | Campo          | Regra                                                 |
  | --------- | -------------- | ----------------------------------------------------- |
  | `year`    | `horizon_year` | de 2000 a 2200                                        |
  | `someday` | nenhum         | "algum dia"                                           |
  | `date`    | `horizon_day`  | `AAAA-MM-DD` real, aceita passado (o sonho não vence) |

**Regras:**

- **Sem vencimento**: horizonte passado não muda status, não gera aviso e não vai para a agenda (decisão 30).
- **Exibição**: "2027", "Algum dia" ou "15 mar 2027". O horizonte de ano passado aparece em texto neutro ("2025"), sem cor de atraso.
- **Ordem na biblioteca**: `position`, com reordenação explícita.

### 2.2 Quadros, principal e posição por quadro

**Decisão.** `dream_boards` guarda o quadro, e `dream_board_items` guarda o que está nele com a geometria própria.

- **Quadro**: nome (1 a 80), cúpula, fundo (2.4), `is_main` e `position`.
- **Principal**:
  - Cada escopo (o pessoal do dono e cada cúpula) tem **exatamente um** principal. Um índice único parcial impede dois.
  - O primeiro quadro criado no escopo nasce principal. O primeiro acesso a `/sonhos` sem nenhum quadro cria "Meu quadro" pessoal, principal, de forma idempotente.
  - Trocar o principal é uma escrita só, que tira de um e põe no outro.
  - Apagar o principal exige escolher outro antes, ou o servidor promove o mais antigo vivo. Escolha do contrato: **promove o mais antigo**, e a tela avisa.
- **Item**, de três tipos (`kind`):
  - `dream`: aponta para um sonho do **mesmo escopo** do quadro (2.14). O único `(board_id, dream_id)` impede o mesmo sonho duas vezes no mesmo quadro.
  - `text`: frase solta, com estilo `title` (título de seção) ou `phrase` (frase), até 280.
  - `image`: imagem decorativa, com o arquivo e a miniatura.
- **Geometria por item**:
  - `x`, `y`: inteiros de −20 000 a 20 000, em px do espaço do quadro;
  - `width`, `height`: de 40 a 4 000;
  - `rotation`: inteiro de −180 a 180 graus;
  - `z`: camada.
- **Ordem no mosaico**: `mosaic_position`, independente da geometria.
- **Mesmo sonho em vários quadros**: uma linha de item por quadro, cada uma com a sua geometria. O sonho não é copiado.
- **Apagar o quadro** apaga logicamente o quadro e os itens, com desfazer. Os sonhos ficam na biblioteca.
- **Apagar o sonho** apaga logicamente o sonho, os itens dele em todos os quadros e as ligações de 2.6. O desfazer restaura tudo pelos ids originais.
- **Sonho realizado** continua com o item no quadro, mas o item **some da leitura do quadro ativo** e aparece em "Realizados". A geometria guardada é a que "Levar de volta" usa (2.7).

### 2.3 Área livre e mosaico: as duas visões

**Decisão.** A área livre e o mosaico são duas leituras do mesmo `dream_board_items`.

- **Área livre**:
  - Konva com `react-konva`, carregado só na tela do quadro (lazy).
  - **Arrastar** move; as alças **redimensionam** e **giram** (`Transformer`, com encaixe a cada 15° segurando Shift); clique no vazio desseleciona; seleção múltipla com Shift + clique; zoom de 25% a 400% e panorâmica com o espaço ou dois dedos.
  - Por teclado, no item selecionado: setas movem 1 px (10 px com Shift); `[` e `]` giram 1° (15° com Shift); `+` e `-` mudam o tamanho em 5%; `Delete` apaga; `Esc` desseleciona.
  - A tela anuncia cada ação por `aria-live` ("Cartão movido", "Girado 8°").
- **Gravação**:
  - O movimento termina com `PUT /dreams/boards/:id/layout` (`{ baseRevision, items: [{ id, x, y, width, height, rotation, z }] }`), com debounce de 400 ms e só os itens alterados.
  - O quadro tem `layout_revision` próprio: 409 quando outro editor gravou antes, e a tela recarrega e avisa.
- **Desfazer local (Ctrl+Z e Ctrl+Shift+Z)**:
  - Pilha **no navegador**, por quadro, com até 100 passos: mover, girar, redimensionar, mudar a camada, criar e apagar item.
  - Cada passo desfeito grava o estado anterior pelo mesmo `PUT` (ou recria o item apagado pelo desfazer do servidor).
  - A pilha zera ao sair do quadro, e o aviso "Desfazer" do app continua valendo depois disso (decisão 19).
- **Mosaico**:
  - Lista em grade de cartões na ordem de `mosaic_position`: sonhos com imagem, frase e status, frases e imagens decorativas.
  - Arrastar reordena, com a alternativa de teclado "Mover para…" (cima, baixo, topo, fim) e o toast "Movido" com "Desfazer".
  - É a visão para teclado e leitor de tela: na área livre, o canvas é `aria-hidden` e o link "Ver como mosaico" fica no topo, sempre visível.
- **Celular** (largura até 768 px ou ponteiro grosso):
  - abre no mosaico;
  - a área livre fica disponível **só para olhar**, com pinça e panorâmica, sem alças, sem arrastar e sem `PUT`. A tela diz "Edite a área livre no computador".
- **Novo item na área livre** entra no centro da vista atual, com `z` no topo. No mosaico, entra no fim.
- **Visão padrão**: no computador, `?visao=livre`; no celular, `?visao=mosaico`. A escolha fica na URL e não é guardada no servidor.

### 2.4 Fundo do quadro

**Decisão.** `dream_boards.background` é um de cinco valores: `paper`, `lavender`, `night`, `mist` ou `image`. Com `image`, `background_file_id` aponta para a imagem do usuário.

- **Fundos prontos** saem dos tokens da área:
  - `paper`: o grão de papel do Ateliê;
  - `lavender`: o degradê lavanda › rosa › pêssego do Jardim;
  - `night`: céu escuro com estrelas em SVG estático;
  - `mist`: a paisagem em camadas do Névoa.
  - São SVG ou CSS do bundle, sem imagem baixada. Funcionam em claro e escuro, e o escuro troca a luz, não o desenho.
- **Imagem do usuário**: segue as mesmas regras de 2.10. O **véu de contraste** é uma camada `--area-dreams-wash` com opacidade calculada:
  - o navegador mede a luminância média da miniatura;
  - a opacidade fica entre 0,35 e 0,7, até o texto dos cartões atingir 4,5:1;
  - o cálculo é um módulo puro (`dreams/contrast.ts`) com teste.
- **Na exportação** o fundo vai junto, com o véu.

### 2.5 Biblioteca "Todos os sonhos"

**Decisão.** `/sonhos/todos` lista os sonhos de todos os escopos que o usuário pode ler, com filtros e um seletor de escopo.

- **Filtros**: status (os ativos por padrão; "realizados" leva ao mural), área, tag, horizonte (ano, "algum dia", com data), quadro ("em nenhum quadro" incluso), cúpula e busca por título e frase.
- **Ordem**: `position`, nome, horizonte ou criação. Paginação por cursor.
- **Ações por sonho**: abrir, editar, "Pôr no quadro…" (escolhe um ou mais quadros do mesmo escopo), "Copiar para…" (outro escopo, 2.14), "Transformar em…", marcar realizado e apagar.
- **Sem N+1**: uma consulta para a página, uma para tags, uma para os quadros de cada sonho e uma para o progresso das ligações (2.6).

### 2.6 "Transformar em" e ligações

**Decisão.** `dream_links` liga o sonho ao que ele virou, nos dois sentidos.

- **Alvos**: `goal`, `project`, `travel_trip` e `travel_place`. O único `(dream_id, target_type, target_id)` impede duplicata, e cada sonho tem até 10 ligações.
- **"Transformar em"** cria o alvo **e** a ligação na mesma transação, com título e área herdados:

  | Alvo                       | O que é criado                                                                                                   |
  | -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
  | **Meta**                   | `POST` interno de metas com o tipo e o alvo escolhidos no diálogo; a área vem do sonho                           |
  | **Projeto**                | projeto no status inicial da cúpula do sonho (a pessoal, se o sonho for pessoal)                                 |
  | **Viagem sonho**           | `travel_trips` com `status = 'dream'`, na cúpula do sonho; a nota segue a regra da fase 8 e as tags são copiadas |
  | **Lugar "Quero conhecer"** | `travel_places` com `kind = 'wish'`, sempre pessoal (regra da fase 8)                                            |

- **Ligar a algo que já existe**: "Ligar a…" escolhe uma meta, um projeto, uma viagem ou um lugar existentes, pelo mesmo papel de leitura do alvo.
- **Status automático**: criar ou ligar um alvo põe o sonho em "a caminho" quando ele estava "sonhando". Nunca rebaixa um realizado. Tirar a última ligação **não** volta o status (é uma escolha do dono, que pode mudar à mão).
- **Progresso no cartão**: lido na hora, sem coluna. Lê em lote, com uma consulta por tipo de alvo.

  | Alvo    | Progresso                                   | "Cumprido" quando        |
  | ------- | ------------------------------------------- | ------------------------ |
  | Meta    | percentual de `goals.readMany`              | `completedAt` preenchido |
  | Projeto | `projectProgress`                           | `closedAt` preenchido    |
  | Viagem  | status derivado da fase 8 ("planejando"...) | "concluída"              |
  | Lugar   | "quero conhecer" ou "visitado em …"         | `kind = 'visited'`       |

- **Sugestão de realizado** (decisão 21):
  - O sonho não realizado com ao menos uma ligação cumprida sai com `realizedSuggestion: { targetType, targetId, title }`. O cartão mostra "Marcar como realizado?".
  - O sino recebe **um** aviso por par (sonho, alvo cumprido), pelo horizonte de lembretes (2.13).
  - "Agora não" dispensa aquela sugestão: `dream_links.suggestion_dismissed_at`, e o aviso não volta para o mesmo alvo.
- **O outro lado**: a meta, o projeto, a viagem e o lugar mostram "Do Quadro dos Sonhos: <título>", com link, quando o leitor pode ler o sonho.
- **Apagar o alvo** apaga a ligação junto; o desfazer do alvo religa. **Apagar o sonho** apaga as ligações, mas não os alvos.
- **Cúpula** (2.14): o desfecho depende do alvo.
  - Metas não têm cúpula (fase 4): transformar um sonho de cúpula em meta cria a meta **pessoal de quem transformou**. A ligação também é pessoal (`dream_links.user_id`): os outros membros não a veem, como os companheiros da fase 8.
  - Lugares são sempre pessoais e seguem a mesma regra.
  - Projeto e viagem nascem **na cúpula do sonho**, e a ligação é visível a quem lê o sonho.

### 2.7 Realizado e o mural "Realizados"

**Decisão.** Marcar como realizado grava `status = 'realized'`, `realized_day` (obrigatório, hoje ou passado), `realized_note` ("como foi", até 1 000) e `realized_file_id` (foto opcional, pelas fontes de 2.10).

- **Saída do quadro ativo**: a leitura do quadro omite os itens de sonhos realizados. As linhas continuam, com a geometria.
- **Mural `/sonhos/realizados`**:
  - linha do tempo por ano de `realized_day` (agrupada no servidor), com a foto (ou a imagem do sonho), o título, a data e "como foi";
  - filtro por cúpula e área; contagem "12 sonhos realizados" em texto.
- **"Levar de volta"** volta o status para "a caminho" quando há ligação, ou "sonhando" sem ela, e mantém a data e o "como foi" como histórico (`realized_*` limpos, com o retrato no desfazer). Os itens reaparecem onde estavam.
- **Desfazer** em realizar e em levar de volta.

### 2.8 "Trazer de Viagens"

**Decisão.** O diálogo lista, em duas seções:

- as **viagens com status gravado `dream`** que o usuário pode ler;
- os **lugares `kind = 'wish'`** dele.

Os dois só aparecem quando ainda não têm ligação com sonho do mesmo escopo do quadro atual.

- **Escolher** cria o sonho no escopo do quadro, com título = nome da viagem ou "<nome>, <país>" do lugar, a área e as tags da viagem e a imagem = capa da viagem (cópia, 2.12). Também cria a ligação e o item no quadro, numa transação.
- **Nada entra sozinho**: não há sincronização.
- **Escopo**:
  - viagem de cúpula só aparece para um quadro da mesma cúpula;
  - viagem pessoal e lugar só aparecem para quadro pessoal;
  - para levar uma viagem pessoal a um quadro de cúpula, o caminho é "Copiar para…" depois.

### 2.9 Finanças e agenda

**Decisão.** Nenhuma ligação direta.

- O dinheiro do sonho é o da meta financeira (fase 5) ou do orçamento da viagem (fase 8), e o cartão mostra o percentual da meta.
- O horizonte, mesmo com data, **não** vira evento. A agenda mostra a meta ou a viagem em que o sonho virou, pelos provedores que já existem.
- Nenhum provedor novo, nenhuma fonte nova e nenhuma coluna em Finanças.

### 2.10 Imagens: três fontes, um caminho

**Decisão.** Toda imagem de sonho, item decorativo, fundo ou foto de realizado termina como **par de arquivos cifrados**: o arquivo principal, de até 2560 px no maior lado, e a miniatura de 480 px. Os dois são `files` comuns do cofre (AES-256-GCM, AAD do id), com `user_id` = **dono dos dados** do escopo.

**Fontes:**

- **(a) Upload**:
  - PNG, JPG ou WEBP de até **15 MiB** no arquivo escolhido;
  - o navegador decodifica, reduz para 2560 px (e 480 px na miniatura) com `canvas`/`toBlob` em WEBP de qualidade 0,9 (JPEG quando o navegador não codifica WEBP) e envia os dois em multipart (`file`, `thumb`);
  - reduzir remove EXIF e GPS;
  - o servidor confere os magic bytes, raster de até 12 MP e 4 096 px de lado, miniatura de até 480 px de lado, e recusa SVG, GIF, AVIF, HTML e poliglota (a checagem de marcação ativa da fase 1).
- **(b) Fotos do app**:
  - o seletor lista as fotos que o usuário pode ler: galeria das viagens (fase 8) e anexos de imagem das notas (fase 1), com as miniaturas servidas por `GET /files/:id`;
  - escolher **copia**: o navegador baixa a original por `GET /files/:id`, reduz e envia pelo mesmo caminho de (a);
  - sempre cópia, mesmo no mesmo escopo, para o sonho não depender da vida da foto de origem e a cúpula nunca enxergar o arquivo pessoal (2.12).
- **(c) Openverse**:
  - o servidor busca em `api.openverse.org`; a tela mostra as miniaturas pelo repasse do próprio app;
  - escolher faz o navegador baixar a imagem pelo repasse `GET /dreams/openverse/:imageId/image`, reduzir e enviar pelo caminho de (a), junto com o crédito (2.11);
  - o servidor confere o crédito contra a resposta do Openverse em cache (2.11) e grava a fonte `openverse`.

**Guardar:**

- `dreams.image_file_id`/`image_thumb_file_id`, `dream_board_items.image_file_id`/`image_thumb_file_id`, `dream_boards.background_file_id`/`background_thumb_file_id` e `dreams.realized_file_id`/`realized_thumb_file_id`.
- `file-refs.ts` passa a contar todos como referência viva.

**Servir:** `GET /files/:id` (fase 1), com `nosniff`, CSP `sandbox` e inline só para raster seguro. No canvas, o Konva carrega a imagem da mesma origem, então o canvas não fica "sujo" e a exportação funciona.

**Limites:**

- 15 MiB por arquivo enviado (413 acima);
- até 1 000 sonhos, 50 quadros e 300 itens por quadro (409 ao estourar).

**Divergência registrada:** a decisão 28 diz "os mesmos das fotos de Viagens: até 15 MB". A galeria de Viagens aceita 10 MiB. O dono decidiu **15 MiB**, e é o que vale aqui. Viagens não muda.

### 2.11 Openverse: busca, repasse e crédito

**Decisão.** O Openverse entra no molde dos clientes externos da fase 8.

- **Host fixo** `api.openverse.org`; nenhuma URL vem de parâmetro, banco ou resposta.
- **Busca**:
  - `GET /v1/images/?q=<termo>&license=cc0,by,by-sa&mature=false&page_size=20&page=<n>`;
  - o termo tem de 1 a 120 caracteres, sem controle e sem HTML;
  - a página vai de 1 a 5.
- **Leitura da resposta**: JSON com campos fechados (`id`, `title`, `creator`, `creator_url`, `license`, `license_version`, `license_url`, `foreign_landing_url`, `width`, `height`, `filetype`, `mature`):
  - strings cortadas no teto;
  - URLs só `https` e guardadas como texto, nunca buscadas;
  - `license` conferida contra a lista fechada;
  - resultado com `mature = true` ou licença fora da lista é descartado.
- **Repasse de imagem**:
  - Miniatura: `GET /dreams/openverse/:imageId/thumb`. Original: `GET /dreams/openverse/:imageId/image`.
  - O servidor chama **só** `https://api.openverse.org/v1/images/<uuid>/thumb/` (com `full_size=true` na original), com `redirect: 'error'`, timeout de 8 s e teto de 15 MiB.
  - O `imageId` é UUID validado e precisa estar no **cache da busca** do mesmo usuário (24 h). Id que não veio de uma busca dele responde 404, para o repasse não virar proxy aberto.
  - A resposta só passa se for PNG, JPEG ou WEBP pelos magic bytes, e sai com `nosniff`, `Cache-Control: no-store` e CSP `sandbox; default-src 'none'`.
  - O servidor **não** busca a URL do provedor original (Flickr, Wikimedia...), só o endpoint do próprio Openverse. Se `full_size=true` responder com redirecionamento ou erro, a original cai para a miniatura grande (`compressed=false`) e a tela avisa "imagem em resolução menor".
- **Crédito guardado** no sonho ou item: `credit_creator` (até 200), `credit_creator_url`, `credit_license` (`cc0`, `by` ou `by-sa`), `credit_license_version` (até 10), `credit_license_url`, `credit_landing_url` (URLs `https` de até 2 048) e `credit_source_id` (UUID do Openverse).
  - O servidor grava o que está **no cache da busca** para aquele id, e não o que o navegador mandou. O navegador só manda o `imageId`.
  - Crédito vazio é aceito em `cc0`, e a tela mostra "Domínio público (CC0)".
- **Exibição**: no detalhe do sonho, "Foto: <autor> · <licença> · ver origem", com links externos (`target="_blank"`, `rel="noopener noreferrer"`). No PNG exportado vai o rodapé (2.15).
- **Recursos online**: com `settings.online.enabled = false`, busca e repasse respondem 409 `invalid_state` e nenhuma chamada sai. A tela troca a aba "Buscar online" pelo aviso "Busca de imagens desligada nos Ajustes".
- **Cota e cache**:
  - fila de **1 pedido por segundo** ao Openverse (global no processo);
  - cache em memória de 200 buscas normalizadas por 24 h;
  - 429 do Openverse responde 502 `rate_limited`, com "tente de novo em instantes";
  - nenhum dado do usuário além do termo; `User-Agent` genérico do app (6.3).
- **Injetável**: `ImageSearchClient` (`search(term, page)`, `thumb(id, { fullSize })`), com o fake `packages/domain/src/test-support/dreams-fake-openverse.ts` determinístico que conta chamadas (decisão 13).

### 2.12 Cópia de imagem entre escopos

**Decisão.** Arquivo **nunca** é compartilhado entre escopos. Imagem que vai para outro escopo vira **novo par de arquivos**, com `user_id` do dono dos dados do destino.

- Upload e foto do app já são sempre cópia (2.10).
- **"Copiar para…"** (sonho de um escopo para outro, por exemplo do pessoal para a cúpula "Casa"):
  - cria um sonho novo no destino com título, frase, horizonte e área (só se o destino for pessoal; na cúpula, a área é do dono dos dados);
  - copia as tags e o crédito;
  - recifra a imagem com id novo, no servidor (decifra e cifra de novo, sem passar pelo navegador);
  - **não** copia ligações, nota nem status realizado: a cópia nasce "sonhando".
- O original pessoal continua privado; um membro da cúpula não tem caminho para o arquivo pessoal.

### 2.13 Sino: revisitar e sugestão de realizado

**Decisão.** Dois itens novos no horizonte de lembretes, sem job novo.

- **`dream_revisit`**:
  - `settings.dreams.revisit`: `off` (padrão), `monthly` ou `quarterly`;
  - a última visita é gravada por `POST /dreams/visit`, chamado ao abrir qualquer quadro (debounce de uma vez por dia), na chave interna `dreams.lastVisitAt` (instante; não entra no `settingsPatchSchema`);
  - o horizonte cria **uma** ocorrência às 09:00 locais do dia em que vence o intervalo (30 ou 90 dias depois da última visita, ou da ativação se nunca visitou);
  - visitar limpa a pendência (`clearPendingForUserItem`);
  - texto: "Faz um mês que você não visita seu Quadro dos Sonhos", com link para `/sonhos`.
- **`dream_realized`**:
  - uma ocorrência por par (sonho, ligação cumprida), às 09:00 locais do dia seguinte ao cumprimento lido;
  - texto: "Você concluiu a meta 'Juntar a entrada'. Marcar 'Casa de pedra' como realizado?", com link para o sonho;
  - marcar como realizado, dispensar ("Agora não") ou apagar o sonho ou a ligação limpa a pendência;
  - em cúpula, o aviso é de **cada membro** que pode ler o sonho e a ligação (ligação pessoal: só de quem ligou).
- **Fontes**: `REMINDER_SOURCES` ganha `dream_revisit` e `dream_realized`; `ITEM_TYPES` do horizonte também. A coluna não tem `CHECK`.

### 2.14 Cúpula: a resposta explícita do ADR 0014

**Decisão.** **Sim, o Quadro dos Sonhos pode morar numa cúpula compartilhada**, com papel pelo ADR 0014. O que é pessoal continua pessoal.

| Papel    | Lê quadros, sonhos, itens, realizados e ligações visíveis | Cria e edita sonhos, itens, layout, fundo, realizado e ligações | Apaga quadro, troca o principal e apaga sonho de outro membro | Ligação com meta ou lugar |
| -------- | --------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------- |
| `viewer` | sim                                                       | 403                                                             | 403                                                           | só as suas                |
| `editor` | sim                                                       | sim                                                             | 403                                                           | só as suas                |
| `owner`  | sim                                                       | sim                                                             | sim                                                           | só as suas                |

**Por quê sim:** um quadro do casal ou da família é conteúdo do grupo, não dado de terceiro. A cúpula "Casa" já existe. Sem cúpula, a área fingiria ser pessoal e obrigaria a migrar na 13.5.

**Como:**

- `dreams.cupola_id` e `dream_boards.cupola_id` (nulo = pessoal) e `user_id` = **dono dos dados** (quem criou).
- A autorização é uma porta só, `dreams/access.ts`, no molde de `travel/access.ts`, reusando `ROLE_RANK`, `canRead`, `canEdit` e `canOwn`.
- Não-membro e membro removido recebem **404**; membro abaixo do papel, **403**. A cúpula pessoal é sempre `owner`.
- Um quadro só recebe sonho do **mesmo escopo** (`cupola_id` igual, ou os dois nulos e o mesmo dono). Item de outro escopo responde 400 `validation_error` ("Use Copiar para…").

**O que é pessoal de quem fez:**

- a ligação com **meta** e com **lugar** (2.6);
- a **área da vida** de sonho de cúpula (é do dono dos dados, como na viagem);
- a menção em nota pessoal (2.16);
- o lembrete de revisitar (2.13).

**O que é compartilhado:** quadro, sonhos, itens, geometria, fundo, realizados, ligações com projeto e viagem da mesma cúpula, e a nota ligada pelo `page-access.ts`.

**Demais regras:**

- **Apagar**: `editor` apaga o sonho que criou e itens soltos; apagar o quadro, trocar o principal e apagar sonho de outro membro é do `owner`.
- **Sem mover entre cúpulas**: "Copiar para…" (2.12) é o caminho; mover entra na 13.5.
- **Desfazer em cúpula**: usa `assertUndoDestination`. Divergência responde 409 e nada é restaurado pela metade.
- **Até a 13.5** o uso real é de um usuário só. A matriz inteira é exercitada com usuário sintético no mesmo banco, como nas fases 6 a 8.

### 2.15 Exportar PNG

**Decisão.** A exportação é **no navegador**, pelo Konva (`stage.toBlob({ pixelRatio })`). Nada vai ao servidor e nenhum link é criado.

- **Quadro inteiro**:
  - o retângulo que envolve todos os itens visíveis, com margem de 64 px e `pixelRatio` 3;
  - teto de 8 000 px no maior lado: acima disso, a razão cai até caber, e a tela avisa.
- **Papel de parede**:
  - 16:9 (3840 × 2160) ou 9:16 (2160 × 3840);
  - um retângulo de recorte com a proporção travada, arrastável e redimensionável sobre a área livre, com prévia.
- **Rodapé de crédito**:
  - quando algum item exportado tem imagem do Openverse, uma faixa discreta no canto inferior ("Imagens: <autor> (CC BY 4.0), …"), em texto com o contraste do véu;
  - corta em 3 créditos e "+N", e a lista completa vai num `.txt` ao lado, só quando houver mais de 3;
  - CC0 não exige crédito, mas aparece se houver autor.
- **Arquivo**: `quadro-<nome-normalizado>-<AAAA-MM-DD>.png`, por link de download de `blob:`.
- **Celular**: a exportação usa o mesmo canvas, só leitura.

### 2.16 Notas, conexões, roda da vida, busca e atividade

**Decisão.**

- **Menção**:
  - O `@` das notas (fase 7) ganha o grupo **"Sonhos"**, abaixo de "Pessoas". O nó inline novo `dreamMention` (`dreamId`, `title` de uma linha) vira uma linha de `links` com `target_type = 'dream'` e `relation = 'mentions'`, como no ADR 0015.
  - **Nota pessoal** menciona sonho pessoal do dono. **Nota de cúpula** menciona sonho da mesma cúpula. Os outros casos respondem 400 e não aparecem no menu.
  - A rota genérica `POST /links` recusa `mentions` com sonho, como faz com pessoa.
- **Painel de conexões**: `PageAttached.dreams` lista os sonhos que a nota menciona e o sonho de que ela é a nota ligada, com link. Sonho apagado ou sem papel some da resposta.
- **Nota ligada**: `dreams.page_id`, única por sonho. Criar pela tela usa o modelo embutido novo **"Sonho"** (Por que eu quero, Como vai ser, Primeiros passos). Desligar não apaga a nota.
- **Roda da vida**: `GET /goals/life-wheel` (a leitura que já existe) ganha `dreamCounts: { lifeAreaId, active, realized }[]`, e cada área mostra "2 sonhos", com link para `/sonhos/todos?area=<id>`. É a adaptação da decisão 24, porque não existe página de área da vida (11.31).
- **Busca e Ctrl+K**:
  - `dream` com título, frase, tags e horizonte em texto;
  - `dream_board` com o nome;
  - a paleta abre `/sonhos/sonho/<id>` e `/sonhos/quadros/<id>`.
  - `stillVisible` confere o escopo pelo papel. Itens soltos não entram.
- **Atividade**: tipos próprios em 3.4. Os retratos guardam o que o desfazer precisa.
- **Exportação**: as 4 tabelas novas e as linhas de `files`; a importação valida e reindexa.

## 3. Esquema

### 3.1 Tabelas novas (migração `0016_dreams.sql`)

Todas usam `baseColumns()` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`) e índices parciais `deleted_at is null`. A última migração é `0015_travel.sql`. **Não há reconstrução de tabela nem coluna nova em tabela existente.**

**`dream_boards`**

| Coluna                     | Tipo                  | Regra                                                           |
| -------------------------- | --------------------- | --------------------------------------------------------------- |
| `user_id`                  | text → `users`        | dono dos dados                                                  |
| `cupola_id`                | text null → `cupolas` | nulo = pessoal                                                  |
| `name`                     | text                  | 1–80                                                            |
| `is_main`                  | integer               | 0/1                                                             |
| `background`               | text                  | `paper` \| `lavender` \| `night` \| `mist` \| `image` (`CHECK`) |
| `background_file_id`       | text null → `files`   | obrigatório quando `image`                                      |
| `background_thumb_file_id` | text null → `files`   | idem                                                            |
| `layout_revision`          | integer               | revisão do layout (2.3)                                         |
| `position`                 | integer               | ordem                                                           |
| `revision`                 | integer               | revisão otimista dos campos                                     |

Índices:

- `dream_boards_pos_idx (user_id, position) WHERE cupola_id IS NULL AND deleted_at IS NULL`;
- `dream_boards_cupola_idx (cupola_id, position) WHERE cupola_id IS NOT NULL AND deleted_at IS NULL`;
- `dream_boards_main_personal_uq (user_id) WHERE cupola_id IS NULL AND is_main = 1 AND deleted_at IS NULL`;
- `dream_boards_main_cupola_uq (cupola_id) WHERE cupola_id IS NOT NULL AND is_main = 1 AND deleted_at IS NULL`.

`CHECK`s:

- `dream_boards_background_ck`;
- `dream_boards_main_ck` (0/1);
- `dream_boards_image_ck` (`background <> 'image' OR background_file_id IS NOT NULL`).

**`dreams`**

| Coluna                                                                                                                                             | Tipo                     | Regra                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | -------------------------------------------------- |
| `user_id`                                                                                                                                          | text → `users`           | dono dos dados                                     |
| `cupola_id`                                                                                                                                        | text null → `cupolas`    | nulo = pessoal                                     |
| `title`                                                                                                                                            | text                     | 1–120                                              |
| `phrase`                                                                                                                                           | text null                | ≤ 280                                              |
| `image_file_id` / `image_thumb_file_id`                                                                                                            | text null → `files`      | os dois ou nenhum                                  |
| `image_source`                                                                                                                                     | text null                | `upload` \| `app` \| `openverse` (`CHECK`)         |
| `credit_creator`, `credit_creator_url`, `credit_license`, `credit_license_version`, `credit_license_url`, `credit_landing_url`, `credit_source_id` | text null                | só com `image_source = 'openverse'` (2.11)         |
| `life_area_id`                                                                                                                                     | text null → `life_areas` | área do dono dos dados                             |
| `horizon_kind`                                                                                                                                     | text                     | `year` \| `someday` \| `date` (`CHECK`)            |
| `horizon_year`                                                                                                                                     | integer null             | 2000–2200, só em `year`                            |
| `horizon_day`                                                                                                                                      | text null                | `AAAA-MM-DD`, só em `date`                         |
| `status`                                                                                                                                           | text                     | `dreaming` \| `on_the_way` \| `realized` (`CHECK`) |
| `page_id`                                                                                                                                          | text null → `pages`      | nota ligada, única                                 |
| `realized_day`                                                                                                                                     | text null                | obrigatório em `realized`                          |
| `realized_note`                                                                                                                                    | text null                | ≤ 1 000                                            |
| `realized_file_id` / `realized_thumb_file_id`                                                                                                      | text null → `files`      | os dois ou nenhum                                  |
| `position`                                                                                                                                         | integer                  | ordem na biblioteca                                |
| `revision`                                                                                                                                         | integer                  | revisão otimista                                   |

Índices:

- `dreams_pos_idx (user_id, position) WHERE cupola_id IS NULL AND deleted_at IS NULL`;
- `dreams_cupola_idx (cupola_id, position) WHERE cupola_id IS NOT NULL AND deleted_at IS NULL`;
- `dreams_status_idx (user_id, status) WHERE deleted_at IS NULL`;
- `dreams_area_idx (user_id, life_area_id) WHERE life_area_id IS NOT NULL AND deleted_at IS NULL`;
- `dreams_realized_idx (user_id, realized_day) WHERE status = 'realized' AND deleted_at IS NULL`;
- `dreams_page_uq (page_id) WHERE page_id IS NOT NULL AND deleted_at IS NULL`.

`CHECK`s:

- `dreams_status_ck`, `dreams_horizon_kind_ck`;
- `dreams_horizon_ck`: ano só em `year`, dia só em `date`, nada em `someday`;
- `dreams_realized_ck`: `status <> 'realized' OR realized_day IS NOT NULL`;
- `dreams_image_pair_ck`, `dreams_realized_pair_ck`;
- `dreams_source_ck`;
- `dreams_credit_ck`: crédito só com `openverse`;
- `dreams_license_ck`: `cc0`, `by` ou `by-sa`.

**`dream_board_items`**

| Coluna                                  | Tipo                  | Regra                                  |
| --------------------------------------- | --------------------- | -------------------------------------- |
| `user_id`                               | text → `users`        | dono dos dados do quadro               |
| `board_id`                              | text → `dream_boards` | quadro                                 |
| `kind`                                  | text                  | `dream` \| `text` \| `image` (`CHECK`) |
| `dream_id`                              | text null → `dreams`  | só em `dream`                          |
| `text`                                  | text null             | 1–280, só em `text`                    |
| `text_style`                            | text null             | `title` \| `phrase`, só em `text`      |
| `image_file_id` / `image_thumb_file_id` | text null → `files`   | só em `image`, os dois                 |
| `image_source` e o crédito              | como em `dreams`      | só em `image`                          |
| `x`, `y`                                | integer               | −20 000 a 20 000                       |
| `width`, `height`                       | integer               | 40 a 4 000                             |
| `rotation`                              | integer               | −180 a 180                             |
| `z`                                     | integer               | camada                                 |
| `mosaic_position`                       | integer               | ordem no mosaico                       |
| `revision`                              | integer               | revisão otimista                       |

Índices:

- `dream_board_items_board_idx (board_id, z, id) WHERE deleted_at IS NULL`;
- `dream_board_items_mosaic_idx (board_id, mosaic_position, id) WHERE deleted_at IS NULL`;
- `dream_board_items_dream_idx (dream_id) WHERE dream_id IS NOT NULL AND deleted_at IS NULL`;
- `dream_board_items_uq (board_id, dream_id) WHERE dream_id IS NOT NULL AND deleted_at IS NULL`.

`CHECK`s:

- `dream_board_items_kind_ck`;
- `dream_board_items_shape_ck`: os campos de cada `kind` e só eles;
- as faixas de geometria;
- `dream_board_items_style_ck`.

**`dream_links`**

| Coluna                    | Tipo            | Regra                                                            |
| ------------------------- | --------------- | ---------------------------------------------------------------- |
| `user_id`                 | text → `users`  | quem ligou (2.6, 2.14)                                           |
| `dream_id`                | text → `dreams` | sonho                                                            |
| `target_type`             | text            | `goal` \| `project` \| `travel_trip` \| `travel_place` (`CHECK`) |
| `target_id`               | text            | id do alvo (sem FK polimórfica; validado no serviço)             |
| `suggestion_dismissed_at` | integer null    | "Agora não" na sugestão de realizado                             |
| `revision`                | integer         | revisão otimista                                                 |

Índices:

- `dream_links_uq (dream_id, target_type, target_id) WHERE deleted_at IS NULL`;
- `dream_links_target_idx (target_type, target_id) WHERE deleted_at IS NULL`;
- `dream_links_user_idx (user_id, dream_id) WHERE deleted_at IS NULL`.

### 3.2 Contratos, colunas existentes e reuso

- **Tabelas existentes sem coluna nova:**
  - **`files`**: sem mudança. `file-refs.ts` conta os oito campos de arquivo das tabelas novas.
  - **`taggings`**: `entityType = 'dream'`.
  - **`links`**: sem mudança de esquema. `target_type = 'dream'` com `relation = 'mentions'`.
  - **`reminders`**: `entity_type` ganha `dream_revisit` (entityId = id do usuário) e `dream_realized` (entityId = id da ligação).
  - **`settings`**: sem coluna. Ganha `dreams: { revisit: 'off' | 'monthly' | 'quarterly' }` (padrão `off`) e a chave interna `dreams.lastVisitAt`.
  - **`goals`, `projects`, `travel_trips`, `travel_places`**: sem mudança. A ligação mora em `dream_links`, e as saídas dos quatro ganham `dream: { id, title } | null` (o sonho visível de origem).
  - **`pages`**: sem mudança. O modelo embutido "Sonho" entra em `note-templates.ts`.
- **Saídas** (`Dream`, `DreamDetail`, `DreamBoard`, `DreamBoardDetail`, `DreamBoardItem`, `DreamLink`, `DreamToday`, `DreamRealizedTimeline`, `DreamImageSearch`):
  - nenhum campo calculado entra na escrita (`progress`, `realizedSuggestion`, `boards`, `myRole`, `creditText`, `contrastAlpha`);
  - as entradas são `strictObject` e recusam campo extra (400).

### 3.3 Migração

Ordem da `0016`, dentro do backup `pre_migration` de sempre:

1. `CREATE TABLE` e `CREATE INDEX` das 4 tabelas.
2. Snapshot e journal do Drizzle.

**Sem semente na migração.** O quadro principal nasce no primeiro acesso (2.2), de forma idempotente. Reabrir ou fazer `setup` não cria quadro.

**`migrate.test.ts`**: um banco com 0000–0015 e dados de todas as áreas (notas, tarefas, agenda, hábitos, metas, finanças, cúpulas, pessoas e viagens com fotos e lugares) recebe a `0016` e **nada some**. Conferir:

- contagens, ids, revisões e FKs;
- que nenhum quadro nasce.

**`export.test.ts`**: as 4 tabelas e as linhas de `files` saem e voltam. A importação valida:

- dono e escopo (sonho e quadro do mesmo `cupola_id`);
- listas fechadas, dias reais e faixas de geometria;
- o par de arquivos e o crédito só em `openverse`;
- um principal por escopo;
- a ligação com alvo vivo do escopo certo (ligação órfã é descartada com aviso na importação).

A importação reindexa a busca. Uma exportação anterior à fase 9 importa sem quadro.

### 3.4 Registro de entidades

| Tipo               | Tabela              | `linkable` | `undoable` | `searchDoc`                       |
| ------------------ | ------------------- | ---------- | ---------- | --------------------------------- |
| `dream`            | `dreams`            | sim        | sim        | título + frase + tags + horizonte |
| `dream_board`      | `dream_boards`      | não        | sim        | nome                              |
| `dream_board_item` | `dream_board_items` | não        | sim        | —                                 |
| `dream_link`       | `dream_links`       | não        | sim        | —                                 |

**Escritas transacionais** (entram em `transaction-guard.test.ts`):

- criar sonho (sonho + tags + item no quadro + nota opcional);
- apagar sonho (sonho + itens + ligações + menções desligadas);
- apagar quadro (quadro + itens, promovendo o principal);
- trocar o principal;
- gravar layout (vários itens + `layout_revision`);
- transformar em (alvo + ligação + status);
- trazer de Viagens (sonho + ligação + item + cópia da capa);
- copiar para (sonho + arquivos recifrados + tags);
- realizar e levar de volta (sonho + arquivos);
- reordenar o mosaico.

**Tipos de atividade próprios:** `dream`, `dream_edit`, `dream_delete`, `dream_realize`, `dream_unrealize`, `dream_transform`, `dream_link`, `dream_copy`, `dream_board`, `dream_board_edit`, `dream_board_delete`, `dream_board_main`, `dream_board_item`, `dream_board_item_delete`, `dream_board_layout`, `dream_board_mosaic`.

**Retratos e desfazer:**

- `dream_delete` guarda o sonho, os itens (com geometria), as ligações, as tags e os links de menção;
- `dream_board_delete` guarda o quadro, os itens e o principal anterior;
- `dream_board_layout` guarda a geometria anterior de cada item tocado;
- `dream_transform` desfaz o alvo **e** a ligação e devolve o status anterior, com handler próprio (`dreamTransformUndo`) que chama o desfazer do alvo na mesma transação.

## 4. Serviços de domínio

### 4.1 Módulos puros (sem banco), em `packages/domain/src/dreams/`

- `horizon.ts`: `horizonLabel(dream, locale)`, `assertHorizon(input)`, `horizonSortKey`.
- `status.ts`:
  - `afterLink(status)`: sonhando › a caminho;
  - `afterUnrealize(hasLinks)`;
  - `realizedSuggestion(dream, links, readings)`.
- `layout.ts`:
  - `clampGeometry`, `nextZ(items)`, `centerOf(viewport)`, `boundsOf(items)`, `diffLayout(before, after)`;
  - `mosaicMove(items, itemId, target)`: nova ordem e a antiga.
- `today.ts`: `dreamOfDay(candidates, day)`. É determinístico: hash estável de `(day, userId)` sobre a lista ordenada por id, e não repete o de ontem quando há mais de um candidato.
- `contrast.ts`: `veilAlpha(meanLuminance, textLuminance)`, de 0,35 a 0,7, para atingir 4,5:1.
- `credit.ts`: `creditText(credit)`, `footerCredits(items, max = 3)`, `licenseLabel`.
- `revisit.ts`: `revisitDueDay(lastVisitAt, interval, timeZone)`.

Nada aqui toca banco. Fuso, `today` e `now` entram por parâmetro.

### 4.2 `DreamsService` (`services/dreams.ts`)

Métodos: `list(ctx, query)`, `get(ctx, id)`, `create(ctx, input)`, `update(ctx, id, baseRevision, patch)`, `remove(ctx, id)`, `reorder(ctx, ids)`, `setImage(ctx, id, upload | null)`, `realize(ctx, id, input)`, `unrealize(ctx, id)`, `realizedTimeline(ctx, query)`, `today(ctx)`, `copyTo(ctx, id, cupolaId | null)`, `impact(ctx, id)`, `setPage(ctx, id, pageId | null)`.

- **`create`**:
  - resolve o escopo (pessoal se ausente) e o papel (`editor`);
  - grava o sonho, as tags e, quando `boardId` vem, o item no quadro (no centro informado ou no fim do mosaico);
  - grava a atividade, numa transação.
- **`list`** filtra como em 2.5, sem N+1.
- **`today`**:
  - candidatos: sonhos não realizados com imagem ou frase, nos itens do **principal pessoal**;
  - aplica `dreamOfDay`;
  - devolve `null` sem candidato.
- **`realize`** valida o dia (hoje ou passado) e a foto (pelo par de 2.10); **`unrealize`** segue 2.7.
- **`copyTo`** segue 2.12 e recifra no servidor pelo `fileStore`.

### 4.3 `DreamBoardsService` (`services/dream-boards.ts`)

Métodos: `list(ctx, query)`, `get(ctx, id)`, `ensureMain(ctx)`, `create`, `update`, `remove`, `setMain(ctx, id)`, `setBackground(ctx, id, input)`, `addItem(ctx, id, input)`, `updateItem`, `removeItem`, `saveLayout(ctx, id, layoutRevision, items)`, `moveMosaic(ctx, id, itemId, input)`, `visit(ctx)`.

- **`get`**:
  - devolve o quadro, os itens ativos (sem sonho realizado), os sonhos dos itens com progresso e sugestão (lote) e o papel;
  - são quatro consultas: quadro, itens, sonhos e ligações com leituras em lote por tipo.
- **`saveLayout`**:
  - confere `layoutRevision` (409 vencida);
  - aplica `clampGeometry`, grava só os ids do quadro (id de outro quadro é 404) e sobe a revisão;
  - a atividade `dream_board_layout` é **agrupada**: movimentos seguidos do mesmo ator no mesmo quadro em até 60 s viram um registro, para o histórico não encher.
- **`ensureMain`** é idempotente e seguro para corrida: o único parcial e o `INSERT … WHERE NOT EXISTS` evitam dois principais.

### 4.4 `DreamLinksService` (`services/dream-links.ts`)

Métodos: `list(ctx, dreamId)`, `transform(ctx, dreamId, input)`, `link(ctx, dreamId, target)`, `unlink(ctx, dreamId, linkId)`, `dismissSuggestion(ctx, dreamId, linkId)`, `fromTravel(ctx, boardId, input)`, `travelCandidates(ctx, boardId)`, `readTargets(ctx, links)`, `dreamOf(ctx, targetType, targetId)`.

- **`transform`** chama os serviços de metas, projetos, viagens e lugares **pela interface pública** deles, dentro da transação aninhada. Também cria a ligação, aplica `afterLink` e grava `dream_transform`.
- **`link`** valida o alvo pelo papel de leitura do alvo e o escopo (2.6). Alvo de outro dono é 404.
- **`readTargets`** lê progresso e "cumprido" em lote, com uma consulta por tipo.
- **`dreamOf`** alimenta a saída de meta, projeto, viagem e lugar com o sonho de origem visível.

### 4.5 `DreamImagesService` (`services/dream-images.ts`)

Métodos: `upload(ctx, scope, file, thumb, source, credit?)`, `appPhotos(ctx, query)`, `search(ctx, term, page)`, `proxyThumb(ctx, imageId)`, `proxyImage(ctx, imageId)`, `copyPair(ctx, pair, targetScope)`.

- **`upload`**:
  - valida 15 MiB, os magic bytes, o raster de até 12 MP e 4 096 px e a miniatura de até 480 px;
  - cifra os dois e grava `files` com o dono dos dados do escopo;
  - com `source = 'openverse'`, o crédito sai do cache da busca (2.11).
- **`appPhotos`**:
  - lista as fotos legíveis (galeria das viagens visíveis, anexos de imagem das notas legíveis), paginada, com `fileId` e miniatura;
  - não devolve arquivo de escopo que o usuário não lê.
- **`search`**, **`proxyThumb`** e **`proxyImage`** passam pelo `ImageSearchClient` injetado, com fila de 1 por segundo, cache de 24 h por usuário e recusa com `online.enabled = false`.

### 4.6 Clientes externos

- `packages/domain/src/external/openverse.ts` implementa `ImageSearchClient` com o `http.ts` da fase 8:
  - host fixo, `redirect: 'error'`, `credentials: 'omit'`, `cache: 'no-store'`;
  - timeout de 8 s;
  - teto de 256 KiB no JSON da busca e de 15 MiB na imagem;
  - `User-Agent` próprio.
- O fake `test-support/dreams-fake-openverse.ts` responde 3 resultados fixos, imagens PNG pequenas, um resultado `mature` e um com licença `by-nc` (os dois devem ser descartados) e conta as chamadas.

### 4.7 Ajustes em serviços existentes

- **`file-refs.ts`**: os oito campos de arquivo contam como referência viva.
- **`goals.ts`, `projects.ts`, `travel-trips.ts`, `travel-places.ts`**:
  - a saída do detalhe ganha `dream` (`dreamLinks.dreamOf`);
  - apagar o alvo apaga a ligação na mesma transação, e o desfazer do alvo religa;
  - concluir meta, fechar projeto, terminar viagem e visitar lugar **não** escrevem no sonho: a sugestão é lida na hora (2.6) e o sino vem do horizonte (2.13).
- **`life-areas.ts`**: apagar a área limpa `dreams.life_area_id` do dono; o desfazer religa. A leitura da roda ganha `dreamCounts`.
- **`reminder-horizon.ts`**: coletores `dream_revisit` e `dream_realized` (2.13), dentro do orçamento de iterações.
- **`settings.ts`**: chave `dreams` nas `KEYS` e chave interna `dreams.lastVisitAt` (fora do patch).
- **`search.ts`**: `stillVisible` para `dream` e `dream_board`.
- **Menção** (`pages-content.ts` e o novo `services/dream-mentions.ts`): o nó `dreamMention` sincroniza `links` como `person-mentions.ts`, com a regra de escopo de 2.16.
- **`pages.ts` (attached)**: `PageAttached.dreams`.
- **`note-templates.ts`**: modelo embutido "Sonho".
- **`exporter.ts` e `vault.ts`**: sem lista nova; `setupFromExport` valida as 4 tabelas (3.3).

### 4.8 Jobs

Nenhum job novo. O horizonte de lembretes varre os dois itens novos na rodada de sempre. O cache do Openverse é em memória e some ao reiniciar.

## 5. API (`/api/v1`, mesmas regras de sessão, CSRF, `Origin` e cota)

### 5.1 Sonhos

| Método e caminho                                                                         | Uso                                                                                 |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `GET /dreams?status=&areaId=&tagId=&horizon=&boardId=&cupolaId=&q=&sort=&cursor=&limit=` | biblioteca                                                                          |
| `POST /dreams`                                                                           | cria (opcionalmente já no quadro: `boardId`, `at`)                                  |
| `GET /dreams/today`                                                                      | sonho do dia (Início)                                                               |
| `GET /dreams/realized?cupolaId=&areaId=`                                                 | mural "Realizados" com linha do tempo                                               |
| `PUT /dreams/order`                                                                      | `{ ids }`                                                                           |
| `POST /dreams/visit`                                                                     | marca a visita (2.13)                                                               |
| `GET /dreams/:id`                                                                        | detalhe com quadros, ligações, progresso e sugestão                                 |
| `PATCH /dreams/:id`                                                                      | edita (`baseRevision`); tags substituem o conjunto; `pageId` liga ou desliga a nota |
| `DELETE /dreams/:id`                                                                     | exclusão lógica com desfazer                                                        |
| `GET /dreams/:id/impact`                                                                 | quantos quadros, ligações e menções                                                 |
| `PUT /dreams/:id/image`                                                                  | `{ upload }` (ids dos arquivos já enviados) ou `null`                               |
| `POST /dreams/:id/realize`                                                               | `{ day, note, photo }`                                                              |
| `POST /dreams/:id/unrealize`                                                             | levar de volta                                                                      |
| `POST /dreams/:id/copy`                                                                  | `{ cupolaId \| null }` (2.12)                                                       |

As estáticas (`today`, `realized`, `order`, `visit`) entram antes de `/dreams/:id`.

### 5.2 Ligações e Viagens

| Método e caminho                                | Uso                                                                          |
| ----------------------------------------------- | ---------------------------------------------------------------------------- |
| `GET /dreams/:id/links`                         | ligações visíveis com progresso                                              |
| `POST /dreams/:id/transform`                    | `{ target: 'goal' \| 'project' \| 'travel_trip' \| 'travel_place', fields }` |
| `POST /dreams/:id/links`                        | `{ targetType, targetId }`                                                   |
| `DELETE /dreams/:id/links/:linkId`              | desliga com desfazer                                                         |
| `POST /dreams/:id/links/:linkId/dismiss`        | "Agora não" na sugestão                                                      |
| `GET /dreams/boards/:boardId/travel-candidates` | viagens sonho e lugares desejados ainda sem sonho                            |
| `POST /dreams/boards/:boardId/from-travel`      | `{ tripId } \| { placeId }`                                                  |

### 5.3 Quadros e itens

| Método e caminho                                    | Uso                                                                     |
| --------------------------------------------------- | ----------------------------------------------------------------------- |
| `GET /dreams/boards?cupolaId=`                      | quadros legíveis (cria o principal pessoal se não houver)               |
| `POST /dreams/boards`                               | cria                                                                    |
| `PUT /dreams/boards/order`                          | `{ ids }`                                                               |
| `GET /dreams/boards/:id`                            | quadro com itens ativos, sonhos e papel                                 |
| `PATCH /dreams/boards/:id`                          | nome (`baseRevision`)                                                   |
| `DELETE /dreams/boards/:id`                         | apaga com desfazer (promove o principal)                                |
| `PUT /dreams/boards/:id/main`                       | torna principal                                                         |
| `PUT /dreams/boards/:id/background`                 | `{ background, upload? }`                                               |
| `POST /dreams/boards/:id/items`                     | `{ kind, dreamId? \| text? \| upload?, geometry? }`                     |
| `PATCH /dreams/boards/:id/items/:itemId`            | texto ou estilo (`baseRevision`)                                        |
| `DELETE /dreams/boards/:id/items/:itemId`           | apaga com desfazer                                                      |
| `PUT /dreams/boards/:id/layout`                     | `{ layoutRevision, items: [{ id, x, y, width, height, rotation, z }] }` |
| `POST /dreams/boards/:id/items/:itemId/mosaic-move` | `{ beforeId \| null, layoutRevision }`                                  |

As estáticas `/dreams/boards`, `/dreams/boards/order` entram antes de `/dreams/:id`.

### 5.4 Imagens e Openverse

| Método e caminho                               | Uso                                                                           |
| ---------------------------------------------- | ----------------------------------------------------------------------------- |
| `POST /dreams/images`                          | multipart (`file`, `thumb`, `scope`, `source`, `openverseId?`); devolve o par |
| `GET /dreams/images/app-photos?cursor=&limit=` | fotos do app legíveis para cópia                                              |
| `GET /dreams/openverse?q=&page=`               | busca (409 com recursos online desligados)                                    |
| `GET /dreams/openverse/:imageId/thumb`         | repasse da miniatura                                                          |
| `GET /dreams/openverse/:imageId/image`         | repasse da original                                                           |

O multipart novo é **um**: `POST /dreams/images`, com teto de 15 MiB + 1 MiB de miniatura + moldura. Entra na exceção estreita do `contentTypeGuard`, como a galeria da fase 8.

### 5.5 Ajustes, busca, Início, sino e outras áreas

- `GET/PATCH /settings` aceita `dreams: { revisit }`.
- `GET /search` devolve `dream` e `dream_board`.
- `GET /dreams/today` alimenta o cartão da Início.
- `GET /goals/:id`, `GET /projects/:id`, `GET /travel/trips/:id` e `GET /travel/places` ganham `dream`.
- `GET /goals/life-wheel` ganha `dreamCounts`.
- `GET /pages/:id/attached` ganha `dreams`.

**Formas de saída** (`packages/contracts/src/dreams.ts`):

- **`Dream`**: `id`, `title`, `phrase`, `cupolaId`, `myRole`, `status`, `horizon: { kind, year, day }`, `image: { fileId, thumbFileId, source } | null`, `credit: DreamCredit | null`, `lifeAreaId`, `tagIds`, `page: { id, title } | null`, `boardIds`, `progress: DreamProgress[]`, `realizedSuggestion`, `realized: { day, note, photo } | null`, `position`, `revision`, `createdAt`, `updatedAt`.
- **`DreamProgress`**: `{ linkId, targetType, targetId, title, label, percent | null, fulfilled }`.
- **`DreamBoard`**: `id`, `name`, `cupolaId`, `myRole`, `isMain`, `background`, `backgroundImage`, `layoutRevision`, `position`, `counts: { dreams, items }`, `revision`.
- **`DreamBoardDetail`**: o resumo + `items: DreamBoardItem[]` + `dreams: Dream[]`.
- **`DreamBoardItem`**: união por `kind`, todos com `{ id, x, y, width, height, rotation, z, mosaicPosition, revision }`:
  - `dream`: `dreamId`;
  - `text`: `text`, `textStyle`;
  - `image`: `image`, `credit`.
- **`DreamToday`**: `{ dream: Dream, boardId } | null`.
- **`DreamRealizedTimeline`**: `{ total, years: [{ year, dreams: Dream[] }] }`.
- **`DreamImageSearch`**: `{ items: [{ id, title, creator, license, licenseVersion, width, height }], page, hasMore }`.

### 5.6 Contratos e `LIMITS`

**Arquivo novo** `dreams.ts`, com:

- `DREAM_STATUSES`, `DREAM_HORIZON_KINDS`, `DREAM_BOARD_BACKGROUNDS`, `DREAM_ITEM_KINDS`, `DREAM_TEXT_STYLES`, `DREAM_LINK_TARGETS`, `DREAM_IMAGE_SOURCES`, `DREAM_LICENSES`, `DREAM_REVISIT`;
- os schemas de entrada e saída.

**Acréscimos** em `reminders.ts`, `settings.ts`, `pages.ts` (`PageAttached.dreams`), `notes-doc.ts` (`dreamMention`), `goals.ts`, `projects.ts`, `travel.ts` (`dream` na saída), `activity.ts`, `search.ts`, `common.ts` e `index.ts`.

**Tetos:**

- **Campos**: `dreamTitle` 120, `dreamPhrase` 280, `dreamRealizedNote` 1 000, `dreamBoardName` 80, `dreamItemText` 280, `dreamCreditText` 200, `dreamCreditUrl` 2 048, `dreamSearchTerm` 120.
- **Listas**: `dreams` 1 000, `dreamBoards` 50, `dreamBoardItems` 300, `dreamTagsPerDream` 20, `dreamLinksPerDream` 10, `dreamLayoutBatch` 300, `dreamSearchPage` 5, `dreamSearchResults` 20.
- **Números**: `dreamImageMaxBytes` 15 MiB, `dreamThumbMaxBytes` 1 MiB, `dreamImageMaxSide` 2 560 (enviado, com teto de servidor de 4 096), `dreamThumbSide` 480, `dreamImageMaxPixels` 12 000 000, `dreamCoord` 20 000, `dreamSizeMin` 40, `dreamSizeMax` 4 000, `dreamExportMaxSide` 8 000, `dreamOpenversePerSecond` 1, `dreamOpenverseCacheHours` 24, `dreamUndoSteps` 100.

### 5.7 Cliente do front

**Arquivos:** `apps/web/src/api/dreams.ts`, `dream-boards.ts`, `dream-images.ts` e os hooks.

**Chaves:** `['dreams']`, `['dreams', 'list', filtros]`, `['dreams', id]`, `['dreams', 'today']`, `['dreams', 'realized', filtros]`, `['dreams', 'boards']`, `['dreams', 'boards', id]`, `['dreams', 'openverse', termo, página]`, `['dreams', 'app-photos']`.

**Invalidação:**

- escrita de sonho: `['dreams']`, `['search']` e `['dreams', 'today']`;
- layout: só `['dreams', 'boards', id]`, com atualização otimista;
- transformar: também `['goals']`, `['projects']` ou `['travel']`;
- realizar: `['dreams', 'realized']`.

### 5.8 Códigos de erro

| Situação                                                                                                      | Código HTTP / `code`                       |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| corpo inválido, campo calculado na entrada, horizonte incoerente, item de outro escopo, menção fora do escopo | 400 `validation_error`                     |
| sonho, quadro, item, ligação, alvo, arquivo, cúpula de outro dono; `imageId` que não veio da busca do usuário | 404 `not_found`                            |
| membro abaixo do papel                                                                                        | 403 `forbidden`                            |
| revisão ou `layoutRevision` vencida, teto de lista, mesmo sonho duas vezes no quadro, ligação repetida        | 409 `conflict`                             |
| recursos online desligados (busca e repasse do Openverse)                                                     | 409 `invalid_state`                        |
| imagem acima de 15 MiB ou miniatura acima de 1 MiB                                                            | 413 `payload_too_large`                    |
| Openverse fora do ar, timeout, 429 ou resposta acima do teto                                                  | 502 `network` / `timeout` / `rate_limited` |
| sessão, CSRF, `Origin`, `content-type`                                                                        | 401/403/415 (guardas da fase 0)            |

A mensagem é fechada e nunca ecoa o título, a frase, o termo buscado ou a URL.

## 6. Segurança

### 6.1 Modelo de ameaça

**Ativos novos:**

- **o que o dono deseja**: sonhos, frases e "como foi", muitas vezes íntimos;
- **imagens**: inclusive fotos pessoais copiadas;
- **o que o dono busca no Openverse**.

**Adversários:**

- os de sempre: site malicioso, conteúdo hostil, outro programa local, disco roubado e dependência comprometida;
- **o Openverse** e os provedores de imagem, que devolvem JSON, texto e bytes hostis;
- **membro de cúpula** com papel menor.

### 6.2 SSRF e proxy aberto no repasse do Openverse

- **Host fixo** `api.openverse.org`. Caminho montado só com um UUID validado. Sem redirecionamento, com timeout e teto (2.11).
- **Repasse fechado**: o `imageId` precisa estar no cache da busca do mesmo usuário. O servidor nunca busca `url`, `thumbnail`, `foreign_landing_url` nem `creator_url` vindos da resposta.
- **Tipo**: só raster pelos magic bytes. Servido com `nosniff`, CSP `sandbox` e sem refletir o `content-type` remoto.
- **Termo**: até 120 caracteres, sem controle, codificado por `URLSearchParams`. Não é logado.

### 6.3 Privacidade: o que sai da máquina

| Destino   | O que sai                                                               | O que nunca sai                                                       |
| --------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Openverse | o termo digitado, a página, o UUID da imagem e um `User-Agent` genérico | quem buscou, sonhos, títulos, imagens enviadas, o IP do navegador     |
| Google    | nada de sonho                                                           | tudo                                                                  |
| IA        | nada nesta fase                                                         | tudo (regra para a 11: sonho fora do contexto por padrão, com opt-in) |

**Log:** nenhum título, frase, termo, nome de arquivo, crédito ou URL. O erro externo leva o id da chamada e o código fechado.

### 6.4 CSP

**Sem mudança.**

- O Konva desenha em `<canvas>`, sem worker, sem `eval` e sem `<style>`. As imagens vêm de `/files/:id` e do repasse, os dois `'self'`.
- A exportação usa `blob:`, já liberado em `img-src` desde a fase 1, e o link de download não precisa de diretiva.
- **Teste**: S28 ganha a varredura de `api.openverse.org` (a CSP não pode citar, o `dist` não pode conter), e a tela do quadro não injeta `<style>`.

### 6.5 Imagens, poliglota e órfãos

- Valem as regras da galeria da fase 8, com 15 MiB.
- O navegador reduz a imagem, mas o servidor **não confia** nisso: confere os magic bytes, as dimensões e a marcação ativa nos dois arquivos do par.
- `fileHasLiveReference` conta os oito campos. Trocar a imagem é exclusão lógica do par anterior com desfazer. O risco de purga antes do desfazer é o mesmo aceito desde a fase 1.

### 6.6 Isolamento por `user_id` e por cúpula

- Porta única `dreams/access.ts`: `requireDream`, `requireBoard` e `requireItem` devolvem a linha, o escopo e o papel.
- Toda tabela filha confere o `board_id` ou `dream_id` da linha resolvida.
- A ligação pessoal (meta e lugar) de outro membro **não aparece** (ausente, não vazio).
- O seletor de fotos do app só lista o que o usuário lê, e "Copiar para…" exige `editor` no destino e leitura na origem.

### 6.7 Google, IA e exportação

- Nada de sonho vai ao Google. O motor de envio não conhece `dream*`.
- Nada vai à IA.
- Exportação e backup como em 3.3.

### 6.8 Termos do Openverse e das licenças

- **Openverse**: uso da API pública anônima com fila de 1 pedido por segundo, cache e `User-Agent` do app, sem raspagem em massa.
- **Licenças**: o app só oferece CC0, BY e BY-SA:
  - o crédito é guardado e exibido;
  - o PNG exportado leva o rodapé;
  - a BY-SA é exibida com a versão da licença e o link, para o dono saber que derivados herdam a licença.
  - A tela diz "Confira a licença antes de publicar" no detalhe do crédito.

### 6.9 Tetos e custo

- **Tetos**: 1 000 sonhos, 50 quadros, 300 itens por quadro, 10 ligações e 20 tags por sonho, lote de layout de 300 itens e 15 MiB por imagem.
- **Leituras**: o quadro é lido em quatro consultas, a biblioteca sem N+1 e o sonho do dia com uma consulta e o módulo puro.
- **Medições**: `docs/medicoes/fase-9.md`.

### 6.10 Testes de segurança obrigatórios

**Isolamento:**

- sonho, quadro, item, ligação e arquivo de outro dono respondem **404** em toda rota com id (matriz com usuário sintético e cúpula alheia);
- `viewer` escrevendo e `editor` apagando quadro respondem **403**;
- item de outro escopo responde 400;
- ligação pessoal de outro membro não aparece.

**Openverse:**

- o repasse com `imageId` que não veio da busca do usuário responde 404;
- não segue redirecionamento;
- recusa resposta não raster e acima do teto;
- descarta `mature` e licença fora da lista;
- com `online.enabled = false`, a busca e o repasse respondem 409, e o fake não registra chamada.

**Imagens:** SVG, HTML, poliglota, 16 MiB e miniatura grande são recusados.

**Logs e serviços externos:** nenhum log com título, frase, termo ou URL. Nada chega ao Google.

## 7. Front

### 7.1 Rotas (substituem o `AreaPlaceholderPage` de `/sonhos`)

| Rota                                                          | Tela                                                            |
| ------------------------------------------------------------- | --------------------------------------------------------------- |
| `/sonhos`                                                     | o quadro principal pessoal (redireciona para o id)              |
| `/sonhos/quadros`                                             | lista de quadros (pessoais e das cúpulas)                       |
| `/sonhos/quadros/:boardId?visao=livre\|mosaico`               | o quadro                                                        |
| `/sonhos/todos?status=&area=&tag=&horizonte=&quadro=&cupula=` | biblioteca                                                      |
| `/sonhos/realizados`                                          | mural "Realizados"                                              |
| `/sonhos/sonho/:dreamId`                                      | detalhe do sonho (página; abre também em painel sobre o quadro) |

**Convenções da área:**

- bloco lazy próprio, `data-area="dreams"`, tokens `--area-dreams-*` e ícone `Sparkles`, já em `areas.ts`;
- o Konva fica num **chunk separado**, carregado só por `/sonhos/quadros/:id` na visão livre;
- o atalho **S** (com o foco fora de campo de texto) cria sonho em qualquer tela de `/sonhos`; conferir conflito na F2;
- o router test do placeholder ("O Quadro dos Sonhos chega na próxima etapa.") é trocado pelo da tela real.

### 7.2 Decisão → telas

| Decisão do dono                  | Telas exigidas                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Sonho (campos)                | diálogo "Novo sonho" e "Editar", detalhe `/sonhos/sonho/:id`, cartão no quadro e no mosaico                                                      |
| 2. Área livre + mosaico          | `/sonhos/quadros/:id?visao=livre` e `?visao=mosaico`, link "Ver como mosaico"                                                                    |
| 3. Vários quadros                | `/sonhos/quadros`, diálogo "Novo quadro", "Tornar principal", "Pôr no quadro…"                                                                   |
| 4. Três fontes de imagem         | seletor de imagem com abas "Do computador", "Fotos do app" e "Buscar online"                                                                     |
| 5. Transformar em                | menu "Transformar em…" e "Ligar a…" no cartão e no detalhe, progresso no cartão, "Do Quadro dos Sonhos" em `/metas/:id`, projeto, viagem e lugar |
| 6. Realizado                     | diálogo "Marcar como realizado", `/sonhos/realizados`, "Levar de volta"                                                                          |
| 7. Cartão na Início              | cartão "Do Quadro dos Sonhos" em `/`                                                                                                             |
| 8. Cúpula                        | seletor de escopo em "Novo quadro" e "Novo sonho", filtro de cúpula, "Copiar para…", papel em leitura                                            |
| 9. Lembrete                      | `/configuracoes` (bloco "Quadro dos Sonhos"), painel do sino                                                                                     |
| 10. Exportar PNG                 | diálogo "Exportar" com "Quadro inteiro" e "Papel de parede" (16:9, 9:16, recorte e prévia)                                                       |
| 11. Protótipo                    | `design/prototipos/sonhos/` (pista P)                                                                                                            |
| 12–13. Fora de escopo e processo | sem tela; esta tabela e a seção 9                                                                                                                |
| 14. Openverse                    | aba "Buscar online", crédito no detalhe, aviso de desligado                                                                                      |
| 15. Itens soltos                 | "Adicionar frase" e "Adicionar imagem" na barra do quadro                                                                                        |
| 16. Fundo                        | diálogo "Fundo do quadro" com 4 prontos e "Sua imagem", prévia do véu                                                                            |
| 17. Posição por quadro e mosaico | área livre e mosaico com "Mover para…"                                                                                                           |
| 18. Celular                      | quadro em 360 px no mosaico; área livre só leitura com aviso                                                                                     |
| 19. Desfazer                     | Ctrl+Z/Ctrl+Shift+Z na área livre (e botões na barra), toast "Desfazer" do app                                                                   |
| 20. Biblioteca                   | `/sonhos/todos`                                                                                                                                  |
| 21. Status automático e sugestão | selo "a caminho", "Marcar como realizado?" no cartão e no sino                                                                                   |
| 22. Trazer de Viagens            | diálogo "Trazer de Viagens" na barra do quadro                                                                                                   |
| 23. Finanças                     | sem tela nova (percentual da meta no cartão)                                                                                                     |
| 24. Notas e conexões             | menu `@` com grupo "Sonhos", painel de conexões da nota, contagem na roda da vida                                                                |
| 25. Cópia entre escopos          | aviso no "Pôr no quadro" de cúpula com foto pessoal; "Copiar para…"                                                                              |
| 26. Rodízio                      | cartão da Início                                                                                                                                 |
| 27. Exportar (detalhe)           | diálogo "Exportar" com rodapé de crédito                                                                                                         |
| 28. Limites                      | erro por arquivo no seletor ("acima de 15 MB")                                                                                                   |
| 29. Busca e atividade            | Ctrl+K, histórico de atividade                                                                                                                   |
| 30. Agenda                       | nenhuma (por decisão)                                                                                                                            |

### 7.3 O quadro: barra, área livre e mosaico

**Barra:**

- nome do quadro com seletor de quadros, a alternância "Área livre / Mosaico" e os botões:
  - "Novo sonho", "Adicionar frase", "Adicionar imagem", "Trazer de Viagens";
  - "Fundo", "Exportar", "Desfazer" e "Refazer" (só na área livre).
- Menu do quadro: "Renomear", "Tornar principal" e "Apagar quadro".

**Área livre:**

- o canvas ocupa a tela abaixo da barra, com zoom (botões, "Ajustar à tela" e a roda com Ctrl);
- o cartão do sonho tem a imagem, o título e o selo do status quando "a caminho", e mostra o progresso numa linha;
- clique duplo abre o detalhe em painel lateral;
- a frase solta usa a serifa do Ateliê no estilo "título" e a cursiva leve no estilo "frase";
- o item selecionado mostra as alças e uma mini-barra: "Trazer para frente", "Enviar para trás", "Apagar" e, no sonho, "Abrir";
- estado vazio: "Seu quadro está vazio. Crie um sonho ou traga de Viagens."

**Mosaico:**

- grade masonry (CSS columns), com 2 colunas em 360 px e 4 em 1280 px;
- cada cartão é focável, com menu (abrir, mover para…, tirar do quadro, apagar) e `aria-label` completo ("Casa de pedra, sonho, a caminho, meta 40%, 2027").

### 7.4 Detalhe do sonho

- **Cabeçalho**: imagem grande (com crédito quando houver), título, frase, horizonte, área, tags e status.
- **Ações**: "Editar", "Transformar em…", "Ligar a…", "Marcar como realizado", "Pôr no quadro…", "Copiar para…", "Apagar".
- **Seções**:
  - **Caminho**: as ligações com progresso, "desligar" e a sugestão;
  - **Quadros onde aparece**;
  - **Nota**: abrir, criar pelo modelo "Sonho", desligar;
  - **Realizado**: data, foto e "como foi", quando houver.

### 7.5 Seletor de imagem

Um diálogo com três abas:

- **Do computador**: arrastar ou escolher; prévia e redução no navegador; erro por arquivo.
- **Fotos do app**: grade paginada das fotos legíveis, agrupada por "Viagens" e "Notas".
- **Buscar online**: campo com Enter, grade de 20 miniaturas pelo repasse, "mais resultados" até a página 5 e, em cada resultado, o autor e a licença em texto.
  - Some com "Recursos online" desligado e mostra o aviso.

Escolher mostra o progresso do envio e devolve o par.

### 7.6 Biblioteca, quadros e realizados

- **`/sonhos/todos`**: filtros no topo, grade de cartões (lista em 360 px), seleção e "Pôr no quadro…" em lote (até 50). Vazio, carregando e erro.
- **`/sonhos/quadros`**: cartões com a miniatura do fundo, o nome, a contagem, o selo "Principal" e a cúpula.
- **`/sonhos/realizados`**: linha do tempo vertical por ano, cartões com a foto, data e "como foi", "Levar de volta", contagem e filtros.

### 7.7 Início: "Do Quadro dos Sonhos"

- O cartão segue o `cartao--sonho` do Ateliê, reproduzido como foi aprovado no protótipo (P):
  - a imagem do sonho ocupa o topo, com o véu lavanda;
  - abaixo, a frase (ou o título, se não houver frase), o rótulo "Quadro dos Sonhos · 2027" e o link "Ver quadro";
  - a imagem tem texto alternativo.
- Sem candidato, o cartão não aparece.
- Fica depois de `TodayTrip` na ordem de `pages.tsx`.

### 7.8 Exportar

- O diálogo tem duas opções:
  - **Quadro inteiro**, com o tamanho final estimado;
  - **Papel de parede**, com os botões 16:9 e 9:16 e o retângulo de recorte sobre a área livre.
- Antes de baixar, mostra a prévia em miniatura com o rodapé de crédito.
- No celular, a opção usa o recorte centralizado, sem arrastar.

### 7.9 Busca, sino, notas, roda da vida e Ajustes

- **Ctrl+K**: "Sonho", com ícone `Sparkles`, e "Quadro dos Sonhos".
- **Sino**: os dois avisos de 2.13, com o link certo.
- **Menu `@`**: grupo "Sonhos" com a miniatura e o título.
- **Painel de conexões**: grupo "Sonhos".
- **Roda da vida**: "N sonhos" por área.
- **`/configuracoes`**: bloco "Quadro dos Sonhos" com "Lembrar de revisitar: Desligado / Todo mês / A cada três meses".

### 7.10 Estados, teclado, celular e acessibilidade

- **Estados e anúncios**:
  - vazio, carregando e erro em toda tela, com foco visível;
  - `aria-live` ao criar, mover, girar, realizar, apagar e desfazer;
  - nenhuma informação só por cor: status e licença em texto.
- **Área livre**: `aria-hidden`, com o mosaico como equivalente completo e o link de pular sempre visível.
- **Tamanhos**:
  - 360 px: mosaico, diálogos em tela cheia e área livre só leitura;
  - 1280 px: área livre com painel lateral.
- **Cores e texto**:
  - claro e escuro pelos tokens `--area-dreams-*`, sem cor fixa (`no-fixed-colors`);
  - títulos e frases saem como texto do React com `<bdi>`;
  - no canvas, o texto é desenhado pelo Konva com a fonte do app já carregada (a tela espera `document.fonts.ready` antes do primeiro desenho).
- **Movimento**: `prefers-reduced-motion` desliga as animações de entrada dos cartões e o rodízio com transição.

## 8. Dependências novas

| Dependência   | Versão | Onde                                       | Por quê                                                                  |
| ------------- | ------ | ------------------------------------------ | ------------------------------------------------------------------------ |
| `konva`       | `^10`  | `apps/web` (import dinâmico na área livre) | canvas 2D com arrastar, `Transformer`, camadas e `toBlob`; MIT; sem rede |
| `react-konva` | `^19`  | `apps/web` (idem)                          | ligação com o React 19.3 do app; MIT                                     |

- A versão exata é conferida pela F5 no registro do npm na hora de instalar: a do `konva` compatível com o `react-konva` 19, licença MIT, sem `postinstall` e sem dependência de runtime além do `react`. O `package-lock.json` muda só por essas duas.
- **Nada mais**:
  - a redução de imagem usa `canvas`/`toBlob`;
  - o mosaico usa CSS columns e o arrastar é o HTML nativo da fase 8;
  - a exportação usa o Konva;
  - o cliente do Openverse usa o `http.ts` da fase 8.
- **CSP**: sem mudança (6.4).

## 9. Plano de implementação

A construção é em TDD (vermelho, verde, refatorar), um comportamento por vez, pela interface pública.

- A fronteira principal é a **rota HTTP** com Hono, domínio e banco temporário real, no molde de `travel.test.ts`.
- A secundária é o **e2e Playwright**.
- Os testes de tela com `fake-api` ficam onde a regra é visual: véu, rodízio, cartão e geometria da área livre.
- O Openverse é fake injetável, e a guarda de rede do Vitest continua valendo.

### 9.1 Pista P — protótipo (bloqueia F3 e F5)

**Entrega:** `design/prototipos/sonhos/` (`index.html`, `estilos.css`, `NOTAS.md`), HTML estático com os tokens do Ateliê.

**Telas:**

- **área livre** com 6 cartões girados, uma frase-título, uma imagem decorativa e a barra;
- os **quatro fundos** e um fundo com imagem e véu;
- o **mosaico** em 1280 e 360 px;
- o **detalhe** do sonho com o caminho (meta 40%, viagem planejando) e a sugestão de realizado;
- o mural **"Realizados"** com linha do tempo;
- o **seletor de imagem** com as três abas;
- o **cartão da Início**;
- o diálogo de **exportar papel de parede**.

**Variantes:** claro e escuro.

O dono aprova antes de F3 e F5. A aprovação é registrada no commit.

**Posse:** só `design/prototipos/sonhos/**`.

### 9.2 Pista A — contratos, banco e registro (bloqueia o resto)

**A1 — contratos** (`packages/contracts`): `dreams.ts`, os acréscimos de 5.6 e os testes.

Testes primeiro, nesta ordem:

1. Sonho recusa:
   - título vazio ou acima de 120, frase acima de 280;
   - horizonte incoerente (ano em `someday`, dia inválido, ano 1999);
   - status fora da lista, `realized` sem dia, dia futuro;
   - crédito sem `openverse`, licença `by-nc`.
2. Quadro recusa nome vazio ou acima de 80, e fundo `image` sem arquivo.
3. Item recusa:
   - `kind` fora da lista, campo de outro `kind`;
   - geometria fora da faixa, rotação 181;
   - texto acima de 280.
4. Layout recusa lote acima de 300 e id repetido.
5. Ligação recusa alvo fora dos quatro.
6. `settings.dreams.revisit` aceita os três valores.
7. Campo calculado na entrada é 400.
8. `LIMITS`.

**A2 — banco** (`packages/db`): `schema/dreams.ts`, `0016_dreams.sql`, snapshot, `migrate.test.ts` e `export.test.ts`.

Testes primeiro:

1. A migração 0015 › 0016 preserva tudo e nenhum quadro nasce.
2. Os únicos (principal pessoal e por cúpula, sonho no quadro, ligação e nota) recusam duplicata.
3. Os `CHECK`s de horizonte, realizado, par de arquivos, crédito e forma do item.
4. As FKs.
5. Exportação e importação.
6. `fileHasLiveReference` com os oito campos.

**A3 — registro** (`entities.ts`, tipos em `activity.ts`):

Testes primeiro:

1. Sonho e quadro são pesquisáveis e o documento tem frase e tags.
2. Os tipos não repetem.
3. `dream_delete` restaura itens com geometria, ligações e menções.
4. `dream_board_delete` restaura o principal.
5. `dream_board_layout` restaura a geometria.
6. `dream_transform` desfaz o alvo e a ligação.

### 9.3 Pista B — domínio (depende de A)

| Pista | Escopo                                    | Arquivos                                                                                                                                                                                                               | O que testa                                                                                                                                                                              |
| ----- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1    | módulos puros                             | `packages/domain/src/dreams/{horizon,status,layout,today,contrast,credit,revisit}.ts`                                                                                                                                  | um teste por regra de 4.1                                                                                                                                                                |
| B2    | sonhos e quadros                          | `dreams/access.ts`, `services/dreams.ts`, `services/dream-boards.ts`, `services/file-refs.ts`                                                                                                                          | CRUD, revisão, principal idempotente e promovido, item do mesmo escopo, layout com revisão e agrupamento, mosaico, realizar e levar de volta, sonho do dia, copiar para, matriz de papel |
| B3    | ligações                                  | `services/dream-links.ts`, `services/goals.ts`, `services/projects.ts`, `services/travel-trips.ts`, `services/travel-places.ts`                                                                                        | transformar nos quatro alvos, ligar, status automático, progresso em lote, sugestão e dispensa, apagar o alvo desliga, `dream` na saída, Trazer de Viagens, ligação pessoal invisível    |
| B4    | imagens e Openverse                       | `services/dream-images.ts`, `external/openverse.ts`, `test-support/dreams-fake-openverse.ts`                                                                                                                           | 15 MiB, magic bytes, par, cópia recifrada, fotos do app legíveis, busca filtrada, repasse fechado ao cache, 1 por segundo, `online` desligado, sem redirect, fake conta chamadas         |
| B5    | menção, nota, roda, sino, ajustes e busca | `services/dream-mentions.ts`, `services/pages-content.ts`, `services/pages.ts` (attached), `note-templates.ts`, `services/life-areas.ts`, `services/reminder-horizon.ts`, `services/settings.ts`, `services/search.ts` | menção pelo escopo, attached, modelo "Sonho", `dreamCounts`, revisitar mensal e trimestral, sugestão no sino por membro, `stillVisible`                                                  |
| B6    | fiação                                    | `services/index.ts`, `packages/domain/src/index.ts`, `vault.ts`, `exporter.ts`                                                                                                                                         | serviços, cliente injetável, import valida as 4 tabelas, export redondo                                                                                                                  |

### 9.4 Pista C — servidor

**Arquivos:**

- `apps/server/src/routes/dreams.ts`, `dream-boards.ts` e `dream-images.ts`;
- acréscimos em `app.ts` e em `security.ts` (um multipart novo);
- o OpenAPI;
- os testes `dreams.test.ts`, `dream-boards.test.ts`, `dream-images.test.ts`, `dreams-security.test.ts` e `dreams-integration.test.ts`.

Testes primeiro, nesta ordem:

1. CRUD de sonho e 409 de revisão.
2. Quadros, principal e itens.
3. Layout e mosaico.
4. Realizar e realizados.
5. Transformar e ligar.
6. Trazer de Viagens.
7. Imagens (os três caminhos).
8. Openverse com fake.
9. Settings, busca, attached, roda, Início e sino.
10. Matriz de 404/403 com usuário sintético.
11. Tetos.

### 9.5 Pista F — front (começa contra a `fake-api`)

1. **F1 — cliente**: `api/dreams*`, `api/dream-*` e `test/fake-api.ts`. A fake-api é fiel: principal idempotente, layout com revisão, progresso, sugestão e Openverse sem rede.
2. **F2 — rotas, biblioteca, quadros, realizados e detalhe**:
   - `pages/dreams/{dreams-routes,dream-library,dream-boards-page,dream-realized,dream-detail,dream-form,dream-card,dream-format,board-header}.tsx` e `router.tsx`, com testes;
   - atalho S, filtros, 360 px, estados, realizar e levar de volta.
3. **F3 — mosaico, seletor de imagem e fundo**:
   - `pages/dreams/{board-mosaic,image-picker,image-reduce,background-dialog,veil}.tsx`, com testes;
   - depois de P.
4. **F4 — ligações e outras áreas**:
   - `pages/dreams/{transform-dialog,link-dialog,travel-import-dialog,dream-progress}.tsx`;
   - o bloco "Do Quadro dos Sonhos" em `pages/goals/goal-detail-origin.tsx`, `pages/projects/project-dream.tsx`, `pages/travel/trip-dream.tsx` e `pages/travel/globe/place-dream.tsx`, mais uma linha de import em cada página dona.
5. **F5 — área livre e exportação**:
   - `pages/dreams/canvas/{board-canvas,canvas-lazy,canvas-item,canvas-toolbar,canvas-history,canvas-keyboard,export-dialog,export-render}.tsx`, com testes;
   - geometria, alças, teclado, Ctrl+Z com pilha, celular só leitura, `toBlob` com tamanhos e rodapé;
   - depois de P.
6. **F6 — Início, busca, paleta, editor, roda e Ajustes**:
   - `pages/home/today-dream.tsx`, `pages/pages.tsx`, `shell/command-menu.tsx`;
   - `packages/editor/src/nodes/dream-mention.ts` e o grupo "Sonhos" em `person-mention-menu.tsx`;
   - o painel de conexões da nota, `pages/goals/life-wheel-dreams.tsx` e a linha de import na roda;
   - `pages/settings/dreams.tsx` e a linha em `settings-page.tsx`.
7. **F7 — e2e e baselines**:
   - `e2e/tests/sonhos.spec.ts` e `e2e/tests/98-regressao-visual-sonhos.spec.ts`;
   - o critério de pronto inteiro;
   - baselines de área livre, mosaico, detalhe, biblioteca, realizados, seletor, fundo com véu, cartão da Início e exportar;
   - claro e escuro, 1280 e 360 px, zero requisição externa, com o fake do Openverse no `e2e/server.ts`.

### 9.6 Pista S/R/Q/M/D — fechamento

- **S** (`docs/seguranca/fase-9.md`): matriz 404/403, repasse do Openverse (SSRF e proxy aberto), privacidade, imagens e poliglota, cópia entre escopos, CSP sem mudança e licenças.
- **R** (`docs/revisao/fase-9.md`): contrato contra código, com foco em:
  - geometria e revisão do layout;
  - principal único;
  - transformar com desfazer conjunto;
  - sugestão e sino;
  - cópia recifrada.
- **Q** (`docs/qa/fase-9.md`, com a `verify-cupula`): no navegador, 1280 e 360 px, claro e escuro, teclado na área livre e no mosaico, Ctrl+Z, seletor com as três abas (Openverse pelo fake), exportar, sino e console.
  - Ao fechar, ficam **só os PNGs citados** no relatório.
- **M** (`scripts/bench-dreams.ts`, `docs/medicoes/fase-9.md`):
  - carga: 1 000 sonhos, 50 quadros e 300 itens num quadro;
  - metas: quadro < 100 ms p95, biblioteca < 100 ms, layout de 300 itens < 80 ms e sonho do dia < 30 ms.
- **D**: `docs/arquitetura.md` ("Quadro dos Sonhos (fase 9)"), `SECURITY.md` (Openverse), `PROGRESSO.md` e `docs/adr/0017-quadro-dos-sonhos-canvas-e-imagens-externas.md`. O ADR cobre:
  - duas visões sobre os mesmos itens;
  - geometria por quadro;
  - cópia de arquivo entre escopos;
  - repasse fechado ao cache da busca;
  - ligação pessoal em sonho de cúpula.

### 9.7 Ordem, paralelismo e posse de arquivos

**Ordem:** P (paralela) → A1 → A2 → A3 → (B1 ∥ F1) → (B2 ∥ B4 ∥ F2) → (B3 ∥ B5 ∥ C início) → B6 → (C ∥ F3 ∥ F4 ∥ F5) → F6 → F7 → S/R → correções → Q/M → D.

**Posse:** cada pista possui os arquivos listados em 9.2–9.5 e não edita os das outras.

**Regras de compartilhamento:**

- **B2 e B3** tocam serviços vizinhos: B2 é dona de `file-refs.ts`, e B3 é a única que toca `goals.ts`, `projects.ts`, `travel-trips.ts` e `travel-places.ts`.
- **B5** é a única que toca `pages-content.ts`, `pages.ts`, `life-areas.ts`, `reminder-horizon.ts`, `settings.ts` e `search.ts`.
- **F4** só acrescenta componentes novos e **uma linha de import** em cada página de meta, projeto, viagem e lugar.
- **F6** é a única que toca `packages/editor`, `pages.tsx`, `command-menu.tsx` e a roda da vida.
- **`packages/i18n/src/locales/pt-BR.ts`** é compartilhado: cada pista acrescenta só o próprio bloco (`dreams.*`, `dreamBoard.*`, `dreamImage.*`, `dreamCanvas.*`, `home.dream.*`, `settings.dreams.*`), sem reescrever os das outras.

### 9.8 Ordem de testes de cada pista (resumo)

| Pista | Ordem                                                                                                                |
| ----- | -------------------------------------------------------------------------------------------------------------------- |
| P     | área livre → fundos e véu → mosaico 1280/360 → detalhe → realizados → seletor → cartão da Início → exportar → aceite |
| A1    | sonho → quadro → item → layout → ligação → settings → calculados → limites                                           |
| A2    | migração preserva → únicos → `CHECK`s → FKs → export/import → referências de arquivo                                 |
| A3    | busca → tipos → retratos de sonho, quadro, layout e transformar                                                      |
| B1    | horizonte → status → layout → sonho do dia → véu → crédito → revisitar                                               |
| B2    | CRUD → principal → itens e escopo → layout → mosaico → realizar → sonho do dia → copiar → papel                      |
| B3    | transformar ×4 → ligar → status → progresso → sugestão → apagar alvo → Trazer de Viagens → pessoal invisível         |
| B4    | upload → par → cópia → fotos do app → busca → repasse fechado → fila → desligado → redirect                          |
| B5    | menção → attached → modelo → roda → revisitar → sugestão no sino → busca                                             |
| B6    | fiação → injeção → import → export                                                                                   |
| C     | CRUD → quadros → layout → realizados → ligações → Viagens → imagens → Openverse → integrações → 404/403 → tetos      |
| F1    | leitura → escrita e invalidação → fake fiel                                                                          |
| F2    | biblioteca → quadros → detalhe → formulário → realizados → 360/teclado/S                                             |
| F3    | mosaico e mover → seletor (3 abas) → redução → fundo e véu                                                           |
| F4    | transformar → ligar → progresso e sugestão → Trazer de Viagens → blocos nas outras áreas                             |
| F5    | desenhar itens → arrastar/girar/redimensionar → teclado → pilha Ctrl+Z → celular → exportar e rodapé                 |
| F6    | cartão da Início → paleta → menção → conexões → roda → Ajustes                                                       |
| F7    | jornada → baselines → 1280/360 → zero rede                                                                           |

## 10. Riscos

| Id  | Risco                                                             | Mitigação                                                                                                                  |
| --- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| R1  | Layout perder ou sobrescrever movimento (dois editores, debounce) | `layout_revision` com 409, só itens alterados no `PUT`, atualização otimista com volta, teste de corrida                   |
| R2  | Dois quadros principais ou nenhum                                 | único parcial por escopo, `ensureMain` idempotente, promoção ao apagar, teste de corrida e de importação                   |
| R3  | Repasse do Openverse virar proxy aberto ou SSRF                   | host fixo, UUID do cache da busca do usuário, sem redirect, só raster, tetos, testes                                       |
| R4  | Licença errada ou crédito forjado pelo navegador                  | crédito vem do cache do servidor, licenças fechadas, `mature` descartado, rodapé no PNG                                    |
| R5  | Foto pessoal vazar para a cúpula                                  | arquivo nunca compartilhado entre escopos, cópia recifrada, seletor só com o que o usuário lê, teste com usuário sintético |
| R6  | Transformar deixar alvo sem ligação ou desfazer pela metade       | transação única, `dreamTransformUndo` chamando o desfazer do alvo, teste de cada um dos quatro alvos                       |
| R7  | Sugestão de realizado insistente ou duplicada no sino             | uma ocorrência por par (sonho, alvo), dispensa gravada, limpeza ao realizar, teste do horizonte                            |
| R8  | Área livre inacessível                                            | mosaico completo como equivalente, link de pular, teclado no canvas com `aria-live`, QA de foco                            |
| R9  | Konva pesar no bundle                                             | chunk lazy só da visão livre, medição do bundle no M, mosaico sem Konva                                                    |
| R10 | Exportação "suja" o canvas ou estoura memória                     | imagens da mesma origem, teto de 8 000 px, papel de parede em tamanhos fixos, teste do `toBlob` no e2e                     |
| R11 | Imagens grandes deixarem o quadro lento                           | miniatura de 480 px no canvas até o zoom passar de 150% (troca pela original), par sempre gravado, medição                 |
| R12 | Escopo crescer (IA, link público, tempo real, desenho)            | "Não entra" escrito e decisão 12 do dono                                                                                   |

## 11. Decisões do dono (25/11/2026)

1. **O que é um sonho.** Título, frase ou "por que eu quero isso", imagem, área da vida (a da roda da fase 4), horizonte (um ano, "algum dia" ou uma data) e status (sonhando, a caminho ou realizado). O sonho também pode ter tags e uma nota ligada opcional.
2. **Forma do quadro.** Área livre como tela principal (arrastar, girar e redimensionar, com o Konva), e uma visão em mosaico para o celular, o teclado e o leitor de tela. Os mesmos sonhos nas duas visões.
3. **Vários quadros**, um principal, e o mesmo sonho pode aparecer em mais de um quadro sem ser copiado.
4. **Imagens das três fontes**: do computador (cifradas), reaproveitando fotos que já estão no app (viagens e anexos) e por busca de imagens livres no Openverse, passando pelo servidor e sujeita ao "Recursos online".
5. **Do sonho à realização.** "Transformar em" meta, projeto, viagem sonho ou lugar em "Quero conhecer", com ligação nos dois sentidos e progresso no cartão.
6. **Sonho realizado.** Marcar com data, foto e "como foi". Os realizados vão para o mural "Realizados", com linha do tempo, e saem do quadro ativo. Dá para levá-los de volta.
7. **Cartão na Início.** "Do Quadro dos Sonhos", com um sonho por dia em rodízio, imagem, frase, horizonte e "Ver quadro". Não aparece sem sonho.
8. **Cúpula compartilhada.** Um quadro pode pertencer a uma cúpula: dono e editor criam e mexem, leitor só vê; os quadros pessoais continuam só de quem os fez. Mesmas regras de papéis das fases 6 a 8.
9. **Lembrete para revisitar** no sino, com a frequência escolhida nos ajustes; mensal, desligado por padrão.
10. **Exportar o quadro** como PNG em alta resolução. Sem compartilhamento público e sem link.
11. **Protótipo antes da tela**: do quadro, da área livre e do mosaico, e do mural "Realizados", para aprovação antes da construção.
12. **Fora de escopo**: geração de imagem por IA, quadro público ou por link, colaboração em tempo real na área livre, desenho à mão livre, vídeo e áudio.
13. **Processo** igual ao da fase 8: contrato, pistas DeepSeek em TDD, segurança e revisão, correções, e2e e baselines, medições, QA no Chrome, documentação e envio com a integração contínua verde. Testes sem rede: o Openverse fica atrás de interface injetável com fake.
14. **Openverse.** A busca passa pelo servidor e só funciona com "Recursos online" ligado. A imagem escolhida é baixada e cifrada, sem depender do link externo; o crédito (autor, licença e link de origem) é guardado e aparece no detalhe e na exportação; só licenças CC0, CC BY e CC BY-SA; filtro adulto sempre ligado.
15. **Itens soltos.** A área livre aceita frases e títulos de seção e imagens decorativas, que são do quadro: não entram na busca como sonho e não aparecem na Início.
16. **Fundo do quadro.** Opções prontas (papel, lavanda, céu da noite, a paisagem em camadas do Névoa) ou imagem própria com véu de contraste automático.
17. **Posição e ordem.** Na área livre, posição, tamanho e rotação ficam por quadro. No mosaico, a ordem é própria e muda arrastando ou pelo teclado.
18. **Celular.** O padrão é o mosaico; a área livre abre só para olhar, com zoom de pinça, sem editar.
19. **Desfazer.** Ctrl+Z e Ctrl+Shift+Z na área livre para mover, girar, redimensionar e apagar; o aviso "Desfazer" do app para sonho e quadro.
20. **Biblioteca "Todos os sonhos"**, inclusive os que não estão em nenhum quadro. Apagar um quadro não apaga os sonhos; apagar um sonho tira ele de todos os quadros.
21. **Status automático.** Ao transformar, o sonho passa para "a caminho". Quando o que ele virou se cumpre, o app sugere marcar como realizado pelo sino e por um botão no cartão, sem marcar sozinho.
22. **Trazer de Viagens.** Viagens sonho e lugares de "Quero conhecer" não entram sozinhos; o botão "Trazer de Viagens" lista e cada escolhido vira um sonho já ligado.
23. **Finanças** só por meio da meta ou da viagem, nesta fase.
24. **Notas e conexões.** Notas mencionam sonhos como outras entidades; o sonho aparece no painel de conexões num grupo "Sonhos"; a página da área da vida mostra os sonhos da área.
25. **Imagem pessoal em quadro de cúpula** vira cópia; o original pessoal continua privado.
26. **Rodízio da Início.** O sonho do dia vem do quadro principal, só entre os não realizados com imagem ou frase, e muda à meia-noite.
27. **Exportar.** Quadro inteiro em alta resolução, ou papel de parede (16:9 ou 9:16, com recorte). Crédito do Openverse num rodapé discreto.
28. **Limites de imagem.** Até 15 MB por imagem, guardadas reduzidas a 2560 px, com miniatura, cifradas e incluídas no backup.
29. **Busca, Ctrl+K e atividade.** Sonhos e quadros na busca e no Ctrl+K (título, frase e tags); criar, realizar e apagar no histórico; tudo na exportação e no backup.
30. **Agenda.** O horizonte do sonho não vira evento; aparece a meta ou a viagem em que o sonho se transformou.

### 11.31 Escolhas do contrato (aguardam o aceite junto com o protótipo)

Onde não havia decisão do dono, o contrato escolheu:

- **Esquema e escopo:**
  - `cupola_id` nulo = pessoal, como em Viagens, e não a cúpula pessoal obrigatória dos projetos;
  - sonho só entra em quadro do mesmo escopo, e "Copiar para…" leva entre escopos (2.12, 2.14).
- **Quadro principal:** nasce no primeiro acesso (sem semente na migração); apagar o principal promove o mais antigo.
- **Imagens:**
  - **foto do app sempre copiada**, mesmo no mesmo escopo (2.10);
  - par de arquivos com miniatura de 480 px, em WEBP 0,9;
  - 15 MiB (a decisão 28 citava Viagens, que aceita 10 MiB; vale o número que o dono disse).
- **Openverse:**
  - o servidor baixa **só** pelo endpoint `thumb` do próprio Openverse, nunca do provedor original;
  - o `imageId` só é aceito se veio da busca do mesmo usuário nas últimas 24 h;
  - fila de 1 pedido por segundo e cache de 200 buscas.
- **Metas e lugares em cúpula:** como metas não têm cúpula, transformar sonho de cúpula em meta cria **meta pessoal** de quem transformou, com ligação visível só a essa pessoa. O lugar segue a mesma regra.
- **Status:** tirar a última ligação não volta o status.
- **"Levar de volta":** volta a "a caminho" com ligação, ou "sonhando" sem ela.
- **Área da vida:** não existe página de área da vida, então a decisão 24 vira a contagem de sonhos por área na **roda da vida**, com link para a biblioteca filtrada.
- **Menção:** pelo mesmo `@` das pessoas, no grupo "Sonhos"; nota de cúpula só menciona sonho da mesma cúpula.
- **Revisitar:**
  - opções Desligado, Todo mês e A cada três meses;
  - a visita é gravada ao abrir qualquer quadro.
- **Desfazer e histórico:**
  - a pilha do Ctrl+Z tem 100 passos, por quadro, no navegador, e zera ao sair;
  - movimentos seguidos em 60 s viram um só registro de atividade.
- **Exportação:** papel de parede em 3840 × 2160 e 2160 × 3840; quadro inteiro com `pixelRatio` 3 e teto de 8 000 px.
- **Tetos:** 1 000 sonhos, 50 quadros, 300 itens por quadro, 10 ligações e 20 tags por sonho.
- **Dependências:** `konva` e `react-konva`; CSP sem mudança.
- **Medições:** as metas da 9.6 (M).

### 11.32 Ajustes da construção

A construção fechou o contrato com os ajustes abaixo. Onde o texto original e o código divergem, vale o código, e o registro está em `docs/arquitetura.md`, "Quadro dos Sonhos (fase 9)". Nenhuma decisão do dono foi reaberta.

- **`POST /dreams` aceita `pageId` na criação**, e não só no `PATCH`: o vínculo com a nota nasce na mesma transação, para o "Criar nota" do detalhe não deixar nota órfã se o segundo passo falhar. (R9-18, FX1)
- **`POST /dreams` com `boardId` e sem `cupolaId` herda o escopo do quadro**: o vínculo com o quadro já define se o sonho é pessoal ou da cúpula. Sem isso, criar sonho dentro de um quadro de cúpula respondia 400 e o critério de pronto 11.1 era impossível pela tela. (R9-01, FX1)
- **`DELETE /dreams/boards/:id` devolve `{ ok, mainBoardId }`** e a tela avisa qual quadro virou principal, em vez de só `{ ok }` como a 5.3 sugeria. (R9-02, FX1, FX4)
- **Principal, teto de 50 quadros e ordem são por cúpula, não por membro**: o recorte da cúpula é `cupola_id` apenas, e o `user_id` só entra no escopo pessoal. Era isso que fazia "Tornar principal" estourar o único e a cúpula ficar sem principal ao apagar. (R9-02, FX1)
- **`PUT /dreams/boards/order` existe**, embora a 5.3 não o listasse: a ordem é uma escrita só e tem desfazer, como o `/dreams/order`. (C)
- **Na cópia para o pessoal, a área da vida só vai junto quando o sonho é do próprio usuário**; senão o alvo nasce sem área. A 2.12 não previa a área de outro membro. (R9-12, FX1)
- **`dream_revisit` é a exceção à janela de 30 dias do horizonte**: a ocorrência nasce no dia devido (30 ou 90 dias), mesmo que ele esteja além da janela, e o sino só a mostra no dia. Sem isso o trimestral avisava um mês antes. (R9-07, FX2)
- **A rota da roda da vida é `GET /life-wheel`**, e não `/goals/life-wheel` como dizem a 2.16 e a 5.5; o `dreamCounts` entrou na rota existente da fase 4 e o front usa a rota real. (R9-23)
- **A decisão 25 foi resolvida por construção**: "Pôr no quadro…" só oferece quadros do mesmo escopo, então o aviso de "foto pessoal em quadro de cúpula" nunca aparece e o caminho é "Copiar para…". (R)
- **O repasse marca `X-Dream-Image-Full-Size: 0`** quando cai para a miniatura grande, e o seletor avisa "imagem em resolução menor"; a 2.11 previa o aviso sem dizer como o servidor o comunicava. A queda passou a ser **outra passagem da fila** de 1 pedido por segundo. (R9-15, FX2, FX4)
- **"Transformar em" herda o título do sonho** e não pede título no diálogo; **a imagem do sonho entra pelo detalhe**, porque o diálogo "Novo sonho" não tem campo de imagem. (F4)
- **A leitura do quadro é 4 consultas de base** (quadro, itens, sonhos com as relações e ligações) **mais uma leitura em lote por tipo de alvo ligado** — 5 de metas, 2 de projetos e 4 de viagens no cenário de 1 000 sonhos, **15 no total**. Não é literalmente "quatro": o número é constante no número de sonhos, e o literal do 4.3/6.9 descreve as de base. (R9-22 parcial, M)
- **`konva` entrou na 10.11.0 e `react-konva` na 19.3.2** (versões exatas), e o par traz **`its-fine`, `scheduler` e `react-reconciler`** como dependências de execução — a seção 8 dizia "sem dependência de runtime além do `react`". São MIT, sem `postinstall` e sem rede; o `package-lock.json` muda só por elas. (F5)
- **O registro de atividades ganhou `goal_delete` e `travel_place_delete`**, que guardam o retrato do alvo **e das ligações** e as religam no desfazer; as entradas antigas `goal` continuam desfazendo. Sem isso, ligação de meta ou lugar apagada continuava ocupando o teto de 10. (R9-05, FX2)
- **Achados baixos aceitos sem correção**, com o motivo:
  - **R9-17 (miniatura)**: o servidor não reduz imagem, e a capa trazida de Viagens e as fotos do app usam o arquivo original como miniatura. Os dois ids são válidos, a leitura continua pela referência e pelo papel, e não há perda de dado nem de privacidade; custa bytes na grade do seletor e no cartão. A correção é reduzir no navegador no próximo "trocar imagem", e a divergência fica no ADR 0017.
  - **R9-19 (duplicação de módulos puros entre domínio e front)**: crédito, véu, horizonte e ordem do mosaico existem em `packages/domain/src/dreams/` e de novo em `export-render.ts`, `veil.tsx`, `dream-format.tsx` e `board-mosaic.tsx`, com o módulo do domínio usado só em teste. Hoje são cópias literais, e mover para `@cupula/contracts` mexeria em imports de várias pistas fora do fechamento; o risco é de divergência futura, não de comportamento atual.
  - **R9-22 parcial**: o N+1 dos lugares foi corrigido em lote e o quadro caiu de 54 para 15 consultas, mas o literal "quatro consultas" não existe porque cada tipo de alvo ligado custa a sua leitura em lote, que é o desenho do `readTargets`; o número não cresce com o número de sonhos.
- **Os informativos de segurança aceitos** ficam registrados em `SECURITY.md` e no ADR 0017: poliglota além dos 64 KiB (SEG-9-02), dono do arquivo = quem envia/copia (SEG-9-03), busca de cúpula por dono dos dados (SEG-9-04), query extra ignorada no repasse (SEG-9-05) e exclusão de arquivo pela rota genérica (SEG-9-06).
- **A pilha local do Ctrl+Z não cobre "criar item"**: ela desfaz mover, girar, redimensionar, camada e apagar, e a criação de item solto entra pelo desfazer do servidor (aviso). Fica registrado como lacuna de escopo da rodada de QA, embora a 2.3 liste criar e apagar na pilha.

## 12. Anexo — o que foi conferido no código

- **Área, rota e tokens:**
  - `apps/web/src/areas.ts:32` já aponta "dreams" para `/sonhos` com `Sparkles`;
  - `apps/web/src/router.tsx:309` ainda é `AreaPlaceholderPage area="dreams"`;
  - `packages/ui/src/styles/tokens.css:170-173`, `:265-268` e `:386-390` são os tokens `--area-dreams-*` (lavanda, matiz 300) e o seletor `[data-area='dreams']`.
- **Metas e projetos:**
  - `packages/db/src/schema/goals.ts:83-105`: metas com `life_area_id`, `completed_at` e `page_id`, **sem `cupola_id`** (motivo da meta pessoal em 2.6);
  - `packages/domain/src/services/goals.ts:657` é o `readMany` com o percentual;
  - `packages/db/src/schema/projects.ts:58-79`: projetos com `cupola_id` obrigatório e `closed_at`;
  - `packages/domain/src/services/projects.ts:405` é o `progress`.
- **Viagens:**
  - `packages/db/src/schema/travel.ts:96` é o `cupola_id` nulo = pessoal da viagem, molde do sonho;
  - `packages/contracts/src/travel.ts:54` são os status gravados com `dream`;
  - `packages/domain/src/travel/access.ts:17-115` é o molde de `dreams/access.ts`;
  - `services/file-refs.ts:12-78` é onde as fotos e a capa da viagem contam como referência, e os oito campos do sonho entram ali.
- **Ajustes e sino:**
  - `packages/contracts/src/settings.ts` tem o bloco `online` (`onlineSettingsSchema`) da fase 8, molde de `dreams`;
  - `packages/domain/src/services/settings.ts:18` são as `KEYS`;
  - `packages/domain/src/services/reminder-horizon.ts:95-107` é a lista `ITEM_TYPES`, que ganha os dois itens.
- **Notas e menção:**
  - `packages/contracts/src/pages.ts:30-48` é o `PageAttached` com `travelTrip`, e `dreams` entra ao lado;
  - `packages/editor/src/person-mention-menu.tsx:16` é o gatilho `@`;
  - `packages/domain/src/services/person-mentions.ts` é o molde de `dream-mentions.ts`;
  - ADR 0015, decisão 2, é a menção como `links`.
- **Início e roda da vida:**
  - `apps/web/src/pages/pages.tsx:181-184` é a ordem dos cartões da Início (`TodayTrip` primeiro), e `TodayDream` entra depois dele;
  - a rota `roda-da-vida` (`router.tsx:269`) é onde a contagem de sonhos por área aparece.
- **Dependências e prototipos:**
  - `apps/web/package.json`: React 19.3.1, sem Konva; `maplibre-gl` 6.19.0 é a única dependência visual pesada atual;
  - `design/prototipos/` tem `atelie`, `embarque`, `jardim` e `nevoa`, e `sonhos` entra como novo.
- **Openverse** (conferido na documentação pública em 25/11/2026):
  - `GET /v1/images/` com `q`, `license` (`cc0`, `by`, `by-sa`...), `mature` (padrão `false`), `page_size` e `page`;
  - `GET /v1/images/{identifier}/thumb/` com `full_size` e `compressed`;
  - os campos `creator`, `creator_url`, `license`, `license_version`, `license_url` e `foreign_landing_url`;
  - os limites anônimos não são publicados (429 ao exceder), e por isso a fila de 1 por segundo e o cache.
