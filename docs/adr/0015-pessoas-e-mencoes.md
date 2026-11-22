# ADR 0015: Pessoas sempre pessoais e menção como vínculo

Data: 21/11/2026. Estado: aceito.

## Contexto

A fase 7 traz Pessoas para dentro do produto: um CRM pessoal com nome, foto, aniversário, datas, e-mails, telefones, redes, empresa, cargo, "como nos conhecemos", área da vida, tags, círculos, interações, cadência de contato, nota ligada, vCard e menção `@pessoa` nas notas. O app continua sendo de **um usuário**: não há conta, e-mail, convite nem chave por usuário, e a cúpula da fase 6 existe no banco e no domínio, mas o compartilhamento real é da fase 13.5.

Quatro forças disputam o desenho:

- **O dado é de terceiro.** Nome, telefone, e-mail, aniversário e foto são de alguém que não usa o app e não consentiu com o compartilhamento. A LGPD trata contato de terceiro com cuidado: compartilhar exige consentimento, finalidade e retenção desenhadas, não um papel `viewer`.
- **Cada membro tem a própria relação com a pessoa.** O que o dono sabe de Helena não é o que a cúpula "Casa" deve ver; "mãe de", "trabalha com" e histórico de encontros são contextos de quem os anotou.
- **A menção atravessa duas áreas.** O `@pessoa` vive no documento da nota (fase 1) e aponta para uma pessoa; sem um vínculo explícito, a aba "Notas e menções", o diálogo de exclusão e o desfazer não têm o que consultar nem o que restaurar.
- **O grafo de pessoas é uma tentação cara.** Relações entre pessoas ("mãe de", "trabalha com") parecem o passo natural de um CRM, mas criam um modelo de grafo, consentimento e leitura que o produto não pediu.

O contrato da fase 7 fixa o resultado nas seções 2.7, 2.13 e 6; as 14 decisões do dono de 21/11/2026 estão na seção 11, e os ajustes da construção na 11.1. Este ADR registra as decisões estruturais que sobrevivem à fase.

## Decisão

### 1. Pessoas é sempre pessoal nesta fase: a resposta é não

A pergunta que o ADR 0014, decisão 3, obriga todo contrato a responder — **esta área pode morar numa cúpula compartilhada?** — tem resposta explícita **não**. As 11 tabelas nascem com `user_id`, toda leitura e escrita passa por `scoped(user_id)`, e não há `cupola_id`, papel, membro nem rota de cúpula para pessoa, interação, data, círculo, foto, nota ligada ou menção. Id de outro dono responde **404**, nunca 403, porque não existe papel que dê acesso.

O que continua pessoal é tudo: pessoa, foto, interações, datas, círculos, cadência, nota ligada e menções. Tags e área da vida são as do dono, como sempre. Apagar a pessoa é exclusão lógica com desfazer; os dados saem de toda leitura (lista, busca, calendário, sino, menções), mas continuam no banco cifrado e nas exportações/backups já feitos até a rotação.

A fase **13.5** reavalia uma "agenda de contatos da cúpula" (quem da casa conhece quem, com consentimento e papel), sem reabrir o modelo de pessoa desta fase. Até lá, nenhuma tela promete compartilhamento e nenhuma rota aceita cúpula.

### 2. A menção é um vínculo em `links`, com `relation = 'mentions'`

O editor ganha o nó inline `personMention` (`personId` UUID e `name` de uma linha), mas a menção **não** vira tabela própria nem campo da página: ela é uma linha de `links` com `source_type = 'page'`, `source_id = pageId`, `target_type = 'person'`, `target_id = personId`, `relation = 'mentions'` e `meta = { name }`. O único `links_source_target_relation_uq` já impede menção repetida, e o desfazer genérico já sabe desligar e religar a linha.

- **Reconciliar, não confiar no documento.** `saveContent` valida o nó inteiro e chama `reconcilePersonMentions` na mesma transação do conteúdo e da revisão; `page-versions.restore` chama de novo depois de restaurar o documento. A reconciliação resolve pessoa viva do mesmo dono e faz upsert/soft-delete; id desconhecido, morto ou de outro dono não gera link.
- **Pessoa apagada vira texto.** O nó fica no documento com `attrs.name` e renderiza como texto simples; a nota continua salvando, porque o servidor não distingue "apagada" de "id desconhecido" e recusar travaria a edição. O desfazer da exclusão religa o vínculo e o chip volta.
- **A menção só nasce em nota pessoal.** Nota de cúpula é conteúdo compartilhado e o nome de uma pessoa é dado de terceiro: menção em nota de cúpula é recusada (400) e o gatilho não aparece. É a leitura mais conservadora da decisão 11.
- **A menção não é backlink de página.** `page-links.ts` não muda: a resolução de `[[ ]]` filtra `target_type = 'page'` e nunca enxerga pessoa; o vínculo de menção não aparece no grafo nem na lista de backlinks. Só `relation = 'mentions'` conta para a aba "Notas e menções"; um vínculo `related` criado pela rota genérica não vira menção.
- **A rota genérica não cria menção de pessoa.** `POST /links` recusa `relation: 'mentions'` quando uma das pontas é pessoa (400 `validation_error`); `related` e `mentions` entre páginas continuam aceitos. A menção de pessoa nasce só pelo conteúdo da nota.

### 3. Não há relação entre pessoas, agora nem em fase futura

"Não entra" do contrato, decisão 2 do dono: o app não guarda "mãe de", "trabalha com" nem grafo de pessoas. Não é adiado para uma fase futura — o contrato não cita relações nem as põe em "Ideias futuras". O contexto de uma pessoa mora na nota ligada, que é texto do dono, não um modelo de grafo.

### 4. O desfazer revalida o destino da pessoa e das listas

Apagar pessoa grava um retrato agregado (pessoa, filhos, interações, vínculos de evento e tarefa, links de menção, `page_id` e `photo_file_id`) e o desfazer restaura pelos ids originais, com `assertUndoDestination` antes de qualquer escrita: a nota tem de continuar pessoal, viva e sem outra pessoa; a área, os círculos, as tags e a página precisam continuar do mesmo dono. Destino incoerente responde **409** e nada é restaurado pela metade (regra do ADR 0014).

Editar pessoa também grava retrato agregado (`personEditUndo`): a linha de `people`, e-mails, telefones, redes, datas, `taggings` e `person_circles`. Sem ele, o "Desfazer" da Atividade devolvia o nome e a área e deixava o telefone apagado (REV-7-01).

### 5. Nada de Pessoas sai do cofre

Aniversário, data e interação nunca entram em evento; participantes nunca viram convidados — o envio ao Google monta o corpo sem `attendees` e ignora `personIds`, e importar do Google não cria pessoa nem vínculo. Nenhum provedor de IA recebe Pessoas nesta fase; a regra para a fase 11 (MCP/chat) é explícita: pessoa, interação, aniversário, telefone e foto ficam fora do contexto por padrão, com opt-in por item. Nenhum nome, e-mail, telefone, nota ou caminho de foto vai para o log.

## Alternativas consideradas

- **Pessoa com `cupola_id` e papel por membro**: descartada. Compartilhar contato de terceiro exige consentimento, finalidade e retenção, não um papel de leitura; além disso, cada membro tem a própria relação com a pessoa e o modelo misturaria duas leituras do mesmo dado. Fica para a 13.5, se o produto pedir.
- **Cúpula só de leitura para contatos**: descartada pelo mesmo motivo. "Só ver" continua sendo compartilhar dado de quem não consentiu, e a cúpula "Casa" não é o lugar da agenda pessoal de contatos.
- **Menção como tabela `person_mentions`**: descartada. `links` já tem o único por origem/destino/relação, o desfazer e o índice por destino; uma tabela nova duplicaria a regra e obrigaria a ensinar o desfazer e a exportação a conhecê-la.
- **Menção como backlink de página (`page-links.ts`)**: descartada. A resolução de `[[ ]]` e o grafo são de página para página; ensiná-los a ver pessoa misturaria duas classes de vínculo e faria a menção aparecer como link de nota. `page-links.ts` ficou sem mudança, e o teste prende isso.
- **Menção em nota de cúpula, resolvendo só o nome**: descartada. A nota é compartilhada e o nome é dado de terceiro; o 400 é a leitura conservadora e está registrada em R4. O caminho para a 13.5 é desenhar consentimento e papel, não afrouxar a nota.
- **Relações entre pessoas (grafo de "mãe de", "trabalha com")**: descartada pelo dono (decisão 2). Seria um modelo de grafo, leitura e consentimento que o produto não pediu, e a nota ligada já guarda o contexto em texto.
- **Unicidade global de e-mail e telefone para deduplicar**: descartada. Duas pessoas podem compartilhar e-mail ou telefone (casal, família); a chave normalizada serve para busca e para marcar duplicado **na importação**, onde o dono decide "pular" ou "criar mesmo assim".
- **Pessoa como conta de usuário**: descartada. A pessoa é contato dentro do app do dono; não faz login, não recebe convite e não existe fora do cofre.

## Consequências

- **O modelo de pessoa não finge ser compartilhado.** Cúpula, papel e membro não existem em Pessoas; a fase 13.5 decide se cria uma agenda de contatos da cúpula em cima deste modelo, sem migrar dado de terceiro para uma cúpula por acidente.
- **O preço é funcional.** O dono não consegue colocar os contatos da família numa cúpula compartilhada nem achar a pessoa pelo Ctrl+K de outro membro; a saída hoje é a exportação `.vcf`, local e a pedido. É a mesma classe de limitação das finanças, do diário e dos hábitos.
- **A menção ficou barata e reversível.** Um único vínculo em `links`, reconciliado numa transação, com o chip repintado pelo `liveOptions` (até 500 ids por nota) e o desfazer religando. O preço é que toda gravação de nota pessoal reconcilia, e a nota com id morto continua salvando com texto no lugar do chip.
- **O desfazer ficou maior e mais seguro.** Pessoa e edição têm retrato agregado; um desfazer legítimo depois de a nota ter sido ligada a outra pessoa, de a área ter sido apagada ou de o círculo ter mudado responde 409 em vez de restaurar pela metade.
- **O dado de terceiro fica confinado.** Minimização (sem senha, endereço, documento, dado bancário ou campo livre), confinamento (`user_id` + cofre cifrado + foto em AES-256-GCM) e exclusão lógica com desfazer. O que sobra, registrado no `SECURITY.md`, é o dado em backups/exportações até a rotação e a ausência de um fluxo de consentimento do titular — que só faria sentido se a 13.5 abrisse contatos para a cúpula.
- **As divergências de contrato ficam registradas, não escondidas:** os tetos de lista e campo respondem 400 pelo zod (só os de serviço dão 409), a foto do vCard acima de 5 MiB entra sem foto com `too_large`, o `invalid_value` entrou na lista de erros, o lote já desfeito responde 404, o `limit` do autocomplete precisa de `z.coerce`, a tarefa de projeto em cúpula só mostra pessoas ao dono, o `NOTE` do vCard só sai na exportação, a tela de importar/exportar entrou na seção 7 e o `remindDaysBefore` entrou no detalhe. Todas estão na 11.1 do contrato e em `docs/arquitetura.md`, "Pessoas (fase 7)".
