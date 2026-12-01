# ADR 0018: Diário e revisão como notas pessoais, semana fixa e clima pelo servidor

Data: 30/11/2026. Estado: aceito.

## Contexto

A fase 10 fecha a Início completa, a busca, o diário e a revisão semanal. Três partes da fase pedem uma decisão que sobrevive a ela:

- **Onde mora o diário.** O diário precisa ser uma nota de verdade — com editor, versões, menções, lixeira, exportação e backup —, mas a data do dia, o humor, a estrela e o destaque são dados consultáveis, que o calendário, a revisão e o "Meu ano" precisam ler sem abrir o texto. Guardar tudo no texto da nota ou tudo numa tabela à parte daria dois diários para manter.
- **O que é sempre pessoal.** Diário e revisão são o conteúdo mais íntimo do app. A decisão do dono (Q9 da rodada 1) fecha que não há papel de cúpula que leia ou escreva, e a fase 13.5 herda a regra. O risco R2 do contrato é explícito ("diário vazar para cúpula"), e o caminho real de mover uma nota para uma cúpula desde a fase 6 não é o `PATCH /pages/:id`, é o vínculo com um projeto — o que tornou o guarda original insuficiente.
- **O clima.** A previsão vem de terceiros (Open-Meteo) e depende da cidade do usuário. O navegador não deve falar com o serviço, a cidade não deve sair sem o interruptor, e o repasse não pode virar proxy aberto nem guardar a posição exata.

Em volta disso estão as forças de sempre: o app é local e privado, o dono pode desligar o que sai da máquina, a semana precisa ser a mesma em qualquer fuso e o desfazer não pode perder o trabalho.

O contrato da fase 10 fixa o resultado nas seções 1, 2.1 a 2.15, 3, 6 e 9; as 27 decisões do dono de 30/11/2026 estão na seção 11, as escolhas do contrato na 11.28, o aceite do protótipo na 11.29 e os ajustes da construção na 11.30. Este ADR registra as decisões estruturais que sobrevivem à fase.

## Decisão

### 1. A nota é comum; a data mora na tabela

O diário de um dia é uma **página comum** da coleção "Diário", criada a partir do modelo `b.journal` na primeira abertura do dia, com o título "Diário: 30 de novembro de 2026". A revisão de uma semana é uma **página comum** da coleção "Revisões". As duas coleções são páginas-mãe guardadas em `special_pages` (`kind = 'journal' | 'reviews'`), recriadas de forma idempotente se o usuário apagar a mãe; a coleção é organização, não a fonte da data.

O que não cabe no texto fica em tabelas próprias:

- **`journal_days`** guarda `(user_id, day)` único, `page_id` nulo enquanto a nota não existe, `mood` 1–5 ou nulo, `starred` e `highlight` (≤ 280). Abrir um dia é **idempotente**: cria a nota sob a coleção, liga em `page_id` e devolve o `pageId`; se a nota ligada foi para a lixeira, abrir cria outra e religa; restaurar a antiga **não** troca a ligação. Renomear a nota é livre e não muda o dia.
- **`weekly_reviews`** guarda `(user_id, week_start)` único, `status` `done`/`skipped`, `page_id` (só em `done`), `answers_json`, `highlight` (≤ 500), `completed_at` e `revision`. Concluir monta a nota com as respostas em seções e os números dos passos 1–3 como **texto fixo**; reabrir e concluir de novo **atualiza** a mesma nota.

A consequência é que o dia e a semana sobrevivem à nota: apagar ou renomear a nota não perde a data, o humor, a estrela ou o destaque, e o calendário, a revisão e o "Meu ano" leem a tabela sem abrir o texto. O preço é que a nota e a linha podem divergir (nota na lixeira com `page_id` ainda ligado) — resolvido na abertura, que religa; a linha não é apagada em cascata quando a página vai para a lixeira.

### 2. Sempre pessoal, com um guarda único

Diário, revisão, foco da semana, buscas recentes, frases próprias, Início e clima são **sempre pessoais**: não há papel de cúpula que leia ou escreva, e a 13.5 não muda a regra. Isso é defesa de segurança, não só de produto.

- **Um único predicado** responde "esta página é de diário ou de revisão?": `special-page-guard.ts` (`specialPageKindOf`, `assertPageIsNotSpecial`, `SpecialPagePersonalError` com `code: 'special_page_personal'`). `pages.update`/`pages.move`, o vínculo de projeto (`assertLinkablePage`/`attachNote`) e a marca `special` da busca usam o mesmo módulo; a importação usa a mesma lista em SQL porque roda antes dos serviços.
- **O caminho real é o vínculo com projeto.** Desde a fase 6, uma nota vira nota de cúpula ao ser ligada a um projeto. O guarda original só cobria `pages.update`/`move`, então o diário vazava por `POST /projects`/`PATCH /projects/:id`. A correção (SEG-10-01) põe o guarda antes de qualquer vínculo: as duas rotas respondem **400 `special_page_personal`** para nota de dia, de revisão e página-mãe, e `pages.cupola_id` continua nulo.
- **Leitura e escrita** de `journal_days`, `weekly_reviews`, `task_focus`, `search_recents` e `quotes` são sempre por `scoped(..., ctx.userId)`; `weather_cache` é lida e gravada pelo `user_id` da sessão (a tabela não tem `deleted_at`), e id de outro usuário responde 404. A busca marca o resultado de página como `special` e o outro membro não o encontra; `/year` e o painel por área nunca mostram diário ou revisão de outro.
- **Importação**: página especial em cúpula é recusada (a importação inteira falha com mensagem fechada), e ligação órfã de dia, revisão, coleção ou foco é anulada/descartada com aviso, na mesma transação.

O preço é que diário e revisão não participam de nada compartilhado — não há "diário da cúpula" nem revisão conjunta —, e o ganho é que o conteúdo mais íntimo do app tem uma fronteira só, testada com usuário sintético em todos os papéis.

### 3. Semana fixa de segunda a domingo; pendência no fuso do usuário

A revisão e o foco usam uma **semana fixa de segunda a domingo**, com a chave `weekStart` = a segunda (`AAAA-MM-DD`), no fuso do usuário (`users.timezone`). Isso **independe** de `settings.calendar.weekStartsOn` (que tem padrão domingo e continua valendo só para o calendário). Uma revisão por semana; `:weekStart` que não é segunda responde `review_invalid_week` e semana futura responde `review_future_week`.

**A pendência** é a semana corrente se hoje é domingo; de segunda a sábado, a anterior (`pendingWeek`). Só a semana mais recente fica pendente: as antigas não acumulam, mas podem ser feitas por `/revisao/:weekStart` sem aviso. O aviso da Início aparece desde domingo 00:00, independentemente do horário do lembrete.

O **lembrete** do sino usa a mesma `pendingWeek(day)`, não `weekStartOf(day)`: com o dia configurado em segunda, a semana do lembrete é a anterior, a mesma da faixa da Início. Era o defeito B9; o padrão domingo escondia a ambiguidade. A semana e a pendência são provadas perto da meia-noite e na virada de sábado para domingo.

### 4. O repasse do clima é fechado e desligável

O clima é buscado **pelo servidor**, no molde do ADR 0016 e do ADR 0017:

- **Hosts fixos** em `EXTERNAL_HOSTS` (`api.open-meteo.com` e `geocoding-api.open-meteo.com`); nenhuma URL, host, porta ou esquema vem de parâmetro, banco ou resposta. O navegador manda só `q` (busca de cidade) ou nada (previsão).
- **Parâmetros fechados**: `count=8`, `language=pt`, `format=json` na busca; `current=temperature_2m,weather_code`, `daily=weather_code,temperature_2m_max,temperature_2m_min`, `forecast_days=4`, `timezone=<cidade>` e **coordenadas arredondadas a 2 casas** (≈1 km) na previsão. O arredondamento é do serviço e do cliente.
- **Cliente fechado**: `redirect: 'error'`, `credentials: 'omit'`, timeout de 8 s, leitura de até 256 KiB, `User-Agent` `Cupula/0.0 (app local)`, resposta validada por zod antes de gravar. O servidor traduz o `weather_code` WMO para 9 condições fechadas, com rótulo pt-BR e ícone — nada do corpo externo vai cru ao navegador.
- **Fila e cache**: fila de **1 pedido por segundo por usuário na busca de cidade**; cache de 50 buscas de cidade por 24 h no processo; previsão em `weather_cache` por `(user_id, latitude, longitude)` a 2 casas por 1 hora, com `stale`/`fetchedAt` quando a atualização falha e `204` sem cache e sem rede. Com "Recursos online" desligado, devolve o cache se houver e **nunca** chama fora.
- **`weather_cache` é cache**: fica fora da exportação e da importação, e continua no banco cifrado.
- **Privacidade**: só com o interruptor ligado saem o texto da busca e as coordenadas arredondadas com o fuso; não saem usuário, sessão, cookie, diário, humor, foco, buscas ou `Referer`. Nada de diário, revisão ou clima vai ao Google ou à IA. A CSP não mudou: o repasse é da própria origem e a política não cita os hosts do Open-Meteo.

## Alternativas consideradas

- **Diário inteiro dentro da nota**: descartada. O calendário, a revisão e o "Meu ano" teriam de abrir e interpretar o texto (ou um bloco de banco de dados dentro da nota), e a nota perderia a liberdade de edição. A data fora da nota é o que permite "renomear é livre e não muda o dia".
- **Diário inteiro numa tabela própria, sem página**: descartada pela decisão 12. O diário precisa de versões, menções, lixeira, exportação e backup como qualquer nota; duplicar o editor seria pior.
- **Diário e revisão em cúpula com papel**: descartada pela decisão 9. Reflexão individual não tem "leitor" nem "editor" de grupo; abrir isso criaria um dado que o dono não quer compartilhar e uma matriz de papéis sem uso até a 13.5.
- **Confiar no guarda de `pages.update`/`move`**: descartada. O caminho real de mover nota para cúpula é o vínculo com projeto, e o guarda precisava estar nele — foi o achado alto desta fase. Também foi descartado duplicar a checagem em cada serviço: o predicado é um só.
- **Semana pelo `settings.calendar.weekStartsOn`**: descartada. O calendário pode começar no domingo, mas a revisão e o foco precisam de uma semana estável, segunda a domingo, para a chave, o número ISO e a pendência serem os mesmos em qualquer configuração. A escolha está na 11.28 e foi aprovada com o protótipo.
- **`weekStartOf` no lembrete**: descartada. Com o dia configurado em segunda, a semana que começa não é a pendente; `pendingWeek` é a mesma regra da faixa da Início.
- **Geolocalização do navegador**: descartada pela decisão 7. A cidade é escolhida à mão; a posição exata não sai da máquina.
- **Buscar o Open-Meteo direto do navegador**: descartada. Exigiria abrir `connect-src` e a `img-src` para host externo, e o navegador mandaria a posição sem passar pelo interruptor nem pela fila.
- **Guardar o clima no banco sem cache**: descartada. Sem o cache de 1 h e o `stale`, a Início dependeria da rede a cada carga e o cartão sumiria quando o serviço oscilasse.
- **Cache de 50 buscas por usuário**: implementado como cache de processo com chave por usuário e teto global de 50 (SEG-10-04, aceito). Um teto por usuário fica para a 13.5, quando houver vários usuários reais.

## Consequências

- **Uma nota por dia e uma por semana, com a data fora do texto.** O ganho é o calendário, a revisão e o "Meu ano" sem abrir nota, e a nota com todos os recursos da fase 1; o preço é manter a linha e a página sincronizadas na abertura (religar quando a nota some) e nunca apagar a linha por causa da página.
- **O guarda único é a fronteira do "sempre pessoal".** Toda rota nova que mover nota precisa passar por `assertPageIsNotSpecial`; a importação tem a mesma lista em SQL. O teste da 6.7.2 é pelo caminho real e falha se o guarda cair; a prova antiga (só status 400 do schema) foi removida.
- **A semana fixa desalinha a revisão do calendário de quem começa no domingo.** É intencional e está dito no contrato e na tela; a pendência continua no fuso do usuário e o lembrete segue a mesma regra.
- **O clima é a única parte da Início que depende da rede.** O cartão some sem dado, mostra "atualizado há X" com dado velho e respeita o interruptor; o custo aceito é o cache de 50 buscas global (SEG-10-04).
- **A exportação leva o diário e as revisões em claro a pedido**, com a senha mestra, o mesmo risco aceito das fases 1–9; `weather_cache` fica fora. A importação recusa página especial em cúpula e corrige ligação órfã com aviso.
- **As divergências de contrato ficam registradas, não escondidas**, na 11.30 do contrato e em `docs/arquitetura.md`, "Início, busca, diário e revisão (fase 10)": `GET /reviews` exige `year` e `GET /journal` exige `month`; `settings.year.titles`; `ReviewSummary.previous`; `focusWeek` e `q` no `GET /tasks`; `myRole` no foco; pular semana concluída responde 409; o foco da semana seguinte é unido (teto de 50); `taskFocus.carryOver` removido; `weather_cache` fora da importação; a nota especial só vira de cúpula pelo vínculo de projeto; o total do "Meu ano" soma só por área; e o sino não foi observado no horário exato na QA.
