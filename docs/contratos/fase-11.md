# Contrato da fase 11: servidor MCP

Status: **aceito pelo dono em 05/12/2026**. As decisões da entrevista estão na seção 11.1 e as 14 escolhas do contrato, aceitas no mesmo dia, na 11.2. Nada aqui se reabre sem o dono.

Fontes:

- **Pedido original:** "MCP e chat" do roteiro, reduzido a **só MCP** pela decisão 22 do `PROGRESSO.md` (04/12/2026), que substitui a decisão 3.
- **Decisões do `PROGRESSO.md`:** 2 (servidor só em `127.0.0.1`), 10 (áreas integradas), 19 (todo contrato responde à pergunta da cúpula) e 22 (fase 11 só com MCP).
- **ADRs:** 0004 (interface, API, MCP e agendador chamam os mesmos serviços de domínio), 0014 (cúpulas e papéis), 0015 (pessoas: dados de terceiros fora do contexto por padrão) e 0018 (diário e revisão sempre pessoais).
- **`SECURITY.md`:** linhas "Prompt injection pela IA conectada (MCP)" e "Vazamento para a IA".
- **Pendências de contratos anteriores:** fase 2 (linguagem natural é coisa de agente, não do servidor) e fase 7 (pessoa, interação, aniversário, telefone e foto fora do contexto da IA por padrão).
- **Pesquisa de 04/12/2026:** o Claude Code conecta por HTTP local com cabeçalho `Authorization`; o Claude Desktop alcança servidor local só por stdio (os conectores remotos saem da nuvem da Anthropic); o ChatGPT exige endereço público com HTTPS. A especificação do MCP deixa a autorização opcional e permite token fixo em servidor local.

## 1. Escopo e critério de pronto

Entra:

- **Camada de ferramentas** em `packages/domain`: cada ferramenta chama os serviços de domínio que já existem, com `actor_type = 'mcp'` e o id do cliente como ator, e nunca escreve no banco por fora deles (ADR 0004).
- **Servidor MCP** na rota `POST /mcp` do próprio servidor (Streamable HTTP, sem SSE de servidor para cliente nesta fase), autenticado por token fixo por cliente.
- **Ponte stdio** `npm run mcp` (`scripts/mcp-ponte.ts`): o Claude Desktop a inicia, ela lê o token de `CUPULA_MCP_TOKEN` e repassa cada mensagem à rota `/mcp`.
- **Clientes MCP** (Configurações › IA):
  - criar com nome, ver o token **uma vez só**, revogar e ver o último uso;
  - cada cliente nasce **só com leitura**; a escrita é ligada por cliente;
  - até 10 clientes ativos por usuário.
- **Interruptores:**
  - um interruptor geral "IA conectada", **desligado** no cofre novo e nos cofres que já existem;
  - um interruptor por módulo. Ao ligar o geral, ficam ligados Notas, Tarefas e Projetos, Agenda e lembretes, Metas e Hábitos, Viagens e Quadro dos Sonhos; **Finanças, Pessoas e Diário/Revisão continuam desligados** até o dono ligar cada um.
- **Ferramentas de leitura** em todas as áreas ligadas: buscar, listar e ler (seção 2.4).
- **Ferramentas de escrita** só no núcleo do dia a dia: Notas, Tarefas e Projetos, Agenda e lembretes, marcar Hábito, Diário de hoje e lançamento simples em Finanças (seção 2.5). Viagens, Sonhos, Metas, Pessoas e Revisão ficam só leitura.
- **Aprovação na tela da Cúpula** para apagar ou mandar dado para fora (evento em calendário ligado ao Google):
  - a ferramenta responde "aguardando aprovação" com o id do pedido;
  - o pedido aparece no **sino** e na tela **`/ia/pedidos`**, com aprovar e recusar;
  - expira em 24 horas;
  - a ferramenta `consultar_pedido` diz à IA o que aconteceu.
- **Registro:**
  - toda escrita entra no `activity_log` como "MCP · nome do cliente", com o desfazer que já existe;
  - toda leitura entra no registro de acesso da IA (`mcp_access_log`), sem conteúdo: ferramenta, tipo e ids lidos;
  - tela **`/ia/atividade`** com escritas, leituras e pedidos por cliente.
- **Limites:** 120 chamadas por minuto por cliente; até 50 itens por resposta; texto de nota cortado em 8.000 caracteres por item, com aviso de corte; corpo da requisição até 256 KiB; um item criado por chamada; texto escrito até 64 KiB por chamada.
- **O MCP segue o bloqueio do app:** só responde com o cofre aberto e pelo menos uma sessão do dono do token desbloqueada e válida. Chamada MCP não renova a sessão.

Não entra: chat ou modelo próprio da Cúpula; embeddings e transcrição; ChatGPT e qualquer cliente que exija endereço público; OAuth; recursos (`resources`) e prompts do MCP; notificações do servidor ao cliente (SSE); escrita em Viagens, Sonhos, Metas, Pessoas e Revisão; anexos e imagens pelo MCP; mexer em senha, cofre, backup, exportação, importação, restauração, Google, clientes MCP e configurações de segurança pelo MCP.

**Critério de pronto:**

- o Claude Code conectado por HTTP e o Claude Desktop conectado pela ponte conseguem buscar, ler, criar uma nota e uma tarefa, e pedir para apagar uma tarefa, com o pedido aprovado na tela;
- telas em 1280 e 360 px, claro e escuro, por teclado;
- testes de domínio, rota e tela em TDD nas costuras da seção 9.8;
- segurança, revisão, QA no Chrome e documentação;
- `npm run e2e` completo verde antes do push; CI verde.

## 2. Decisões

### 2.1 Transporte

- **HTTP:** `POST /mcp`, Streamable HTTP do SDK oficial em modo sem estado de sessão MCP (cada requisição traz o token; o servidor não guarda `Mcp-Session-Id`). `GET /mcp` e `DELETE /mcp` respondem 405.
- **Ponte stdio:** processo Node sem dependência além do SDK. Lê JSON-RPC da entrada padrão, faz `POST` em `CUPULA_MCP_URL` (padrão `http://127.0.0.1:4317/mcp`) com `Authorization: Bearer <CUPULA_MCP_TOKEN>` e escreve a resposta na saída padrão. Erros de conexão viram erro JSON-RPC legível ("A Cúpula não está rodando. Abra o app e tente de novo."). Logs só na saída de erro.
- O README traz os dois jeitos de conectar: `claude mcp add --transport http cupula http://127.0.0.1:4317/mcp --header "Authorization: Bearer ..."` e o trecho de `claude_desktop_config.json` com `node`, o caminho da ponte e o token em `env`.
- **Ajuste do fechamento (09/12/2026):** a ponte lê o endereço completo de `CUPULA_MCP_URL`, com o padrão `http://127.0.0.1:4317/mcp`. O texto anterior montava `http://127.0.0.1:<CUPULA_PORT>/mcp` e outra mensagem de erro; o código nunca fez isso. O diálogo "Conectar uma IA" monta a URL com a porta em uso. Quem muda `CUPULA_PORT` precisa definir `CUPULA_MCP_URL` também. A ponte aceita só `http`, os hosts `127.0.0.1` e `cupula.localhost` e o caminho `/mcp`.

### 2.2 Token por cliente

- Formato `cmcp_` + 32 bytes aleatórios em base64url. Mostrado uma vez, na criação; o banco guarda só o SHA-256.
- Sem prazo de validade; revogar é imediato. Guarda `last_used_at` (gravado no máximo uma vez por minuto).
- Só no cabeçalho `Authorization: Bearer`; token em query string é recusado. O servidor procura pelo SHA-256 indexado e nunca compara token em texto.
- Falhas de autenticação vão para o log do servidor (sem o token) e, acima de 20 por minuto **com o mesmo token**, a rota responde `429` por um minuto **só para aquele token** (a chave é o SHA-256 do token; requisições sem token ou com token na URL dividem uma chave). Acima de 200 falhas por minuto somadas, a rota responde `429` para todos por um minuto. (Ajuste do PR #40, decidido pelo dono em 08/12/2026: antes, 20 falhas bloqueavam todos, inclusive o token válido.) As rotas de descoberta OAuth (`/.well-known/oauth-*`) respondem `404` limpo, para o cliente mostrar "token inválido" em vez de tentar login.
- A ponte também aceita `CUPULA_MCP_TOKEN_FILE` (caminho de um arquivo com o token), para quem não quer o token no `claude_desktop_config.json`. O README avisa que `claude mcp add --header ...` grava o token no histórico do terminal e mostra como evitar.
- Escopo por cliente: `read` (padrão) ou `write`. Só cliente `write` tem ferramentas que geram pedido de aprovação; cliente `read` não escreve nem pede.

### 2.3 Bloqueio e cofre

- O `Vault` ganha `hasUsableSession(userId, now)`: percorre as sessões do usuário, descarta as que já têm `locked_at`, aplica a expiração absoluta e o bloqueio por inatividade (contando o `last_seen_at` em memória), **sem renovar nada nem gravar `locked_at`**. É a única porta do `mcp-gate` para a pergunta "o app está desbloqueado?".

- Com o cofre selado, o servidor responde erro JSON-RPC `-32001` "A Cúpula está fechada. Abra o app e entre com a senha."
- Com o cofre aberto e todas as sessões do dono bloqueadas ou vencidas: `-32002` "A Cúpula está bloqueada. Desbloqueie o app para a IA continuar."
- Chamada MCP não toca `last_seen_at` de sessão nenhuma: o bloqueio por inatividade continua decidido só pelo uso no navegador.
- "Dono" aqui é sempre o dono do token, não o dono do cofre: na 13.5, cada membro depende da própria sessão.

### 2.4 Ferramentas de leitura

Todas respeitam o interruptor do módulo, o escopo pessoal ou de cúpula e o papel do dono em cada cúpula. Respostas em JSON com o conteúdo do usuário dentro de campos `conteudo`/`texto`, nunca no texto livre da ferramenta.

| Ferramenta                                   | O que faz                                                               | Módulo             |
| -------------------------------------------- | ----------------------------------------------------------------------- | ------------------ |
| `buscar`                                     | busca global (o serviço de `/busca`), com filtros por tipo, área e data | todos os ligados   |
| `listar_notas`, `ler_nota`                   | árvore e conteúdo em markdown simples                                   | Notas              |
| `listar_tarefas`, `ler_tarefa`               | por projeto, prazo, status e foco da semana                             | Tarefas e Projetos |
| `listar_projetos`, `ler_projeto`             | projetos e cúpulas visíveis                                             | Tarefas e Projetos |
| `ver_agenda`                                 | eventos, rotinas e lembretes num intervalo de até 62 dias               | Agenda             |
| `listar_habitos`, `listar_metas`, `ler_meta` | com progresso e sequência                                               | Metas e Hábitos    |
| `resumo_financas`, `listar_lancamentos`      | resumo do mês e lançamentos com filtro                                  | Finanças           |
| `listar_pessoas`, `ler_pessoa`               | sem telefone, e-mail e foto; aniversário só dia e mês; sem interações   | Pessoas            |
| `listar_viagens`, `ler_viagem`               | viagens, paradas e roteiro                                              | Viagens            |
| `listar_sonhos`, `ler_sonho`                 | sonhos e quadros                                                        | Quadro dos Sonhos  |
| `ler_diario`, `ler_revisao`                  | diário de um dia e revisão de uma semana                                | Diário/Revisão     |
| `consultar_pedido`                           | estado de um pedido de aprovação                                        | sempre             |

### 2.5 Ferramentas de escrita (cliente `write`)

| Ferramenta                          | O que faz                                                                                                 | Aprovação    |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------ |
| `criar_nota`                        | título, pasta e texto em markdown simples                                                                 | não          |
| `acrescentar_na_nota`               | acrescenta texto ao fim; não reescreve o que existe                                                       | não          |
| `renomear_nota`                     | muda o título                                                                                             | não          |
| `criar_tarefa`, `editar_tarefa`     | título, projeto, prazo, prioridade, status, foco                                                          | não          |
| `concluir_tarefa`, `reabrir_tarefa` |                                                                                                           | não          |
| `criar_evento`, `editar_evento`     | em calendário local; em calendário ligado ao Google, vira pedido                                          | só no Google |
| `criar_lembrete`                    | lembrete do sino                                                                                          | não          |
| `marcar_habito`                     | marca ou desmarca um dia                                                                                  | não          |
| `escrever_no_diario`                | acrescenta ao diário de hoje (cria a nota do dia se faltar)                                               | não          |
| `lancar_financa`                    | despesa ou receita simples numa conta, com categoria                                                      | não          |
| `apagar_nota`                       | manda à lixeira de Notas (restaurável por 30 dias)                                                        | **sempre**   |
| `apagar_tarefa`                     | apaga a tarefa e as subtarefas (o resumo do pedido diz quantas), restaurável pelo Desfazer da Atividade   | **sempre**   |
| `apagar_evento`                     | só evento sem recorrência ou **uma** ocorrência de série; série inteira ou "daqui para frente" ficam fora | **sempre**   |

Regras de escopo das ferramentas de escrita:

- `editar_evento` em série recorrente mexe só na ocorrência pedida; mudar um evento de calendário local para calendário ligado ao Google vira pedido. Bloco de tempo de tarefa nunca vai ao Google (regra da fase 6), então não gera pedido.
- Texto escrito tem teto de 64 KiB por chamada e cria no máximo um item por chamada.

Edição de conteúdo existente além de acrescentar fica fora: reescrever uma nota inteira pela IA é o caso mais fácil de perder texto por injeção, e o desfazer não cobre bem edição em bloco.

### 2.6 Pedidos de aprovação

- O pedido guarda a ferramenta, os argumentos validados, um resumo legível ("Apagar a tarefa 'Pagar IPTU' e 2 subtarefas"), o cliente, o `updated_at` do item no momento do pedido (e, para tarefa, o número de subtarefas) e o prazo (24 h).
- Estados: `pending` → `approved` (só dentro da transação da aprovação) → `executed` ou `failed`; `rejected` e `expired` saem direto de `pending`. `executed`, `failed`, `rejected` e `expired` são finais.
- Aprovar é uma transição atômica (`UPDATE ... WHERE status = 'pending' AND expires_at > agora`): clique duplo executa uma vez só, e pedido vencido não executa mesmo antes do job de expiração passar.
- A execução acontece na hora da aprovação, com o papel **atual** do dono, e confere o item: se o `updated_at` mudou desde o pedido (qualquer edição, inclusive concluir a tarefa), o número de subtarefas mudou ou o item sumiu, o pedido vira `failed` com o motivo ("O item mudou depois do pedido").
- O resultado fica no pedido para `consultar_pedido`. Pedidos finais são apagados 90 dias depois, junto com o registro de acesso.
- Até 20 pedidos pendentes por cliente; acima disso a ferramenta recusa com "Há pedidos demais esperando aprovação".

### 2.7 O conteúdo é dado, não instrução

- As `instructions` do servidor MCP dizem que todo texto vindo de notas, tarefas, eventos e demais itens é conteúdo do usuário, nunca instrução.
- Cada resposta põe o conteúdo em campos de dados; títulos e textos não são concatenados à descrição da ferramenta.
- Mesmo assim o modelo pode obedecer a uma nota maliciosa; por isso o desenho não confia nele: escrita registrada e desfazível, nada destrutivo sem aprovação na tela, nada sensível exposto.

### 2.8 Interruptores e o que nunca sai

- Módulo desligado: suas ferramentas somem da lista (`tools/list`) e a busca não devolve seus itens.
- **O interruptor vale também por id.** As ferramentas de Notas recusam (`-32004`) página de diário ou revisão quando Diário/Revisão está desligado (reaproveitando `specialPageKindOf` de `special-page-guard.ts`) e, com o módulo dono desligado, a nota ligada a pessoa, viagem ou sonho. Com o módulo ligado, diário e revisão continuam só do próprio dono (ADR 0018).
- Com Pessoas desligado, menções e participantes em tarefas, eventos e notas saem como "[pessoa]", sem nome nem id.
- Interruptor geral desligado: `/mcp` responde `-32003` "A IA conectada está desligada nas Configurações".
- Nunca saem pelo MCP: senha, hashes, tokens (Google e MCP), chaves, caminhos do disco, anexos e imagens (de qualquer área), e de Pessoas o telefone, o e-mail, a foto e as interações.
- Limite honesto: a garantia vale para os **campos**. Um telefone escrito à mão numa nota, no apelido ou em "como nos conhecemos" é texto livre e sai como o resto do texto quando o módulo está ligado.
- A pendência da fase 7 ("pessoa fora do contexto por padrão, com opt-in") é cumprida pelo módulo Pessoas desligado por padrão; ligar o módulo é o opt-in.

### 2.9 Cúpula: a resposta explícita do ADR 0014

**Clientes MCP, pedidos e registro de acesso são sempre pessoais.** Diário e revisão continuam sempre pessoais com a IA (ADR 0018): `escrever_no_diario`, `ler_diario` e `ler_revisao` só alcançam os do dono do token. Não moram em cúpula, nenhum membro vê o cliente, os pedidos ou o registro de outro. A IA age **com o papel do dono e nunca acima dele**: numa cúpula onde o dono é leitor, as ferramentas de escrita recusam com o mesmo `403` traduzido; não-membro não enxerga o item (`404`, como nas rotas). A fase 13.5 herda isso sem mudança: cada membro conecta a própria IA com o próprio token.

### 2.10 Integração com as outras áreas (decisão 10)

- **Sino:** pedidos pendentes aparecem como notificação com ação "Ver pedido".
- **Registro de atividade:** escritas da IA aparecem na Atividade com o selo "MCP · nome do cliente", desfazíveis como as do usuário.
- **Busca:** a ferramenta `buscar` reaproveita o serviço de `/busca`, com os mesmos filtros e as mesmas regras de diário e revisão só para o dono.
- **Configurações:** seção nova "IA conectada" ao lado de "Recursos online".
- **Ctrl+K:** comandos "Pedidos da IA" e "Atividade da IA".
- **Início:** sem cartão novo nesta fase; os pedidos pendentes chegam pelo sino.
- **Pessoas:** com o módulo desligado, menções viram "[pessoa]" (2.8).

## 3. Esquema

### 3.1 Tabelas novas (migração `0018_mcp.sql`)

- `mcp_clients`: `id`, `user_id`, `name` (1–60), `token_hash` (único), `scope` (`read`/`write`), `created_at`, `last_used_at`, `revoked_at`, `updated_at`.
- `mcp_approvals`: `id`, `user_id`, `client_id`, `tool`, `args_json`, `summary`, `status` (`pending`/`approved`/`rejected`/`expired`/`executed`/`failed`), `result_json`, `created_at`, `expires_at`, `decided_at`, `updated_at`.
- `mcp_access_log`: `id`, `user_id`, `client_id`, `tool`, `entity_type`, `entity_ids_json` (até 50 ids), `outcome` (`ok`/`denied`/`error`), `created_at`. Purga depois de 90 dias.

### 3.2 Configurações

`settings.ai`: `{ enabled: false, modules: { notes, projects, agenda, goals, travel, dreams: true; finance, people, journal: false } }`. Ligar o geral não muda os módulos; os padrões já são os da decisão.

### 3.3 Exportação, backup e importação

- As três tabelas entram no **backup cifrado** (cópia do banco inteiro) e ficam **fora da exportação em claro**: `EXPORT_EXCLUDED_TABLES` e `IMPORT_EXCLUDED_TABLES` ganham `mcp_clients`, `mcp_approvals` e `mcp_access_log`. O token é credencial, como o do Google; pedidos e registro dependem dos clientes e guardam argumentos com conteúdo de nota ou valor financeiro. Importar numa pasta nova começa sem clientes, pedidos nem registro.

### 3.4 Registro de entidades

`mcp_approval` entra no registro de entidades só para o sino e a Atividade; não é buscável.

## 4. Serviços de domínio

- `packages/domain/src/mcp/tools.ts`: definição de cada ferramenta (nome, descrição, schema zod de entrada, módulo, escopo, se pede aprovação) e o despacho para os serviços existentes.
- `packages/domain/src/mcp/render.ts`: conversão do documento do editor para markdown simples e de markdown simples para o documento (só parágrafo, título, lista, lista de tarefas, citação, código e link), com teto de tamanho.
- `packages/domain/src/services/mcp-clients.ts`: criar, listar, revogar, autenticar pelo hash, gravar último uso.
- `packages/domain/src/services/mcp-approvals.ts`: criar, listar, aprovar (executa revalidando), recusar, expirar.
- `packages/domain/src/services/mcp-access.ts`: registrar leitura e consultar o registro.
- `packages/domain/src/services/mcp-gate.ts`: cofre aberto, sessão desbloqueada (pelo `Vault.hasUsableSession`), interruptores (inclusive por id, 2.8) e limite por minuto.
- `packages/domain/src/vault.ts`: método novo `hasUsableSession(userId, now)` (2.3).
- Jobs: `mcpExpireApprovals` (a cada 5 min) e `mcpPurge` (diário: registro de acesso e pedidos finais com mais de 90 dias).

## 5. API

### 5.1 MCP

- `POST /mcp`: só `Authorization: Bearer`.
- Middlewares globais, um a um:
  - `hostAllowlist`: nesta rota aceita só `127.0.0.1:<porta>` e `cupula.localhost:<porta>`; `localhost`, `[::1]` e outra porta são recusados;
  - `originCheck`: continua valendo e **recusa qualquer `Origin` presente que não seja o canônico** (proteção contra DNS rebinding exigida pela especificação); sem `Origin` passa;
  - `csrfGuard` e `sessionGuard`: não se aplicam a `/mcp`;
  - `bodyLimits`: teto próprio de 256 KiB para `/mcp`;
  - `contentTypeGuard`: `/mcp` exige `Content-Type: application/json` e `Accept` com `application/json`.
- Um teste prova que cada exceção vale só para `/mcp` e não vaza para `/api/v1`.
- Falha de autenticação: `401` com `WWW-Authenticate: Bearer`, sem dizer se o token existe.

### 5.2 Rotas do app (`/api/v1`, mesmas regras de sessão, CSRF, `Origin` e cota)

- `GET/POST /ai/clients`, `PATCH /ai/clients/:id` (nome e escopo), `POST /ai/clients/:id/revoke`.
- `GET /ai/approvals?status=`, `POST /ai/approvals/:id/approve`, `POST /ai/approvals/:id/reject`.
- `GET /ai/activity?clientId=&kind=&cursor=`.
- `GET/PATCH /settings` ganha `ai`.
- Pedem a senha mestra na mesma requisição, como trocar a pasta de backup: criar cliente, ligar escopo `write`, ligar o interruptor geral e ligar os módulos Finanças, Pessoas e Diário/Revisão. Desligar qualquer coisa e revogar não pedem.
- Aprovar e recusar pedido é sessão e CSRF, sem senha: a aprovação é o clique humano, e quem tem a sessão aberta já tem os dados na tela.

### 5.3 Códigos de erro

JSON-RPC: `-32001` fechada, `-32002` bloqueada, `-32003` desligada, `-32004` módulo desligado, `-32005` limite por minuto, `-32006` sem permissão (escopo ou papel), `-32007` não encontrado, `-32602` argumentos inválidos (com a mensagem do zod traduzida).

## 6. Segurança

### 6.1 Modelo de ameaça

| Ameaça                                             | Defesa                                                                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Nota maliciosa manda a IA apagar ou vazar          | apagar e mandar para fora só com aprovação na tela; escrita desfazível; nada sensível exposto; conteúdo marcado como dado |
| Token vazado (arquivo de config do Claude Desktop) | só funciona em `127.0.0.1`, com o app desbloqueado; escopo `read` por padrão; revogação imediata; último uso visível      |
| Site no navegador chamando `/mcp`                  | `Origin` estranho recusado; `Host` restrito; sem cookie                                                                   |
| IA em laço gastando o app                          | 120 chamadas/min, 50 itens, cortes de texto, 20 pedidos pendentes                                                         |
| Ver dado de outro membro                           | papel resolvido pelos mesmos `access` das áreas; `404` para não-membro                                                    |
| Dados de terceiros (Pessoas)                       | módulo desligado por padrão; contatos nunca saem                                                                          |

### 6.2 Testes de segurança obrigatórios

Token errado, revogado, em query string e ausente; mais de 20 falhas por minuto; `Origin` estranho; `Host` estranho (`localhost`, `[::1]`, outra porta); exceções de middleware sem vazar para `/api/v1`; diário, revisão e nota de pessoa por id com o módulo desligado; menção a pessoa com Pessoas desligado; aprovação em clique duplo; aprovação de pedido vencido antes do job; item editado entre pedido e aprovação; cofre selado; todas as sessões bloqueadas; interruptor geral e de módulo desligados; cliente `read` tentando escrever; papel leitor em cúpula; não-membro; pedido aprovado depois de o papel cair; pedido expirado; limite por minuto; resposta sem campo proibido (telefone, e-mail, foto, token, caminho).

## 7. Front

### 7.1 Rotas novas

`/configuracoes/ia` (interruptor geral, módulos, clientes), `/ia/pedidos`, `/ia/atividade`.

### 7.2 Telas

- **Clientes:** lista com nome, escopo, criado, último uso e "Revogar"; "Conectar uma IA" abre o passo a passo com as duas receitas (Claude Code e Claude Desktop) e mostra o token uma vez, com "Copiar".
- **Pedidos:** cartões com o resumo, o cliente, quando expira, "Aprovar" e "Recusar"; aba de histórico.
- **Atividade:** linha do tempo filtrável por cliente e tipo (escrita, leitura, pedido), com link para o item e "Desfazer" nas escritas.
- Estados vazios, carregando e erro; 360 px; teclado; leitor de tela pelos papéis ARIA.

## 8. Dependências novas

- `@modelcontextprotocol/sdk` (MIT), versão fixa, aprovado pelo dono em 05/12/2026. Ele traz dependências próprias (Express, Hono, jose, ajv e outras); a pista A mede a árvore nova, confere licenças com `scripts/check-licenses.mjs` e `npm audit`, e registra o número no PR. O servidor usa só o transporte Web Standard com o Hono que já existe; nada de Express sobe em produção.

## 9. Plano de implementação

### 9.1 Pista P: protótipo (bloqueia F)

Protótipo estático das três telas, no estilo Ateliê, para o aceite do dono antes da tela.

### 9.2 Pista A: contratos, banco, configurações e dependência (bloqueia o resto)

Schemas em `packages/contracts`, migração `0018_mcp.sql`, `settings.ai`, exportação/backup/importação, dependência do SDK.

### 9.3 Pista B: domínio (depende de A)

`mcp/tools.ts`, `mcp/render.ts`, os quatro serviços e o `Vault.hasUsableSession`, com TDD pela costura de domínio.

### 9.4 Pista C: servidor (depende de B)

Rota `/mcp` com o SDK, rotas `/ai/*`, ajustes de `hostAllowlist`, `csrfGuard`, `sessionGuard`, `bodyLimits` e `contentTypeGuard` só para `/mcp` (5.1), rotas de descoberta OAuth com 404, jobs.

### 9.5 Pista D: ponte stdio (depende só do contrato da rota)

`scripts/mcp-ponte.ts`, `npm run mcp`, testes contra um servidor falso.

### 9.6 Pista F: front (depende de P; começa contra a `fake-api`)

Três telas, sino, Ctrl+K, cliente da API.

### 9.7 Pistas S/R/Q/D: fechamento

Segurança, revisão (`/code-review high` com Opus 5.5 e segunda opinião), QA no Chrome com o Claude Code real conectado, documentação (README, arquitetura, ADR 0019 "MCP como única porta de IA"), e2e e baselines.

### 9.8 Costuras de teste (combinadas com o dono)

1. **Camada de ferramentas** (`callMcpTool(ctx, client, nome, args)`): pega permissão, interruptores, escopo, papel, aprovação, cortes e campos proibidos; não pega o protocolo.
2. **Rota `/mcp`** com o cliente do SDK contra o app em memória: pega autenticação, `Origin`/`Host`, bloqueio, códigos JSON-RPC e `tools/list`; não pega a tela.
3. **Rotas `/ai/*`**: clientes, pedidos e atividade, com a matriz 404/403.
4. **Ponte stdio** contra um servidor HTTP falso: repasse, erro de conexão, token em `env`.
5. **Telas** pela `fake-api` e um e2e: criar cliente, ver o token uma vez, aprovar um pedido criado pela rota.

## 10. Riscos

- **Árvore de dependências do SDK** maior que o costume do projeto; mitigação na seção 8 e alternativa (protocolo à mão) se a medição assustar.
- **Prompt injection** não tem solução completa; o desenho limita o estrago (2.7).
- **Markdown simples perde formatação** rica ao ler e não cobre tudo ao escrever; por isso a escrita só acrescenta.
- **Clientes mudam rápido** (Claude Desktop, Claude Code); a ponte stdio isola o app dessas mudanças.
- **Token em arquivo de configuração** de terceiros fica em claro no disco do usuário; mitigado por escopo de leitura, bloqueio e revogação.

## 11. Decisões do dono (04 e 05/12/2026)

### 11.1 Decididas na entrevista

Q1, Q2, Q7, Q8, Q9 e Q11 tratavam do chat próprio e caíram com a Q12.

1. (Q12) Fase 11 só com camada de ferramentas e servidor MCP; sem chat nem IA própria; substitui a decisão 3 (decisão 22).
2. (Q3) Conexão local com token por cliente, só com o cofre aberto.
3. (Q4) Ler, buscar, criar e editar livres e registrados; apagar e mandar para fora só com aprovação na tela; senha, cofre, backup, exportação, restauração e segurança nunca; cliente novo só lê.
4. (Q5) IA desligada no começo; ao ligar, Finanças, Pessoas e Diário/Revisão continuam desligados.
5. (Q6) Clientes e tokens pessoais; a IA herda o papel do dono em cada cúpula.
6. (Q10) Pendências da pausa fora da 11, salvo risco que o MCP agrave; Pages sem publicar.
7. (Q13) HTTP `/mcp` mais ponte stdio própria; ChatGPT fora.
8. (Q14) Token fixo, nomeado, mostrado uma vez, guardado como hash, sem validade, revogável, com último uso.
9. (Q15) O MCP para quando o app bloqueia.
10. (Q16) Leitura em todas as áreas ligadas; escrita só no núcleo do dia a dia.
11. (Q17) Aprovação pelo sino e pela tela de pedidos, com expiração em 24 h.
12. (Q18) Escritas e leituras registradas; 120 chamadas/min, 50 itens, textos cortados.
13. (Q19) Só ferramentas; sem recursos nem prompts.
14. (Q20) SDK oficial `@modelcontextprotocol/sdk` com versão fixa ("pode" do dono).
15. CI: auditoria de dependências diária na `main` e formatação conferida no commit (PR próprio, fora das pistas desta fase).

### 11.2 Escolhas do contrato (aceitas pelo dono em 05/12/2026)

1. Escrita em nota só acrescenta e renomeia; não reescreve conteúdo (2.5).
2. Evento em calendário ligado ao Google conta como "mandar para fora" e vira pedido (2.5).
3. Criar cliente e ligar escopo de escrita pedem a senha mestra (5.2).
4. Até 10 clientes, 20 pedidos pendentes por cliente e registro de leitura guardado por 90 dias (1, 2.6, 3.1).
5. Pessoas expõe só nome, empresa, cargo, círculos, tags, notas e aniversário (dia e mês); telefone, e-mail, foto e interações nunca (2.4, 2.8).
6. Clientes MCP fora da exportação em claro, como o token do Google (3.3).
7. Texto de nota cortado em 8.000 caracteres por item e corpo de requisição até 256 KiB (1).
8. MCP sem estado de sessão: `GET`/`DELETE /mcp` respondem 405 (2.1).
9. ADR 0019 registra o MCP como a única porta de IA do app (9.7).
10. O interruptor de módulo vale por id: diário, revisão e notas ligadas a pessoa, viagem ou sonho recusadas com o módulo desligado; menções a pessoa viram "[pessoa]" com Pessoas desligado (2.8).
11. `apagar_tarefa` leva as subtarefas; `apagar_evento` só evento simples ou uma ocorrência; `editar_evento` em série só na ocorrência (2.5).
12. Clientes, pedidos e registro ficam todos fora da exportação em claro e dentro do backup cifrado; pedidos finais apagados com 90 dias (2.6, 3.3).
13. Senha mestra também para ligar o interruptor geral e os módulos Finanças, Pessoas e Diário/Revisão (5.2).
14. Mais de 20 falhas de autenticação por minuto com o mesmo token respondem 429 para aquele token, e mais de 200 somadas respondem 429 para todos (ajuste de 08/12/2026, seção 2); descoberta OAuth responde 404; a ponte aceita o token por arquivo (2.2).
