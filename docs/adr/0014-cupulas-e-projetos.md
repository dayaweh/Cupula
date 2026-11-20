# ADR 0014: Cúpula como espaço, nota pelo papel e área da vida por membro

Data: 19/11/2026. Estado: aceito.

## Contexto

A fase 6 traz Projetos para dentro do produto: cúpulas, status por tipo, projetos com marcos, tarefas, nota ligada, metas por tarefas, calendário e blocos de tempo. O app continua sendo de **um usuário**: `users` tem só nome de exibição, idioma e fuso, não há conta, e-mail, convite, chave por usuário nem servidor. Ao mesmo tempo, o produto foi pedido com cúpulas ("Casa", "Família") desde o começo, e o ADR 0006 (`docs/adr/0006-caminho-para-multiusuario.md`) já tinha listado "permissões por item para compartilhamento (dono, pode ver, pode editar)" como o que faltaria para virar multiusuário.

Quatro forças disputam o desenho:

- **Construir agora para um usuário, sem fechar a porta.** Se a cúpula nascer só como um agrupamento de tela, o dia em que houver uma segunda pessoa exigiria refazer o modelo de projeto, tarefa, nota e meta.
- **O que é compartilhado e o que é pessoal não é a mesma coisa.** A nota do projeto acompanha o trabalho e é lida por quem vê o projeto; a área da vida é organização íntima de cada pessoa e não pode vazar.
- **O papel precisa valer no servidor, não na tela.** Um `viewer` que só vê botões escondidos não é um `viewer`; a regra tem de estar no domínio, com 404 para quem não é membro e 403 para quem é membro sem o papel.
- **O compartilhamento real é outro produto.** Contas, verificação de e-mail, chave por usuário, HTTPS, hospedagem, LGPD e sincronização não cabem numa fase de Projetos.

O contrato da fase 6 fixa o resultado nas seções 2.1, 2.2, 2.4 e 6; as perguntas 1 a 7 da seção 11 foram decididas pelo dono em 19/11/2026. Este ADR registra as decisões estruturais que sobrevivem à fase, e o que fica explicitamente para depois.

## Decisão

### 1. A cúpula nasce como espaço no banco, com dono, membros e papéis

Mesmo com um usuário só, `cupolas` é uma entidade de primeira classe: dono em `cupolas.user_id`, linha em `cupola_members` com `role` (`owner`, `editor`, `viewer`), cúpula pessoal privada por pessoa e as demais criadas pelo dono. O papel vale para a **cúpula inteira**, não por projeto, e a cúpula pessoal do dono é sempre `owner`, mesmo que a linha de membro falte. É a primeira metade do item 5 do ADR 0006 saindo do papel: a permissão já existe e é aplicada no domínio; o que falta é a infraestrutura que leva outra pessoa até ela.

Toda pessoa nasce com a cúpula "Pessoal": na migração `0013` para o usuário existente, no `setup` para usuário novo e por `ensurePersonal` quando uma base restaurada vem sem ela. A semente é idempotente (`not exists` + `cupolas_personal_uq`), e a cúpula pessoal não aceita membro nem pode ser apagada.

As rotas de membro (`GET`, `PATCH` e `DELETE` de `cupolas/:id/members/:userId`) existem; a de convidar não, porque não há conta de outra pessoa para convidar. `addMember` mora no domínio, é usado por teste e importação e é a porta que a fase de multiusuário vai abrir para a tela.

### 2. O compartilhamento real fica numa fase própria, depois das áreas e antes de Auditoria/Tauri

Decidido pelo dono em **19/11/2026**: primeiro o app pessoal termina inteiro (Pessoas, Viagens, Quadro dos Sonhos, Início/busca/diário/revisão semanal, MCP/chat, Automações, módulos extras); depois entra a fase de **multiusuário**, como **13.5**, entre a 13 e a 14. A 14 audita e empacota uma arquitetura só, já sabendo se o Tauri conversa com um backend.

Fica para essa fase, sem reabrir a regra de projeto:

- contas, verificação de e-mail, recuperação de acesso, passkey/2FA e sessões por dispositivo;
- convite, notificação e entrada em cúpula pela tela;
- chave por usuário, envelope/KMS, armazenamento S3 e HTTPS;
- sincronização e LGPD;
- mover projeto entre cúpulas, com remapeamento de status por tipo e desfazer;
- busca indexada por cúpula e `[[ ]]` entre nota pessoal e nota de cúpula.

O que fica pronto agora é o que não depende de infraestrutura: o espaço, os papéis aplicados no domínio, a nota pelo papel, a área por membro e os testes com usuário sintético no mesmo banco.

### 3. Toda área futura diz se pode morar numa cúpula compartilhada

Cada contrato de fase, a partir da 7, responde explicitamente: **esta área pode morar numa cúpula compartilhada?** Se puder, diz por qual papel (leitura, escrita, dono) e o que é pessoal dentro dela; se não puder, diz por quê e em que fase isso muda. Na fase 6, só projetos (com tarefas, marcos e a nota ligada) moram numa cúpula; finanças, diário, hábitos e metas continuam pessoais.

A regra existe para o produto não chegar à fase 13.5 com áreas que fingem ser pessoais ou que compartilham por acidente, e para o modelo de ameaça ser desenhado uma vez.

### 4. A nota que acompanha o projeto é lida e escrita pelo papel

A nota do projeto é uma página da fase 1 que passa a ser **nota de cúpula**: `pages.cupola_id` preenchido, `pages.user_id` continua o **dono dos dados** (quem criou a página) e a autorização vem de `cupola_members`. Todo membro que vê o projeto lê a nota, inclusive `viewer`; `editor` e `owner` escrevem conteúdo, metadados, versões, anexos, capa e tags; só o `owner` move para a lixeira, restaura e apaga de vez. Não-membro e membro removido recebem **404**; membro sem o papel, **403**.

O criador da página não tem privilégio extra enquanto ela está na cúpula. As linhas filhas (`page_contents`, `page_versions`, `note_db_fields`, `note_db_rows`, `attachments`, `taggings`, `links`) continuam gravadas e lidas com o `user_id` do dono dos dados, nunca com o do membro que editou, e arquivo enviado com `pageId` também. O ator da edição fica na atividade. `resolvePageAccess` é a única porta de entrada dessas tabelas, inclusive para blocos de banco de dados, `/links` genérico, arquivos, tags, busca e exportação.

Vincular é ato de `editor`/`owner`: a página precisa ser pessoal, sem subpáginas e ainda não ligada a outro projeto; ao ligar, ela sai da árvore pessoal (`parent_id` nulo) e a revisão sobe. Desvincular ou apagar o projeto devolve a nota ao estado pessoal sem apagar conteúdo, versões, anexos ou links; o desfazer religa, e se a nota já foi ligada a outro projeto nesse meio-tempo o desfazer responde 409. Listas pessoais não mostram nota de cúpula, e `[[ ]]` de nota de cúpula só resolve notas da mesma cúpula.

### 5. A área da vida do projeto é de cada membro

Não existe `life_area_id` no projeto. `project_member_areas` guarda uma linha por `(projeto, membro)` com a área daquele membro; cada um escolhe a sua, inclusive `viewer`, porque é organização pessoal. Card, detalhe e filtro mostram só a área de quem pediu, `PUT /projects/:id/area` grava apenas a linha do requester e ninguém lê nem muda a área do outro. Apagar a área limpa só as associações do dono dela, e remover um membro apaga as dele.

A Roda da Vida continua individual e manual; não há nota calculada por projeto. Um painel por área (quantos projetos, tarefas e prazos) é da fase 10, com a Início e a revisão semanal.

### 6. O desfazer revalida o papel e o destino

Retratos novos (projeto, status, marco, área, cúpula, remoção de membro e nota) restauram por id, e por isso passam por `assertUndoDestination` antes de qualquer escrita: o ator precisa do papel atual na cúpula de destino e o destino tem de continuar coerente com o retrato. Papel revogado, cúpula apagada, projeto/status que sumiu, tarefa que já foi para outra cúpula e nota religada viram **409**, e nada é restaurado pela metade. É a condição para o desfazer não virar um caminho de escrita em cúpula de que a pessoa não é mais membro.

## Alternativas consideradas

- **Cúpula só na interface, com `user_id` em tudo** (adiada para quando houvesse multiusuário): descartada. Seria o caminho mais curto hoje e o mais caro depois: projeto, tarefa, nota e meta teriam de ganhar cúpula, papel e migração de dados na fase 13.5, com o produto já cheio de telas.
- **Projeto como dono único, sem cúpula** (só o criador vê): descartada. Não permitiria "Casa" e "Família" nem o compartilhamento futuro sem trocar o modelo; a cúpula é a unidade que o produto pediu desde o começo.
- **Papel por projeto, não por cúpula**: descartada. Duplicaria a matriz em cada projeto e criaria combinações sem sentido ("editor no projeto A, viewer no B" da mesma cúpula). O papel da cúpula é simples de explicar e de testar.
- **Compartilhamento real nesta fase** (contas, convite, servidor, chave por usuário): descartada pelo dono (pergunta 1). É outro produto, com LGPD, hospedagem e sincronização; fazer antes da 14 obrigaria a desenhar o modelo de ameaça e o empacotamento do Tauri duas vezes.
- **Compartilhamento depois da 14**: descartada. A 14 auditaria e empacotaria uma arquitetura que mudaria logo em seguida; a 13.5 antes deixa o Tauri nascer sabendo se conversa com um backend.
- **Nota privada do criador** (só quem criou a nota lê): descartada. A nota é conteúdo do projeto, não um diário; um projeto compartilhado com uma nota que só o criador lê obrigaria a duplicar a nota ou a esconder metade do trabalho. Quem lê o projeto lê a nota; quem edita o projeto edita a nota.
- **Nota pertencendo à cúpula** (`pages.user_id` = dono da cúpula): descartada. As linhas filhas, os índices e o isolamento da fase 1 partem de `pages.user_id`; trocar o dono dos dados exigiria migrar conteúdo, versões, anexos, tags e links e misturar os dados de duas pessoas. O dono dos dados continua sendo quem criou a página, e o acesso vem de fora.
- **`life_area_id` no projeto**: descartada. A área é preferência pessoal; uma coluna no projeto faria a escolha de um membro aparecer para os outros e criaria uma disputa silenciosa. Uma linha por membro é o desenho mais simples que respeita "cada membro".
- **Mover projeto entre cúpulas nesta fase**: descartada pelo dono (pergunta 2). O status é da cúpula e mover exigiria remapear status por tipo e desfazer; criar na cúpula certa desde o início evita um diálogo confuso. Entra na fase de multiusuário.
- **Uma tabela por área para compartilhamento** (projetos, finanças, diário com o mesmo desenho de membros): descartada por enquanto. Só projetos moram em cúpula nesta fase; as outras áreas continuam pessoais e decidirão na própria fase se e como participar (decisão 3).

## Consequências

- **O modelo de projeto já é o de multiusuário.** Cúpula, membros, papéis, nota e área por membro existem agora; a fase 13.5 troca autenticação, chave, armazenamento e transporte, não a regra de projeto. O preço é carregar tabelas e checagens que, com um usuário só, quase sempre respondem `owner`.
- **A autorização é uma porta só.** `resolveAccess`/`requireCupola` no projeto e `resolvePageAccess` na página concentram 404/403; qualquer serviço novo que leia projeto ou página precisa passar por elas. O preço é que a fase ganhou uma dependência transversal, e a auditoria mostrou o que acontece quando um filho da nota fica de fora (SEG-6-01 a 04).
- **A nota compartilhada não mistura donos de dados.** `pages.user_id` e as linhas filhas continuam de quem criou; o membro entra como ator. O preço é que a busca e o `[[ ]]` de outro membro ainda não acham a nota e o projeto alheio — limitação aceita até a fase 13.5.
- **A área da vida não é conteúdo do projeto.** Ninguém vê a área do outro, e remover membro ou apagar área limpa só as linhas daquela pessoa. O preço é uma tabela de ligação a mais e uma consulta por membro no card/filtro.
- **O desfazer ficou mais caro e mais seguro.** Cada retrato novo resolve a cúpula e o papel de destino antes de restaurar; um desfazer legítimo depois de uma mudança de papel responde 409 em vez de restaurar. É o comportamento desejado numa cúpula compartilhada, e é testado com usuário sintético.
- **O roteiro ganhou uma fase.** O produto pessoal termina na 13; a 13.5 abre o compartilhamento; a 14 audita e empacota. Toda fase entre a 7 e a 13 diz no contrato se a área pode morar numa cúpula compartilhada, e o `PROGRESSO.md` registra a regra.
- **As divergências de contrato ficam registradas, não escondidas:** a visão de `/projetos` virou caminho com redirecionamento de `?vista=`, os filhos da nota só passaram inteiros pelo resolvedor depois da auditoria, e a visão Tarefas e o cartão da Início estão fora das metas de tempo do 9.5. Todas estão em `docs/arquitetura.md`, "Projetos (fase 6)".
