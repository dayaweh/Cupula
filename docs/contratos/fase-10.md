# Contrato da fase 10 — Início, busca, diário, revisão semanal

Status: rascunho de 30/11/2026, aguardando o aceite do dono. As 27 decisões do dono estão na seção 11 e não se reabrem. As escolhas que o contrato fez onde não havia decisão estão em 11.28 e esperam o aceite junto com o protótipo (pista P).

Fontes:

- **Pedido original:** "Início, busca, diário, revisão semanal" do roteiro.
- **Pendências deixadas para esta fase pelos contratos anteriores:**
  - fase 1: diário e revisão semanal automáticos (hoje só os modelos `b.journal` e `b.weekly`);
  - fase 2: o resto da Início (hábitos, finanças, metas, clima, frase do dia);
  - fase 4: "Meu ano" e o cartão "Metas em andamento";
  - fase 5: o cartão "Finanças do mês";
  - fase 6: o painel por área (projetos, tarefas e prazos).
- **Decisões do `PROGRESSO.md`:** 10 (áreas integradas) e 19 (todo contrato da 7 em diante responde à pergunta da cúpula).
- **ADRs:** 0014 (cúpulas e papéis), 0015 (menção como vínculo em `links`), 0016 (recursos online e repasse de serviço externo pelo servidor) e 0017 (exportação PNG do quadro).
- **Protótipos:** Ateliê (cartões da Início e `data-area`), Névoa (fundo editorial) e o cartão de embarque da fase 8 como molde de cartão rico.

## 1. Escopo e critério de pronto

Entra:

- **Início completa e personalizável:**
  - seis cartões novos: **Diário de hoje**, **Foco da semana**, **Finanças do mês**, **Metas em andamento**, **Clima** e **Frase do dia**;
  - o aviso **"Revisão da semana pendente"**, que não é cartão e não pode ser escondido enquanto houver revisão pendente;
  - **"Editar Início"** na própria tela: mostrar e esconder cada cartão e mudar a ordem, por arrastar e por teclado; sem grade livre de tamanhos;
  - a ordem padrão: captura rápida, diário, agenda, tarefas, foco, hábitos, finanças, metas, projetos, pessoas, viagem, sonho, clima, frase e lembretes;
  - cada membro tem a sua Início.
- **Diário:**
  - uma nota por dia na coleção **"Diário"** de Anotações, título "Diário: 30 de novembro de 2026", criada a partir do modelo `b.journal` na primeira vez que o dia é aberto;
  - a data fica guardada fora da nota (tabela `journal_days`), uma por dia por usuário; datas futuras são recusadas;
  - **humor** de 1 a 5 (péssimo, ruim, ok, bom, ótimo), opcional;
  - **estrela** no dia, com uma frase de destaque opcional, que alimenta o "Meu ano";
  - **painel "O dia"** ao lado da nota, lido ao vivo: agenda, tarefas feitas, hábitos marcados e gastos do dia; botão **"Inserir resumo"** cola uma cópia fixa no texto;
  - página **`/diario`** com calendário das entradas (dias com nota, humor e estrela) e o atalho "Diário de hoje";
  - lembrete opcional **"Como foi o dia?"** no sino, 21h por padrão, desligado por padrão;
  - sempre pessoal.
- **Revisão semanal:**
  - semana de **segunda a domingo**, uma revisão por semana;
  - passo a passo em **cinco passos**, qualquer um pode ser pulado: (1) a semana em números, (2) dinheiro, (3) metas, sonhos e viagens, (4) perguntas, (5) próxima semana;
  - ao concluir, salva a nota **"Revisão: semana 48 (23 a 29 de nov. de 2026)"** na coleção **"Revisões"**;
  - perguntas editáveis nos Ajustes; padrão: "O que foi bom?", "O que travou?", "Aprendizado" e "Destaque da semana";
  - fica **pendente** até fazer ou pular; só a semana mais recente fica pendente, as antigas não acumulam; pode ser reaberta e editada;
  - lembrete no sino, domingo às 18h por padrão, que dá para desligar;
  - sempre pessoal.
- **Foco da semana:**
  - marca pessoal na tarefa, ligada a uma semana;
  - aparece no cartão da Início e num filtro "Foco da semana" em Tarefas;
  - limite suave: com mais de 5, aviso, sem bloquear;
  - no passo 5 da revisão seguinte, o foco não feito é oferecido para **manter** (passa para a semana nova) ou **soltar**.
- **"Meu ano"** (`/meu-ano/:ano`):
  - ano em andamento (parcial, até hoje) e anos passados;
  - números por área, sonhos realizados, viagens feitas, metas concluídas, as maiores sequências de hábitos, resumo das finanças, humor do ano, notas escritas e destaques;
  - destaques = respostas "Destaque da semana" das revisões + dias com estrela no diário;
  - exportar **PNG**, sem link público.
- **Painel por área** (`/areas/:id`, aberto pela Roda da Vida):
  - tudo ligado à área: projetos, tarefas, metas, hábitos, sonhos, viagens e pessoas, mais as notas ligadas a esses itens;
  - histórico das notas da Roda da Vida (12 meses) e o botão **"Avaliar este mês"**;
  - Finanças fica fora (lançamentos não têm área).
- **Busca:**
  - página **`/busca`** com filtros por tipo, área, data e escopo (pessoal ou cúpula), resultados agrupados por tipo;
  - **buscas recentes**: as 10 últimas, no servidor, no banco cifrado, com "Limpar";
  - Ctrl+K ganha os comandos **"Diário de hoje"**, **"Fazer revisão da semana"**, **"Meu ano"** e **"Buscar em tudo"** (abre `/busca` com o texto digitado);
  - diário e revisão entram na busca só para o dono;
  - texto de PDF continua fora.
- **Clima:**
  - pelo servidor, com **Open-Meteo** (sem chave), só com "Recursos online" ligado;
  - cidade escolhida à mão pela busca de lugares do próprio Open-Meteo; sem geolocalização do navegador;
  - °C, hoje e os próximos 3 dias, cache de 1 hora;
  - sem rede: o último dado com "atualizado há X horas"; sem dado nenhum, o cartão some.
- **Frase do dia:**
  - lista própria editável nos Ajustes mais um conjunto de cerca de 60 frases embutidas em domínio público, com autor;
  - rodízio diário; as embutidas podem ser desligadas.

Não entra: texto de PDF na busca; etiquetas de sentimento no humor; diário ou revisão em cúpula; estrela espalhada pelas outras áreas; grade livre de tamanhos na Início; localização automática; previsão por hora; "Meu ano" público ou por link; IA (resumo automático, sugestão de foco); notificações do sistema operacional (continua o sino); envio de diário, revisão ou foco ao Google.

**Critério de pronto:** todos os itens acima funcionando em 1280 e 360 px, claro e escuro, por teclado; testes de rota, domínio e tela em TDD; segurança, revisão, medições, QA no Chrome e documentação; `npm run e2e` **completo** verde antes do push; CI verde.

## 2. Decisões

### 2.1 Início: cartões, ordem e "Editar Início"

- **Identificadores dos cartões** (fechados em `HOME_CARD_IDS`): `capture`, `journal`, `agenda`, `tasks`, `focus`, `habits`, `finance`, `goals`, `projects`, `people`, `trip`, `dream`, `weather`, `quote`, `reminders`.
- **Guardado em `settings.home`** (por usuário): `{ cards: [{ id, visible }] }`, na ordem de exibição.
  - Leitura tolerante: id desconhecido é descartado, id que falta entra **visível no fim** (cartão novo de fase futura aparece sozinho), repetido fica só o primeiro.
  - Padrão: a ordem da seção 1, todos visíveis.
  - "Restaurar padrão" volta ao padrão.
- **"Editar Início"**: botão no cabeçalho da Início. No modo de edição cada cartão vira uma linha com alça de arrastar, interruptor "Mostrar" e os botões "Mover para cima" e "Mover para baixo" (teclado); "Concluir" grava de uma vez, "Cancelar" descarta. O modo de edição não carrega os dados dos cartões (só nomes e ícones).
- **Cartão vazio continua escondido** como hoje (viagem sem viagem, sonho sem sonho, clima sem dado); "Mostrar" é a permissão, não a garantia de aparecer.
- **Aviso "Revisão da semana pendente"**: faixa no topo, acima dos cartões, com "Fazer agora" e "Pular esta semana"; não entra em `settings.home`.

### 2.2 Cartões novos

- **Diário de hoje**: título do dia, os cinco botões de humor (marcar grava na hora, com desfazer), estrela e "Abrir diário". Se a nota do dia ainda não existe, marcar o humor **não** cria a nota (grava só `journal_days`); "Abrir diário" cria.
- **Foco da semana**: até 5 tarefas em foco da semana corrente, com marcar como feita; "+N" quando passa de 5; link para o filtro em Tarefas. Some sem foco.
- **Finanças do mês**: gasto do mês contra o total orçado (barra e "R$ X de R$ Y"), as 3 categorias mais perto do limite, e os próximos 3 vencimentos (recorrências e lançamentos futuros em 7 dias). Some se não houver conta.
- **Metas em andamento**: as 3 metas ativas com prazo mais próximo (sem prazo vão depois, por atualização), com percentual. Some sem meta ativa.
- **Clima**: cidade, ícone e temperatura agora, mínima e máxima de hoje e dos próximos 3 dias; "atualizado há X" quando o dado tem mais de 1 hora.
- **Frase do dia**: texto e autor; botão "Outra" não existe (rodízio é diário e estável no dia).

### 2.3 Diário: nota do dia e `journal_days`

- **Coleção "Diário"**: página-mãe em Anotações criada no primeiro uso e guardada em `special_pages` (`kind = 'journal'`). Se o usuário apagar a página-mãe, a próxima abertura cria outra e as notas existentes continuam onde estão (a coleção é organização, não a fonte da data).
- **`journal_days`**: `(user_id, day)` único; `page_id` nulo enquanto a nota não existe; `mood` 1–5 ou nulo; `starred`; `highlight` (até 280).
- **Abrir um dia** (`POST /journal/:day/open`): idempotente; cria a nota (título e modelo `b.journal`) sob a coleção, liga em `journal_days.page_id` e devolve o `pageId`. Se a nota ligada foi apagada (lixeira), abrir cria outra e religa; restaurar a antiga da lixeira **não** troca a ligação (a página restaurada fica como nota comum).
- **Datas**: `day` no fuso do usuário (`userTimeZone`); futuro recusado com 400; passado sem limite.
- **Título**: "Diário: " + data longa pt-BR; renomear a nota é livre e não muda o dia.
- **Sempre pessoal**: nota sob a coleção nasce com `cupola_id` nulo; mover nota de diário ou de revisão para cúpula é recusado (2.10).

### 2.4 Painel "O dia" e "Inserir resumo"

- `GET /journal/:day/summary` devolve, para o dia: ocorrências da agenda (a mesma rota da fase 2, só as visíveis), tarefas concluídas, hábitos marcados, gasto total e os 5 maiores lançamentos de despesa, e eventos de viagem/sonho que caíram no dia (viagem começando ou terminando, sonho realizado).
- O painel fica ao lado da nota em 1280 px e abaixo dela, recolhido, em 360 px.
- **"Inserir resumo"** insere no fim da nota um bloco de texto comum (título "Resumo do dia" e listas), feito no front a partir do `summary`, pelo editor, com desfazer do editor. Não há bloco especial nem dado vivo dentro da nota.

### 2.5 Humor e estrela

- Escala fechada `MOODS = [1,2,3,4,5]`, rótulos péssimo, ruim, ok, bom, ótimo, ícones de rosto do conjunto de ícones atual.
- `PUT /journal/:day` aceita `{ mood?: 1..5 | null, starred?: boolean, highlight?: string | null }`; grava na hora; atividade "humor do dia" é **não** registrada (ruído); estrela e destaque entram na atividade.
- Gráfico de humor: média por dia na revisão (7 pontos), média por mês no "Meu ano" (12 pontos), dias sem humor ficam vazios, não zero.

### 2.6 Revisão semanal: semana, pendência e passos

- **Semana**: segunda a domingo, chave `weekStart` = dia da segunda (`YYYY-MM-DD`), no fuso do usuário. **Independe** de `settings.calendar.weekStartsOn` (que segue valendo só para o calendário).
- **`weekly_reviews`**: `(user_id, week_start)` único; `status` `done` | `skipped`; `page_id` (nota, só em `done`); `answers` (JSON `{ questionId: texto }`); `highlight` (cópia da resposta "Destaque da semana", até 500); `completed_at`.
- **Pendência** (`GET /reviews/pending`): a semana pendente é a semana corrente se hoje é domingo, senão a semana anterior; ela está pendente se não tem linha em `weekly_reviews`. Semanas mais antigas nunca ficam pendentes (podem ser feitas por `/revisao/:weekStart`, sem aviso).
- **Passos** (o front monta a partir de `GET /reviews/:weekStart/summary`):
  1. **A semana em números**: tarefas concluídas, tarefas atrasadas no fim da semana, marcações de hábito sobre o esperado, eventos, humor médio e o gráfico de 7 dias.
  2. **Dinheiro**: gasto da semana, gasto do mês até domingo contra o orçado, 3 maiores despesas.
  3. **Metas, sonhos e viagens**: metas com check-in ou progresso na semana, sonhos que mudaram de status, viagens que começaram, terminaram ou estão a menos de 30 dias.
  4. **Perguntas**: uma caixa de texto por pergunta dos Ajustes.
  5. **Próxima semana**: o foco que sobrou (manter ou soltar, um a um ou "manter todos"), e escolher novas tarefas de foco para a semana seguinte por busca nas tarefas abertas.
- **Concluir** (`POST /reviews/:weekStart/complete`): numa transação, grava `weekly_reviews` (`done`), cria ou atualiza a nota na coleção **"Revisões"** (`special_pages`, `kind = 'reviews'`) com as respostas em seções e os números dos passos 1–3 como texto fixo, e aplica as escolhas de foco. Atividade "revisão concluída", com desfazer (apaga a linha, manda a nota para a lixeira e reverte o foco aplicado).
- **Pular** (`POST /reviews/:weekStart/skip`): grava `skipped` sem nota; desfazer apaga a linha.
- **Reabrir**: `/revisao/:weekStart` de uma semana `done` abre os passos com as respostas gravadas; concluir de novo **atualiza** a mesma nota (substitui o conteúdo) e as respostas; semana `skipped` pode ser feita depois e vira `done`.
- **Perguntas** (`settings.review.questions`): de 1 a 8, cada uma `{ id, text }` com até 120 caracteres; a pergunta com `id = 'highlight'` não pode ser apagada (alimenta o "Meu ano"), só renomeada.

### 2.7 Foco da semana

- **`task_focus`**: `(user_id, task_id, week_start)` único. Marca pessoal: tarefa de projeto de cúpula pode estar em foco para um membro e não para outro.
- `PUT /tasks/:id/focus` `{ weekStart }` marca; `DELETE /tasks/:id/focus?weekStart=` desmarca; `GET /tasks/focus?weekStart=` lista (tarefas legíveis pelo usuário).
- Só tarefa aberta pode ser marcada; concluir a tarefa mantém a marca (o cartão mostra feitas riscadas até o fim da semana); apagar a tarefa esconde a marca nas leituras (o desfazer da tarefa a traz de volta).
- Limite suave: a resposta traz `count`; acima de 5 a tela avisa. Teto duro de 50 por semana (`LIMITS.focusPerWeek`).
- Filtro "Foco da semana" na lista de Tarefas e um selo "Foco" no item da tarefa.

### 2.8 "Meu ano"

- `GET /year/:year` (de 2000 até o ano corrente; futuro recusado) devolve, para o período 1/jan até 31/dez ou até hoje:
  - **por área**: contagem de tarefas concluídas, metas concluídas, hábitos com marcação, sonhos realizados, viagens feitas e projetos fechados, e a média da Roda da Vida no ano;
  - **sonhos realizados** (título, data, imagem), **viagens** com fim no ano (nome, datas, capa), **metas concluídas** (título, data);
  - **maiores sequências de hábitos** no ano (até 3, com o nome e o número de dias);
  - **finanças**: receitas, despesas e saldo do ano, e as 3 maiores categorias de despesa;
  - **humor**: média por mês e a distribuição 1–5;
  - **notas escritas**: notas criadas no ano (exclui diário e revisões, que têm contagem própria: dias com diário, revisões feitas);
  - **destaques**: os `highlight` das revisões `done` do ano e os dias com estrela (data + destaque), em ordem de data.
- **Exportar PNG** pelo mesmo caminho de renderização do Quadro dos Sonhos (ADR 0017): imagem vertical 1080 × 1920 ("história") ou quadrada 2160 × 2160 com os números e até 6 destaques; sem link, sem envio.
- Os itens do "Meu ano" respeitam o acesso: entram os pessoais e os de cúpula que o usuário lê; finanças só pessoais.

### 2.9 Painel por área

- `GET /life-areas/:id/panel` devolve, só com o que o usuário lê:
  - projetos associados à área por este usuário (fase 6), com status e progresso;
  - tarefas abertas com `life_area_id` = área (as 20 mais próximas do prazo) e quantas concluídas nos últimos 30 dias;
  - metas e hábitos da área;
  - sonhos e viagens da área;
  - pessoas da área;
  - **notas ligadas** a qualquer desses itens (pelo `links`, até 20, por atualização);
  - histórico da Roda da Vida da área nos últimos 12 meses.
- O botão **"Avaliar este mês"** abre `/metas/roda-da-vida` com a área focada.
- A Roda da Vida ganha o link "Ver área" em cada fatia e na lista.
- Área apagada responde 404; área de outro usuário responde 404.

### 2.10 Busca

- **`GET /search`** ganha filtros: `lifeAreaId`, `from`/`to` (dias, sobre a data de atualização do item), `scope` (`all` | `personal` | id de cúpula). O filtro de área vale para os tipos que têm área; os outros tipos somem quando a área é pedida. Resultados continuam limitados a `MAX_SEARCH_LIMIT`.
- **Agrupamento por tipo** é do front (`/busca`), na ordem: notas, tarefas, eventos, projetos, metas, hábitos, pessoas, viagens, sonhos, finanças; cada grupo mostra 5 e "Ver mais" filtra pelo tipo.
- **Diário e revisões** já são páginas e entram na busca normal; o tipo `page` ganha a marca `special: 'journal' | 'review' | null` no resultado para o ícone. Nunca são de cúpula (abaixo), então outro membro não os encontra.
- **Recusa de compartilhar**: ligar a um projeto (`POST /projects` e `PATCH /projects/:id` com `pageId`) uma nota de `journal_days` ou `weekly_reviews`, ou a página-mãe de `special_pages`, responde 400 `special_page_personal` ("Diário e revisões são sempre pessoais."). A menção de uma nota de cúpula a uma nota de diário segue a regra atual de páginas pessoais (o outro membro não vê título nem conteúdo).
- **Buscas recentes** (`search_recents`): grava ao enviar a busca na `/busca` e ao escolher um resultado no Ctrl+K com texto digitado; único por `(user_id, query_key)` com `query_key` normalizado (minúsculas, espaços colapsados, sem acento); guarda as 10 últimas por uso; `GET /search/recents`, `DELETE /search/recents` (limpar tudo) e `DELETE /search/recents/:id`.

### 2.11 Ctrl+K e atalhos

- Comandos novos: "Diário de hoje" (abre `/diario/<hoje>`), "Fazer revisão da semana" (abre a pendente ou a da semana corrente), "Meu ano" (`/meu-ano/<ano corrente>`) e "Buscar em tudo" (`/busca?q=<texto>`; aparece como última linha quando há texto).
- As buscas recentes aparecem na paleta quando o campo está vazio.
- Atalho de tecla única: o contrato **não** cria atalhos novos de uma tecla; a pista R confere colisões se a construção propuser algum.

### 2.12 Sino

- Duas fontes novas em `REMINDER_SOURCES`: `journal_daily` e `weekly_review`.
- **`journal_daily`**: com `settings.journal.reminder.enabled`, uma ocorrência por dia no horário escolhido (padrão 21:00), **só se** o dia ainda não tem nota nem humor; abrir o diário ou marcar o humor limpa a pendência do dia.
- **`weekly_review`**: com `settings.review.reminder.enabled` (padrão ligado), no dia da semana e hora escolhidos (padrão domingo 18:00), só se a semana pendente daquele dia não tem linha em `weekly_reviews`; concluir ou pular limpa.
- Ambos entram no `reminder-horizon` com a mesma janela das outras fontes e respeitam o fuso do usuário.

### 2.13 Clima

- **Ajustes `settings.weather`**: `{ city: { name, admin, country, latitude, longitude, timeZone } | null }`.
- **Busca de cidade** (`GET /weather/places?q=`): repasse ao `geocoding-api.open-meteo.com/v1/search` com `name`, `count=8`, `language=pt`, `format=json`. Só com "Recursos online" ligado.
- **Previsão** (`GET /weather`): repasse ao `api.open-meteo.com/v1/forecast` com latitude e longitude **arredondadas a 2 casas**, `current=temperature_2m,weather_code`, `daily=weather_code,temperature_2m_max,temperature_2m_min`, `forecast_days=4`, `timezone=<da cidade>`.
- **Cache** em `weather_cache` por `(latitude, longitude)` arredondadas: válido por 1 hora; passado 1 hora, a leitura tenta atualizar e, se falhar, devolve o último com `stale: true` e `fetchedAt`; sem cache e sem rede, `204`. Com "Recursos online" desligado, `GET /weather` devolve o cache se houver (marcado `stale`), nunca chama fora.
- O servidor traduz `weather_code` (WMO) para um conjunto fechado de 9 condições (`clear`, `partly_cloudy`, `cloudy`, `fog`, `drizzle`, `rain`, `snow`, `showers`, `thunderstorm`) com rótulo pt-BR e ícone.
- Hosts novos em `EXTERNAL_HOSTS`: `openmeteo: 'api.open-meteo.com'` e `openmeteoGeo: 'geocoding-api.open-meteo.com'`.

### 2.14 Frase do dia

- **Embutidas**: `packages/domain/src/today/quotes.ts`, cerca de 60 frases em português, cada uma com `text`, `author` e `source` (obra e ano, para conferir domínio público). Autores mortos há mais de 70 anos; traduções só se a tradução também for de domínio público ou do próprio projeto. A lista com as fontes é revisada pela pista R.
- **Próprias**: tabela `quotes` (`text` até 500, `author` até 120 opcional, `position`), teto de 500 por usuário, CRUD nos Ajustes.
- **Rodízio**: o conjunto do dia é as próprias + as embutidas (se `settings.quotes.builtIn`, padrão `true`); a escolhida é `hash(userId, dia) mod n`, estável no dia, muda à meia-noite do fuso do usuário. Sem nenhuma frase, o cartão some.

### 2.15 Cúpula: a resposta explícita do ADR 0014

- **Diário, revisão semanal, foco da semana, buscas recentes, frases próprias, Início, clima:** sempre pessoais. Não há papel de cúpula que leia ou escreva. Motivo: são reflexão e preferência individuais; a decisão do dono (Q9 da rodada 1) fecha isso para a 13.5 também.
- **Cartões da Início, painel por área, "Meu ano" e busca:** mostram o que é do usuário e o que é das cúpulas em que ele está, respeitando o papel (leitor vê, não escreve), com as mesmas leituras de acesso das fases 6–9. Não criam dado de cúpula.
- **Tarefa de projeto de cúpula em foco:** a marca é do membro (`task_focus.user_id`); concluir a tarefa pelo cartão segue o papel no projeto (leitor não conclui; o botão fica desabilitado).
- **Na 13.5:** nada muda nesta área; os servidores multiusuário herdam a regra "sempre pessoal".

### 2.16 Integração com as outras áreas (decisão 10)

- **Agenda (fase 2):** o painel do dia e a revisão leem a mesma rota de ocorrências; nada desta fase vira evento.
- **Tarefas (fase 2/6):** foco da semana; tarefas concluídas no painel do dia e na revisão.
- **Hábitos e metas (fase 4):** cartões, revisão, "Meu ano" e painel por área; a Roda da Vida ganha "Ver área".
- **Finanças (fase 5):** cartão do mês, gasto do dia, dinheiro na revisão e no "Meu ano".
- **Projetos (fase 6), Pessoas (fase 7):** painel por área e "Meu ano".
- **Viagens (fase 8) e Sonhos (fase 9):** revisão (passo 3), "Meu ano" e painel por área; eventos do dia no painel "O dia".
- **Notas (fase 1):** diário e revisões são notas comuns, com menções, ligações, versões, lixeira, exportação e backup.
- **Atividade:** abrir diário pela primeira vez no dia, estrela, destaque, concluir e pular revisão, marcar e soltar foco entram no histórico (humor não).

## 3. Esquema

### 3.1 Tabelas novas (migração `0017_today.sql`)

Todas com `baseColumns()` (id, `user_id`, criação, atualização e `deleted_at` onde dito) e índices por `user_id`:

- **`special_pages`**: `kind` (`journal` | `reviews`), `page_id` → `pages`. Único `(user_id, kind)` entre vivos.
- **`journal_days`**: `day` (texto `YYYY-MM-DD`), `page_id` → `pages` nulo, `mood` inteiro nulo com `CHECK` 1–5, `starred` (0/1), `highlight` texto nulo (280). Único `(user_id, day)`. Índices: `(user_id, starred)` parcial onde `starred = 1`; `(user_id, page_id)` parcial.
- **`weekly_reviews`**: `week_start` (texto, sempre segunda; `CHECK` de formato), `status` (`done` | `skipped`, via `enumCheck`), `page_id` → `pages` nulo, `answers_json` (JSON objeto), `highlight` texto nulo (500), `completed_at`, `revision`. Único `(user_id, week_start)` entre vivos.
- **`task_focus`**: `task_id` → `tasks`, `week_start`. Único `(user_id, task_id, week_start)` entre vivos; índice `(user_id, week_start)`.
- **`search_recents`**: `query` (até `LIMITS.searchQuery`), `query_key`, `used_at`. Único `(user_id, query_key)`; índice `(user_id, used_at desc)`.
- **`quotes`**: `text` (500), `author` (120) nulo, `position`. Índice `(user_id, position)` entre vivos.
- **`weather_cache`**: `latitude` e `longitude` (inteiros em centésimos), `payload_json`, `fetched_at`. Único `(user_id, latitude, longitude)`. Sem `deleted_at`.

### 3.2 Contratos e reuso

- `packages/contracts/src/today.ts` (novo): `HOME_CARD_IDS`, `homeSettingsSchema`, `journalDaySchema`, `journalDaySummarySchema`, `MOODS`, `weeklyReviewSchema`, `reviewSummarySchema`, `reviewCompleteInputSchema`, `focusSchema`, `yearSummarySchema`, `lifeAreaPanelSchema`, `quoteSchema`, `weatherSchema`, `weatherPlaceSchema`, `WEATHER_CONDITIONS`.
- `settings.ts`: blocos `home`, `journal` (`{ reminder: { enabled, time } }`), `review` (`{ reminder: { enabled, weekday, time }, questions }`), `quotes` (`{ builtIn }`) e `weather` (`{ city }`), todos com `.default(...)` como `dreams` (leitura antiga continua válida).
- `search.ts`: `lifeAreaId`, `from`, `to`, `scope` no query; `special` no hit; `searchRecentSchema`.
- `reminders.ts`: `journal_daily` e `weekly_review`.
- `activity.ts`: `journal_open`, `journal_star`, `review_complete`, `review_skip`, `task_focus`, `task_unfocus`.
- `LIMITS`: `focusPerWeek` 50, `quotes` 500, `quoteText` 500, `quoteAuthor` 120, `journalHighlight` 280, `reviewHighlight` 500, `reviewQuestions` 8, `reviewQuestion` 120, `reviewAnswer` 10 000, `searchRecents` 10.

### 3.3 Migração

- Só tabelas novas; nenhuma coluna nova em tabela existente.
- Testes: a migração preserva os dados de um banco da fase 9; únicos e `CHECK`s; FKs; exportação e importação incluem as 7 tabelas (`weather_cache` fica **fora** do backup e da exportação: é cache).
- Importação: `journal_days`, `weekly_reviews` e `task_focus` com página ou tarefa que não veio na importação têm a ligação anulada (`page_id` nulo) ou a linha descartada (`task_focus`), com contagem no aviso, como `settleDreamImport`.

### 3.4 Registro de entidades

- Busca: nada novo indexado (diário e revisão são páginas); `quotes` não entram na busca.
- Atividade e desfazer: retratos `reviewCompleteSnapshot` (linha, nota, foco aplicado) e `focusSnapshot`.

## 4. Serviços de domínio

### 4.1 Módulos puros (`packages/domain/src/today/`)

- `week.ts`: `weekStartOf(day)`, `weekRange`, `pendingWeek(today)`, `weekNumber` (ISO), rótulo "semana 48 (23 a 29 de nov. de 2026)".
- `home-cards.ts`: `normalizeHomeCards(stored)` (tolerância da 2.1).
- `quotes.ts` (lista embutida) e `quote-of-day.ts` (`pick(userId, day, quotes)`).
- `weather-codes.ts`: WMO → condição.
- `review-doc.ts`: monta o documento da nota da revisão (respostas + números).
- `journal-title.ts`: título do diário e da revisão.

### 4.2 Serviços (`packages/domain/src/services/`)

- `special-pages.ts`: `ensure(ctx, kind)`.
- `journal.ts`: `open`, `get`, `update` (humor, estrela, destaque), `month(ctx, yyyy-mm)` (calendário), `summary(ctx, day)`.
- `weekly-reviews.ts`: `pending`, `summary`, `get`, `complete`, `skip`, desfazer.
- `task-focus.ts`: `list`, `mark`, `unmark`, `carryOver`.
- `year-summary.ts`: `read(ctx, year)`.
- `life-area-panel.ts`: `read(ctx, areaId)`.
- `quotes.ts`: CRUD e `today(ctx)`.
- `weather.ts`: `searchPlaces`, `read`, com `WeatherClient` injetável (fake em `test-support`).
- `home.ts`: `finance(ctx)` e `goals(ctx)` (leituras dos cartões).
- Ajustes em serviços existentes: `search.ts` (filtros, `special`, recentes), `pages.ts` (recusa de cúpula), `reminder-horizon.ts` e `reminders.ts` (duas fontes), `settings.ts` (cinco chaves), `life-wheel.ts` (nada além do link), `exporter.ts` e `vault.ts` (tabelas novas).

### 4.3 Cliente externo

- `external/open-meteo.ts`: `forecast(lat, lon, timeZone)` e `geocode(name)`, pelo `http.ts` (host fixo, sem redirect, timeout de 8 s, leitura limitada a 256 KiB, `User-Agent` do app).

### 4.4 Jobs

- Nenhum job novo; o horizonte do sino já roda e ganha as fontes.

## 5. API (`/api/v1`, mesmas regras de sessão, CSRF, `Origin` e cota)

### 5.1 Diário

| Método e rota                | Corpo / query                     | Resposta                               |
| ---------------------------- | --------------------------------- | -------------------------------------- |
| `GET /journal?month=YYYY-MM` | —                                 | `{ items: JournalDay[] }` (calendário) |
| `GET /journal/:day`          | —                                 | `JournalDay` (vazio se não existe)     |
| `POST /journal/:day/open`    | —                                 | `{ pageId, day }`                      |
| `PUT /journal/:day`          | `{ mood?, starred?, highlight? }` | `JournalDay`                           |
| `GET /journal/:day/summary`  | —                                 | `JournalDaySummary`                    |

### 5.2 Revisão e foco

| Método e rota                        | Corpo / query                                  | Resposta                    |
| ------------------------------------ | ---------------------------------------------- | --------------------------- |
| `GET /reviews/pending`               | —                                              | `{ weekStart } \| 204`      |
| `GET /reviews?year=`                 | —                                              | `{ items: WeeklyReview[] }` |
| `GET /reviews/:weekStart`            | —                                              | `WeeklyReview \| 404`       |
| `GET /reviews/:weekStart/summary`    | —                                              | `ReviewSummary`             |
| `POST /reviews/:weekStart/complete`  | `{ answers, keepFocus: id[], newFocus: id[] }` | `WeeklyReview`              |
| `POST /reviews/:weekStart/skip`      | —                                              | `WeeklyReview`              |
| `GET /tasks/focus?weekStart=`        | —                                              | `{ items, count }`          |
| `PUT /tasks/:id/focus`               | `{ weekStart }`                                | `{ ok }`                    |
| `DELETE /tasks/:id/focus?weekStart=` | —                                              | `{ ok }`                    |

`:weekStart` que não é segunda responde 400; semana futura responde 400.

### 5.3 Meu ano, área e Início

| Método e rota                                                       | Resposta             |
| ------------------------------------------------------------------- | -------------------- |
| `GET /year/:year`                                                   | `YearSummary`        |
| `GET /life-areas/:id/panel`                                         | `LifeAreaPanel`      |
| `GET /home/finance`                                                 | `HomeFinance \| 204` |
| `GET /home/goals`                                                   | `{ items }`          |
| `GET /quotes/today`                                                 | `Quote \| 204`       |
| `GET/POST /quotes`, `PATCH/DELETE /quotes/:id`, `PUT /quotes/order` | CRUD                 |

### 5.4 Busca

- `GET /search` com os filtros da 2.10.
- `GET /search/recents`, `POST /search/recents` `{ query }`, `DELETE /search/recents`, `DELETE /search/recents/:id`.

### 5.5 Clima

- `GET /weather/places?q=` (2 a 80 caracteres) → `{ items: WeatherPlace[] }`; `503` com `code: 'online_disabled'` se "Recursos online" desligado; `502` em falha externa.
- `GET /weather` → `Weather` (`stale`, `fetchedAt`) ou `204`.

### 5.6 Códigos de erro

- `journal_future_day`, `review_invalid_week`, `review_future_week`, `special_page_personal`, `focus_limit`, `focus_task_closed`, `online_disabled` (já existe), `external_unavailable` (já existe).

### 5.7 Cliente do front

- `apps/web/src/api/journal.ts`, `reviews.ts`, `focus.ts`, `year.ts`, `life-area-panel.ts`, `home.ts`, `quotes.ts`, `weather.ts`, acréscimos em `search.ts` e `settings.ts`, com React Query, chaves por módulo e invalidação cruzada (concluir revisão invalida foco, diário invalida Início e sino).
- `fake-api` fiel para todas as rotas (inclusive pendência por relógio do fake).

## 6. Segurança

### 6.1 Modelo de ameaça

- Ativos novos: o texto do diário e das revisões (o mais íntimo do app), humor, buscas digitadas, a cidade do usuário.
- Ameaças: vazar diário para membro de cúpula; buscas recentes ou humor fora do banco cifrado; o repasse do Open-Meteo virar proxy aberto; a cidade ou a posição exata sair da máquina sem o interruptor; "Meu ano" exportado expor dado de cúpula a quem não lê.

### 6.2 Diário e revisão sempre pessoais

- Recusa de `cupolaId` na nota de diário, de revisão e nas páginas-mãe (2.10), também por importação e por mover a página-mãe.
- Leituras de `journal_days`, `weekly_reviews`, `task_focus`, `search_recents`, `quotes` e `weather_cache` sempre por `scoped(..., ctx.userId)`; id de outro usuário responde 404.
- Testes com usuário sintético e cúpula com dono, editor, leitor e não membro: ninguém além do dono vê nota de diário, nem por busca, nem por backlink, nem por `GET /pages/:id`, nem pelo "Meu ano" ou painel de outra pessoa.

### 6.3 Repasse do Open-Meteo

- Hosts fixos em `EXTERNAL_HOSTS`; o servidor monta a URL (o navegador manda só `q` ou nada); parâmetros fechados; sem redirect; timeout e teto de leitura; resposta validada por zod antes de gravar; nada do corpo externo vai cru ao navegador.
- `GET /weather/places` tem fila de 1 pedido por segundo por usuário e cache de 50 buscas por 24 h (o serviço é gratuito; evita abuso).

### 6.4 Privacidade: o que sai da máquina

- Só com "Recursos online" ligado: o texto da busca de cidade e a latitude/longitude **arredondadas a 2 casas** (≈1 km) com o fuso da cidade. Nenhum id de usuário, cookie ou cabeçalho do navegador.
- Nada do diário, revisão, humor, foco ou buscas sai da máquina; nenhum envio ao Google.

### 6.5 CSP

- Sem mudança: o clima é repassado pelo servidor e os ícones são locais. A exportação do "Meu ano" usa o canvas da mesma origem (ADR 0017).

### 6.6 Tetos e custo

- Tetos da 3.2; `GET /year/:year` limitado ao ano pedido e com consultas agregadas (medido na M); `GET /search` com filtros não aumenta o teto de resultados.

### 6.7 Testes de segurança obrigatórios

1. Membro de cúpula (qualquer papel) não lê nota de diário nem de revisão por nenhuma rota (`/pages/:id`, `/search`, backlinks, attached, `/year`, `/life-areas/:id/panel`).
2. Ligar a nota de diário, de revisão ou a página-mãe a um projeto (`POST /projects` e `PATCH /projects/:id` com `pageId`) responde 400 `special_page_personal`.
3. Importação com nota de diário marcada em cúpula é corrigida para pessoal ou recusada.
4. `journal_days`, `weekly_reviews`, `task_focus`, `search_recents`, `quotes` de outro usuário respondem 404.
5. `GET /weather` com "Recursos online" desligado não faz requisição (servidor falso conta zero).
6. Repasse do clima: host fixo, sem redirect, resposta inválida recusada, coordenadas arredondadas no pedido (o servidor falso confere).
7. Buscas recentes: limpar apaga de fato (linha removida, não `deleted_at`).
8. Foco em tarefa de cúpula não aparece para outro membro.
9. Tetos (foco 50, frases 500, perguntas 8, respostas 10 000).
10. Exportação/backup incluem as tabelas pessoais e excluem `weather_cache`.

## 7. Front

### 7.1 Rotas novas

- `/diario` (calendário + hoje), `/diario/:day` (nota + painel "O dia"), `/revisao` (redireciona para a pendente ou a corrente), `/revisao/:weekStart`, `/meu-ano` (redireciona para o ano corrente), `/meu-ano/:ano`, `/areas/:id`, `/busca`.
- Navegação: item **"Diário"** na barra lateral (abaixo de Anotações), com o ícone `BookHeart`; revisão pelo aviso da Início, pelo sino, pelo Ctrl+K e por um link na `/diario`; "Meu ano" pelo Ctrl+K e por um link na `/diario`; busca pelo Ctrl+K e por um botão de lupa na barra superior ao lado do Ctrl+K.

### 7.2 Decisão → telas

| Decisão                                  | Tela                                                                                                                                                     |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Início personalizável (1.3, 2.1)         | `pages.tsx` → `HomePage` lê `settings.home`; `home-editor.tsx`                                                                                           |
| Cartões novos (2.1, 2.2)                 | `home/today-journal.tsx`, `today-focus.tsx`, `today-finance.tsx`, `today-goals.tsx`, `today-weather.tsx`, `today-quote.tsx`, `review-pending-banner.tsx` |
| Diário (1.4, 2.2–2.5, 3.3)               | `pages/journal/journal-page.tsx`, `journal-day-page.tsx`, `day-panel.tsx`, `mood-picker.tsx`                                                             |
| Revisão (1.5, 2.1, 3.1)                  | `pages/review/review-page.tsx` com os 5 passos                                                                                                           |
| Foco (1.6, 2.6)                          | `today-focus.tsx`, filtro e selo em Tarefas                                                                                                              |
| Meu ano (1.7, 2.2, 3.2)                  | `pages/year/year-page.tsx`, `year-export.tsx`                                                                                                            |
| Painel por área (1.8)                    | `pages/areas/life-area-page.tsx`, link na Roda da Vida                                                                                                   |
| Busca (1.6, 2.9, 3.4)                    | `pages/search/search-page.tsx`, `command-menu.tsx`                                                                                                       |
| Clima e frase (1.7, 1.8, 2.10, 3.5, 3.6) | cartões, `settings/weather-section.tsx`, `settings/quotes-section.tsx`                                                                                   |
| Lembretes (2.12, 3.3)                    | `settings/journal-section.tsx`, `settings/review-section.tsx`                                                                                            |

### 7.3 Estados, teclado, celular e acessibilidade

- Todo cartão tem estado de carregando (esqueleto), erro (mensagem com "Tentar de novo") e vazio (some, salvo o diário, que sempre aparece se visível).
- "Editar Início": alças com `aria-roledescription`, mover por teclado com anúncio em `aria-live`, foco preservado.
- Humor: grupo de rádio (`role="radiogroup"`), setas mudam, Espaço marca.
- Revisão: passos como lista ordenada com o passo atual em `aria-current="step"`, "Voltar", "Pular passo", "Próximo"; no celular, um passo por tela.
- Calendário do diário: grade com navegação por setas, dias com nota marcados por texto acessível ("tem diário, humor bom, com estrela").
- 360 px: painel "O dia" abaixo e recolhido; "Meu ano" em coluna única; `/busca` com filtros numa gaveta.

## 8. Dependências novas

Nenhuma. O gráfico de humor e os números do "Meu ano" usam SVG próprio; a exportação reaproveita o renderizador do Quadro dos Sonhos.

## 9. Plano de implementação

TDD (vermelho, verde, refatorar), um comportamento por vez, pela interface pública. Fronteira principal: rota HTTP com Hono, domínio e banco temporário real. Secundária: e2e Playwright. Testes de tela com `fake-api` onde a regra é visual. Open-Meteo é fake injetável; a guarda de rede do Vitest continua valendo.

### 9.1 Pista P — protótipo (bloqueia F2–F5)

**Entrega:** `design/prototipos/hoje/` (`index.html`, `estilos.css`, `NOTAS.md`), HTML estático com os tokens do Ateliê, claro e escuro, 1280 e 360 px:

- Início com os cartões novos e o modo **"Editar Início"**;
- **diário**: nota com painel "O dia", humor, estrela e o calendário da `/diario`;
- **revisão semanal**: os 5 passos;
- **"Meu ano"** e a imagem exportada (história e quadrada).

O dono aprova antes de F2–F5; a aprovação é registrada no commit. **Posse:** só `design/prototipos/hoje/**`.

### 9.2 Pista A — contratos, banco e registro (bloqueia o resto)

- **A1 — contratos**: `today.ts` e os acréscimos da 3.2, com testes (recusas de formato, semana não-segunda, humor fora de 1–5, tetos, tolerância de `home`).
- **A2 — banco**: schema, migração `0017_today.sql`, export/import e `settle` da 3.3, com testes.
- **A3 — registro**: atividade, retratos, `REMINDER_SOURCES` e tipos.

### 9.3 Pista B — domínio (depende de A)

- **B1**: `today/week.ts`, `journal-title.ts`, `special-pages.ts`, `journal.ts` (abrir, humor, estrela, mês, resumo do dia) e a recusa de cúpula em `pages.ts`.
- **B2**: `weekly-reviews.ts`, `review-doc.ts`, `task-focus.ts`, sino (`reminder-horizon.ts`, `reminders.ts`) para as duas fontes.
- **B3**: `year-summary.ts`, `life-area-panel.ts`, `home.ts`.
- **B4**: `weather-codes.ts`, `external/open-meteo.ts` com fake, `weather.ts`, `quotes.ts` (embutidas e CRUD), `quote-of-day.ts`, `settings.ts` (cinco chaves), `http.ts` (hosts).
- **B5**: `search.ts` (filtros, `special`, recentes) e a fiação em `createServices`.

### 9.4 Pista C — servidor

Rotas `journal.ts`, `reviews.ts`, `focus.ts`, `year.ts`, `life-area-panel.ts`, `home.ts`, `quotes.ts`, `weather.ts` e os acréscimos em `search.ts`/`pages.ts`, com testes de rota, segurança (6.7) e integração; o fake do Open-Meteo também em `e2e/server.ts` (só com `CUPULA_E2E=1`).

### 9.5 Pista F — front (começa contra a `fake-api`)

- **F1**: clientes (5.7) e `fake-api`.
- **F2**: Início (cartões novos, "Editar Início", aviso da revisão).
- **F3**: diário (`/diario`, `/diario/:day`, painel, humor, estrela, inserir resumo).
- **F4**: revisão semanal e foco em Tarefas.
- **F5**: "Meu ano" e exportação, painel por área e link na Roda, `/busca` e Ctrl+K, Ajustes (Início, diário, revisão, clima, frases), barra lateral.
- **F6**: e2e (`hoje.spec.ts`) e baselines visuais (`100-regressao-visual-hoje.spec.ts`), mais o `npm run e2e` completo com a lista de baselines antigas que mudaram e por quê.

### 9.6 Pista S/R/Q/M/D — fechamento

- **S** (`docs/seguranca/fase-10.md`): a lista da 6.7, repasse do Open-Meteo, privacidade e o "sempre pessoal".
- **R** (`docs/revisao/fase-10.md`): contrato contra código, com foco em semana e pendência no fuso, tolerância da Início, recusa de cúpula, desfazer da revisão, fontes das frases e colisão de atalhos.
- **M** (`scripts/bench-today.ts`, `docs/medicoes/fase-10.md`): carga de 5 anos (1 800 dias de diário, 260 revisões, 20 000 tarefas, 30 000 lançamentos, 50 000 documentos de busca). Metas: Início inteira (todas as leituras dos cartões somadas) < 150 ms; `summary` do dia < 50 ms; `summary` da semana < 80 ms; `GET /year` < 300 ms; painel por área < 100 ms; `GET /search` com filtros < 100 ms p95.
- **Q** (`docs/qa/fase-10.md`, com a `verify-cupula`): 1280 e 360 px, claro e escuro, teclado no "Editar Início", humor, passos da revisão, calendário, exportar "Meu ano", sino, clima pelo fake e console. Ficam só os PNGs citados no relatório, com teto de 5 MB.
- **D**: `docs/arquitetura.md` ("Início, busca, diário e revisão (fase 10)"), `SECURITY.md` (Open-Meteo), `PROGRESSO.md` e `docs/adr/0018-diario-e-revisao-como-notas-pessoais.md` (nota comum + tabela da data; sempre pessoal; semana fixa; repasse do clima).

### 9.7 Ordem, paralelismo e posse de arquivos

**Ordem:** P (paralela) → A1 → A2 → A3 → (B1 ∥ B4 ∥ F1) → (B2 ∥ B3 ∥ B5) → C → (F2 ∥ F3 ∥ F4 ∥ F5, depois do aceite do protótipo) → F6 → S/R → correções → Q/M → verificação completa → e2e completo → D → push.

**Posse:**

- **B1** é a única que toca `pages.ts`; **B2** a única que toca `reminder-horizon.ts`, `reminders.ts` e `tasks.ts`; **B4** a única que toca `settings.ts` e `http.ts`; **B5** a única que toca `search.ts` e `services/index.ts`.
- **F2** é a única que toca `pages.tsx` (Início); **F5** a única que toca `command-menu.tsx`, `app-shell.tsx`, `router.tsx`, a Roda da Vida e a página de Ajustes; F3 e F4 entregam páginas e o F5 as registra no `router.tsx`.
- **F4** toca a lista de Tarefas só para o filtro e o selo.
- **`pt-BR.ts`** é compartilhado: cada pista acrescenta só o próprio bloco (`home.*`, `journal.*`, `review.*`, `focus.*`, `year.*`, `areaPanel.*`, `search.*`, `weather.*`, `quotes.*`, `settings.home|journal|review|weather|quotes.*`).

### 9.8 Ordem de testes de cada pista (resumo)

| Pista | Ordem                                                                                                     |
| ----- | --------------------------------------------------------------------------------------------------------- |
| P     | Início e editar → diário → revisão → Meu ano → exportação → aceite                                        |
| A1    | home → diário → revisão → foco → ano → área → busca → clima → frases → limites                            |
| A2    | migração preserva → únicos → `CHECK`s → FKs → export/import → settle                                      |
| A3    | atividade → retratos → fontes do sino                                                                     |
| B1    | semana e título → página-mãe → abrir idempotente → humor/estrela → mês → resumo do dia → recusa de cúpula |
| B2    | pendência → resumo da semana → concluir → nota → desfazer → pular → reabrir → foco e carry-over → sino    |
| B3    | ano por área → listas → hábitos → finanças → humor → destaques → acesso → painel → Início                 |
| B4    | códigos WMO → cliente com fake → cache e stale → desligado → cidades → frases e rodízio → ajustes         |
| B5    | filtros → `special` → recentes (normalização, teto, limpar) → fiação                                      |
| C     | diário → revisão → foco → ano → área → Início → frases → clima → busca → 6.7 → tetos                      |
| F1    | leitura → escrita e invalidação → fake fiel                                                               |
| F2    | ordem padrão → tolerância → editar por teclado → cartões novos → aviso → 360                              |
| F3    | calendário → abrir dia → humor → estrela → painel → inserir resumo → futuro bloqueado → 360               |
| F4    | passos → pular passo → concluir → reabrir → foco manter/soltar → filtro e selo em Tarefas                 |
| F5    | Meu ano → exportar → painel por área → busca e filtros → recentes → Ctrl+K → Ajustes → barra lateral      |
| F6    | jornada → baselines → 1280/360 → zero rede → e2e completo                                                 |

## 10. Riscos

| Id  | Risco                                                        | Mitigação                                                                            |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| R1  | Semana ou dia errado perto da meia-noite ou na troca de fuso | tudo pelo `userTimeZone`, relógio injetável, testes em 23:59/00:00 e domingo/segunda |
| R2  | Diário vazar para cúpula                                     | recusa em `pages.ts` e na importação, testes da 6.7 com usuário sintético            |
| R3  | Início lenta com 15 cartões                                  | uma leitura por cartão em paralelo, cartão escondido não consulta, meta da M         |
| R4  | Revisão concluída duas vezes ou desfazer pela metade         | único por semana, transação, retrato completo, teste de corrida                      |
| R5  | Frase embutida com direito autoral                           | fonte de cada frase no código, revisão da R, autores mortos há mais de 70 anos       |
| R6  | Repasse do clima virar proxy aberto                          | hosts fixos, parâmetros montados no servidor, fila e cache, testes                   |
| R7  | "Meu ano" lento em 5 anos                                    | consultas agregadas por ano, índices conferidos na M                                 |
| R8  | Baselines antigas mudando com a Início nova                  | F6 lista e justifica cada baseline antiga regravada; e2e completo antes do push      |
| R9  | Nota do diário apagada ou renomeada confundir o dia          | data na tabela, reabrir religa, renomear não muda o dia, testes                      |

## 11. Decisões do dono (30/11/2026)

1. **Conserto do CI** da fase 9 enviado antes da fase 10.
2. **Escopo**: os quatro pilares (Início completa, busca, diário, revisão semanal), mais "Meu ano" e o painel por área.
3. **Início personalizável**: mostrar e esconder e mudar a ordem, pelo "Editar Início" na tela e por teclado; sem grade livre.
4. **Diário**: uma nota por dia criada pelo modelo "Diário" na primeira abertura, humor opcional, resumo do dia, `/diario` com calendário e "Diário de hoje".
5. **Revisão semanal**: passo a passo com a semana inteira, perguntas editáveis, salva como nota da semana, lembrete no domingo às 18h que dá para desligar, e marca o foco da semana seguinte.
6. **Busca**: página `/busca` com filtros por tipo, área, data e cúpula, recentes e agrupamento; PDF fora.
7. **Clima** pelo servidor com Open-Meteo, cidade à mão, some com "Recursos online" desligado, cache de 1 hora, sem localização do navegador.
8. **Frase do dia**: lista própria nos Ajustes + embutidas em domínio público, rodízio diário, embutidas desligáveis.
9. **Cúpula**: diário e revisão sempre pessoais; Início de cada membro; cartões mostram o pessoal e o das cúpulas; busca respeita o papel.
10. **Processo**: contrato e protótipo antes da tela, pistas DeepSeek em TDD, segurança, revisão, medições, QA, documentação e e2e completo antes do push.
11. **Cartões novos**: finanças do mês, metas em andamento, clima, frase do dia, diário de hoje e foco da semana, mais o aviso de revisão pendente; ordem padrão da seção 1.
12. **Onde mora o diário**: coleção "Diário" em Anotações, título "Diário: <data>", data guardada, uma por dia, dias passados pelo calendário, futuro bloqueado.
13. **Resumo do dia** num painel ao vivo ao lado da nota, com "Inserir resumo" que cola uma cópia fixa.
14. **Humor**: só a escala de 1 a 5, em gráfico na revisão e no "Meu ano".
15. **Regras da revisão**: segunda a domingo, uma por semana, pendente até fazer ou pular, reabrir e editar, só a mais recente pendente.
16. **Foco da semana**: marca ligada à semana, cartão e filtro, aviso acima de 5 sem bloquear, manter ou soltar na revisão seguinte.
17. **"Meu ano"** em `/meu-ano/:ano`, parcial e anos passados, com os números da seção 1 e exportação PNG sem link.
18. **Painel por área** em `/areas/:id` pela Roda da Vida, com histórico da roda e "Avaliar este mês"; Finanças fora.
19. **Buscas recentes** no servidor, no banco cifrado, as 10 últimas, com "Limpar".
20. **Clima**: cidade pela busca do Open-Meteo, °C, hoje e 3 dias.
21. **Passos da revisão**: os 5 da 2.6, nota na coleção "Revisões", perguntas editáveis, qualquer passo pode ser pulado.
22. **Destaques do "Meu ano"**: "Destaque da semana" das revisões + estrelas do diário; sem estrela nas outras áreas.
23. **Lembrete do diário** "Como foi o dia?", 21h, desligado por padrão.
24. **Ctrl+K**: "Diário de hoje", "Fazer revisão da semana", "Meu ano" e "Buscar em tudo"; diário e revisão na busca só para o dono; atalho de tecla única conferido pelo contrato.
25. **Clima sem rede**: último dado com "atualizado há X"; sem dado, o cartão some.
26. **Frases embutidas**: cerca de 60, autores em domínio público, com a fonte de cada uma no contrato.
27. **Protótipo** das quatro telas (Início com "Editar Início", diário, revisão, "Meu ano") aprovado antes da construção.

### 11.28 Escolhas do contrato (aguardam o aceite junto com o protótipo)

- **Semana fixa** de segunda a domingo para revisão e foco, sem ler `settings.calendar.weekStartsOn` (que tem padrão domingo e continua valendo para o calendário).
- **Pendência**: no domingo a semana corrente; de segunda a sábado a anterior; o aviso da Início aparece desde o domingo 00:00, mesmo antes do horário do lembrete.
- **Humor sem nota**: marcar humor pelo cartão grava só a data, sem criar nota; "Abrir diário" cria.
- **Nota apagada**: abrir o dia cria outra e religa; restaurar a antiga não troca a ligação.
- **Página-mãe** das coleções guardada em `special_pages`, recriada se apagada.
- **Painel "O dia"** sem bloco vivo dentro da nota; "Inserir resumo" cola texto comum.
- **Humor fora da atividade** (ruído); estrela, destaque, revisão e foco entram.
- **Pergunta "Destaque da semana"** fixa (`id = 'highlight'`), renomeável, não apagável.
- **Foco**: marca pessoal em tabela própria; teto duro de 50 por semana além do aviso em 5; concluir mantém a marca até o fim da semana.
- **"Meu ano"**: exportação em história 1080 × 1920 e quadrada 2160 × 2160, até 6 destaques; notas escritas sem contar diário e revisões.
- **Painel por área**: "notas" = notas ligadas aos itens da área (páginas não têm área); pessoas entram porque têm área.
- **Busca**: filtro de data sobre a atualização do item; grupos com 5 e "Ver mais"; recentes gravadas ao enviar na `/busca` e ao escolher resultado no Ctrl+K.
- **Clima**: 9 condições fechadas; coordenadas arredondadas a 2 casas; fila de 1/s e cache de 50 buscas de cidade.
- **Frases**: rodízio por `hash(userId, dia)`; teto de 500 próprias.
- **Navegação**: item "Diário" na barra lateral; revisão e "Meu ano" sem item próprio; lupa da `/busca` na barra superior.
- **Sem atalho de tecla única** novo.
- **`weather_cache` fora do backup.**
- **Medições** e metas da 9.6 (M).
- **Nenhuma dependência nova.**

### 11.29 Aceite do protótipo (30/11/2026)

O dono aprovou o protótipo `design/prototipos/hoje/` (commit `ce66b07`) e as escolhas da 11.28, com quatro ajustes:

1. **Início em grade de 3 colunas** no computador (a captura rápida ocupa a largura toda; medidas no `NOTAS.md` do protótipo), uma coluna no celular. A ordem do "Editar Início" é a de leitura: esquerda para a direita, de cima para baixo.
2. **Clima só com o aprovado**: cidade, agora (ícone, temperatura, condição), mínima e máxima de hoje e os próximos 3 dias, e "atualizado há X". Saem do protótipo vento, umidade, nascer e pôr do sol, a frase por hora ("chuva leve depois das 17h") e "Ver previsão completa".
3. **Frase de abertura do "Meu ano"**: campo opcional escrito pelo usuário, editável na própria página, até 120 caracteres, guardado em `settings.year.titles` (`{ "2026": "Um ano de casa, mar e caderno." }`, no máximo 50 anos); vazio, a linha some. Não há texto gerado.
4. **Comparação com a semana anterior** na revisão: `ReviewSummary` ganha `previous` com os mesmos números do passo 1 (`tasksDone`, `tasksOverdue`, `habitMarks`, `events`) e `weekSpentCents` da semana anterior; a tela mostra a diferença ("+4 sobre a anterior", "+7,8% sobre a semana anterior"). Sem semana anterior com dado, a diferença não aparece.

### 11.30 Ajustes da construção

A construção fechou o contrato com os ajustes abaixo. Onde o texto original e o código divergem, vale o código, e o registro está em `docs/arquitetura.md`, "Início, busca, diário e revisão (fase 10)", e no ADR 0018. Nenhuma decisão do dono foi reaberta.

- **`GET /reviews` exige `year`** e **`GET /journal` exige `month`**: a 5.1/5.2 mostrava as rotas sem o parâmetro obrigatório, e um cliente sem ele recebe 400 de validação. (C)
- **`settings.year.titles`** guarda a frase de abertura do "Meu ano": chaves de ano de **2000 até o ano corrente + 1**, texto de **1 a 120 caracteres**, no máximo **50 anos**, e `null` apaga o ano. A 11.29 criou o campo e a 2.8 não o listava; vazio, a linha some e não há texto gerado. (X1)
- **`ReviewSummary.previous`** traz os mesmos números do passo 1 da semana anterior — `tasksDone`, `tasksOverdue`, `habitMarks`, `events` e `weekSpentCents` —, ou `null` quando a semana anterior não tem dado; a tela mostra a diferença ("+4 sobre a anterior", "+7,8% sobre a semana anterior") e não a mostra quando `previous` é `null`. A 2.6 descrevia só a semana atual. (X1)
- **`GET /tasks` aceita `focusWeek` e `q`**: `focusWeek` é a segunda da semana e `q` é busca de texto no **título** (FTS, termos normalizados sem acento, até 200 caracteres), usada pelo passo 5 da revisão e pela tela de Tarefas. A 5.2 não listava nenhum dos dois. (FX4, FX5)
- **`GET /tasks/focus` traz `myRole`** em cada tarefa (o papel do usuário na cúpula do projeto, nulo na tarefa pessoal) e tem `weekStart` opcional, com a semana corrente como padrão; o cartão da Início deixou de fazer um `GET /projects/:id` por linha. (M, R10-23)
- **Pular uma semana já concluída responde 409** e a nota continua a mesma; a 2.6 dizia só "pular grava `skipped` sem nota", o que deixava a nota da conclusão órfã e permitia duplicá-la na conclusão seguinte. (FX3, R10-05)
- **O foco da semana seguinte é unido, não substituído**, ao concluir a revisão: o que já estava marcado para a semana-alvo é preservado e o teto de 50 vale para a união. A 2.6/2.7 não previa o que já estava marcado, e a conclusão apagava as marcas feitas pela tela de Tarefas. (FX3, R10-08)
- **`taskFocus.carryOver` foi removido**: não tinha rota nem chamada de produção e gravava a atividade com um `entityId` diferente do id inserido. (FX3, R10-22)
- **`weather_cache` fica fora da importação**, além do backup e da exportação: a 3.3 dizia só "fora do backup e da exportação", e um `data.json` forjado ainda carregava a tabela. É cache, com dono pela FK de usuário e sem vazamento entre usuários, mas não deve entrar por arquivo. (FX3, SEG-10-03)
- **A nota especial só vira de cúpula pelo vínculo de projeto**: `POST /projects` e `PATCH /projects/:id` com `pageId` de nota de diário, de revisão ou da página-mãe respondem **400 `special_page_personal`**; o `PATCH /pages/:id` com `cupolaId` que a 2.10/6.7.2 citavam não existe na API (o schema é `strictObject` sem o campo), e o guarda `special-page-guard.ts` é único para páginas, projetos e busca. (FX3, SEG-10-01/SEG-10-02)
- **O total do "Meu ano" soma só por área**: o cabeçalho e o PNG somam `areas[].tasksDone`; uma tarefa concluída sem área não entra em nenhuma linha e fica fora do total. A 2.8 só define números por área, e a QA registrou a observação para o fechamento decidir se o total deve incluir as sem área. (Q)
- **A entrega do sino no horário exato não foi observada na QA**: a prova foi o horizonte depois do tick e a limpeza ao abrir o diário; a cadência real não foi esperada, o mesmo limite de relógio das fases anteriores. O horizonte e as limpezas são cobertos por teste de domínio. (Q)
- **`special_pages.page_id` é `NOT NULL`** e `weather_cache` não tem `deleted_at`: a 3.1 descrevia `page_id` → `pages` sem dizer que é obrigatório, e `weather_cache` sem `deleted_at`; são detalhes do esquema que valem no código e nos testes de migração. (A2)
- **O cache de 50 buscas de cidade é do processo e global**, não por usuário; a 6.3 pede "cache de 50 buscas por 24 h" e a fila da busca de cidade é por usuário. É cache, sem vazamento, e o teto por usuário fica para a 13.5 (SEG-10-04). (B4)
- **A semana fixa de segunda a domingo independe de `settings.calendar.weekStartsOn`**, inclusive no foco e no lembrete, que usam `pendingWeek(day)`; o calendário continua com a semana de domingo configurável. A 11.28 fixou a escolha e o lembrete foi corrigido para a semana pendente, não a que começa. (FX3, R10-13)

## 12. Anexo — o que foi conferido no código

- **Início:** `apps/web/src/pages/pages.tsx:162-192` — `HomePage` com `HomeQuickCapture` e oito cartões (`TodayTrip`, `TodayDream`, `TodayAgenda`, `TodayTasks`, `TodayHabits`, `TodayProjects`, `TodayPeople`, `RemindersCard`); não há cartão de finanças nem de metas; `apps/web/src/pages/home/` tem um arquivo e um teste por cartão.
- **Modelos de nota:** `packages/domain/src/note-templates.ts:207-237` — `b.weekly` ("Revisão semanal") e `b.journal` ("Diário") só como modelos.
- **Notas:** `packages/db/src/schema/notes.ts:27-61` — `pages` com `parent_id`, `cupola_id` e sem área; a coleção é uma página-mãe.
- **Tarefas:** `packages/db/src/schema/agenda.ts:140-188` — `tasks` com `life_area_id`, `project_id`, sem marca de foco.
- **Ajustes:** `packages/contracts/src/settings.ts` — blocos com `.default(...)` (`online`, `dreams`) como molde; `calendar.weekStartsOn` com padrão `0` (domingo); `packages/domain/src/services/settings.ts:20-29` — as `KEYS`.
- **Busca:** `packages/contracts/src/search.ts` — `q`, `limit` (até 50) e `entityTypes`; `packages/db/src/schema/search.ts` — `search_docs` por `(user_id, entity_type, entity_id)`.
- **Sino:** `packages/contracts/src/reminders.ts:19-34` — `REMINDER_SOURCES` com `dream_revisit` e `dream_realized` como molde.
- **Externos:** `packages/domain/src/external/http.ts:4-10` — `EXTERNAL_HOSTS` com AwesomeAPI, Frankfurter, Nominatim, OpenFreeMap e Openverse.
- **Áreas da vida:** `life_area_id` em tarefas, hábitos, metas, sonhos, pessoas, viagens e na associação de projetos; `life_wheel_scores` por `(user_id, month, life_area_id)`.
- **Rotas do front:** `apps/web/src/router.tsx:234-313` — nenhuma de `/diario`, `/revisao`, `/meu-ano`, `/areas` ou `/busca`.
- **Migrações:** a última é `packages/db/drizzle/0016_dreams.sql`; esta fase é a `0017`.
- **Open-Meteo** (a conferir na pista B4 contra a documentação pública): `GET https://api.open-meteo.com/v1/forecast` com `latitude`, `longitude`, `current`, `daily`, `timezone` e `forecast_days`; `GET https://geocoding-api.open-meteo.com/v1/search` com `name`, `count`, `language` e `format`; uso gratuito sem chave para uso não comercial.
