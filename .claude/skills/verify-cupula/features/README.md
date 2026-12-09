# Mapa de verificação da Cúpula

Este diretório é a fonte mantida para verificar o comportamento visível da Cúpula. Leia este
índice antes de dirigir o app e use o arquivo da funcionalidade como receita. Cada receita aponta
para um fluxo do harness (`scripts/drive.mjs --flow <nome>`), que executa o caminho da pessoa no
Chrome e grava a evidência.

## Precondições de base

- Suba uma instância isolada com `node .claude/skills/verify-cupula/scripts/launch.mjs` e guarde o
  `run` impresso. **Nunca** use a porta 4317, as portas 4450–4455 do e2e, nem a pasta `data/` do
  repositório.
- Rode `node .claude/skills/verify-cupula/scripts/doctor.mjs --run <run>` e exija `PRONTO`.
- Confirme que `apps/web/dist` é o build que se quer verificar. A skill não faz build; se o doctor
  acusar que o build mudou durante a execução, encerre e suba outra instância.
- A senha mestra descartável é `cupula verificacao 2026` (definida em `scripts/lib.mjs`). O cofre
  vive na pasta temporária do run e é apagado no encerramento.
- O navegador é o Chrome do Playwright (`channel: 'chrome'`), locale `pt-BR`, fuso
  `America/Sao_Paulo`, janela de 1280×800.
- Confira o `run` em todo comando. Sem `--run`, os scripts usam a execução mais recente: conveniente
  para uma sessão, arriscado se outra pessoa estiver rodando outra instância.
- Nunca dirija instância que não foi subida por esta skill.

## Convenções de direção

- Comece toda receita do estado de base, salvo quando as precondições disserem outra coisa.
- Prefira papéis ARIA e nomes acessíveis (os mesmos do e2e) a CSS ou posição no DOM.
- Trate cada comando como literal: não troque nomes entre aspas, `--run` nem `--flow`.
- Um fluxo por invocação. Para provas independentes, suba instância nova; para uma bateria, reutilize
  o mesmo `run` sabendo que os dados ficam no mesmo cofre.
- Toda mutação é seguida de segunda leitura (recarregar a tela, voltar pela lista ou ler a API).
- Falha de asserção não se “conserta” baixando a régua: conserte o fluxo ou relate o bug do app.
- Rode o `cleanup.mjs --run <run>` mesmo depois de uma tentativa que falhou. Evidência nunca é
  apagada pelo encerramento.

## Prova e relato de pulo

- Capture a ação e o estado resultante, não só a tela final.
- Prova de tela inclui uma captura PNG e a árvore ARIA do mesmo instante, com a identidade do app
  visível (marca “Cúpula” na barra lateral ou na porta de entrada).
- Prova de mutação inclui a leitura de API que confirma o dado gravado (o fluxo salva o JSON).
- Prova de fluxo só vale com `summary.json` com `"passed": true`, sem erro de console, sem erro de
  JavaScript e sem violação de CSP. A exceção declarada é o `401` do login errado no fluxo `acesso`.
- Relate um caminho inalcançável com o comando tentado e a precondição que faltou.
- Não relate como verificado um ponto de entrada que foi pulado ou provado por outro caminho.

## Contrato de cada arquivo

Cada arquivo começa com um H1 e um parágrafo sobre o comportamento visível. Depois vêm exatamente
quatro H2, nesta ordem:

1. `Sub-features` — IDs curtos, uma linha por comportamento.
2. `How to get to it (user POV)` — todos os pontos de entrada da pessoa.
3. `Driving it with verify-cupula` — começa com `Preconditions:` e usa marcadores rotulados que
   ligam a ação ao comando exato e ao resultado observável (tela, API, artefato).
4. `Gotchas` — armadilhas que desperdiçam ou invalidam uma verificação, e o que ainda não tem fluxo.

Detalhe de implementação fica fora do mapa: aqui só entram caminhos de usuário, handles estáveis,
estado necessário, comandos e prova observável.

## Funcionalidades

- [Primeiro acesso e entrar](./primeiro-acesso.md) cobre criar o cofre pela tela, recusa de senha
  fraca, sair e entrar de novo.
- [Anotações](./anotacoes.md) cobre criar nota, editar o corpo, autosave, persistência e Recentes;
  lista os caminhos ainda sem fluxo (captura rápida, lixeira, versões, modelos, anexos, links).
- [Calendário](./calendario.md) cobre criar evento pela agenda, ver no feed e persistir; lista
  tarefas, rotinas, arrasto e Google como caminhos ainda sem fluxo.
- [Metas e hábitos](./metas-habitos.md) cobre criar hábito, marcar na Início e conferir a
  sequência; lista metas, Roda da Vida e registro retroativo como ainda sem fluxo.
- [Finanças](./financas.md) cobre criar conta, lançar despesa, conferir lista, API e saldo; lista
  cartão/fatura, recorrência, orçamento, importação e relatórios como ainda sem fluxo.
- [Projetos](./projetos.md) cobre cúpulas, status, projeto com nota, quadro, lista, detalhe,
  tarefas por marco, calendário com bloco, meta, sino, Início, Ctrl+K, apagar/desfazer, papéis,
  360 e tema; lista o que segue sem fluxo.
- [IA conectada (MCP)](./ia.md) cobre ligar a IA, criar o cliente com o token mascarado, a ponte,
  pedidos no sino com aprovar e recusar, Atividade com filtros e Desfazer, bloqueio, revogar,
  Ctrl+K e as telas em 1280/360; roda pelo `scripts/flows/ia-drive.mjs`.
