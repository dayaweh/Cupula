# Segurança: fase 11 (servidor MCP)

Data: 08/12/2026. Escopo: a superfície da fase 11 na `main` até `bb0d702` (PRs #33 a #38):

- `packages/domain/src/mcp/**` e `packages/domain/src/services/mcp-*.ts`;
- `apps/server/src/routes/{mcp,ai}.ts` e `apps/server/src/security.ts`;
- `scripts/mcp-ponte.ts`.

Referências: `docs/contratos/fase-11.md` (seções 2, 5, 6 e 9.8).

Método: a pista S (autor Claude Haiku 5.5, conferida pelo orquestrador) ligou cada caso obrigatório da seção 6.2 do contrato a um teste automático. Onde faltava teste, ou onde o teste só cobria o caminho, ela escreveu um novo. Cada teste novo foi provado com uma mutação: a defesa foi desligada, o teste ficou vermelho e o código voltou ao original.

Este documento é o mapa de cobertura. Ele não substitui a revisão adversarial de fim de fase (`/code-review high` com Opus 5.5), que procura o que a lista do contrato não previu.

## 1. Resumo

| Severidade  | Quantidade |
| ----------- | ---------- |
| Crítica     | 0          |
| Alta        | 0          |
| Média       | 0          |
| Baixa       | 1          |
| Informativo | 1          |

**Veredito:** os 24 casos da 6.2 têm teste. Os casos de HTTP passam pela rota de verdade (`/mcp` ou `/api/v1/ai/*`), com o app em memória e um banco temporário. Nenhum caso encontrou defesa faltando.

## 2. Achados

| Id        | Severidade  | Título                                                                                                                   | Onde                                       | Estado                                                                                                                                                                                                                                   |
| --------- | ----------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEG-11-01 | Baixa       | O mapa do limite de 120 chamadas por minuto guardava para sempre todo cliente que chamou uma vez, inclusive os revogados | `packages/domain/src/services/mcp-gate.ts` | Corrigido: a cada chamada, sai do mapa quem não chamou nos últimos 60 s. Teste `mcp-gate.test.ts`, "um cliente que parou de chamar por mais de 60 s sai do mapa de limite" (vermelho antes: `expected 2 to be 1`)                        |
| SEG-11-02 | Informativo | O caso 8 só provava parte das exceções de middleware de `/mcp`                                                           | `apps/server/src/routes/mcp.test.ts`       | Teste novo: um `POST /api/v1` com o mesmo `Host`, `Origin` e corpo que `/mcp` aceita continua passando pelo CSRF, pelo `Host` e pelo limite de corpo de `/api`. Prova por mutação: com o `csrfGuard` desligado, `expected 201 to be 403` |

O efeito do SEG-11-01 era pequeno: são até 10 clientes ativos, e os revogados ocupavam alguns números na memória do servidor. Mesmo assim, num processo que fica dias no ar, o mapa crescia sem limite.

## 3. Mapa da seção 6.2

| #     | Caso                                                           | Teste                                                                                                                                                                                                                                                          | Camada         |
| ----- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| 1 a 4 | Token errado, revogado, em query string e ausente              | `apps/server/src/routes/mcp.test.ts`, "recusa token ausente, errado, revogado e em query string com o mesmo corpo"                                                                                                                                             | HTTP           |
| 5     | Mais de 20 falhas por minuto                                   | `mcp.test.ts`, "21 falhas de autenticação num minuto dão 429, inclusive para token válido"                                                                                                                                                                     | HTTP           |
| 6 e 7 | `Origin` estranho; `Host` `localhost`, `[::1]` e outra porta   | `mcp.test.ts`, "recusa Host e Origin estranhos sem crescer a exceção da rota"                                                                                                                                                                                  | HTTP           |
| 8     | Exceções de middleware sem vazar para `/api/v1`                | `mcp.test.ts`, "as exceções de middleware não vazam para /api/v1" e o teste novo do SEG-11-02                                                                                                                                                                  | HTTP           |
| 9     | Diário, revisão e nota de pessoa por id com o módulo desligado | `packages/domain/src/mcp/tools-read.test.ts`, "diário, revisão e nota de pessoa por id respondem -32004 com o módulo desligado"; `mcp-gate.test.ts`                                                                                                            | Domínio        |
| 10    | Menção a pessoa com Pessoas desligado                          | `tools-read.test.ts`, "com Pessoas desligado a nota e a tarefa saem com \"[pessoa]\""                                                                                                                                                                          | Domínio        |
| 11    | Aprovação em clique duplo                                      | `apps/server/src/routes/ai.test.ts`, "pedido criado pela rota /mcp, aprovado em clique duplo, apaga a tarefa uma vez", agora também contando uma única linha de exclusão no registro de atividades; `mcp-approvals.test.ts`, "clique duplo executa uma vez só" | HTTP e domínio |
| 12    | Aprovação de pedido vencido antes do job                       | `ai.test.ts`, "pedido vencido antes da tarefa dá expired e não apaga nada"                                                                                                                                                                                     | HTTP           |
| 13    | Item editado entre o pedido e a aprovação                      | `packages/domain/src/mcp/approvals-exec.test.ts`, "item editado entre o pedido e a aprovação falha sem apagar"                                                                                                                                                 | Domínio        |
| 14    | Cofre selado                                                   | `mcp.test.ts`, "com o cofre selado responde -32001 a um Bearer válido e 401 ao inválido"                                                                                                                                                                       | HTTP           |
| 15    | Todas as sessões bloqueadas                                    | `mcp.test.ts`, "com todas as sessões bloqueadas responde -32002"                                                                                                                                                                                               | HTTP           |
| 16    | Interruptor geral desligado                                    | `mcp.test.ts`, "initialize passa com a IA desligada e tools/list dá -32003"                                                                                                                                                                                    | HTTP           |
| 17    | Interruptor de módulo desligado                                | `mcp-gate.test.ts`, "módulo desligado responde -32004 e o ligado passa"                                                                                                                                                                                        | Domínio        |
| 18    | Cliente `read` tentando escrever                               | `mcp.test.ts` (-32006 pela rota); `tools-write.test.ts`, "cliente read não vê nem chama as ferramentas de escrita"                                                                                                                                             | HTTP e domínio |
| 19    | Papel leitor em cúpula                                         | `tools-write-review.test.ts`, "leitor de cúpula recebe -32006 ou -32007 nas quatro escritas"                                                                                                                                                                   | Domínio        |
| 20    | Não-membro                                                     | `approvals-exec.test.ts`, "não-membro responde -32007 ao pedir a exclusão"; `tools-read.test.ts`                                                                                                                                                               | Domínio        |
| 21    | Pedido aprovado depois de o papel cair                         | `approvals-exec.test.ts`, "aprovar depois do papel cair para leitor falha"                                                                                                                                                                                     | Domínio        |
| 22    | Pedido expirado                                                | `ai.test.ts` e `mcp-approvals.test.ts`, "recusar um pedido vencido marca expired, não rejected"                                                                                                                                                                | HTTP e domínio |
| 23    | Limite por minuto                                              | `mcp-gate.test.ts`, "limite por minuto responde -32005 e reabre na janela seguinte" e "o limite é por cliente"; o valor 120 é fixado em `packages/contracts/src/mcp.test.ts`                                                                                   | Domínio        |
| 24    | Resposta sem campo proibido                                    | `tools-read.test.ts`, "nenhuma resposta de leitura traz campo proibido" e "listar_pessoas e ler_pessoa não expõem telefone, e-mail, foto nem aniversário com ano"                                                                                              | Domínio        |

## 4. Limites conhecidos

- **Testes que cobrem vários casos de uma vez.** Os casos 1 a 4 dividem um teste, e os casos 6 e 7 dividem outro. Cada recusa tem a sua asserção, mas não foi feita uma mutação separada para cada defesa.
- **Contagem de exclusões no caso 11.** A asserção nova (uma linha de exclusão no registro de atividades) não foi provada vermelha sozinha. A mutação usada foi pega primeiro pela asserção do estado `executed`.
- **Casos testados só no domínio.** Os casos 9, 10, 17 e 19 a 24 são provados pela costura de domínio (`callMcpTool`), como o contrato combina na 9.8, e não pela rota `/mcp` de ponta a ponta.
- **Mutação só nos testes novos.** Os testes que já existiam foram revisados nos PRs #33 a #38, cada um com modelo diferente do autor, e não passaram por mutação nesta pista.
