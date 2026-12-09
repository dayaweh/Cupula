# ADR 0019: Servidor MCP local e aprovação na tela

Data: 09/12/2026. Estado: aceito. A fase 11 segue em fechamento até o QA.

## Contexto

A decisão 22 (04/12/2026) tirou da Cúpula a IA própria e o chat. A Cúpula passa a entrar na IA que o usuário já usa, como o Claude Code ou o Claude Desktop. Assinaturas de chat não dão chave de API para outro app usar o modelo, então o caminho é a Cúpula virar um conjunto de ferramentas que o cliente de IA chama, e não o contrário. Substitui a decisão 3.

Essa escolha traz quatro forças que a decisão precisa resolver:

- **O conteúdo da Cúpula pode trazer instrução escondida.** Uma nota, uma tarefa ou um evento pode conter um texto que tenta fazer a IA apagar ou vazar dados. Não há defesa completa contra injeção de prompt. O desenho precisa limitar o estrago, e não depender de o modelo obedecer ou não.
- **O app é local e privado.** Os dados ficam cifrados nesta máquina. A IA só deve alcançar a Cúpula com o cofre aberto e o dono por perto, e o token que dá esse acesso precisa poder ser revogado na hora.
- **Cada cliente é um canal separado.** Claude Code e Claude Desktop são programas diferentes, com configurações guardadas em arquivos de terceiros. Um token vazado num desses arquivos não pode dar acesso irrestrito.
- **O MCP do Claude Desktop só alcança programas locais por stdio.** Conectores remotos saem da nuvem da Anthropic. O Claude Code conecta por HTTP local com cabeçalho `Authorization`. O ChatGPT exige endereço público com HTTPS, e fica fora desta fase.

O contrato da fase 11 (`docs/contratos/fase-11.md`, aceito em 05/12/2026) fixa o resultado nas seções 1, 2, 3, 5, 6 e 9. Este ADR registra as decisões estruturais que sobrevivem à fase. A divergência entre contrato e código fica em `docs/arquitetura.md`, "Servidor MCP (fase 11)".

## Decisão

### 1. Servidor MCP local, com ferramentas sobre os serviços existentes

- O servidor é a rota `POST /mcp`, no próprio servidor da Cúpula, no transporte Streamable HTTP do SDK oficial (`@modelcontextprotocol/sdk`, versão fixa). A rota roda sem estado de sessão: cada requisição traz o token, e o servidor não guarda `Mcp-Session-Id`. `GET` e `DELETE` respondem 405.
- Uma ponte stdio (`scripts/mcp-ponte.ts`, `npm run mcp`) existe para o Claude Desktop, que só fala stdio. Ela só repassa cada mensagem à rota com o token no cabeçalho.
- As ferramentas são uma camada fina sobre os serviços de domínio que já existem. Elas chamam os mesmos serviços da interface, com `actor_type = 'mcp'` e o id do cliente como ator, e nunca gravam no banco por fora dos serviços (ADR 0004).
- Só há ferramentas. Não há `resources`, `prompts`, notificações do servidor ao cliente nem OAuth.

### 2. Token por cliente, guardado como SHA-256

- Cada cliente tem um token `cmcp_` seguido de 32 bytes aleatórios em base64url. O token aparece **uma vez**, na criação. O banco guarda só o SHA-256, com índice único, e a autenticação procura pelo hash, sem comparar token em texto.
- O token vai só no cabeçalho `Authorization: Bearer`. Token em query string é recusado. Falha de autenticação responde `401` sem dizer se o token existe.
- O token não expira. Revogar é imediato. O último uso é gravado no máximo uma vez por minuto, para o dono ver se um cliente ainda está ativo.
- Até 10 clientes ativos por usuário. Criar cliente e liberar a escrita pedem a senha mestra, porque são os dois passos que aumentam o poder da IA.

### 3. Escopo por cliente: `read` por padrão, `write` por escolha

- Todo cliente nasce com escopo `read`. Ele lê, mas não escreve e não gera pedido de aprovação.
- O escopo `write` é ligado por cliente, com senha mestra. Só clientes `write` veem as ferramentas de escrita na lista.
- Um cliente `read` que tenta chamar uma ferramenta de escrita recebe `-32006` e a tentativa fica no registro de acesso.

### 4. Portão por módulo, por cúpula e por papel

Cada chamada passa por um portão antes de chegar à ferramenta (`packages/domain/src/services/mcp-gate.ts`):

- **Cofre e sessão:** com o cofre selado, `-32001`. Com o cofre aberto e todas as sessões do dono bloqueadas ou vencidas, `-32002`. O portão pergunta ao cofre com `Vault.hasUsableSession`, que não renova sessão nem grava `locked_at`. Chamada MCP não toca `last_seen_at`.
- **Interruptores:** o geral "IA conectada" começa desligado, e os módulos seguem a regra da decisão do dono. Finanças, Pessoas e Diário/Revisão só se ligam por escolha explícita. O interruptor de módulo vale também **por id**: nota de diário, de revisão, de pessoa, de viagem ou de sonho é recusada com o módulo dono desligado, e subpáginas são verificadas subindo pelas páginas de cima.
- **Pessoas:** com o módulo desligado, menções e participantes saem como "[pessoa]", sem nome nem id.
- **Papel:** a IA age com o papel **do dono do token** e nunca acima dele. Numa cúpula em que o dono é leitor, as escritas recusam. Quem não é membro não vê o item (`-32007`, o equivalente ao `404` das rotas).
- **Diário e revisão:** continuam sempre pessoais (ADR 0018). Clientes, pedidos e registro de acesso também são sempre pessoais: nenhum membro de cúpula vê os de outro.
- **Limite por minuto:** 120 chamadas por cliente. `tools/list` conta no mesmo limite.

### 5. Apagar e mandar para fora só com aprovação na tela

- Apagar nota, apagar tarefa e apagar evento, além de criar ou editar evento em calendário ligado ao Google, não executam na hora. A ferramenta cria um **pedido** (`mcp_approvals`) e responde "aguardando aprovação" com o id.
- O pedido aparece no sino e na tela `/ia/pedidos`, com aprovar e recusar. Expira em 24 horas. Um job marca os vencidos a cada 5 minutos, e a aprovação também confere o prazo, para que um pedido vencido não execute mesmo antes do job.
- A aprovação é uma transição atômica (`UPDATE ... WHERE status = 'pending' AND expires_at > agora`). Clique duplo executa uma vez só.
- A execução acontece na hora da aprovação, com o papel **atual** do dono, e confere o item. Ela também falha se o cliente foi revogado ou rebaixado para leitura depois do pedido, ou se a IA ou o módulo foram desligados (`approvals-exec.ts`). Se o `updated_at` mudou desde o pedido, se o número de subtarefas mudou ou se o item sumiu, o pedido vira `failed` com o motivo, e nada é apagado.
- `apagar_nota` manda à lixeira e é recusado quando alguma página viva abaixo dela está protegida, porque a lixeira leva a árvore inteira.
- `apagar_evento` só vale para evento simples ou para uma ocorrência de série. Série inteira e "daqui para frente" ficam fora do MCP.
- `consultar_pedido` diz à IA o que aconteceu com o pedido, sem repetir o conteúdo.

### 6. A prévia mostra tudo o que vai ao Google

- Para criar ou editar evento, a prévia (`packages/domain/src/mcp/approval-preview.ts`) mostra o evento resultante inteiro: título, calendário (com "(Google)" quando for o caso), início, fim, dia inteiro, fuso, local, descrição, repetição e lembretes. Os campos que mudaram recebem o selo "novo".
- Numa ocorrência de série, a prévia parte da ocorrência pedida, com a exceção já existente aplicada. Repetição, lembretes ou troca de calendário numa ocorrência são recusados já no pedido.
- A prévia não cria dado novo: ela só mostra o que o pedido e o serviço fariam.

### 7. Texto invisível é recusado; um canal residual fica aceito

- Em `criar_evento` e `editar_evento`, título, descrição e local recusam caracteres de controle e de formatação (`-32602`, "O texto tem caracteres invisíveis."), com exceção de quebra de linha e tabulação. Notas, tarefas, diário e lançamentos não passam por essa checagem.
- Caracteres invisíveis que compõem texto legítimo continuam permitidos: ZWJ entre pictogramas, ZWNJ e hífen suave entre letras, e as bandeiras exatas de Inglaterra, Escócia e País de Gales. Qualquer outra sequência de tags é recusada.
- No que vai ao Google, sobram ZWNJ e hífen suave entre letras e ZWJ entre pictogramas. Nos textos de notas, tarefas, diário e lançamentos, nenhum caractere invisível é recusado. A capacidade desse canal não foi medida.
- Esse é um limite aceito, não uma defesa completa (ver "Riscos aceitos").

### 8. Limites e contagem de falhas por token

- Textos: 8.000 caracteres por nota com aviso de corte; 64 KiB por escrita; um item criado por chamada; 50 itens por resposta; 256 KiB de corpo na rota; 20 pedidos pendentes por cliente.
- Falhas de autenticação são contadas **por token**, pelo SHA-256 (nunca pelo token cru). Mais de 20 falhas por minuto com o mesmo token respondem `429` por um minuto só para aquele token. Requisições sem token ou com token na URL dividem uma chave anônima. Mais de 200 falhas somadas por minuto respondem `429` para todos por um minuto, com uma exceção: um token que autenticou nos últimos 10 minutos continua passando durante esse bloqueio geral. Sem ela, 201 tokens falsos por minuto deixariam o dono fora para sempre.
- Ajuste decidido pelo dono em 08/12/2026: antes, 20 falhas de qualquer origem bloqueavam também o token legítimo.

### 9. Registro: leitura, recusa e falha; escrita vai para a Atividade

- Toda escrita bem-sucedida entra no `activity_log` como "MCP · nome do cliente", com o desfazer que já existe.
- O `mcp_access_log` guarda leituras, recusas e falhas, sem conteúdo: ferramenta, tipo e ids lidos, e o resultado. Escrita bem-sucedida não entra nele. Purga depois de 90 dias.
- O `mcp_clients`, o `mcp_approvals` e o `mcp_access_log` ficam **fora da exportação em claro**, como o token do Google. Entram no backup cifrado. Importar numa pasta nova começa sem clientes, pedidos nem registro.

## Alternativas consideradas

- **Chat próprio da Cúpula com modelo embutido.** Descartada pela decisão 22. O dono ainda não escolheu entre modelo pago e aberto, e a escolha deixaria de existir; também não há chave de API, custo nem teto de gasto para manter.
- **Chave de API de um provedor, guardada no app.** Descartada: transforma a Cúpula em cliente de um serviço pago e cria um segredo a mais para proteger, sem ganho sobre o que o cliente de IA do usuário já faz.
- **OAuth agora.** Descartada para esta fase. Exige um endereço público com HTTPS ou um fluxo de autorização local que os clientes atuais não completam bem. Fica para a fase 14, com o MCP online.
- **Reescrever nota inteira pela IA.** Descartada: é o caso mais fácil de perder texto por injeção, e o desfazer não cobre bem a edição em bloco. A IA só acrescenta e renomeia.

## Consequências

- **O dono controla o que a IA alcança, por área, por cliente e por tipo de ação.** O preço é uma lista de interruptores e de pedidos para olhar, e a tela de Atividade para conferir.
- **Apagar e mandar para fora são lentos de propósito.** Um pedido de 24 horas pode esperar. Quem está com a IA pode consultar o estado com `consultar_pedido`.
- **A segurança depende do portão, não do modelo.** Um texto malicioso pode fazer a IA pedir uma exclusão, mas a exclusão só acontece se o dono aprovar, com o item conferido no momento da aprovação.
- **O token em arquivo de configuração de terceiros fica em claro no disco do usuário.** Por isso o padrão é só leitura, e o token pode ser revogado na hora. A ponte aceita um arquivo de token para não deixar o token no JSON do Claude Desktop.
- **Restaurar um backup traz de volta os clientes e os tokens daquele momento.** Um token revogado depois do backup volta a funcionar, até ser revogado de novo. Quem restaura precisa revisar os clientes em **Configurações › IA conectada** e revogar o que não deve existir.
- **A Cúpula fica sem chat próprio nesta fase.** A IA própria, com RAG, vem na fase 11.5, e depois na fase 15 como agente com as mesmas ferramentas.
- **A decisão 25 troca o transporte.** Quando a Cúpula virar site com contas (fase 12, e o MCP online com OAuth na fase 14), o transporte local e o token fixo deixam de ser o único caminho. O portão, os pedidos e as regras de papel continuam, e precisam ser testados de novo sobre o novo transporte.

## Riscos aceitos

- **Canal invisível de baixa capacidade.** No que vai ao Google, sobram caracteres de formatação (ZWNJ e hífen suave entre letras, ZWJ entre pictogramas) que permitem guardar uma pequena quantidade de informação oculta. Nos textos locais não há checagem. A capacidade não foi medida. Recusar todo caractere de formatação evitaria o canal, mas quebraria textos legítimos em português e emoji compostos.
- **Injeção de prompt sem solução completa.** O desenho limita o estrago: escrita desfazível, nada destrutivo sem aprovação na tela, nada sensível exposto, conteúdo sempre marcado como dado nas respostas. Um modelo que obedeça a uma nota maliciosa continua podendo pedir, mas não consegue executar.
- **Restauração de backup antigo** traz de volta tokens que tinham sido revogados depois daquele backup. Quem restaura precisa revogar de novo os clientes que não devem existir (ver Consequências).
- **Campos e texto livre.** A garantia de que telefone, e-mail, foto e interações de Pessoas não saem vale para os campos. A IA lê apelido, "como nos conhecemos" e o título da nota da pessoa; um telefone escrito à mão nesses campos ou numa nota sai como o resto do texto quando os módulos correspondentes estão ligados.
