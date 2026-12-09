# IA conectada (MCP)

A IA conectada deixa o Claude Code (HTTP) ou o Claude Desktop (ponte stdio) usar a Cúpula como
servidor MCP. A pessoa liga o interruptor geral em Configurações › IA conectada, cria um cliente
com token mostrado uma vez só, acompanha o que a IA leu, escreveu e pediu em `/ia/atividade` e
decide os pedidos de apagar ou mandar para fora em `/ia/pedidos`. Revogar corta o token na hora.

## Sub-features

- `ia-ligar` liga o interruptor geral "IA conectada" com a senha mestra.
- `ia-cliente` cria um cliente pelo diálogo "Conectar uma IA" (nome, escopo, senha, token e
  receitas), com a confirmação ao fechar enquanto o token está na tela.
- `ia-ponte` fala JSON-RPC com `scripts/mcp-ponte.ts` (`initialize`, `tools/list`, `tools/call`).
- `ia-pedidos` mostra o pedido no sino, leva a `/ia/pedidos`, aprova (executa) e recusa pelo
  teclado, e lista o Histórico.
- `ia-atividade` lista escritas, leituras e pedidos com o selo do cliente, filtra por tipo e
  desfaz uma escrita.
- `ia-bloqueio` prova `-32002` na ponte com a sessão bloqueada e a volta depois de desbloquear.
- `ia-revogar` revoga o cliente: a ponte recebe "Token inválido ou revogado", o pedido pendente
  vira recusado e a notificação dele sai do sino.
- `ia-ctrlk` acha "Pedidos da IA" e "Atividade da IA" no Ctrl+K.
- `ia-telas` captura as quatro telas em 1280 e 360, claro e escuro, sem rolagem lateral.

## How to get to it (user POV)

- Configurações › "IA conectada" (`/configuracoes/ia`): interruptor "IA conectada", módulos,
  "Clientes conectados" com "Conectar uma IA", "Permitir escrita"/"Só leitura" e "Revogar".
- Atalhos "Pedidos da IA" e "Atividade da IA" no topo da seção, no Ctrl+K (palavras "IA", "MCP",
  "aprovar") e o link "Ver pedido" na notificação do sino.
- `/ia/pedidos` com as abas "Esperando (n)" e "Histórico (n)"; cada cartão tem "Recusar" e
  "Aprovar" (nome acessível `Aprovar: <resumo>`).
- `/ia/atividade` com os filtros "Cliente" e "Tipo" (Tudo, Escrita, Leitura, Pedido), "Limpar",
  "Ver nota/tarefa/pedido" e "Desfazer".

## Driving it with verify-cupula

Preconditions:

- Instância `PRONTO` no `doctor`, com o mesmo `--run` em todos os passos e uma só sessão do
  navegador: os fluxos da IA rodam pelo `scripts/flows/ia-drive.mjs`, que guarda o estado da
  sessão em `CUPULA_QA_SCRATCH/sessao-<run>.json` e o reaproveita (o `drive.mjs` ainda não lista
  estes fluxos).
- Defina `CUPULA_QA_SCRATCH` com uma pasta temporária fora do repositório: ali ficam o token
  (`cupula-token.txt`) e a sessão. No fim, rode `node .claude/skills/verify-cupula/scripts/flows/ia-drive.mjs --limpar`, que apaga o token e as sessões (o `cleanup.mjs` não apaga essa pasta). Em caso de falha, `falha.png`, `falha.aria.txt` e `summary.json` saem mascarados.
- A ordem importa: `ia` primeiro; os pedidos vêm de fora do navegador (Claude Code ou a ponte).

- **Ligar e criar o cliente:** `node .claude/skills/verify-cupula/scripts/flows/ia-drive.mjs
--run <run> --flow ia` → semeia a nota "Receita de pão de fermentação QA" e as tarefas "Regar as
  plantas da varanda QA" e "Trocar o filtro do ar QA", põe o bloqueio automático em 240 min, liga
  a IA, cria "Claude Code QA" em "Leitura e escrita" pelo teclado e grava o token no arquivo
  temporário. Capturas com o token mascarado (`06`, `07`) e `10-api-clientes.json`.
- **Ponte sem modelo:** `node scripts/mcp-ponte.ts` com `CUPULA_MCP_URL=http://127.0.0.1:<porta>/mcp`
  e `CUPULA_MCP_TOKEN_FILE` apontando para o arquivo; mande uma linha JSON-RPC por mensagem e
  feche a entrada. A função `callBridge` de `ia-comum.mjs` faz isso e mascara a saída.
- **Claude Code real:** `claude -p --strict-mcp-config --mcp-config <arquivo temporário>
--allowedTools "mcp__cupula__*" --max-turns 6`, com `type: "http"` e `headers.Authorization`, ou
  com `command: "node"` e `env.CUPULA_MCP_TOKEN_FILE` para a ponte. Nunca `claude mcp add`.
- **Pedidos:** depois de dois pedidos de apagar tarefa, `--flow ia-pedidos` → sino com "Ver
  pedido", cartão "Apagar tarefa", aprovar pelo teclado (tarefa some da API e de
  `/projetos/tarefas`), recusar o segundo e conferir o Histórico.
- **Atividade:** `--flow ia-atividade` → linha da nota criada pela IA com o selo do cliente,
  filtros Escrita e Pedido, Desfazer pelo teclado e a nota fora de `link-targets`.
- **Ctrl+K:** `--flow ia-ctrlk`. **Telas:** `--flow ia-telas` (cria o cliente "Telas QA" para
  capturar as receitas mascaradas).
- **Bloqueio:** `--flow ia-bloqueio` → "Bloquear agora" no menu "Sessão", ponte com `-32002`,
  desbloquear pela tela e ponte de volta.
- **Revogar:** com um pedido pendente, `--flow ia-revogar` → "Revogar Claude Code QA" pelo teclado,
  ponte com "Token inválido ou revogado", pedido `rejected`, notificação lida, "(revogado)" no
  filtro da Atividade.

## Gotchas

- O token aparece no passo 3 e de novo nas receitas do passo 4, junto com o caminho da ponte no
  disco. Use `captureMasked` (mascara token e caminho na tela e na árvore ARIA, e falha se sobrar
  algo). Nunca `capture` com o diálogo nesses passos.
- Cada `ensureVault` de um contexto novo abriria outra sessão. Com sessões sobrando, o bloqueio
  não chega a `-32002`. Por isso o `ia-drive.mjs` reaproveita a sessão.
- A chamada MCP não renova a sessão: com o bloqueio automático padrão (15 min), o Claude Code
  passa a receber `-32002` entre um fluxo e outro. O fluxo `ia` sobe para 240 min.
- Radix RadioGroup: `keyboard.press('ArrowDown')` move o foco sem marcar a opção, porque o foco
  chega depois do keyup. Segure a tecla (`down`, espera curta, `up`), como uma pessoa.
- Um `GET` de item apagado gera `404` no console e reprova o fluxo; confira pela lista.
- Os fluxos mudam o estado (aprovar, desfazer, revogar). Repetir um fluxo exige dados novos ou uma
  instância nova.
- Sem fluxo: o Claude Desktop (não automatizável), expiração de 24 h, `-32001` (cofre selado) e
  `-32003` (IA desligada) pela tela.
