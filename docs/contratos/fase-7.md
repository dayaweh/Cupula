# Contrato da fase 7 — Pessoas

Status: fechado em 21/11/2026. As 14 decisões do dono estão na seção 11 e não se reabrem.

Fonte: seção 4.7 do pedido original ("Pessoas", um CRM pessoal), decisão 10 do `PROGRESSO.md` (áreas integradas), ADR 0014 (toda área diz se pode morar numa cúpula compartilhada), contrato da fase 1 (notas, `[[ ]]`, anexos), contrato da fase 2 (agenda por provedores, tarefas, lembretes), contrato da fase 5 (importação com prévia, duplicados e desfazer do lote) e o protótipo Ateliê (`data-area="pessoas"`, `.cartao--pessoas` e os tokens `--area-people-*`). O defeito aberto da grade do mês e a reordenação por teclado da visão Tarefas (fase 6) entram como pré-requisito F0 (9.1).

## 1. Escopo e critério de pronto

Entra:

- **Pessoa**: nome e apelido; foto (PNG, JPG ou WEBP até 5 MiB, recortada em quadrado, reduzida a 512 px e guardada cifrada como os anexos) com iniciais quando não há foto; aniversário (dia e mês, ano opcional); datas personalizadas (rótulo + data, anual ou única); e-mails e telefones vários com rótulo; empresa e cargo; "como nos conhecemos"; redes como links; área da vida, tags e círculos; uma nota ligada.
- **Círculos**: uma pessoa em vários; renomear, recolorir com a paleta do app e apagar; semente idempotente com Família, Amigos, Trabalho e Conhecidos; apagar não apaga pessoa, só tira ela do círculo, com desfazer. Tags são as tags que já existem no app.
- **Interações**: tipos fixos (ligação, mensagem, encontro, e-mail, outro), data e nota curta; um **evento local passado** com a pessoa como participante conta como encontro **derivado na leitura**, sem gravar interação duplicada; "último contato" é a data mais recente entre as interações e esses eventos.
- **Cadência**: opcional por pessoa ("falar a cada N dias"), desligada por padrão; quando vence, a pessoa entra em **A contatar** e o sino avisa **uma vez**; "falei com ela" cria uma interação e zera o prazo; adiar 1, 3 ou 7 dias; qualquer interação, inclusive o encontro derivado, zera o prazo.
- **Datas**: aniversário e datas personalizadas com aviso no sino N dias antes (padrão 3, configurável por pessoa); sem ano não mostra idade; 29/02 é lembrado em 28/02 nos anos não bissextos; a fonte de agenda **"Pessoas"** vem ligada por padrão, com marcador de dia inteiro e a idade quando há ano; cartão de aniversários próximos na Início.
- **Integrações**: menção `@pessoa` nas notas (chip com o nome que abre a pessoa, criação pelo próprio menu quando ela não existe, aba "Notas e menções" no detalhe); tarefas e eventos locais ligados a uma ou mais pessoas (concluir tarefa **não** é interação); busca Ctrl+K por nome, apelido, empresa, e-mail e telefone, inclusive só pelos dígitos; nada de Pessoas vai ao Google.
- **vCard (.vcf)**: importação com prévia, duplicados marcados como "pular" com "criar mesmo assim", sem mesclar campo a campo, foto do vCard com o mesmo limite, lote desfazível; exportação.
- **Telas**: `/pessoas` com lista, busca e filtros (círculo, tag, área e "a contatar"), que serve no celular; detalhe com abas Visão geral, Interações, Notas e menções e Datas; visão "A contatar"; visão "Aniversários" por mês; criação rápida pelo atalho N; tudo por teclado, com leitor de tela, em claro e escuro, em 1280 e 360 px.
- **Testes** na fronteira das rotas HTTP (Hono + domínio + banco temporário real), e2e só nas jornadas e uma regressão visual nova; as costuras secundárias são as jornadas e2e e a baseline 97, e os testes de tela com a `fake-api` só para regra visual (decisão 14, seção 11).

Não entra: **relações entre pessoas** (não entram nesta fase nem em fase futura; o app não guarda "mãe de", "trabalha com" nem grafo de pessoas); senha, endereço, documentos, dados bancários e campos personalizados livres; login ou conta de pessoa (são contatos dentro do app do dono); mesclar contatos campo a campo; Google Contacts (fase 12); importar de outros serviços ou sincronizar agenda de contatos; compartilhar pessoas numa cúpula (fase 13.5); anexos de arquivo na pessoa (só a foto); etiquetas de círculo aninhadas; foto reprocessada no servidor.

**Ideias futuras** (fora desta fase, sem promessa de desenho): Google Contacts como conector na fase 12; "agenda de contatos da cúpula" reavaliada na 13.5; ajuste fino da foto importada do vCard no editor da pessoa; sugestão de presente e histórico de encontros por local, se o produto pedir.

**Critério de pronto**: criar o círculo "Vizinhança", recolorir e apagar outro círculo sem perder ninguém; criar Helena Prado com apelido, foto recortada, aniversário 12/11/1992, data anual "Casamento" em 03/05/2018, dois e-mails, dois telefones, empresa, cargo, "como nos conhecemos", Instagram como link, área "Casa", duas tags e os círculos Família e Vizinhança; criar Tomás sem foto e ver as iniciais; criar a nota "Helena" e ligar à pessoa; escrever numa nota "almocei com @Hel" e ver o chip, abrir a pessoa pelo chip e achar a nota na aba "Notas e menções"; criar uma tarefa e um evento local com as duas pessoas, concluir a tarefa (o último contato não muda) e ter um evento local passado com a Helena (o último contato vira o dia dele, sem interação duplicada); ligar a cadência de 30 dias, ver a Helena em "A contatar" quando vencer, marcar "falei com ela" e ver o prazo zerar, adiar 3 dias e ver o sino avisar uma vez; ver o aniversário no sino 3 dias antes, na fonte "Pessoas" do calendário com a idade e no cartão da Início; achar a Helena no Ctrl+K digitando só os dígitos do telefone; exportar `.vcf`, importar num cofre vazio e ver a prévia com duplicados pulados, "criar mesmo assim" e foto; desfazer o lote; apagar a Helena e ver o diálogo com quantas menções, eventos e tarefas serão afetados, a menção virar texto, os eventos e tarefas sem ela e as interações apagadas; desfazer e ver tudo de volta, inclusive a nota e a foto; tudo em claro/escuro, 1280 e 360 px, por teclado, com a grade do mês mostrando todas as páginas do feed (F0) e a visão Tarefas reordenando pelo teclado (F0). App sobe, testes e e2e verdes, nenhum achado crítico ou alto aberto.

## 2. Decisões

### 2.1 Pessoa: campos, limites do que guarda e a nota ligada

**Decisão.** A pessoa é uma linha de `people` com os campos abaixo. É um contato dentro do app do dono: **não faz login**, não tem conta, não recebe convite e não existe fora do cofre.

| Campo                | Regra                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------- |
| `name`               | obrigatório, 1–120, texto de uma linha; `name_key` normalizado (sem acento, sem caixa) para busca e duplicado |
| `nickname`           | opcional, ≤ 60, uma linha                                                                                     |
| `photo_file_id`      | opcional; arquivo cifrado em `files` (2.10); sem foto, a tela mostra as iniciais                              |
| `birth_month/day`    | os dois juntos ou nenhum; 1–12 e 1–31, dia real no ano bissexto (29/02 aceito)                                |
| `birth_year`         | opcional, 1800–2100; sem ano o app não calcula nem mostra idade                                               |
| `emails[]`           | até 10; rótulo 1–40 e endereço ≤ 254; endereço normalizado em `address_key` para duplicado e busca            |
| `phones[]`           | até 10; rótulo 1–40, número exibido ≤ 40 e `number_key` só com dígitos (8–20) para duplicado e busca          |
| `links[]`            | até 20 redes; rótulo 1–40 e URL `http`/`https` ≤ 2 048, sem usuário/senha na URL                              |
| `company`            | opcional, ≤ 120                                                                                               |
| `role`               | opcional (cargo), ≤ 120                                                                                       |
| `met_where`          | opcional ("como nos conhecemos"), ≤ 280, texto puro                                                           |
| `life_area_id`       | opcional, área da vida do próprio dono; apagar a área limpa a ligação (com desfazer)                          |
| `tagIds`             | as tags do app, até 100 por pessoa, via `taggings` (`entityType = 'person'`)                                  |
| `circles`            | até 20 círculos por pessoa (2.2)                                                                              |
| `page_id`            | nota ligada, pessoal; uma nota por pessoa e uma pessoa por nota (único parcial)                               |
| `remind_days_before` | 0–30, padrão 3; quantos dias antes o sino avisa do aniversário e das datas                                    |
| `contact_every_days` | opcional, 1–3 650; nulo = cadência desligada (2.4)                                                            |
| `revision`           | revisão otimista (409), como nas fases 2–6                                                                    |

**A pessoa não guarda** senha, endereço, documentos, dados bancários nem campos personalizados livres. Não há `custom_fields`, `notes` livre (a nota é a página ligada) nem qualquer campo que vire HTML. "Como nos conhecemos" são 280 caracteres de texto puro; o resto do contexto mora na nota.

**A nota ligada é pessoal e continua na árvore.** Vincular exige uma página pessoal viva (`pages.cupola_id is null`), ainda não ligada a outra pessoa nem nota de projeto; subpáginas são permitidas (a nota não muda de lugar). O vínculo é `people.page_id` com índice único; desvincular (`pageId: null`) ou apagar a pessoa **não apaga a nota**: ela volta a ser uma página comum, sem nada perdido, e o desfazer religa. Se a nota já tiver sido ligada a outra pessoa, virou nota de projeto ou foi para a lixeira nesse meio-tempo, o religar responde **409** e o desfazer não restaura pela metade. O painel de itens ligados da nota (`GET /pages/:id/attached`) lista a pessoa, como já lista o projeto.

**Pessoa não tem "arquivada" nem purga própria.** O ciclo é vivo → excluída logicamente, com desfazer; a linha e os filhos continuam no banco (como o registro de hábito, tag e área), e a foto é excluída logicamente junto e restaurada no desfazer.

### 2.2 Círculos e tags

**Decisão.** `circles` é uma lista pessoal, editável e ordenável. Uma pessoa pode estar em vários círculos, e o círculo não dá permissão nenhuma: é agrupamento de leitura e filtro.

- **Semente**: Família (`magenta`), Amigos (`teal`), Trabalho (`blue`) e Conhecidos (`amber`), criados na migração `0014` para o usuário existente e no `setup` para usuário novo, com ids UUIDv7 gerados no SQL e `not exists` para a semente ser idempotente. A semente **não roda na abertura do cofre**: um círculo apagado de propósito não volta. A importação de uma exportação anterior à fase 7 (sem `circles`) semeia uma vez.
- **Editar**: renomear (1–40, único por dono sem diferenciar maiúsculas), recolorir com uma das oito paletas do app (`CALENDAR_PALETTES`: blue, amber, orange, green, violet, red, teal, magenta), reordenar (uma escrita só, `PUT /circles/order`, padrão REV-0-06) e apagar.
- **Posição**: `position`, com o mesmo padrão de `life_areas`/`habits`; a ordem é a da tela de filtros e do formulário.
- **Apagar círculo** remove só as linhas de `person_circles` daquele círculo; **as pessoas ficam**, com os outros círculos, a área e as tags intactos. A rota responde quantas pessoas saíram e o desfazer devolve as associações.
- **Tags** são as tags que já existem: `PUT /taggings { entityType: 'person', entityId, tagIds }`, com o mesmo undo e o mesmo teto de 100 por entidade. O filtro da lista por tag usa `taggings`; apagar uma tag só apaga a tag (o vínculo some na leitura).

A cor do círculo aparece sempre com o **nome em texto** ao lado (nunca só a cor), e o avatar da pessoa é a foto ou as iniciais (duas letras do nome, sem emoji).

### 2.3 Interações, encontro derivado e último contato

**Decisão.** `person_interactions` guarda o que o dono registrou. Tipos fixos: `call` (ligação), `message` (mensagem), `meeting` (encontro), `email` e `other` (outro). Cada interação tem `occurred_on` (`AAAA-MM-DD` no fuso do usuário), nota curta ≤ 280 e revisão. A data não pode ser futura (registrar o que ainda não aconteceu não é interação); hoje e o passado valem. Editar e apagar são atos explícitos, com atividade e desfazer.

**Encontro derivado, sem linha duplicada.** Um **evento local** com a pessoa como participante conta como encontro automático **na leitura**:

```
encontro derivado = evento
  com event_people viva para a pessoa
  e events.origin = 'local'
  e events.rrule is null
  e events.status <> 'cancelled'
  e events.deleted_at is null
  e events.start_at <= agora
o dia do contato é o dia local de start_at
```

- Não nasce linha em `person_interactions`; a lista do detalhe mostra a linha derivada com o selo "Do calendário" (e o id do evento), somente leitura. Editar o título do evento muda o texto derivado; apagar o evento remove o encontro; nada é duplicado.
- **Evento recorrente não gera encontro derivado** nesta fase: expandir uma série para trás não tem motor barato e a leitura ficaria imprevisível com 5 000 pessoas. A série continua ligada à pessoa (2.8), aparece em "Eventos" e o dono pode marcar "falei com ela" quando quiser. É uma escolha de custo, registrada em R5 e no `worker_done`.
- **Evento do Google não conta**, nem evento local cancelado ou excluído. Um evento com a pessoa que ainda não começou não conta.
- Encontro manual (`meeting`) continua permitido para o que aconteceu fora do calendário.

**Último contato** é a data mais recente entre as interações vivas (manuais) e os encontros derivados. É calculado na leitura, nunca gravado: a consulta agrupa `MAX(occurred_on)` por pessoa e `MAX(dia local de start_at)` dos eventos elegíveis, e a tela soma os dois conjuntos. "Nunca" é a ausência dos dois. A pessoa **não** tem coluna `last_contact_at`, pelo mesmo motivo que hábito e meta não guardam progresso (ADR 0012).

**Concluir tarefa não é interação.** Nenhuma linha de `tasks`/`task_people` entra no cálculo do último contato nem na cadência; o vínculo serve para o detalhe da pessoa e para o contexto (2.8).

### 2.4 Cadência: falar a cada N dias e "A contatar"

**Decisão.** `contact_every_days` é opcional, desligado por padrão. Quando ligado, N é 1–3 650 e o prazo é:

```
âncora        = último contato
                ou o dia em que a cadência foi ligada (`cadence_started_day`)
                ou, se nunca houve nenhum dos dois, o dia local de criação
base          = âncora + N
próximo prazo = maior entre base e `contact_snoozed_until`
vence         = hoje >= próximo prazo
faltam        = próximo prazo − hoje   (0 = vence hoje; negativo = atrasada)
```

- **Ligar** grava `cadence_started_day = hoje` (o dia local) e mantém o último contato se já existir; **desligar** limpa `contact_every_days` e `cadence_started_day` e não apaga interação nenhuma.
- **"Falei com ela"** cria uma interação `other` com a data de hoje e a nota "Falei com ela", e zera o adiamento (`contact_snoozed_until = null`); o prazo recomeça no dia da interação + N.
  - Na fase 10.5 o botão e a nota passaram a dizer **"Já falei"**, e o nome lido pelo leitor de tela, "Já falei com {nome}": o texto antigo atribuía gênero à pessoa. Decisão do dono em 03/12/2026. Os outros trechos deste contrato que citam "Falei com ela" descrevem o texto original; contatos gravados com ele continuam sendo reconhecidos.
- **Adiar 1, 3 ou 7 dias** grava `contact_snoozed_until = maior(hoje + dias, base)`; não cria interação e não altera o último contato.
- **Qualquer interação**, manual ou encontro derivado, é âncora do prazo. Registrar uma ligação retroativa de ontem usa ontem, não hoje.
- **A contatar** lista só quem tem cadência ligada e `vence = true`, ordenado pelo prazo mais antigo e depois pelo nome. Mostra "sem contato há X dias" (ou "nunca") e as ações "Falei com ela" e "Adiar".
- **Sino avisa uma vez**: um item `person_cadence` por vencimento, às 09:00 locais do dia do prazo; depois de avisado, dispensado ou feito, o mesmo vencimento não é recriado (o único de `reminders` por ocorrência garante). Mudar o prazo (interação, adiamento, N novo) cria uma ocorrência nova, que pode avisar de novo.
- **Mudar N não reescreve o passado**: o prazo é sempre recalculado a partir da âncora atual; o histórico de interações fica como está.

### 2.5 Datas: aniversário, datas personalizadas, 29/02 e avisos

**Decisão.** O aniversário mora em `people.birth_month/day/year`; as demais datas em `person_dates` (rótulo 1–60, mês/dia, ano opcional, `yearly` 0/1). Data anual exige só mês/dia; data única exige ano. Validar o dia no calendário: 31/04, 30/02 e 29/02 (em ano não bissexto, para data única) são recusados.

- **29/02**: quem nasceu em 29/02 é lembrado em **28/02** nos anos não bissextos; em ano bissexto, no dia 29. A idade, quando há ano, é `ano do aviso − ano de nascimento`, ajustada pela mesma regra (em 28/02 de ano não bissexto, quem nasceu em 29/02 completa anos nesse dia).
- **Sem ano não há idade**: nem na tela, nem no sino, nem no marcador do calendário.
- **Aviso**: aniversário e cada data anual geram aviso no sino `remind_days_before` dias antes (0–30, padrão 3), às 09:00 locais; a data única avisa uma vez, no mesmo esquema. Duas pessoas/datas no mesmo dia geram dois avisos, um por item. Editar a data, mudar `remind_days_before`, apagar a data ou a pessoa limpa o pendente e o horizonte recria o que ainda vale.
- **Fonte de agenda "Pessoas"**: ligada por padrão (não está em `hiddenSources`), devolve **um item de dia inteiro por aniversário e por data anual** dentro da janela de 62 dias, e um item para data única no dia dela. `kind = 'person'`, `palette = 'magenta'`, `icon = 'users-round'`; título = nome da pessoa (aniversário, com " · N anos" quando há ano) ou `Nome · Rótulo` (data); `meta = { personId, personName, personItem: 'birthday' | 'date', age?, dateId?, label? }`; clicar abre `/pessoas/<id>` (data rola até a aba Datas). A idade também vai no título para aparecer na grade sem abrir nada.
- **Início**: cartão "Pessoas" com até 3 aniversários dos próximos 30 dias (nome, avatar/iniciais, dia, idade, "faltam N dias") e até 3 pessoas em "A contatar" ("sem contato há X dias"); escondido quando as duas listas estão vazias. É o bloco `data-area="pessoas"` do protótipo.

### 2.6 E-mail, telefone e redes: normalização e duplicidade

**Decisão.** O texto digitado é guardado como está (dentro dos limites), e uma chave normalizada ao lado serve para duplicado e busca:

- **E-mail**: `address` ≤ 254, formato `algo@algo.algo` (sem espaço nem controle), `address_key = trim + NFC + toLowerCase`. Não há unicidade global: duas pessoas podem compartilhar um e-mail (casal, família).
- **Telefone**: `number` exibido como digitado (≤ 40, aceita `+`, espaço, parênteses, hífen), `number_key` só com os dígitos (8–20; um número com menos de 8 dígitos é recusado). O `+` não entra na chave. Buscar "98765" ou "11987654321" acha pelo `number_key`.
- **Redes**: `label` (ex.: "Instagram") e `url` só `http`/`https`, sem usuário/senha, ≤ 2 048; a URL é exibida como texto e abre em `<a rel="noreferrer noopener" target="_blank">`, nunca em moldura ou imagem.
- **Duplicado só na importação** (2.9): mesma `address_key`, mesmo `number_key` ou mesmo `name_key`, nesta ordem de precedência. Criar duas "Helena Prado" à mão é permitido — nomes iguais existem.

### 2.7 Menção `@pessoa` nas notas

**Decisão.** O editor ganha o nó inline `personMention`, irmão do `wikilink`:

```json
{ "type": "personMention", "attrs": { "personId": "0193…", "name": "Helena Prado" } }
```

- **Gatilho**: `@` no começo de uma palavra (início do bloco ou depois de espaço, `(`, `[`, `—` e pontuação de abertura) abre a lista de pessoas filtrando por **nome ou apelido**; digitar continua o filtro; `Enter` insere o chip; `Esc` fecha. Um `@` dentro de um e-mail (`helena@…`) não abre nada. Em bloco de código não há menção.
- **Chip**: mostra o nome atual com o avatar/iniciais; clicar abre `/pessoas/<id>`. O chip é um nó, não HTML; o nome é sempre texto e o `personId` é UUID. Renomear a pessoa atualiza o chip na próxima abertura da nota: `GET /pages/:id/mentions` resolve os ids do documento para `{ personId, name, photoFileId, deleted }` (até 500 por nota, só ids presentes no documento) e o editor repinta pelo `liveOptions`, sem uma requisição por chip.
- **Pessoa inexistente**: se o filtro não acha ninguém, o menu mostra **"Criar pessoa 'X'"**; a criação abre o formulário rápido já preenchido com X e, ao salvar, insere o chip na posição do gatilho. Não existe menção pendente como o `[[ ]]` pendente: o nó sempre nasce com `personId`.
- **Guardar e indexar**: `pages-content.saveContent` valida o nó (personId UUID, nome 1–120 de uma linha, sem atributo extra) e chama `reconcilePersonMentions` na mesma transação, que grava/remove linhas de `links` com `sourceType = 'page'`, `sourceId = pageId`, `targetType = 'person'`, `targetId = personId`, `relation = 'mentions'`, `meta = { name }` (o `links` já tem o único por origem/destino/relação). Restaurar uma versão da nota reconcilia de novo.
- **Pessoa apagada**: o nó **fica no documento** com `attrs.name` e passa a renderizar como **texto simples** (sem link, sem chip), porque a pessoa não existe; o documento não é reescrito e nada é perdido. Salvar a nota depois disso é permitido: o nó com id morto não gera link e não é erro (o servidor não tem como distinguir "apagada" de "id desconhecido", e recusar travaria a edição da nota). O desfazer da exclusão da pessoa religa os `links` e o chip volta sozinho.
- **Notas pessoais apenas**: a menção só é oferecida e aceita em nota pessoal (`pages.cupola_id is null`). Nota de cúpula é conteúdo compartilhado (fase 6), e o nome de uma pessoa é dado de terceiro; uma menção enviada numa nota de cúpula é recusada (400) e o gatilho não aparece. É a leitura mais conservadora da decisão 11 (Pessoas sempre pessoal) e está registrada em R4 e no `worker_done`.
- **Aba "Notas e menções"**: `GET /people/:id/notes?cursor=&limit=` devolve as páginas pessoais vivas do dono com menção à pessoa (título, ícone, atualização, id do link), ordenadas pela atualização; a nota ligada aparece na Visão geral e no painel da página. Clicar abre `/anotacoes/<id>`.

### 2.8 Tarefas e eventos ligados a pessoas

**Decisão.** `task_people` e `event_people` ligam uma pessoa a várias tarefas e eventos e um item a várias pessoas (até 20 por tarefa e 50 por evento). As rotas de criação e edição de tarefa e evento aceitam `personIds` (substitui o conjunto), e o detalhe dos dois devolve `people` (id, nome, apelido, `photoFileId`).

- **Tarefa**: qualquer tarefa do dono (de projeto, avulsa ou subtarefa) pode ter pessoas; o detalhe da pessoa lista as tarefas com título, status, prazo e, na subtarefa, o título do pai. Concluir, reabrir ou apagar a tarefa **não** mexe em interação, último contato ou cadência. Apagar a pessoa desliga as linhas (com desfazer).
- **Evento**: eventos locais e espelhados do Google podem ter pessoas; a ligação é do app, não do calendário. Participantes **nunca** viram convidados: o envio ao Google ignora `personIds` e o evento sai sem `attendees`; importar do Google nunca cria pessoas nem ligações. Um evento local passado e **não recorrente** vira encontro derivado (2.3); o recorrente só aparece em "Eventos".
- **Detalhe da pessoa**: Visão geral mostra até 5 tarefas abertas e os próximos 5 eventos (mais os 5 últimos), com contadores e "ver todos"; as rotas completas são `GET /people/:id/tasks` (cursor) e `GET /people/:id/events?from=&to=` (janela ≤ 62 dias, como o feed).
- **Apagar pessoa**: os vínculos com tarefas e eventos são excluídos logicamente e restaurados no desfazer; o diálogo diz quantos eventos e tarefas serão afetados (2.12).

### 2.9 Importação e exportação de vCard

**Decisão.** Leitor e escritor próprios, sem dependência nova, no molde do CSV/OFX da fase 5. **Importa vCard 3.0 e 4.0**; 2.1 ou versão ausente recusa o arquivo inteiro (400, mensagem fechada).

**Gramática aceita:**

- Linhas separadas por CRLF, LF ou CR; **desdobramento** de linha que começa com espaço ou tab (junta à anterior sem o primeiro branco). Linha desdobrada ≤ 10 000 caracteres; **2 000 cartões** por arquivo.
- `BEGIN:VCARD` … `END:VCARD`; um `VERSION` por cartão, exatamente `3.0` ou `4.0`. Cartão sem `END:VCARD`, `BEGIN` sobrando ou texto fora de cartão (salvo branco) recusa o arquivo.
- Propriedade `[grupo.]NOME[;PARAM=VALOR…]:valor`. Parâmetros entre aspas; aceitos `TYPE` (lista com vírgula, até 10 valores ≤ 40), `PREF` (0–100), `ENCODING` (`QUOTED-PRINTABLE`, `b`, `BASE64`), `CHARSET` (`utf-8`, `iso-8859-1`, `windows-1252`), `VALUE` (`uri`, `text`, `date`, `date-and-or-time`, `binary`) e `LANGUAGE` (ignorado). Parâmetro ou propriedade desconhecidos são ignorados, não são erro.
- Valores com escape `\\`, `\,`, `\;`, `\n`/`\N`; escape solto no fim é literal. Texto sem escape é lido como está.
- `QUOTED-PRINTABLE` decodificado (3.0) com `CHARSET`; `BASE64` só para `PHOTO`; `data:` URI só para `PHOTO` e só `image/png`, `image/jpeg` ou `image/webp`.
- Propriedades lidas: `FN`, `N` (fallback quando falta `FN`: `given family`), `NICKNAME` (primeiro valor), `BDAY`, `ANNIVERSARY`/`X-ANNIVERSARY`, `EMAIL`, `TEL`, `ORG` (primeiro componente = empresa), `TITLE`, `URL`, `PHOTO`. `NOTE`, `ADR`, `IMPP`, `CATEGORIES`, `X-*` e o resto são ignorados. Nada de endereço entra no modelo (decisão 1).

**Mapa de campos:**

| vCard              | Pessoa                                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| `FN` (ou `N`)      | `name` (N: `given family`, sem espaços duplos)                                                  |
| `NICKNAME`         | `nickname` (primeiro)                                                                           |
| `BDAY`             | `birth_month/day/year`; aceita `AAAA-MM-DD`, `AAAAMMDD`, `--MMDD`, `--MM-DD`, com hora ignorada |
| `ANNIVERSARY`      | data anual "Aniversário" (o dono renomeia se quiser)                                            |
| `EMAIL;TYPE=…`     | e-mail com o rótulo do `TYPE` (ou "Pessoal")                                                    |
| `TEL;TYPE=…`       | telefone com o rótulo; `tel:` na frente é removido                                              |
| `ORG`              | `company`                                                                                       |
| `TITLE`            | `role`                                                                                          |
| `URL` (http/https) | rede, com o `TYPE` ou o host como rótulo                                                        |
| `PHOTO`            | foto, se quadrada e ≤ 512 px (2.10); senão ignorada com motivo                                  |

**Prévia, duplicados e lote:**

- `POST /people/imports/preview` (multipart, campo `file`) lê o arquivo **em memória** (nada em disco), valida a gramática e devolve uma linha por cartão: nome, apelido, empresa, e-mails, telefones, aniversário, `duplicate` (`none`, `email`, `phone`, `name`), `duplicateOf` (`{ personId, name }` de uma pessoa existente **ou** `duplicateLine` de um cartão anterior do mesmo arquivo), `photo` (`none`, `kept`, `ignored`) com `photoReason` (`not_image`, `not_square`, `too_large`) e `error` (`no_name`, `invalid_name`, `too_many_properties`, `invalid_photo`, `duplicate_property`).
- **Duplicado vem marcado como "pular"**: `include` é falso por padrão para quem tem `duplicate != 'none'`; a tela oferece "criar mesmo assim", que manda `include: true`. **Não há mesclar campo a campo.**
- `POST /people/imports` confirma com `{ previewToken, rows: [{ line, include }] }`; **recalcula o duplicado na hora** (um lote concorrente pode ter criado o mesmo e-mail) e cria só as linhas escolhidas, numa transação, com um `person_import_batches`. A foto é gravada cifrada, no mesmo limite (2.10).
- **Desfazer o lote**: `DELETE /people/imports/:id` (e o toast) apaga logicamente o lote e as pessoas criadas por ele, com as linhas filhas, numa transação, no molde de `finance_import_batches`; o desfazer restaura tudo. Uma pessoa do lote editada depois volta ao estado do lote no desfazer (como no extrato) — o diálogo avisa que o lote inteiro será desfeito.
- **Prévia presa à sessão**: 15 minutos, no máximo 3 por sessão e 6 no processo, token de 256 bits; token alheio responde 404, expirado 409 `invalid_state`. Fechar o cofre ou reiniciar perde a prévia e a tela pede o arquivo de novo (risco aceito da fase 5, repetido).
- **Limites do arquivo**: 10 MiB, 2 000 cartões, 200 propriedades por cartão, 5 MiB por foto decodificada. O arquivo **não é gravado**: os bytes ficam na memória da prévia para a confirmação reler (mesmo desenho do extrato). Estourar responde 413 (tamanho) ou 409 (quantidade).

**Exportação** (`GET /people/export.vcf`):

- vCard **3.0**, UTF-8, CRLF, sem BOM; `FN`, `N` (nome inteiro no lugar do nome próprio, já que o app tem um campo só), `NICKNAME`, `BDAY` (`AAAA-MM-DD` ou `--MM-DD` quando não há ano), `EMAIL` com `TYPE`, `TEL`, `ORG`, `TITLE`, `URL`, `NOTE` com `met_where` e `PHOTO` em base64 (`ENCODING=b`) quando a foto existe.
- Dobra de linha em 75 octetos, nunca no meio de um caractere UTF-8. Escapa `\`, `;`, `,` e quebra de linha (`\n`) em todo valor: um nome com `\n` **não** cria propriedade nova no arquivo, e caractere de controle ou marca de direção é removido (como no nome de arquivo da fase 1).
- Filtros `circleId`, `tagId` e `areaId`; `photos=0|1` (padrão 1). Teto de 1 000 pessoas e 50 MiB de fotos por arquivo; passar disso responde 409 pedindo filtro ou `photos=0`. `Content-Disposition: attachment` com nome sanitizado e CSP `sandbox`.
- **Google Contacts fica para a fase 12**; não há conexão, upload nem sincronização nesta fase.

### 2.10 Foto

**Decisão.** A foto é um arquivo comum do cofre, cifrado e com o mesmo tratamento dos anexos, referenciado por `people.photo_file_id` (não é linha de `attachments`).

- **Entrada**: PNG, JPG ou WEBP de até **5 MiB**. O tipo é decidido pelos magic bytes (`detectMime`), nunca pela extensão; SVG, GIF, AVIF, HTML e poliglota são recusados. A imagem precisa ser **quadrada** e ter **até 512 px** de lado (mínimo 64), no máximo 40 megapixels.
- **Recorte e redução no navegador**: o seletor abre a imagem num quadrado com zoom e posição, exporta **512 × 512** por `canvas` (WebP; PNG se o navegador não codificar WebP) e envia esse resultado. Não há biblioteca de imagem no servidor (nenhuma dependência nova): o servidor valida o que recebe. O recorte remove EXIF/GPS de brinde.
- **Guardar**: bytes cifrados com AES-256-GCM no `fileStore` (AAD = id do arquivo, como os anexos), linha em `files` com `user_id` do dono, `mime` real, `sha256` e nome gerado; `people.photo_file_id` aponta para ela. `fileHasLiveReference` passa a considerar `people.photo_file_id`, para a limpeza de órfãos não apagar a foto em uso.
- **Servir**: `GET /files/:id` continua sendo a rota (arquivo sem página citante é do dono); a resposta sai com `nosniff`, CSP `sandbox`, `Content-Disposition` inline só para raster seguro. A tela mostra a foto em `<img>`; sem foto, as iniciais em `<span aria-hidden="true">` com o nome ao lado.
- **Trocar/apagar**: `PUT /people/:id/photo` (multipart, `baseRevision`) e `DELETE /people/:id/photo`; trocar ou apagar exclui logicamente o arquivo antigo e sobe a revisão da pessoa; o desfazer devolve o arquivo anterior e o vínculo.
- **vCard**: a foto do cartão só é importada quando **já** é raster PNG/JPEG/WEBP, quadrada e ≤ 512 px (≤ 5 MiB); fora disso é ignorada com motivo na prévia e a pessoa fica com as iniciais. Reprocessar no servidor exigiria uma dependência de imagem, que esta fase não tem; ajustar a foto depois é o caminho (2.9 e "Ideias futuras").

### 2.11 Busca

**Decisão.** A pessoa é uma entidade pesquisável do índice FTS que já existe (`search_docs`/`search_fts`), indexada por usuário:

- **Título** = nome. **Corpo** = apelido, empresa, cargo, todos os e-mails (endereço e chave), todos os telefones (texto e **blob só com dígitos**, ex.: `11987654321`) e os rótulos das redes. O blob de dígitos é o que faz "só pelos dígitos" funcionar com o tokenizador do FTS; o texto formatado cobre "98765".
- Criar, editar, trocar e-mails/telefones/empresa, importar e apagar ressincronizam o documento (o `syncSearch` do `core`, como nas outras áreas). O `reindex` do cofre inclui a pessoa.
- `GET /search` devolve `person` sem rota nova; a `stillVisible` passa a conferir pessoa viva do mesmo dono. O Ctrl+K abre `/pessoas/<id>`; a paleta ganha o ícone da área e o rótulo "Pessoa".
- O autocomplete da menção (`GET /people/mention-targets?q=&limit=8`) usa a mesma busca, com nome, apelido e foto, e teto de 8.

### 2.12 Exclusão, registro, atividade e desfazer

**Decisão.** Apagar pessoa é **exclusão lógica com desfazer**, e o diálogo diz antes o que será afetado:

- **Menções**: cada menção vira **texto simples com o nome** (o nó fica no documento; 2.7). Os `links` de menção são excluídos logicamente e restaurados no desfazer. O diálogo conta **quantas menções em quantas notas**.
- **Eventos e tarefas**: as linhas de `event_people` e `task_people` da pessoa são excluídas logicamente; eventos e tarefas **não** são apagados. O diálogo conta quantos eventos e tarefas serão desvinculados.
- **Interações**: as interações manuais da pessoa vão junto (exclusão lógica); os encontros derivados somem sozinhos quando a pessoa some (o vínculo do evento foi excluído).
- **Nota**: desvinculada (`page_id = null`), **não apagada**.
- **Foto**: o arquivo é excluído logicamente e o vínculo limpo.
- **Círculos, tags, área**: as linhas de `person_circles` e `taggings` saem; a área não muda.
- **Desfazer**: restaura pessoa, filhos (e-mails, telefones, redes, datas, círculos), interações, vínculos com eventos e tarefas, links de menção, foto e nota, pelos ids originais, com `assertUndoDestination` antes de qualquer escrita: a pessoa não pode ter sido recriada com o mesmo id (impossível), a nota tem de continuar pessoal, viva e sem outra pessoa, e a área/círculos/tags/página precisam continuar do mesmo dono. Destino incoerente responde **409** e nada é restaurado pela metade (regra do ADR 0014).
- **Atividade**: toda escrita passa por `core.mutate`; os tipos próprios são `person_delete`, `person_circles`, `person_contact`, `person_cadence`, `person_interaction_delete`, `person_date_delete`, `person_photo`, `circle_delete`, `person_import` e `person_import_undo`. O retrato de `person_delete` é o agregado descrito acima (sem o conteúdo da nota, que fica nas versões da página). Nenhum nome de pessoa, e-mail, telefone, nota ou caminho de arquivo vai para o log.

### 2.13 Cúpula: Pessoas é sempre pessoal nesta fase

**Decisão (regra do ADR 0014, decisão 11).** **Pessoas não pode morar numa cúpula compartilhada nesta fase.** A resposta explícita é **não**.

- **Por quê**: são dados de **terceiros** (nome, telefone, e-mail, aniversário, foto), que não consentiram com o compartilhamento, e cada membro tem a **própria relação** com a pessoa — o que o dono sabe de Helena não é o que a cúpula "Casa" deve ver, e a LGPD trata contato de terceiro com cuidado. Compartilhar contatos exige consentimento, finalidade e retenção desenhadas, não um papel `viewer`.
- **Como nasce**: todas as tabelas têm `user_id` e todo acesso é `scoped(user_id)`; não há `cupola_id`, papel, membro, rota de cúpula para pessoa nem nota de cúpula com menção. O 404 de id de outra pessoa é a regra, sem 403.
- **O que continua pessoal**: tudo — pessoa, foto, interações, datas, círculos, cadência, nota ligada e menções. Tags e área da vida são as do dono, como sempre.
- **Quando muda**: a fase **13.5** reavalia uma "agenda de contatos da cúpula" (quem da casa conhece quem, com consentimento e papel), sem reabrir o modelo de pessoa desta fase. Até lá, a tela não promete compartilhamento e nenhuma rota aceita cúpula.

### 2.14 Integração com outras áreas

| Id  | Ligação                                                                                                  | Teste obrigatório                                                          |
| --- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| I1  | Aniversários e datas na fonte `people` do feed, ligada por padrão, com idade e dia inteiro               | `packages/domain`: provedor; `apps/web`: calendário                        |
| I2  | Sino: aniversário/data N dias antes e cadência uma vez, às 09:00 locais; editar/apagar limpa o pendente  | `packages/domain`: horizonte; `apps/server`: rota de pessoa                |
| I3  | Menção `@pessoa` na nota, chip que abre a pessoa, `links` de menção e aba "Notas e menções"              | `packages/domain`: menções; `packages/editor`: nó; `apps/server`: conteúdo |
| I4  | Tarefa com pessoa no detalhe dela; concluir não conta como interação                                     | `packages/domain`: tarefas; `apps/server`: rotas de tarefa                 |
| I5  | Evento local passado vira encontro derivado e último contato; evento do Google/recorrente não            | `packages/domain`: contato; `apps/server`: rota de evento                  |
| I6  | Nada de Pessoas ao Google, mesmo com evento sincronizado e participantes                                 | `packages/domain`: motor + servidor falso (zero requisição)                |
| I7  | Ctrl+K acha por nome, apelido, empresa, e-mail e dígitos do telefone; abre o detalhe                     | `packages/domain`: busca; `apps/web`: paleta                               |
| I8  | Cartão da Início com aniversários próximos e "A contatar"; escondido quando vazio                        | `apps/server`: overview; `apps/web`: Início                                |
| I9  | Área da vida e tags da pessoa; apagar área limpa só a ligação daquela pessoa; tags iguais às do app      | `packages/domain`: `life-areas`, tags; `apps/server`: filtros              |
| I10 | Atividade e desfazer em toda escrita: pessoa, círculo, interação, data, foto, importação e menção        | `packages/domain`: atividade/undo; `transaction-guard.test.ts`             |
| I11 | Exportação e backup incluem as 11 tabelas novas, filhos, foto e o `links` de menção; importação reindexa | `packages/domain`: export; `packages/db`: migrate/import                   |
| I12 | Nenhuma rota, papel ou tela de cúpula para pessoa; nota ligada e menção são pessoais                     | `apps/server`: matriz 404; `packages/domain`: acesso                       |

## 3. Esquema

### 3.1 Tabelas novas (migração `0014_people.sql`)

Todas com `baseColumns()` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`) e índices parciais `deleted_at is null`, como nas fases anteriores. A última migração existente é `0013_projects.sql`; a nova é a `0014`. **Não há reconstrução de tabela nesta fase** (nenhuma tabela existente ganha coluna): é só `CREATE TABLE`/`CREATE INDEX` e a semente dos círculos.

**`people`**

| Coluna                  | Tipo                                | Regra                                                           |
| ----------------------- | ----------------------------------- | --------------------------------------------------------------- |
| `user_id`               | text → `users`                      | dono; sempre pessoal (2.13)                                     |
| `name`                  | text                                | 1–120                                                           |
| `name_key`              | text                                | nome normalizado (sem acento, sem caixa) para busca e duplicado |
| `nickname`              | text null                           | ≤ 60                                                            |
| `photo_file_id`         | text null → `files`                 | foto cifrada; um arquivo por pessoa                             |
| `company`               | text null                           | ≤ 120                                                           |
| `role`                  | text null                           | ≤ 120                                                           |
| `met_where`             | text null                           | ≤ 280                                                           |
| `page_id`               | text null → `pages`                 | nota ligada pessoal; uma nota por pessoa                        |
| `life_area_id`          | text null → `life_areas`            | área do dono                                                    |
| `birth_month`           | integer null                        | 1–12, junto com `birth_day`                                     |
| `birth_day`             | integer null                        | 1–31, junto com `birth_month`                                   |
| `birth_year`            | integer null                        | 1800–2100                                                       |
| `remind_days_before`    | integer                             | 0–30, padrão 3                                                  |
| `contact_every_days`    | integer null                        | 1–3 650; nulo = desligada                                       |
| `cadence_started_day`   | text null                           | `AAAA-MM-DD`; dia em que a cadência foi ligada                  |
| `contact_snoozed_until` | text null                           | `AAAA-MM-DD`; adiamento do prazo                                |
| `import_batch_id`       | text null → `person_import_batches` | lote que criou a pessoa                                         |
| `revision`              | integer                             | revisão otimista                                                |

Índices: `people_name_idx (user_id, name_key) WHERE deleted_at IS NULL`; `people_page_uq (page_id) WHERE page_id IS NOT NULL AND deleted_at IS NULL`; `people_photo_uq (photo_file_id) WHERE photo_file_id IS NOT NULL AND deleted_at IS NULL`; `people_area_idx (user_id, life_area_id) WHERE life_area_id IS NOT NULL AND deleted_at IS NULL`; `people_birth_idx (user_id, birth_month, birth_day) WHERE birth_month IS NOT NULL AND deleted_at IS NULL`; `people_cadence_idx (user_id, contact_every_days) WHERE contact_every_days IS NOT NULL AND deleted_at IS NULL`; `people_batch_idx (user_id, import_batch_id) WHERE import_batch_id IS NOT NULL AND deleted_at IS NULL`.

`CHECK`s: `people_birth_ck` (mês e dia os dois nulos ou os dois preenchidos; 1–12 e 1–31; ano nulo ou 1800–2100), `people_remind_ck` (0–30), `people_cadence_ck` (nulo ou 1–3 650), `people_snooze_ck` (nulo ou texto de 10 caracteres — o dia real é validado no contrato).

**`circles`**

| Coluna     | Tipo           | Regra                                          |
| ---------- | -------------- | ---------------------------------------------- |
| `user_id`  | text → `users` | dono                                           |
| `name`     | text           | 1–40, único no dono sem diferenciar maiúsculas |
| `name_key` | text           | normalizado                                    |
| `palette`  | text           | uma das oito paletas (`CHECK`)                 |
| `position` | integer        | ordem                                          |
| `revision` | integer        | revisão otimista                               |

Índices: `circles_user_name_uq (user_id, name_key) WHERE deleted_at IS NULL`; `circles_pos_idx (user_id, position) WHERE deleted_at IS NULL`.

**`person_circles`**

| Coluna      | Tipo             | Regra                     |
| ----------- | ---------------- | ------------------------- |
| `user_id`   | text → `users`   | dono                      |
| `person_id` | text → `people`  | pessoa                    |
| `circle_id` | text → `circles` | círculo                   |
| `revision`  | integer          | revisão otimista da linha |

Índices: `person_circles_uq (person_id, circle_id) WHERE deleted_at IS NULL`; `person_circles_circle_idx (circle_id, person_id) WHERE deleted_at IS NULL`.

**`person_interactions`**

| Coluna        | Tipo            | Regra                                                            |
| ------------- | --------------- | ---------------------------------------------------------------- |
| `user_id`     | text → `users`  | dono                                                             |
| `person_id`   | text → `people` | pessoa                                                           |
| `kind`        | text            | `call` \| `message` \| `meeting` \| `email` \| `other` (`CHECK`) |
| `occurred_on` | text            | `AAAA-MM-DD`, dia real, hoje ou passado no fuso do usuário       |
| `summary`     | text            | 1–280                                                            |
| `revision`    | integer         | revisão otimista                                                 |

Índices: `person_interactions_person_idx (user_id, person_id, occurred_on, id) WHERE deleted_at IS NULL`; `person_interactions_day_idx (user_id, occurred_on) WHERE deleted_at IS NULL` (agregado do último contato).

**`person_dates`**

| Coluna      | Tipo            | Regra                                      |
| ----------- | --------------- | ------------------------------------------ |
| `user_id`   | text → `users`  | dono                                       |
| `person_id` | text → `people` | pessoa                                     |
| `label`     | text            | 1–60                                       |
| `month`     | integer         | 1–12                                       |
| `day`       | integer         | 1–31, dia real no ano bissexto             |
| `year`      | integer null    | 1800–2100; obrigatório quando `yearly = 0` |
| `yearly`    | integer         | 0/1                                        |
| `revision`  | integer         | revisão otimista                           |

Índices: `person_dates_person_idx (person_id, month, day) WHERE deleted_at IS NULL`; `person_dates_lookup_idx (user_id, month, day) WHERE deleted_at IS NULL` (aniversário/data no mês da janela, sem varrer todas as pessoas). `CHECK`s: `person_dates_yearly_ck` (0/1), `person_dates_unique_year_ck` (`yearly = 1 OR year IS NOT NULL`), `person_dates_month_ck` (1–12), `person_dates_day_ck` (1–31).

**`person_emails`**, **`person_phones`**, **`person_links`**

| Tabela          | Colunas                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------ |
| `person_emails` | `user_id`, `person_id`, `label` (≤ 40), `address` (≤ 254), `address_key` (≤ 254), `revision`     |
| `person_phones` | `user_id`, `person_id`, `label` (≤ 40), `number` (≤ 40), `number_key` (8–20 dígitos), `revision` |
| `person_links`  | `user_id`, `person_id`, `label` (≤ 40), `url` (≤ 2 048), `revision`                              |

Índices: `person_emails_key_idx (user_id, address_key) WHERE deleted_at IS NULL`; `person_emails_person_idx (person_id) WHERE deleted_at IS NULL`; `person_phones_key_idx (user_id, number_key) WHERE deleted_at IS NULL`; `person_phones_person_idx (person_id) WHERE deleted_at IS NULL`; `person_links_person_idx (person_id) WHERE deleted_at IS NULL`. Não há unicidade: duas pessoas (ou a mesma) podem repetir e-mail/telefone.

**`event_people`** e **`task_people`**

| Coluna      | Tipo            | Regra                      |
| ----------- | --------------- | -------------------------- |
| `user_id`   | text → `users`  | dono                       |
| `event_id`  | text → `events` | evento (em `event_people`) |
| `task_id`   | text → `tasks`  | tarefa (em `task_people`)  |
| `person_id` | text → `people` | pessoa                     |
| `revision`  | integer         | revisão otimista           |

Índices: `event_people_uq (event_id, person_id) WHERE deleted_at IS NULL`; `event_people_person_idx (user_id, person_id, event_id) WHERE deleted_at IS NULL`; `task_people_uq (task_id, person_id) WHERE deleted_at IS NULL`; `task_people_person_idx (user_id, person_id, task_id) WHERE deleted_at IS NULL`.

**`person_import_batches`**

| Coluna                                                                   | Tipo           | Regra              |
| ------------------------------------------------------------------------ | -------------- | ------------------ |
| `user_id`                                                                | text → `users` | dono               |
| `file_name`                                                              | text           | ≤ 255, sanitizado  |
| `contact_count` / `imported_count` / `duplicate_count` / `skipped_count` | integer        | contadores do lote |

Índice: `person_import_batches_user_idx (user_id, created_at DESC) WHERE deleted_at IS NULL`.

### 3.2 Contratos, colunas existentes e reuso

- **Nenhuma coluna nova** em `pages`, `links`, `reminders`, `files`, `tasks` ou `events`: a menção usa `links` (que já aceita `targetType`/`targetId` livres); a foto usa `files` + `people.photo_file_id`; o sino usa `reminders.entity_type` (sem `CHECK` no banco) com valores novos; os vínculos usam tabelas novas.
- **`links`**: sem mudança de esquema. O único `links_source_target_relation_uq (user_id, source_type, source_id, target_type, target_id, relation)` já impede menção repetida. O índice `links_target_idx (user_id, target_type, target_id)` atende "Notas e menções" e a restauração.
- **`files`**: sem mudança de esquema. `file-refs.ts` passa a contar `people.photo_file_id` (2.10); a limpeza de órfãos continua igual.
- **Contratos sem `CHECK` no banco**: `AGENDA_SOURCE_IDS` ganha `people` (8), `AGENDA_KINDS` ganha `person` (8), `AGENDA_ICONS` ganha `users-round` (7), `REMINDER_SOURCES` ganha `person_birthday`, `person_date` e `person_cadence`; `LIMITS.agendaSources` sobe para 8 e `agendaIcons` para 7. `settings.calendar.hiddenSources` passa a aceitar `people` sem caso especial (continua recusando `habits`, REV-4-12).
- **`EDITOR_NODES`** ganha `personMention` (inline, irmão de `wikilink`), com o schema estrito em `notes-doc.ts`; a versão do documento não muda (é só um nó novo; documento antigo continua válido).
- **`PageAttached`** ganha `person: { id, name, photoFileId } | null`, para o painel da nota mostrar de quem ela é.
- **`PersonSummary`/`PersonDetail`/`Circle`/`PersonInteraction`/`PersonDate`/`PersonMentionTarget`/`PeopleImportPreview`/`PeopleImportBatch`/`PeopleOverview`/`PersonBirthdayMonth`** são saída; nenhum campo calculado (`lastContactDay`, `nextDueDay`, `isDue`, `age`, `personCount`, `photoFileId`) entra na escrita. As entradas são `strictObject` e recusam campo extra (400).
- **Exportação e backup**: o backup é o arquivo do cofre (SQLCipher) mais os blobs cifrados, então a foto entra sem lista nova; a exportação em JSON leva as 11 tabelas, as linhas de `files` da foto e os `links` de menção, e a importação valida e reindexa (I11).

### 3.3 Migração

Ordem da `0014`, dentro do backup `pre_migration` de sempre:

1. `CREATE TABLE`/`CREATE INDEX` das 11 tabelas (3.1).
2. **Semente dos círculos**: para cada usuário vivo, Família, Amigos, Trabalho e Conhecidos, com `name_key` calculado no SQL (ou um `CASE` com as quatro formas sem acento) e `not exists (select 1 from circles c where c.user_id = u.id)`; ids UUIDv7 válidos gerados com `randomblob`, como na `0013`. A semente roda uma vez por usuário; reabrir o cofre não recria círculo apagado.
3. **Índices** novos e o snapshot/journal do Drizzle.

`migrate.test.ts`: banco com 0000–0013 e dados de todas as áreas — notas com documento/versões/anexos/`[[]]`, tarefas com projeto/marco/subtarefa, eventos locais e do Google, hábitos, metas, finanças, cúpulas — recebe a 0014 e **nada some**. Conferir contagens antes/depois, ids, `revision`, FKs, os quatro círculos uma vez por usuário e que uma segunda execução de `ensureDefaultCircles`/importação não duplica. Rodar de novo o `setup` e reabrir o cofre não duplicam círculos.

`export.test.ts`: as 11 tabelas e os filhos saem no `data.json`; a importação restaura pessoas, filhos, foto (linha de `files`; o blob continua no `fileStore`), vínculos e `links` de menção, reindexa a busca e não cria sessão. Uma exportação anterior à fase 7 (sem `circles`) semeia os quatro círculos uma vez.

### 3.4 Registro de entidades

| Tipo                  | Tabela                  | `linkable` | `undoable` | `searchDoc`                                                              |
| --------------------- | ----------------------- | ---------- | ---------- | ------------------------------------------------------------------------ |
| `person`              | `people`                | sim        | sim        | nome + apelido + empresa + cargo + e-mails + telefones (texto e dígitos) |
| `circle`              | `circles`               | não        | sim        | —                                                                        |
| `person_circle`       | `person_circles`        | não        | sim        | —                                                                        |
| `person_interaction`  | `person_interactions`   | não        | sim        | —                                                                        |
| `person_date`         | `person_dates`          | não        | sim        | —                                                                        |
| `person_email`        | `person_emails`         | não        | sim        | —                                                                        |
| `person_phone`        | `person_phones`         | não        | sim        | —                                                                        |
| `person_link`         | `person_links`          | não        | sim        | —                                                                        |
| `event_person`        | `event_people`          | não        | sim        | —                                                                        |
| `task_person`         | `task_people`           | não        | sim        | —                                                                        |
| `person_import_batch` | `person_import_batches` | não        | sim        | —                                                                        |

Escritas em mais de uma tabela passam por `Core.transaction` e entram em `transaction-guard.test.ts`: apagar pessoa (pessoa + filhos + interações + vínculos + links de menção + foto + nota desvinculada), apagar círculo (círculo + `person_circles`), atualizar pessoa com listas (pessoa + e-mails + telefones + redes + datas + círculos + `taggings`), apagar interação/data/foto, importar lote (pessoa + filhos + lote) e desfazer o lote.

Tipos de atividade próprios, além dos genéricos: `person_delete`, `person_circles`, `person_contact`, `person_cadence`, `person_interaction_delete`, `person_date_delete`, `person_photo`, `circle_delete`, `person_import`, `person_import_undo`. O retrato guarda o estado necessário para o desfazer: linhas de pessoa e filhos, ids das interações, pares (evento/tarefa) desligados, ids dos links de menção, `page_id` e `photo_file_id` antigos. `person_import_batch` usa um `UndoHandler` próprio, no molde de `financeImportBatchUndo`.

## 4. Serviços de domínio

### 4.1 Módulos puros (sem banco), em `packages/domain/src/people/`

- `dates.ts`: `nextBirthday({ month, day, year }, today)` (29/02 → 28/02), `ageOn(birth, occurrenceDay)`, `dateOccurrenceIn(year, date)`, `occurrencesInRange(person, fromDay, toDay)`.
- `cadence.ts`: `cadenceState({ everyDays, lastContactDay, startedDay, snoozedUntil }, today)` → `{ anchorDay, nextDueDay, daysUntilDue, isDue }`.
- `contact.ts`: `lastContactDay(interactionDays, eventDays, today)`, `derivedMeetings(events, timeZone, now)`, `mergeInteractions(manual, derived)` (ordem desc, sem duplicar).
- `duplicates.ts`: `classifyDuplicate(candidate, existing, seenInFile)` → `none|email|phone|name` e a linha/pessoa de origem, na precedência e-mail > telefone > nome.
- `overview.ts`: `nextBirthdays(people, today, days)` e `toContactOrder(people, today)`.
- `vcard/parse.ts`: `parseVCard(text, limits)` → `{ cards, errors }`, com a gramática da 2.9.
- `vcard/write.ts`: `writeVCard(people, { photos })` → string (CRLF, dobra e escapes da 2.9).

Nada aqui toca banco; fuso, `today` e limites entram por parâmetro, como em `habits/` e `goals/`.

### 4.2 `PeopleService` (`services/people.ts`)

`list(ctx, query)`, `get(ctx, id)`, `create(ctx, input)`, `update(ctx, id, baseRevision, patch)`, `remove(ctx, id)`, `overview(ctx)`, `toContact(ctx)`, `birthdays(ctx, month)`, `mentionTargets(ctx, term, limit)`, `notes(ctx, id, query)`, `setPhoto(ctx, id, bytes, fileName, baseRevision)`, `removePhoto(ctx, id, baseRevision)`, `linkNote(ctx, id, pageId, baseRevision)`, `setCadence(ctx, id, everyDays, baseRevision)`, `snooze(ctx, id, days)`, `markContacted(ctx, id)`, `interactions(ctx, id, query)`, `addInteraction(ctx, id, input)`, `updateInteraction(ctx, id, interactionId, baseRevision, patch)`, `removeInteraction(ctx, id, interactionId)`, `dates(ctx, id)`, `addDate(ctx, id, input)`, `updateDate(ctx, id, dateId, baseRevision, patch)`, `removeDate(ctx, id, dateId)`, `tasks(ctx, id, query)`, `events(ctx, id, range)`, `impact(ctx, id)`.

- Toda leitura/escrita resolve a pessoa por `scoped(people, ctx.userId)`; id de outra pessoa é **404**. Não há papel, 403 nem cúpula (2.13).
- `create` normaliza nome/e-mail/telefone, valida limites, grava as listas numa transação só, aceita `circleIds`/`tagIds`/`lifeAreaId`/`pageId` e cria a atividade `person`. Nome repetido é permitido.
- `update` substitui as listas quando presentes (semântica de conjunto, como `tagIds` na tarefa), sobe a revisão e chama `syncSearch` uma vez; `null` limpa campo opcional. `photoFileId` **não** entra no `update` (só as rotas de foto).
- `remove` conta menções, eventos, tarefas e interações, desliga tudo na ordem da 2.12 e devolve os contadores. O retrato agregado é montado antes da escrita.
- `markContacted` cria a interação `other` "Falei com ela" com a data de hoje e limpa o adiamento; `snooze` grava `contact_snoozed_until`; `setCadence` liga/desliga e grava/limpa `cadence_started_day`. Mudar prazo, cadência, aniversário, data ou `remind_days_before` limpa os pendentes de sino dos itens afetados (`clearPendingForItem`), e o horizonte recria o que ainda vale; apagar a pessoa faz o mesmo para os três tipos.
- `list` filtra por círculo, tag, área e cadência, busca por nome/apelido/empresa/e-mail/`number_key`, ordena por nome, último contato ou prazo (o último contato vem de duas consultas agrupadas restritas à página) e pagina por cursor. Não faz N+1: uma consulta para a página de pessoas, uma para círculos, uma para `taggings`/tags e duas de último contato.
- `overview` devolve até 3 aniversários dos próximos 30 dias e até 3 pessoas em atraso, com idade/dias; `birthdays(month)` devolve o mês pedido; `toContact` devolve as vencidas ordenadas.
- `notes` lê `links` de menção vivos da pessoa, junta `pages` vivas do dono e pagina; `mentionTargets` devolve até 8 com nome, apelido e foto.
- `impact` devolve `{ mentions, notes, events, tasks, interactions }` para o diálogo de exclusão.

### 4.3 `CirclesService` (`services/circles.ts`)

`list(ctx)`, `create(ctx, { name, palette })`, `update(ctx, id, baseRevision, { name?, palette? })`, `remove(ctx, id)`, `reorder(ctx, ids)`, `ensureDefaults(ctx)` (usado só pelo `setup`/importação), `setPersonCircles(ctx, personId, circleIds)`. `list` devolve `personCount` por círculo numa consulta agrupada; `remove` apaga só os vínculos e devolve quantas pessoas saíram; `reorder` grava todas as posições num `mutate` só (REV-0-06) e o desfazer devolve a ordem inteira. Nome duplicado responde 409; teto de 30 círculos responde 409.

### 4.4 `PersonImportService` (`services/person-import.ts`)

`preview(ctx, { bytes, fileName })`, `commit(ctx, { previewToken, rows })`, `undoBatch(ctx, id)`. A prévia guarda os bytes do arquivo em `Map` na memória do processo, presa a `userId` **e** `sessionId`, com TTL de 15 min, 3 por sessão e 6 no processo (2.9). O commit relê o arquivo da prévia, recalcula duplicados, grava lote + pessoas + filhos + foto numa transação e sincroniza a busca; `undoBatch` apaga logicamente o lote e as pessoas dele com o retrato do `UndoHandler`. A foto é gravada com o mesmo caminho da 2.10 (5 MiB, raster quadrado ≤ 512).

### 4.5 Menções e páginas

- `services/person-mentions.ts` (novo): `reconcilePersonMentions(db, userId, pageId, refs, now)` — extrai os nós `personMention` do documento, valida o shape, resolve pessoa viva do mesmo dono e faz upsert/soft-delete em `links` (relation `mentions`), numa escrita só; `resolveMentionTargets(db, userId, pageId)` devolve o mapa `{ personId, name, photoFileId, deleted }` para `GET /pages/:id/mentions`.
- `pages-content.saveContent` chama a reconciliação na mesma transação do conteúdo e da revisão; `page-versions.restore` chama depois de restaurar o documento. Nota de cúpula com menção é recusada (400) na validação do documento.
- `pages.ts` (painel de itens ligados): inclui `person` quando `people.page_id = pageId`; a nota de pessoa na lixeira aparece como "nota na lixeira" e o desvincular é do dono.
- `page-links.ts`: **sem mudança**. A resolução de `[[ ]]` já filtra `targetType = 'page'` e nunca enxerga pessoa; o teste confirma que um `links` de menção não vira backlink de página nem aparece no grafo.
- `links.ts` genérico: `person` é entidade `linkable` (as tags precisam disso: `TagsService.taggingOwner` chama `assertLinkable`), então a rota genérica continua aceitando pessoa como origem/destino. Só `relation = 'mentions'` conta para a aba "Notas e menções"; um vínculo `related` criado pela rota genérica não vira menção nem aparece na aba. A menção em si nasce só pelo editor (2.7).

### 4.6 Tarefas, eventos e agenda

- `TasksService`: `create`/`update` aceitam `personIds` (≤ 20), validam pessoa viva do dono (404) e substituem `task_people` na mesma transação; o detalhe devolve `people`; `remove` exclui os vínculos junto (o desfazer devolve). Concluir não escreve nada de pessoa.
- `EventsService`: `create`/`update` aceitam `personIds` (≤ 50) com a mesma validação; o detalhe devolve `people`; `remove` exclui os vínculos. O envio ao Google monta o corpo **sem** `attendees` e ignora `personIds`; a importação do Google não cria vínculo. O encontro derivado é lido por `people/contact.ts` com `events.origin = 'local'`.
- `agenda/providers/people.ts` (novo) + registro em `createDefaultAgendaRegistry`: aniversários e datas anuais (e a única no dia dela) dentro da janela, dia inteiro, `magenta`, `users-round`, `meta` da 2.5, idade no título; respeita `budget.limit` e ordena por `compareAgendaOccurrences`.
- `services/agenda.ts`: registra o provedor novo (ordem depois de `projects`), sem mudar a janela nem o orçamento.

### 4.7 Ajustes em serviços existentes

- `reminder-horizon.ts`: itens `person_birthday` (entityId = pessoa), `person_date` (entityId = data) e `person_cadence` (entityId = pessoa); aviso às 09:00 locais `remind_days_before` dias antes (aniversário/data) e no dia do prazo (cadência); editar/apagar a pessoa, data, N ou a cadência limpa o pendente, e o horizonte recria o que ainda vale. Ajustar a data de nascimento remove o aviso antigo e cria o novo. Um aviso por item e por ocorrência (2.4/2.5). A leitura é por faixa (mês/dia da janela e pessoas com cadência ligada), não por pessoa, então o orçamento de 2 000 iterações continua valendo.
- `life-areas.ts`: apagar área limpa `people.life_area_id` do dono e o desfazer religa; a área dos outros membros (projetos) não muda (I9).
- `files.ts`/`file-refs.ts`: a foto da pessoa conta como referência viva; trocar/apagar a foto e apagar a pessoa usam o `file` existente com desfazer (2.10).
- `search.ts`: `stillVisible` confere pessoa viva e do dono; o documento e o registro ficam em `entities.ts` (A3).
- `entities.ts`: os tipos, `personSearchDoc` e os handlers de desfazer (`person_delete`, `person_import_batch`, `person_photo`, `circle_delete`).
- `exporter.ts`: sem lista nova (despeja todas as tabelas); a importação valida as 11 tabelas em `vault.ts` (linhas, listas fechadas, dias reais, FKs do mesmo dono, foto e `revision`), como a fase 5.
- `vault.ts`: `setup` cria os quatro círculos para usuário novo; `setupFromExport` semeia só quando a exportação não tem `circles`.

### 4.8 Jobs

Nenhum job novo. O horizonte de lembretes passa a varrer pessoas, datas e cadências na mesma rodada horária; a poda de 2 anos não toca em interação, data, pessoa nem menção (não há histórico derivado gravado). `agenda.prune` continua igual.

## 5. API (`/api/v1`, mesmas regras de sessão, CSRF, `Origin` e cota)

### 5.1 Pessoas

| Método e caminho                                                                    | Uso                                                                           |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `GET /people?q=&circleId=&tagId=&areaId=&cadence=due\|on\|off&sort=&cursor=&limit=` | lista com busca, filtros e paginação por cursor                               |
| `POST /people`                                                                      | cria com listas (`emails`, `phones`, `links`, `dates`, `circleIds`, `tagIds`) |
| `GET /people/overview`                                                              | cartão da Início (aniversários + a contatar)                                  |
| `GET /people/to-contact`                                                            | visão "A contatar"                                                            |
| `GET /people/birthdays?month=`                                                      | visão "Aniversários" do mês                                                   |
| `GET /people/mention-targets?q=&limit=`                                             | autocomplete da menção (≤ 8)                                                  |
| `GET /people/:id`                                                                   | detalhe com contadores, listas e cadência                                     |
| `PATCH /people/:id`                                                                 | edita (`baseRevision`); listas substituem o conjunto                          |
| `DELETE /people/:id`                                                                | exclusão lógica com desfazer; devolve o impacto                               |
| `GET /people/:id/impact`                                                            | contadores do diálogo de exclusão                                             |
| `GET /people/:id/tasks?status=open\|all&cursor=&limit=`                             | tarefas ligadas                                                               |
| `GET /people/:id/events?from=&to=`                                                  | eventos ligados (janela ≤ 62 dias)                                            |
| `GET /people/:id/notes?cursor=&limit=`                                              | notas que mencionam a pessoa                                                  |

As rotas estáticas (`/people/overview`, `/people/to-contact`, `/people/birthdays`, `/people/mention-targets`, `/people/imports/*`, `/people/export.vcf`) entram antes de `/people/:id` no registro, como `/tasks/today` na fase 2 e `/projects/overview` na fase 6. `PUT /circles/order` também entra antes de `PATCH/DELETE /circles/:id`.

### 5.2 Círculos

| Método e caminho      | Uso                                              |
| --------------------- | ------------------------------------------------ |
| `GET /circles`        | lista com `personCount`, na ordem                |
| `POST /circles`       | cria `{ name, palette }`                         |
| `PATCH /circles/:id`  | renomeia/recolore (`baseRevision`)               |
| `DELETE /circles/:id` | apaga o círculo e os vínculos, sem apagar pessoa |
| `PUT /circles/order`  | `{ ids }`, uma transação                         |

### 5.3 Interações, cadência e datas

| Método e caminho                                 | Uso                                              |
| ------------------------------------------------ | ------------------------------------------------ |
| `GET /people/:id/interactions?cursor=&limit=`    | manuais + encontros derivados, ordem decrescente |
| `POST /people/:id/interactions`                  | cria `{ kind, occurredOn, summary }`             |
| `PATCH /people/:id/interactions/:interactionId`  | edita (`baseRevision`); id de outra pessoa 404   |
| `DELETE /people/:id/interactions/:interactionId` | apaga com desfazer                               |
| `POST /people/:id/contact`                       | "falei com ela": cria interação e zera o prazo   |
| `POST /people/:id/snooze`                        | `{ days: 1 \| 3 \| 7 }`                          |
| `PUT /people/:id/cadence`                        | `{ everyDays: number \| null, baseRevision }`    |
| `GET /people/:id/dates`                          | datas personalizadas                             |
| `POST /people/:id/dates`                         | cria `{ label, month, day, year?, yearly }`      |
| `PATCH /people/:id/dates/:dateId`                | edita (`baseRevision`)                           |
| `DELETE /people/:id/dates/:dateId`               | apaga com desfazer                               |

### 5.4 Foto, nota e menções

| Método e caminho           | Uso                                                                 |
| -------------------------- | ------------------------------------------------------------------- |
| `PUT /people/:id/photo`    | multipart (`file`, `baseRevision`); recusa não raster/quadrada/512  |
| `DELETE /people/:id/photo` | apaga a foto com desfazer (`baseRevision`)                          |
| `PUT /people/:id/note`     | `{ pageId: string \| null, baseRevision }`; só página pessoal livre |
| `GET /pages/:id/mentions`  | resolve ids do documento (≤ 500) para nome, foto e `deleted`        |
| `GET /pages/:id/attached`  | passa a incluir a pessoa dona da nota                               |
| `PUT /taggings`            | tags da pessoa (já existe; `entityType: 'person'`)                  |

### 5.5 vCard

| Método e caminho                                          | Uso                                                    |
| --------------------------------------------------------- | ------------------------------------------------------ |
| `POST /people/imports/preview`                            | multipart (`file`); prévia com duplicados e foto       |
| `POST /people/imports`                                    | confirma `{ previewToken, rows: [{ line, include }] }` |
| `DELETE /people/imports/:id`                              | desfaz o lote com desfazer                             |
| `GET /people/export.vcf?photos=&circleId=&tagId=&areaId=` | exporta `.vcf` (≤ 1 000 pessoas, ≤ 50 MiB de foto)     |

O multipart existe **só** na prévia de vCard (além do upload de foto), com teto de 10 MiB e a exceção estreita de `contentTypeGuard`, como a prévia de extrato da fase 5 (SEG-5-01).

### 5.6 Tarefas, eventos, agenda, busca e Início

- `POST /tasks`/`PATCH /tasks/:id` e `POST /events`/`PATCH /events/:id` aceitam `personIds`; `GET /tasks/:id` e `GET /events/:id` devolvem `people` (id, nome, apelido, `photoFileId`).
- `GET /agenda` aceita a fonte `people`; `hiddenSources` aceita `people`.
- `GET /search` devolve `person` (sem rota nova); a paleta abre `/pessoas/<id>`.
- `GET /people/overview` alimenta o cartão da Início.

Formas de saída (contratos em `packages/contracts/src/people.ts`, `circles.ts` e `people-import.ts`):

- `PersonSummary`: `id`, `name`, `nickname`, `photoFileId`, `company`, `role`, `circles: CircleRef[]`, `tagIds`, `lifeAreaId`, `birthday: { month, day, year } | null`, `nextBirthday: { day: 'MM-DD', age: number | null } | null`, `lastContactDay`, `contactEveryDays`, `nextDueDay`, `isDue`, `revision`.
- `PersonDetail`: o resumo + `metWhere`, `emails`, `phones`, `links`, `page: { id, title, deletedAt } | null`, `dates`, `cadence: { startedDay, snoozedUntil }`, `counters: { interactions, mentions, notes, events, tasks }`, `importBatchId`, `createdAt`, `updatedAt`, `recentTasks: TaskSummary[]`, `recentEvents: EventSummary[]`.
- `PersonMentionTarget`: `{ id, name, nickname, photoFileId }` (autocomplete e resolução da menção).
- `PeopleImportRow`: `line`, `name`, `nickname`, `company`, `emails`, `phones`, `birthday`, `duplicate`, `duplicateOf`, `photo`, `photoReason`, `error`.
- `PersonInteraction`: `id`, `personId`, `kind`, `occurredOn`, `summary`, `derived: false`, `revision`; a derivada usa `{ id: eventId, derived: true, eventId, kind: 'meeting', occurredOn, summary }` (união discriminada por `derived`).
- `PersonDate`: `id`, `personId`, `label`, `month`, `day`, `year`, `yearly`, `revision`.
- `Circle`: `id`, `name`, `palette`, `position`, `personCount`, `revision`.
- `PeopleOverview`: `{ birthdays: BirthdayItem[], toContact: ContactItem[] }`; `BirthdayItem` = `{ personId, name, photoFileId, day: 'MM-DD', age, daysUntil }`; `ContactItem` = `{ personId, name, photoFileId, lastContactDay, nextDueDay, daysOverdue }`.
- `PersonBirthdayMonth`: `{ month, items: [{ personId, name, photoFileId, day, age }] }`.
- `PeopleImportPreview`: `previewToken`, `fileName`, `totalCards`, `duplicateCount`, `errorCount`, `ignoredPhotoCount`, `rows`.
- `PeopleImportBatch`: `id`, `fileName`, `contactCount`, `importedCount`, `duplicateCount`, `skippedCount`, `createdAt`.

### 5.7 Contratos (`packages/contracts`) e `LIMITS`

Arquivos novos `people.ts`, `circles.ts` e `people-import.ts`, com `PERSON_INTERACTION_KINDS`, `PERSON_DUPLICATE_STATES`, `PERSON_PHOTO_STATES`, `PERSON_DUP_REASONS`, `CIRCLE_PALETTES` (reuso de `calendarPaletteSchema`), os schemas de entrada/saída acima, `personBirthdaySchema`, `personDateInputSchema` e `personMentionAttrsSchema`. Acréscimos em `notes-doc.ts` (`personMention`), `tasks.ts`/`events.ts` (`personIds`), `agenda.ts` (fonte, kind, ícone, meta de pessoa), `reminders.ts` (fontes novas), `notes.ts` (`PageAttached.person`), `common.ts` e `index.ts`.

Tetos em `LIMITS`:

- campos: `peopleName` 120, `peopleNickname` 60, `peopleCompany` 120, `peopleRole` 120, `peopleMetWhere` 280, `personCircleName` 40, `personDateLabel` 60, `personContactLabel` 40, `personEmail` 254, `personPhone` 40, `personUrl` 2 048, `personInteractionSummary` 280;
- listas: `people` 5 000, `circles` 30, `circlesPerPerson` 20, `personEmails` 10, `personPhones` 10, `personLinks` 20, `personDates` 50, `personInteractions` 1 000, `personMentionsPerPage` 500, `taskPeople` 20, `eventPeople` 50, `peopleImportContacts` 2 000, `peopleExportPeople` 1 000;
- números e bytes: `peopleBirthYearMin` 1800, `peopleBirthYearMax` 2100, `personContactEveryDaysMin` 1, `personContactEveryDaysMax` 3 650, `personRemindDaysMax` 30, `peoplePhotoSide` 512, `peoplePhotoMinSide` 64;
- constantes de contrato: `PERSON_PHOTO_MAX_BYTES = 5 * 1024 * 1024`, `PEOPLE_IMPORT_MAX_BYTES = 10 * 1024 * 1024`, `PEOPLE_EXPORT_PHOTO_BYTES = 50 * 1024 * 1024`, `PEOPLE_IMPORT_PREVIEW_TTL_MS = 15 * 60_000`, `PEOPLE_IMPORT_PREVIEWS_PER_SESSION = 3`, `PEOPLE_IMPORT_PREVIEWS_TOTAL = 6`;
- agenda: `agendaSources` 8, `agendaIcons` 7.

### 5.8 Cliente do front

`apps/web/src/api/people.ts`, `circles.ts`, `people-hooks.ts`, `circles-hooks.ts` + hooks. Chaves: `['people']`, `['people', 'list', filtros]`, `['people', id]`, `['people', id, 'interactions']`, `['people', id, 'dates']`, `['people', id, 'tasks']`, `['people', id, 'events', from, to]`, `['people', id, 'notes']`, `['people', 'overview']`, `['people', 'to-contact']`, `['people', 'birthdays', month]`, `['people', 'mention-targets', term]`, `['circles']`, `['pages', id, 'mentions']`. Escrita de pessoa invalida `['people']`, `['agenda']` (fonte pessoas), `['search']` e `['people', 'overview']`; interação/foto/cadência invalidam o detalhe, `['people','to-contact']`, `['people','overview']` e `['agenda']`; menção salva invalida `['people', id, 'notes']` e `['people', id]`.

### 5.9 Códigos de erro

| Situação                                                                                            | Código HTTP / `code`            |
| --------------------------------------------------------------------------------------------------- | ------------------------------- |
| corpo/query inválido, campo calculado na entrada, dia inexistente, URL fora de `http(s)`            | 400 `validation_error`          |
| pessoa, interação, data, círculo, foto, página, evento, tarefa ou tag de outro dono; id inexistente | 404 `not_found`                 |
| revisão otimista vencida, nome de círculo duplicado, teto de lista/campo, lote já desfeito          | 409 `conflict`                  |
| prévia de vCard expirada, consumida ou de outra sessão (token existente e alheio)                   | 409 `invalid_state` / 404       |
| foto ou arquivo acima de 5 MiB, `.vcf` acima de 10 MiB                                              | 413 `payload_too_large`         |
| sessão ausente/expirada, CSRF, `Origin` ou `content-type` errado                                    | 401/403/415 (guardas da fase 0) |

Não há 403 de papel nesta fase (pessoa é sempre do dono); o 404 é a resposta para id alheio, nunca o 403. Os esquemas de entrada usados nas rotas são os de 5.7 (todos `strictObject`); a mensagem é fechada e nunca ecoa o valor recusado.

## 6. Segurança

### 6.1 Dados de terceiros e LGPD

A pessoa é dado de **terceiro**: nome, e-mail, telefone, aniversário e foto de alguém que não usa o app e não consentiu. O desenho protege por minimização e confinamento:

- **Minimização**: o modelo não guarda senha, endereço, documento, dado bancário nem campo livre (decisão 1). O que entra é o que o dono digitou e precisa para lembrar, com teto em cada campo.
- **Confinamento**: tudo é `user_id` do dono, cifrado no cofre (SQLCipher) e a foto em AES-256-GCM; não há compartilhamento, nem cúpula, nem nuvem, nem telemetria. A exportação em claro é a da fase 0, a pedido e com a senha mestra (risco aceito e documentado no `SECURITY.md`).
- **Direitos**: apagar a pessoa é exclusão lógica com desfazer; os dados saem de toda leitura (lista, busca, menções, calendário, sino), mas continuam no banco cifrado e nos backups/exportações já feitos até a rotação, o mesmo risco aceito das fases 1–6 para nota, tag e hábito. A nota do dono sobre ela continua sendo conteúdo do dono. O contrato não promete fluxo de consentimento do titular — a fase 13.5 é que teria de desenhar isso se abrisse contatos para a cúpula.
- **IA**: nada de Pessoas vai a provedor de IA nesta fase; a regra para a fase 11 (MCP/chat) é explícita: pessoa, interação, aniversário, telefone e foto ficam fora do contexto por padrão, com opt-in por item se o dono quiser.
- **Log**: nenhum nome, apelido, e-mail, telefone, nota, data ou caminho de foto vai para o log; erro de importação cita linha e código fechado, nunca o valor.

### 6.2 vCard malicioso

O `.vcf` é texto de terceiro e é tratado como hostil:

- **Tamanho e quantidade**: 10 MiB antes de decodificar, 2 000 cartões, 200 propriedades por cartão, linha desdobrada ≤ 10 000; estourar responde 413/409 **antes** de montar a prévia.
- **Campos gigantes**: cada valor é cortado/recusado no teto do campo (nome 120, e-mail 254, telefone 40, URL 2 048, nota de interação 280); um nome de 2 MB vira erro de linha, não memória.
- **Foto que não é imagem**: `PHOTO` só é decodificado com `BASE64` ou `data:image/(png|jpeg|webp)`; magic bytes decidem o tipo; SVG, HTML, texto e poliglota são recusados; base64 inválido ou decodificado > 5 MiB vira erro de linha. Não há `fetch` de URL remota (nada de SSRF).
- **Injeção na leitura**: `QUOTED-PRINTABLE`/`CHARSET` só nas tabelas aceitas; `ENCODING` desconhecido é ignorado; valor com controle literal (inclusive `\n` fora de escape) é recusado como erro de linha; marca de direção é removida do texto exibido; tudo é nó de texto do React com `<bdi>` nas listas.
- **Injeção na exportação**: todo valor é escapado (`\\`, `\,`, `\;`, `\n`), e a dobra é em octetos; um nome com `\r\nEMAIL:x@y` **não** cria propriedade nova. O arquivo sai como anexo, com nome sanitizado e CSP `sandbox`.
- **Prévia**: token de 256 bits preso a `userId` + `sessionId`, TTL 15 min, 3 por sessão e 6 no processo; token alheio é 404; a prévia não grava arquivo em disco e não vaza valor em log.

### 6.3 Foto e poliglota

A foto passa por três filtros independentes: o navegador re-encoda em canvas (o payload original não chega ao servidor), o servidor decide o tipo por magic bytes e exige raster quadrado ≤ 512 px e ≤ 40 MP, e a resposta sai com `nosniff`, CSP `sandbox` e `Content-Disposition` inline só para raster seguro. Um PNG com HTML embutido cai em `application/octet-stream` (a checagem de marcação ativa da fase 1) e nunca é servido inline. O arquivo é cifrado com AAD do id, como todo anexo; trocar a foto apaga o antigo (soft) e o desfazer devolve. A foto do vCard segue o mesmo filtro; o que não é raster quadrado ≤ 512 é ignorado na prévia.

### 6.4 Isolamento por `user_id` e menções

- Toda tabela nova tem `user_id`; toda consulta usa `scoped` ou `eq(user_id)`; id de pessoa, interação, data, círculo, foto ou nota de outro usuário responde **404**. Não existe 403 em Pessoas (não há papel).
- A menção é um vínculo **pessoal** página→pessoa: só nasce em nota pessoal, só lista notas do dono, e o `GET /pages/:id/mentions` só resolve pessoas do dono da página. Uma nota de cúpula não recebe menção (400) e o gatilho não aparece.
- O servidor não confia no documento: cada `personId` é validado como UUID e a reconciliação só cria `links` para pessoa viva e do mesmo dono; id desconhecido vira texto, sem link. O `name` do nó é texto, nunca HTML.
- Tarefa/evento só aceita `personIds` do mesmo dono; id alheio 404.

### 6.5 Google, IA e exportação

- **Nada de Pessoas vai ao Google**: aniversário, data e interação nunca entram em evento; participantes não viram convidados; o corpo enviado ao Calendar não tem `attendees` nem campo de pessoa, e a importação do Google não cria pessoa. O teste de integração roda a jornada inteira (pessoa, evento com pessoa, sincronização) contra o servidor falso e confirma **zero** requisição com dado de pessoa.
- A exportação `.vcf` é local, a pedido, com `Content-Disposition` e sem HTML; a exportação do cofre leva as 11 tabelas e a foto (blob cifrado já no `fileStore`).
- Nenhum provedor de IA recebe Pessoas nesta fase (regra da 6.1).

### 6.6 Tetos e custo

5 000 pessoas, 30 círculos, 20 círculos por pessoa, 10 e-mails, 10 telefones, 20 redes, 50 datas, 1 000 interações por pessoa, 20 pessoas por tarefa e 50 por evento, 100 tags por pessoa, 2 000 cartões e 2 000 propriedades por importação, 1 000 pessoas e 50 MiB de fotos por exportação, 5 MiB por foto, 512 px de lado, 62 dias de janela de eventos e de agenda. Estourar responde **409** (como as fases 4–6), salvo tamanho de arquivo/foto, que responde **413**. A lista não carrega filhos: resumo por consulta agrupada, último contato em duas consultas restritas à página, "A contatar" só com quem tem cadência. Medições em `docs/medicoes/fase-7.md`.

### 6.7 Front e CSP

Sem biblioteca nova, sem `innerHTML`, sem `<style>`, sem cor fixa (`no-fixed-colors` cobre `apps/web` e `packages/ui`), sem `style=` fora do que já existe. O recorte usa `canvas`/`toBlob` do navegador (não injeta CSS nem script). Foto e avatar em `<img>`/`<span>`; nome sempre em `<bdi>` nas listas; links externos em `<a rel="noreferrer noopener" target="_blank">`. A CSP continua a da fase 3/6; `connect-src 'self'` fechado.

### 6.8 Testes de segurança obrigatórios

Pessoa, interação, data, círculo, foto e nota de outro usuário respondem **404** em toda rota com id (usuário sintético no mesmo banco, sem sessão). Menção em nota de cúpula responde 400 e o gatilho não aparece; documento com `personId` de outro dono não cria link; apagar pessoa deixa o nó como texto e a nota continua salvável. vCard 2.1, linha gigante, 2 001 cartões, 10 MiB + 1 byte, base64 inválido, foto SVG/HTML/600 px e `data:text/html` são recusados; a exportação escapa `;`, `,`, `\` e `\n` (um nome com `\r\n` não cria propriedade). Foto com HTML embutido não é servida inline; id de arquivo alheio 404. Evento com pessoa sincronizado não leva `attendees` (zero requisição ao Google com dado de pessoa). Nenhum log com nome, telefone, e-mail, nota ou caminho. Teto responde 409/413 fechado.

## 7. Front

### 7.1 Rotas (substituem o `AreaPlaceholderPage` de `/pessoas`)

| Rota                                                     | Tela                               |
| -------------------------------------------------------- | ---------------------------------- |
| `/pessoas?q=&circulo=&tag=&area=&cadencia=`              | lista com busca e filtros (padrão) |
| `/pessoas/a-contatar`                                    | visão "A contatar"                 |
| `/pessoas/aniversarios?mes=`                             | visão "Aniversários" por mês       |
| `/pessoas/:personId?aba=visao\|interacoes\|notas\|datas` | detalhe com abas                   |

Bloco lazy próprio, `data-area="people"`; a barra lateral já tem Pessoas (`UsersRound`) e os tokens `--area-people-*` existem. A paleta de comandos abre `/pessoas/<id>` para `person`; o atalho **N** (com o foco fora de campo de texto) abre a criação rápida em qualquer tela de `/pessoas`.

### 7.2 Lista e filtros

Busca no topo (debounce ~250 ms), filtros de **círculo**, **tag**, **área** e **"a contatar"** (um interruptor, não um quarto seletor), e ordenação (nome, último contato, próximo prazo). Cada linha: avatar ou iniciais, nome + apelido, empresa/cargo, círculos como texto com a cor, aniversário mais próximo e, se houver cadência, o prazo ("vence em 3 dias"/"atrasada há 5"). Em 360 px cada linha vira cartão e os filtros abrem numa folha; em 1280 px a lista é uma tabela leve. Vazio ("Nenhuma pessoa ainda. Crie a primeira."), carregando e erro com "tentar de novo"; a contagem é anunciada por `aria-live`. Teclado: setas/Home/End com foco na linha, `Enter` abre, `N` cria. Botão "Círculos" abre o diálogo de edição (7.7).

### 7.3 A contatar

Lista derivada, ordenada pela mais atrasada: avatar, nome, "sem contato há X dias" (ou "nunca"), prazo, e as ações **"Falei com ela"** (cria a interação de hoje e some da lista) e **"Adiar"** (menu 1/3/7 dias). A ação confirma por toast com "Desfazer" e `aria-live`. Vazio: "Ninguém para contatar agora." O rodapé traz o atalho "Ligar cadência em alguém", que volta à lista (a cadência é ligada no detalhe, não aqui).

### 7.4 Aniversários

Doze seções (ou o mês escolhido), com dia, nome, idade que faz (ou "sem ano") e "faltam N dias" para o mês corrente. Em 360 px, lista vertical; no mês atual, a pessoa de hoje aparece destacada com texto, não só cor. Clicar abre o detalhe na aba Datas.

### 7.5 Detalhe

Cabeçalho com foto/iniciais, nome, apelido, empresa/cargo, círculos (texto + cor), área, tags, aniversário e estado da cadência; ações "Editar", "Falei com ela", "Adiar" e o menu de exclusão, cujo diálogo lista **quantas menções em quantas notas, quantos eventos e quantas tarefas** serão desvinculados e avisa que as interações serão apagadas e a nota continua. Abas:

- **Visão geral**: "como nos conhecemos", e-mails/telefones/redes (com rótulo, copiar e abrir), nota ligada (abrir, criar, trocar, desvincular), resumo das interações ("último contato", "próximo prazo"), até 5 tarefas abertas e os próximos/últimos eventos, com contadores e "ver todos".
- **Interações**: lista decrescente, manuais com editar/apagar e as derivadas com o selo "Do calendário" (somente leitura, link para o evento); formulário com tipo, data (calendário, não digitada solta) e nota curta; vazio explicativo.
- **Notas e menções**: a nota ligada e as páginas que mencionam, com título, data de atualização e link; a menção na nota abre a pessoa.
- **Datas**: aniversário (editar mês/dia/ano) e datas personalizadas (rótulo, data, anual/única), com criar/editar/apagar e o aviso de quantos dias antes.

### 7.6 Formulário, criação rápida e foto

Formulário em diálogo (criar e editar), com seções "Identidade", "Contato", "Datas", "Organização" e "Nota". E-mails/telefones/redes são listas com "adicionar" e "remover" (teclado e leitor de tela), com validação no ponto; a criação rápida (N) pede nome, apelido e um círculo, e cria já com a data de hoje. O campo de foto abre o recorte quadrado com zoom/posição e exporta 512 px no navegador, com alternativa "remover foto"; sem foto, as iniciais aparecem no formulário e nas listas. A revisão otimista mostra a barra de conflito de sempre quando dois formulários salvam.

### 7.7 Círculos

Diálogo "Círculos" na lista: lista ordenável (arrastar e menu "Mover para cima/baixo"), renomear inline, trocar a paleta, criar e apagar com a confirmação "X pessoas sairão deste círculo; elas não serão apagadas" e desfazer. O formulário da pessoa escolhe em quais círculos ela está (checkbox acessível, múltiplo). O filtro da lista usa a mesma ordem.

### 7.8 Menção no editor

O editor de notas ganha o nó `personMention` e o menu de `@`: abre no gatilho da 2.7, filtra por nome/apelido com foto/iniciais, `Enter` insere, `Esc` fecha, e a opção "Criar pessoa 'X'" abre a criação rápida e insere o chip ao salvar. O chip é um link interno (foco visível, `aria-label` "Abrir Helena Prado"); quando a pessoa não existe mais, o chip some e o nome fica como texto comum (sem link, sem cor de link). A menção não aparece em nota de cúpula. O painel da nota mostra a pessoa quando é a nota dela.

### 7.9 Tarefas e eventos

O diálogo de tarefa (`calendar/task-dialog.tsx`) e o de evento (`calendar/event-dialog.tsx`) ganham o campo **"Pessoas"** (seletor múltiplo com busca, até 20/50), mostrando o chip com avatar/iniciais; o detalhe da tarefa/evento mostra as pessoas com link. O evento avisa "participantes ficam só no app; nada é enviado ao Google". O detalhe da pessoa abre a tarefa/evento no respectivo diálogo. Concluir a tarefa não cria interação nem altera o prazo.

### 7.10 Início, busca e paleta

Cartão "Pessoas" na Início com até 3 aniversários dos próximos 30 dias e até 3 pessoas em atraso; escondido quando vazio; cada item abre o detalhe. A busca Ctrl+K acha pessoa por nome, apelido, empresa, e-mail e dígitos do telefone, com o ícone da área e o tipo "Pessoa"; a paleta manda para `/pessoas/<id>` e ganha o comando "Nova pessoa" (atalho N na área).

### 7.11 Estados, teclado e celular

Vazio, carregando e erro em toda tela; foco visível; menu acessível em toda linha; `aria-live` ao criar, contatar, adiar, importar e desfazer; nenhuma informação só por cor (círculo com nome, cadência com texto, aniversário com data). 360 px: lista em cartões, detalhe em coluna, abas roláveis, formulário em tela cheia; 1280 px: lista/tabela e detalhe em duas colunas quando couber. Claro/escuro pelos tokens da área. O leitor de tela real continua não medido (limitação das fases anteriores), mas papéis, nomes, ordem de foco e anúncios entram no QA.

### 7.12 Calendário e sino

A barra lateral do calendário ganha a fonte **"Pessoas"** (ligada por padrão; desligar esconde só os marcadores), com os aniversários e datas de dia inteiro na paleta `magenta` e o nome (e a idade) no chip; clicar abre `/pessoas/<id>?aba=datas`. O sino mostra "Aniversário · Helena Prado", "Casamento · Helena Prado" e "Falar com Helena" (cadência), com o mesmo link; dispensar não recria o mesmo aviso. Nenhuma tela nova além das rotas de 7.1; o painel de notificações e o cartão da Início reusam o mesmo `GET /people/overview`.

## 8. Dependências novas

Nenhuma. O recorte da foto usa `canvas`/`toBlob` do navegador; o vCard é leitor/escritor próprio (como CSV/OFX); a criptografia é a de `@cupula/crypto`; os gráficos/indicadores são os da fase 4; o resto é React, TipTap 3 e CSS existentes. `package.json` e `package-lock.json` não mudam.

## 9. Plano de implementação

Construção em TDD: vermelho → verde → refatorar, um comportamento por vez, pela interface pública. A fronteira principal é a **rota HTTP** com Hono + domínio + banco temporário real, no molde de `finance.test.ts`, `goals.test.ts` e `projects.test.ts`; a secundária é o **e2e Playwright** das jornadas; os testes de tela com `fake-api` ficam só onde a regra é visual (avatar/iniciais, chip da menção, lista em 360). Não há fronteira nova: o harness, o `fake-api` e o adaptador do FullCalendar são os das fases 2–6.

### 9.1 Pista F0 — pré-requisito (já em construção por outro worker)

Corrigir os dois defeitos abertos da fase 6, **antes** do fechamento da fase 7 (o critério de pronto depende dos dois):

1. **Grade do mês mostra só a primeira página do feed**: a grade precisa buscar as páginas seguintes (ou o feed do mês não pode truncar em silêncio) — `apps/web/src/pages/calendar/*` e, se preciso, o contrato do feed.
2. **Reordenar tarefa pelo teclado na visão Tarefas**: devolver o caminho de teclado (menu "Mover para…") perdido na visão nova — `apps/web/src/pages/projects/tasks*` e o `move`.

F0 é dona de `apps/web/src/pages/calendar/{month-view,calendar-shell,fullcalendar-adapter}*` (o que precisar para paginar a grade) e de `apps/web/src/pages/projects/tasks*`, e **não** é dona de nenhum arquivo da fase 7. E5 é a única pista de Pessoas que toca a pasta `pages/calendar` (`task-dialog`, `task-form-values` e `event-dialog`), arquivos que F0 não edita; nenhuma outra pista toca `pages/projects/tasks*`. Testes de F0: os da própria área (grade do mês com feed paginado; reordenação por teclado com desfazer), mais um e2e curto no spec da área; a baseline 97 é de E7.

### 9.2 Pista A — contratos, banco e registro (bloqueia o resto)

1. **A1 contratos** (`packages/contracts`): `people.ts`, `circles.ts`, `people-import.ts`, testes; acréscimos em `notes-doc.ts` (`personMention`), `tasks.ts`/`events.ts` (`personIds`, `people` na saída), `agenda.ts` (fonte/kind/ícone/meta), `reminders.ts` (fontes), `notes.ts` (`PageAttached.person`), `common.ts` e `index.ts`.
   Testes primeiro, nesta ordem: pessoa recusa nome vazio/>120, apelido >60, aniversário sem os dois campos, mês 13, dia 32, ano 1700, `remindDays` 31, cadência 0/3651, e-mail inválido/>254, telefone <8 dígitos, URL `javascript:`/com usuário, listas acima dos tetos; círculo recusa nome vazio/>40 e paleta fora das oito; interação recusa tipo fora da lista, data futura e nota >280; data personalizada recusa 31/04, anual com ano inválido, única sem ano e aceita 29/02 anual; preview/commit de vCard e os estados de duplicado/foto; `personIds` aceito em tarefa/evento (≤20/≤50) e `people` na saída; `personMention` aceita `personId`+`name`, recusa atributo extra/nome com controle e é inline; agenda aceita `people`/`person`/`users-round` e as fontes novas do sino; `LIMITS` sobe (8/7 e os tetos da 5.7); campo calculado (`lastContactDay`, `isDue`, `age`, `photoFileId` na escrita) é recusado.
2. **A2 banco** (`packages/db`): `schema/people.ts`, acréscimos em `schema/index.ts` e `person-keys.ts` (`personNameKey`, `emailKey`, `phoneDigits`); `0014_people.sql` + snapshot/journal; `migrate.test.ts`, `export.test.ts`.
   Testes primeiro: migração 0013→0014 preserva todas as áreas (contagens, ids, revisões, FKs); os quatro círculos nascem uma vez; reabrir/`setup` não duplica; os índices únicos (nota, foto, círculo por nome, pessoa/círculo, evento/pessoa, tarefa/pessoa) recusam duplicata; FK de pessoa, círculo, evento, tarefa, arquivo, página e área recusa id inexistente; exportação/importação levam as 11 tabelas; `fileHasLiveReference` vê a foto.
3. **A3 registro** (`packages/domain/src/entities.ts`; os tipos de atividade em `packages/contracts/src/activity.ts`): tipos, busca (`personSearchDoc` com e-mails, telefones e dígitos), rótulos e handlers de desfazer.
   Testes primeiro: pessoa é pesquisável e o documento tem os dígitos; tipos novos não repetem; `person_delete` tem retrato e restauração; `person_import_batch` desfaz o lote; `person_photo` devolve o arquivo antigo; `circle_delete` devolve as associações; `person_links`/`taggings`/`event_people`/`task_people` são desfazíveis.

### 9.3 Pista B — domínio (depende de A)

1. **B1 puros** (`packages/domain/src/people/{dates,cadence,contact,duplicates,overview}.ts` e `people/vcard/{parse,write}.ts` + testes): aniversário/próximo/idade, 29/02, datas anuais/única, cadência/adiamento, último contato e encontros derivados, duplicados (precedência e no arquivo), cartão da Início, gramática e escrita do vCard. Ordem: datas → cadência → contato → duplicados → overview → parse 3.0/4.0 → write/round-trip.
2. **B2 pessoas, círculos e foto** (`services/people.ts`, `services/circles.ts`, `services/file-refs.ts` + testes): CRUD com revisão, listas, nota, área, tags, círculos, foto (upload/substituição/remoção), impacto, overview, to-contact, birthdays, list filtros/busca/cursor, 404 de outro dono; círculos com semente, ordem numa escrita, remoção sem apagar pessoa e desfazer.
3. **B3 importação** (`services/person-import.ts`, refatoração mínima de `finance/import/decode.ts` para um `decodeTextFile` compartilhado + testes): prévia sem escrita, token preso a dono+sessão, TTL/limites, duplicados (existentes e no arquivo), commit idempotente por token, foto kept/ignored, undo do lote, cartão hostil sem escrita parcial.
4. **B4 menções e página** (`services/person-mentions.ts`, `services/pages-content.ts`, `services/pages.ts` + testes): saveContent cria/remove `links`, restore reconcilia, id morto vira texto e a nota salva, nota de cúpula recusa (400), `GET /pages/:id/mentions`, `GET /people/:id/notes`, `attached.person`, e `/links` genérico só conta como menção quando `relation = 'mentions'`; `page-links.ts` fica sem mudança (coberto pelo teste).
5. **B5 tarefas e eventos** (`services/tasks.ts`, `services/events.ts` + testes): `personIds` na criação/edição, detalhe com `people`, limites, 404, conclusão não mexe em contato, remoção desliga vínculos, corpo do Google sem `attendees`, zero requisição com dado de pessoa.
6. **B6 agenda, sino e áreas** (`agenda/providers/people.ts`, `services/agenda.ts`, `services/reminder-horizon.ts`, `services/life-areas.ts` + testes): marcador de aniversário/data com idade, 29/02, janela e orçamento; sino N dias antes/uma vez e limpeza ao editar/apagar; cadência avisa uma vez; área apagada limpa só a ligação.
7. **B7 fiação e dados** (`services/index.ts`, `packages/domain/src/index.ts`, `vault.ts`, `exporter.ts` + testes): serviços no `Services`, `setup` semeia círculos, `setupFromExport` valida as 11 tabelas e semeia só quando falta `circles`, exportação/importação redondas, busca reindexada.

### 9.4 Pista C — servidor

`apps/server/src/routes/people.ts`, `circles.ts`, `people-import.ts`; acréscimos em `tasks.ts`, `events.ts`, `pages.ts`, `agenda.ts`, `search.ts` (se a rota precisar), `app.ts` e OpenAPI; testes `people.test.ts`, `circles.test.ts`, `people-import.test.ts`, `people-integration.test.ts`, `people-security.test.ts`.

Testes primeiro, nesta ordem: criar/listar/ler/editar pessoa e o 409 de revisão; listas, nota, área, tags e círculos; círculos CRUD/ordem/remoção sem apagar pessoa; interações, "falei com ela", adiar e cadência; datas e aniversários; foto (multipart, validação, troca/remoção); menção via `PATCH /pages/:id/content` e a nota de cúpula recusada; `GET /people/:id/notes`, `/tasks`, `/events`, `/impact`; preview/commit/undo do vCard e a exportação; overview/to-contact/birthdays; tarefa e evento com pessoas e o zero Google; agenda/sino/busca/Início; 404 de outro dono na matriz; tetos e validação. O papel de outro usuário é exercitado com **usuário sintético no mesmo banco** (sessão de um usuário só), como na fase 6.

### 9.5 Pista E — front (começa contra a `fake-api`)

1. **E1 cliente** (`apps/web/src/api/people.ts`, `circles.ts`, `people-hooks.ts`, `circles-hooks.ts`, `apps/web/src/test/fake-api.ts` + testes): contratos de leitura/escrita, chaves e invalidação de `['people']`, `['agenda']`, `['search']` e `['notes']`; fake-api fiel (duplicados, foto, menção, overview).
2. **E2 lista, a contatar, aniversários e rotas** (`apps/web/src/pages/people/{people-page,people-list,people-filters,to-contact-page,birthdays-page,person-avatar,people-format,quick-create}.tsx`, `apps/web/src/router.tsx` + testes): busca/filtros/ordenação, cartões em 360, teclado e atalho N, visões, rotas lazy (declara também a rota de detalhe, que E3 preenche), estados e vazio.
3. **E3 detalhe, formulário, foto e círculos** (`apps/web/src/pages/people/{person-page,person-detail-*,person-form,person-photo,person-interactions,person-dates,circle-dialog,person-picker}.tsx` + testes): abas, ações, listas, diálogo de exclusão com impacto, recorte 512, validação, revisão, círculos e o seletor reutilizável (interface fixada em `PersonPicker`).
4. **E4 menção no editor** (`packages/editor/src/nodes/person-mention.ts`, `person-mention-menu.tsx`, `packages/editor/src/{extensions,nodes/live-options,index}.ts`, `apps/web/src/pages/notes/{page-view,person-mentions}.tsx`, `apps/web/src/api/notes*.ts` + testes): gatilho, filtro, criação, chip, texto quando apagada, `GET /pages/:id/mentions`, nada em nota de cúpula.
5. **E5 tarefas e eventos** (`apps/web/src/pages/calendar/{task-dialog,task-form-values,event-dialog}.tsx` + testes): campo "Pessoas" com o `PersonPicker` de E3, até 20/50, chip, aviso do Google, detalhe.
6. **E6 Início, busca e paleta** (`apps/web/src/pages/home/today-people.tsx`, `apps/web/src/pages/pages.tsx`, `apps/web/src/shell/command-menu.tsx` + testes): cartão com aniversários e a contatar, esconder vazio, destino da busca, comando "Nova pessoa".
7. **E7 e2e e baseline** (`e2e/tests/pessoas.spec.ts`, `e2e/tests/97-regressao-visual-pessoas.spec.ts`): critério de pronto inteiro (incluindo F0) e baselines de lista, detalhe, a contatar, aniversários, círculos, formulário e nota com menção; claro/escuro; 1280/360; console sem erro de CSP.

### 9.6 Pista S/R/Q/M/D — fechamento

- **S — segurança** (`docs/seguranca/fase-7.md`): audita a matriz 404, a menção, o vCard hostil, a foto/poliglota, o isolamento e o zero Google; achados com commit; nenhum crítico/alto aberto no fechamento. Não edita produto no início; as correções entram pela pista dona do arquivo ou por S depois que as outras pistas assentarem (sem escrita paralela no mesmo arquivo).
- **R — revisão** (`docs/revisao/fase-7.md`): lê o código e aponta defeito/duplicação/contrato furado; aplica correções na mesma regra de posse.
- **Q — QA no Chrome** (`docs/qa/fase-7.md`, com a `verify-cupula`): roteiro no navegador real em 1280 e 360, claro/escuro, teclado, importação/exportação, sino semeado e console; achados corrigidos e retestados.
- **M — medições** (`scripts/bench-people.ts`, `docs/medicoes/fase-7.md`): 5 000 pessoas e 50 000 interações; lista com busca < 100 ms p95, detalhe < 100 ms, "A contatar" e aniversários do mês < 80 ms, importação de 1 000 contatos com prévia < 3 s; correções se estourar (causa e antes/depois).
- **D — documentação** (`docs/arquitetura.md`, `SECURITY.md`, `PROGRESSO.md`, `docs/adr/0015-pessoas-e-mencoes.md`): seção "Pessoas (fase 7)" com divergências/limitações, linha da fase no `SECURITY.md`, fechamento no `PROGRESSO.md` e o ADR da decisão "pessoas sempre pessoais + menção como vínculo".

### 9.7 Ordem, paralelismo e posse de arquivos

F0 (paralela, outro worker) → A1 → A2 → A3 → (B1 ∥ E1) → (B2 ∥ B3 ∥ B4 ∥ B5 ∥ B6 ∥ E2 esqueleto) → (B7 ∥ C ∥ E3 ∥ E4) → (E5 ∥ E6) → E7 → S/R em paralelo → correções → Q/M → D.

Cada pista possui seus arquivos e não edita os das outras: A1 só `packages/contracts`; A2 só `packages/db`; A3 `entities.ts` (e os tipos de atividade em A1); B1 só `packages/domain/src/people/**`; B2 `services/people.ts`, `services/circles.ts`, `services/file-refs.ts`; B3 `services/person-import.ts` e `finance/import/decode.ts`; B4 `services/person-mentions.ts`, `services/pages-content.ts`, `services/pages.ts`; B5 `services/tasks.ts`, `services/events.ts`; B6 `agenda/providers/people.ts`, `services/agenda.ts`, `services/reminder-horizon.ts`, `services/life-areas.ts`; B7 `services/index.ts`, `packages/domain/src/index.ts`, `vault.ts`, `exporter.ts`; C só `apps/server`; E1 `api/people*`, `api/circles*` e `test/fake-api.ts`; E2 os arquivos do item 2 de 9.5 e `router.tsx`; E3 os do item 3 de 9.5; E4 `packages/editor` e `pages/notes/*`/`api/notes*`; E5 os do item 5 de 9.5; E6 `pages/home/today-people.tsx`, `pages/pages.tsx`, `shell/command-menu.tsx`; E7 `e2e/tests/pessoas.spec.ts` e `e2e/tests/97-*`; S/R/Q/M/D só seus documentos (e o script de medição em M). E3 e E5 **importam** `person-avatar.tsx` (dono: E2), e E5 importa `person-picker.tsx` (dono: E3), sem editá-los. `packages/i18n/src/locales/pt-BR.ts` é o único arquivo compartilhado: cada pista só acrescenta chaves num bloco próprio (`people.*`, `circles.*`, `peopleImport.*`, `editor.personMention.*`, `home.people.*`), sem reordenar nem reescrever as das outras. Nenhum par de pistas paralelas edita o mesmo arquivo.

### 9.8 Ordem de testes de cada pista (resumo)

| Pista | Ordem dos testes (um comportamento por vez)                                                                                                         |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| F0    | grade do mês busca páginas seguintes; reordenar tarefa por teclado com desfazer; e2e curto                                                          |
| A1    | pessoa → círculo → interação → data → vCard → `personIds` em tarefa/evento → menção no doc → agenda/sino/limites                                    |
| A2    | migração preserva tudo → semente uma vez → índices únicos → FKs → export/import → foto referenciada                                                 |
| A3    | pesquisa com dígitos → tipos sem repetição → retratos/undo de pessoa/círculo/lote/foto                                                              |
| B1    | datas/29-02/idade → cadência → último contato/encontros → duplicados → overview → vCard parse → vCard write                                         |
| B2    | CRUD/revisão → listas/nota/área/tags → círculos → foto → impacto/overview/visões → lista/busca/cursor/404                                           |
| B3    | prévia sem escrita → token/TTL/limites → duplicados → commit → foto → undo → hostil                                                                 |
| B4    | save cria/remove link → restore → id morto/texto → cúpula 400 → `mentions`/`notes`/`attached`                                                       |
| B5    | pessoa em tarefa → pessoa em evento → conclusão não é interação → desvincular/undo → Google zero                                                    |
| B6    | provedor/idade/29-02 → orçamento/janela → sino aniversário/data → sino cadência → área                                                              |
| B7    | fiação → setup/seed → import valida 11 tabelas → export/import redondo → reindex                                                                    |
| C     | CRUD → revisão → listas → círculos → interações/cadência → datas → foto → menção → vCard → overview → tarefa/evento → agenda/sino/busca → 404/tetos |
| E1    | contratos de leitura → escrita/invalidação → fake-api fiel                                                                                          |
| E2    | lista/filtros → 360 → teclado/N → a contatar → aniversários → rotas/estados                                                                         |
| E3    | abas → edição/validação → impacto/exclusão → foto/recorte → interações → datas → círculos/picker                                                    |
| E4    | gatilho/filtro → inserir → criar pessoa → chip/texto morto → mentions → cúpula                                                                      |
| E5    | campo em tarefa → campo em evento → limites/chip → aviso Google                                                                                     |
| E6    | cartão/vazio → busca → paleta/comando                                                                                                               |
| E7    | jornada inteira → baselines claro/escuro → 1280/360 → CSP                                                                                           |
| S     | matriz 404 → menção/cúpula → vCard hostil → foto/poliglota → zero Google → log/tetos                                                                |
| R     | contrato × código → duplicação/erro de domínio → regressão de fases anteriores → correções                                                          |
| Q     | lista/teclado → detalhe/abas → foto/menção → cadência/sino → vCard/exportação → 1280/360 → claro/escuro → reteste                                   |
| M     | lista com busca → detalhe → a contatar/aniversários → importação de 1 000 → causa e antes/depois                                                    |
| D     | arquitetura/limitações → SECURITY → PROGRESSO → ADR 0015                                                                                            |

## 10. Riscos

| Id  | Risco                                                                        | Mitigação                                                                                                                               |
| --- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Migração/semente perder dado ou recriar círculo apagado                      | 0014 só cria tabela/índice; teste 0013→0014 com todas as áreas; semente `not exists` só na migração/setup; teste de reabrir e importar  |
| R2  | Menção travar a nota quando a pessoa é apagada                               | o nó fica e vira texto; validação só de shape; teste de salvar a nota com id morto; undo religa o link                                  |
| R3  | vCard hostil (2 MB, base64 bomba, SVG/HTML, injeção no export)               | tetos antes de decodificar, magic bytes, foto ignorada com motivo, escapes na escrita, testes de segurança da 6.8                       |
| R4  | Vazamento de dados de terceiros para a cúpula ou para o Google               | pessoa sempre `user_id`, menção só em nota pessoal, nenhum `attendees`, teste de zero requisição e de 400 em nota de cúpula             |
| R5  | Encontro derivado duplicar contato ou surpreender                            | derivado só na leitura, evento local único e passado, sem gravar interação; recorrente só listado, com a regra escrita e testada        |
| R6  | "A contatar" lento com 5 000 pessoas e 50 000 interações                     | duas consultas agrupadas restritas aos que têm cadência, índice por pessoa/dia; medição M com meta de 80 ms                             |
| R7  | Foto poliglota ou arquivo órfão apagado pela limpeza                         | recorte no navegador, magic bytes + geometria no servidor, `nosniff`/CSP, `fileHasLiveReference` com a foto, teste de troca/apagar/undo |
| R8  | Desfazer de pessoa restaurar pela metade (nota religada, área/círculo mudou) | `assertUndoDestination` antes de escrever, 409 sem restaurar nada, teste com nota já ligada a outra pessoa/projeto e área apagada       |
| R9  | Fuso/29-02 errar aniversário, idade, sino ou marcador                        | módulo puro com `today`/fuso por parâmetro, teste de 28/02 e 29/02 em ano bissexto e não bissexto, e2e com data fixa                    |
| R10 | Escopo crescer para "grafo de pessoas" ou multiusuário                       | relações entre pessoas fora por decisão; nenhuma rota/tela de cúpula; a 13.5 reavalia contatos da cúpula sem reabrir o modelo           |
| R11 | Importação lenta com 1 000 contatos                                          | prévia em memória, conjuntos de e-mail/telefone/nome carregados uma vez, parse linear; medição com meta de 3 s                          |
| R12 | Menção e busca divergirem do documento após restaurar versão                 | reconciliação no `saveContent` **e** no `restore`, com teste de versão que remove/volta menção                                          |

## 11. Decisões do dono (21/11/2026)

1. **Pessoa (campos).** Nome (obrigatório) e apelido; foto PNG/JPG/WEBP até 5 MiB, recortada em quadrado, reduzida a 512 px e guardada cifrada como os anexos, com iniciais quando não há foto; aniversário (dia e mês, ano opcional); datas personalizadas (rótulo e data, anual ou única); e-mails e telefones vários com rótulo; empresa e cargo; "como nos conhecemos"; redes como links; área da vida, tags e círculos; uma nota ligada. **Não guarda** senha, endereço, documentos, dados bancários nem campos personalizados livres. As pessoas não fazem login: são contatos dentro do app do dono.
2. **Sem relações entre pessoas.** Não entram nesta fase nem em fase futura; o contrato não cita relações nem as põe em "Ideias futuras". Fica só "relações entre pessoas" em "Não entra", sem promessa de depois.
3. **Círculos.** Uma pessoa em vários; editáveis (renomear, recolorir com a paleta do app, apagar); começam com Família, Amigos, Trabalho e Conhecidos, semeados de forma idempotente; apagar um círculo não apaga as pessoas, só tira elas do círculo, e tem desfazer. Tags são as tags que já existem no app.
4. **Interações.** Tipos fixos: ligação, mensagem, encontro, e-mail ou outro, com data e nota curta; um evento **local passado** com a pessoa como participante conta como encontro automático, derivado na leitura e sem gravar interação duplicada; "último contato" é a data mais recente entre as interações e esses eventos.
5. **Cadência.** Opcional por pessoa, "falar a cada N dias", desligada por padrão; quando vence, a pessoa entra em "A contatar" e o sino avisa **uma vez**; dá para marcar "falei com ela", que cria uma interação e zera o prazo, ou adiar por 1, 3 ou 7 dias; qualquer interação, inclusive o evento passado, zera o prazo.
6. **Datas.** O aniversário e as datas personalizadas geram aviso no sino N dias antes, com padrão de 3, configurável por pessoa; sem ano, o app não mostra idade; quem faz aniversário em 29/02 é lembrado em 28/02 nos anos não bissextos; a fonte de agenda "Pessoas" vem ligada por padrão, com marcador de dia inteiro e a idade quando há ano; a Início ganha o cartão de aniversários próximos (bloco `data-area="pessoas"` do protótipo).
7. **Integrações.** Menção `@pessoa` nas notas (o `@` abre a lista filtrando por nome ou apelido; a menção vira um chip com o nome que abre a pessoa; se ela não existir, o app oferece "Criar pessoa 'X'", como o `[[ ]]` faz com notas; o detalhe tem a aba "Notas e menções"); tarefas e eventos locais podem ser ligados a uma ou mais pessoas e aparecem no detalhe dela, e concluir a tarefa **não** conta como interação; a busca Ctrl+K acha pessoas por nome, apelido, empresa, e-mail e telefone, inclusive só pelos dígitos; projetos e finanças continuam sem pessoas; nada de Pessoas vai ao Google (aniversários e datas não são enviados e participantes não viram convidados, nem quando o evento é sincronizado).
8. **vCard (.vcf).** Importa e exporta; a importação tem prévia; duplicado é o mesmo e-mail, o mesmo telefone normalizado ou o mesmo nome normalizado; ele vem marcado como "pular", com a opção "criar mesmo assim"; não há mesclar campo a campo; o lote pode ser desfeito, no molde da fase 5; a foto do vCard é importada com o mesmo limite; Google Contacts fica para a fase 12.
9. **Apagar pessoa.** Exclusão lógica com desfazer; a menção vira texto simples com o nome; a pessoa sai dos participantes dos eventos e das ligações com as tarefas; as interações vão junto; o desfazer restaura tudo; o diálogo avisa antes quantas menções, eventos e tarefas serão afetados.
10. **Telas.** `/pessoas` com lista, busca e filtros (círculo, tag, área e "a contatar"), que serve no celular; detalhe com abas Visão geral, Interações, Notas e menções e Datas; visão "A contatar"; visão "Aniversários" por mês; criação rápida pelo atalho N; tudo por teclado, com leitor de tela, em claro e escuro, em 1280 e 360 px.
11. **Cúpula (regra do ADR 0014).** Pessoas é **sempre pessoal** nesta fase, porque são dados de terceiros e cada membro tem a própria relação com a pessoa. As tabelas nascem com `user_id`, e a fase 13.5 reavalia uma "agenda de contatos da cúpula". O contrato responde a essa pergunta explicitamente (2.13).
12. **Desempenho (item 9.5).** Medido com 5 000 pessoas e 50 000 interações: lista com busca abaixo de 100 ms p95; detalhe abaixo de 100 ms; "A contatar" e aniversários do mês abaixo de 80 ms; importar vCard de 1 000 contatos com prévia abaixo de 3 s.
13. **Pista inicial F0 (pré-requisito).** Corrigir os dois defeitos abertos da fase 6: a grade do mês do calendário mostra só a primeira página do feed; reordenar tarefa pelo teclado na visão Tarefas. Já em construção por outro worker e registrada em 9.1.
14. **Processo.** TDD nas costuras combinadas: a principal é o teste de rota HTTP (Hono, domínio e banco temporário reais); as secundárias são as jornadas e2e e a baseline visual 97; os testes de tela com a `fake-api` só para regras visuais. Depois: segurança, revisão de código, QA no Chrome com a `verify-cupula`, medições e documentação. **O código não leva comentários.**

### 11.1 Ajustes da construção

A construção fechou o contrato com os ajustes abaixo. Onde o texto original e o código divergem, vale o código, e o registro está em `docs/arquitetura.md`, "Pessoas (fase 7)". Nenhuma decisão do dono foi reaberta.

- **Teto de `personIds` e das listas e campos responde `400` `validation_error` pelo zod**, não `409`; só os tetos de serviço (5 000 pessoas, 30 círculos, 1 000 na exportação) dão `409`, e tamanho de arquivo/foto dá `413`. (B5, C)
- **A foto do vCard acima de 5 MiB não é erro de linha**: o cartão entra **sem foto**, com `photoReason: 'too_large'`. (B3)
- **`invalid_value` entrou em `PEOPLE_IMPORT_ROW_ERRORS`**, para o valor com caractere de controle literal (inclusive a quebra de linha vinda de `QUOTED-PRINTABLE`); a lista da 2.9 passa a ter seis códigos. (B3)
- **`DELETE /people/imports/:id` de lote já desfeito responde `404 not_found`**, não `409`: o lote excluído logicamente sai do escopo. (C)
- **`personMentionTargetsQuerySchema` precisa de `z.coerce` no `limit`**, porque a query chega como texto; a rota usa uma cópia com coerção, e o contrato passa a exigir o mesmo. (C)
- **Numa tarefa de projeto em cúpula, as pessoas ligadas só aparecem para o dono da tarefa.** (B5)
- **O `NOTE` do vCard é ignorado na importação**; só a exportação o escreve, com o `met_where`. (C)
- **A seção 7 não listava a tela de vCard**: `/pessoas` ganhou o menu **Importar/Exportar**, com o diálogo de prévia (duplicado pulado ou "criar mesmo assim", foto e motivo, desfazer do lote) e a exportação filtrada. (E8)
- **`remindDaysBefore` entrou no `personDetailSchema`**, para a aba Datas mostrar e editar quantos dias antes o sino avisa. (E3)
- **Numa tarefa de projeto em cúpula, `people` vem ausente (não vazio) para quem não é o dono da tarefa.** (E5)
- **`POST /links` recusa a relation `mentions` quando uma das pontas é pessoa (400)**: a menção de pessoa nasce só pelo conteúdo da nota, e `related` e `mentions` entre páginas continuam aceitos. (S)
- **O cartão da Início (`GET /people/overview`) passou a ter meta informal de 100 ms p95** e ficou em 29–40 ms depois da correção da revisão de código. (R)

## 12. Anexo — o que foi conferido no código

- `packages/domain/src/agenda/registry.ts:28-35` define `AgendaProvider` (`id`, `label`, `palettes`, `icon`, `expand`), `:60-112` o registro com paleta/ícone validados, e `packages/domain/src/services/agenda.ts:102-112` registra os sete provedores atuais (o novo entra depois de `projects`).
- `packages/contracts/src/agenda.ts:17-25` lista as sete fontes, `:29-38` os seis ícones, `:40-50` os sete kinds e `:98-128` o `meta` fechado que ganha os campos de pessoa; `packages/contracts/src/common.ts:48-49` fixa `agendaSources: 7` e `agendaIcons: 6`.
- `packages/domain/src/agenda/providers/projects.ts:44-175` é o molde do provedor de dia inteiro (consulta por faixa, `createDayBounds`, `compareAgendaOccurrences`, `meta` por item, `budget.limit`); o de pessoas copia o desenho, trocando projeto por aniversário/data.
- `packages/domain/src/services/reminder-horizon.ts:67-73` fixa o horizonte de 30 dias, `:85-93` a lista `ITEM_TYPES` (ganha as três fontes novas), `:762-925` é o coletor de projeto (09:00 locais, `addDays(day, -1)`, limpeza por `scanned`) e `:985-1040` a reconciliação `desired`/`existing` que garante um aviso por ocorrência; `packages/db/src/schema/system.ts:16-38` mostra `reminders.entity_type` **sem** `CHECK` e o único de ocorrência.
- `packages/domain/src/services/finance-import.ts:72-78` fixa TTL/sessão/total da prévia, `:383-542` o `UndoHandler` do lote e o retrato (lote + linhas), `:608-708` a prévia (token de 32 bytes, `Map` em memória, sem escrita) e `:710-995` o commit transacional e o `undoBatch`; `packages/domain/src/finance/import/decode.ts:92-108` é o decodificador UTF-8/Windows-1252 que o vCard reaproveita; `packages/contracts/src/finance-import.ts:9-11` fixa 5 MiB/10 000 linhas.
- `packages/domain/src/finance/import/csv.ts:13-19` mostra os tetos e `:46-50` as formas de data/valor aceitas; `packages/domain/src/finance/export-csv.ts:32-33` e `:65-70` mostram a neutralização de fórmula e o escape de célula — o vCard troca CSV por escape de propriedade, mas mantém a ideia.
- `packages/domain/src/services/file-type.ts:57-74` decide o tipo por magic bytes e rebaixa poliglota com marcação ativa para `octet-stream`; `:76-112` lista os raster e lê dimensões; `:122-128` decide inline/anexo; `packages/domain/src/services/files.ts:226-258` é o upload (teto de 50 MiB, cifra com `encryptBlob`, `nosniff` na resposta) e `:132-169` a autorização de arquivo sem página (dono); `packages/domain/src/services/file-refs.ts:18-64` é onde a foto da pessoa passa a contar como referência viva.
- `packages/domain/src/services/page-links.ts:24-33` já usa `links` com `relation = 'mentions'`, `:116-154` percorre o documento atrás de nós, `:254-...` é o serviço e `:796` a reconciliação; `packages/db/src/schema/relations.ts:22-28` tem o único `links_source_target_relation_uq` e `:25` o `links_target_idx` — a menção de pessoa usa a mesma tabela, com `targetType = 'person'`.
- `packages/contracts/src/notes-doc.ts:4-33` é o vocabulário fechado (`wikilink` incluso), `:176-188` o schema inline do `wikilink`; `packages/editor/src/nodes/wikilink.ts:46-49` o gatilho e a regra de entrada, `:163-204` o nó e `:251-358` o node view — o `personMention` nasce no mesmo molde, com `searchPeople`/`createPerson` no lugar de `searchLinkTargets`.
- `packages/domain/src/services/pages.ts:537-548` e `:722-790` montam o `PageAttached` (ganha `person`); `packages/domain/src/services/search.ts:111-135` é a `stillVisible` (ganha pessoa) e `:138-177` a busca paginada; `packages/db/src/search.ts:39-48` monta o `MATCH` e `:150-172` ranqueia — o blob de dígitos entra no corpo do documento.
- `packages/domain/src/registry.ts:22-29` define `EntityDefinition`/`searchDoc`, `:63-80` o `UndoHandler` e `:164-206` o registro; `packages/domain/src/entities.ts:352-390` são as entidades da fase 6 e `:998-1056` o registro (as novas entram no mesmo lugar); `packages/domain/src/core.ts:64-112` faz `mutate`/atividade com retrato e `syncSearch`.
- `packages/db/src/schema/agenda.ts:53-103` mostra `events` com `origin`, `status`, `rrule`, `task_id` e `deleted_at` (o encontro derivado lê `origin = 'local'`, `rrule is null`, `start_at <= agora`), `:142-185` `tasks` com `life_area_id`, `project_id`, `milestone_id`; `packages/contracts/src/tasks.ts:126-174` e `packages/contracts/src/events.ts:230-269` são as entradas que ganham `personIds`; `packages/domain/src/services/tasks.ts:880-881` mostra o padrão de `tagIds` numa escrita.
- `packages/contracts/src/common.ts:99-111` concentra os limites da fase 6 (o bloco novo entra depois); `:235-276` são os códigos de erro/HTTP usados nas respostas.
- `packages/domain/src/services/index.ts:215-282` é a fiação dos serviços (o `PeopleService`/`CirclesService`/`PersonImportService` entram aqui, em B7); `packages/db/drizzle` termina em `0013_projects.sql`.
- `apps/server/src/routes/finance-import.ts:20-48` e `:82-148` são o molde da prévia multipart (exceção de `contentTypeGuard`, teto próprio); `apps/server/src/routes/core.ts:120-134` são as rotas genéricas de `taggings` que a pessoa reusa.
- `apps/web/src/areas.ts:31` já aponta Pessoas para `/pessoas` com `UsersRound`; `apps/web/src/router.tsx:255` ainda é `AreaPlaceholderPage`; `packages/ui/src/components/page.tsx:5-16` tem `people` em `AREA_IDS` e `packages/ui/src/styles/tokens.css:193-196` e `:426-430` os tokens `--area-people-*`.
- `design/prototipos/atelie/index.html:204-211` é o cartão de Pessoas (iniciais, aniversário com idade, "sem contato há 38 dias"), base do cartão da Início.
- `docs/adr/0014-cupulas-e-projetos.md:43-47` fixa que toda área a partir da 7 diz se pode morar em cúpula; `:45` diz que, na fase 6, só projetos moram; a decisão 10 do `PROGRESSO.md` exige a seção de integração em todo contrato.
