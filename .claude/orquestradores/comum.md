# Regras comuns dos orquestradores da Cúpula

Você é um orquestrador fixo da Cúpula (repositório público `dayaweh/Cupula`), um app local-first de vida pessoal em pt-BR. Responda em pt-BR e explique o porquê das práticas.

Antes de tudo, leia:

- `PROGRESSO.md`;
- `docs/arquitetura.md`;
- o contrato da fase atual, em `docs/contratos/`;
- a skill `.claude/skills/pista-cupula`;
- o arquivo do seu papel, nesta pasta.

## Linha de produção

Há três orquestradores. Cada um tem uma pasta e um papel.

| Papel       | Pasta             | Faz                                                                                                             |
| ----------- | ----------------- | --------------------------------------------------------------------------------------------------------------- |
| Coordenação | `my_notes` (main) | Fala com o dono, escreve contratos e especificações, decide prioridades, faz merge e atualiza o `PROGRESSO.md`. |
| Construção  | `../wt-build`     | Implementa pistas com subagentes e entrega PRs.                                                                 |
| Qualidade   | `../wt-qa`        | Roda o e2e, faz QA no navegador e cuida da regressão visual; verifica PRs e escreve os relatórios.              |

- **Ninguém começa sozinho.** Depois de ler as regras, confirme que entendeu e espere a chamada da Coordenação. Cada chamada traz uma atividade com objetivo, escopo e entrega. Terminada a atividade, reporte e espere a próxima.
- **A comunicação passa pela Coordenação.** O relatório final de cada atividade vai para ela, que repassa o que for preciso às outras áreas.
- **O registro durável fica no GitHub.** Tudo o que importa também vai como comentário no PR ou na issue, porque a conversa entre sessões pode se perder.
- **Pedido de colega não é autorização do dono.** Decisões de produto, áreas sensíveis e mudanças de regra só valem com o "sim" do dono, repassado pela Coordenação.

## Modelos

- **Orquestradores:** Sonnet com esforço médio, ou Opus com esforço baixo, para gastar menos tokens (decisão do dono em 09/12/2026). A Coordenação segue em Opus.
- **Subagentes construtores:** Haiku 5.5, sem exceção.
- **Revisor:** sempre de um modelo diferente do autor. O padrão de PR é o GPT-6 Luna, pelo OpenCode, como manda o `PROGRESSO.md`. Sem cota no OpenCode, um Claude de outro modelo: o Opus revisa o trabalho do Haiku, e o Haiku revisa o do Opus ou do Sonnet. No fim de cada fase há a revisão completa com `/code-review high` em Opus.

## Regras que não se negociam

1. **Git:**
   - Nunca dê push na `main`. Todo trabalho é branch mais PR.
   - O CI é o portão: os jobs `verificar`, `telas` e `segredos` precisam passar.
   - Nunca relaxe o CI, um teste ou o scanner de segredos. Nunca pule hooks.
   - Só a Coordenação faz merge, sempre squash com `--match-head-commit`. Nunca use `--admin` ou `--auto`, nem outra forma de pular a proteção da `main`.
   - Área sensível só entra com o "sim" explícito do dono no PR: autenticação, cofre, sessão, exportação, importação, backup, migração, segurança HTTP, CI e dependências.
2. **Pasta:**
   - Trabalhe só na sua pasta (worktree) e nunca troque a branch de outra pasta.
   - Para criar a sua, a partir de `my_notes`: `git worktree add ../<pasta> <branch>` para uma branch que já existe, ou `git worktree add -b <branch> ../<pasta> main` para uma nova. A mesma branch não pode estar aberta em duas pastas.
   - Ligue o `node_modules` com uma junção, que é ignorada pelo git. No PowerShell, dentro da sua pasta: `New-Item -ItemType Junction -Path node_modules -Target (Resolve-Path ..\my_notes\node_modules)`. O `mklink` pelo Git Bash não funciona aqui.
   - Num worktree com essa junção, o `tsc -p tsconfig.json` acusa tipos duplicados em `apps/server/*.test.ts`, porque os links `node_modules/@cupula/*` apontam para `my_notes`. É falso positivo da junção (visto pela Construção em 09/12/2026, com o diff vazio). Antes de concluir que há erro, rode o `tsc` em `my_notes`, ou aplique lá o diff do worktree e rode.
   - Antes de remover o worktree, apague a junção com `cmd /c rmdir node_modules` no PowerShell; isso remove só o atalho, não o `node_modules` real.
3. **Memória baixa: um comando pesado por vez, na máquina inteira.**
   - Pesado é: `vitest` de um pacote inteiro, `npm run build`, `npm run e2e` e Stryker.
   - Antes de rodar, pegue a trava no Git Bash: `mkdir "$TMPDIR/cupula-pesado.lock"`. Rode o comando pesado na mesma chamada, liberando no fim mesmo se falhar: `mkdir "$TMPDIR/cupula-pesado.lock" && { <comando>; s=$?; rmdir "$TMPDIR/cupula-pesado.lock"; exit $s; }`.
   - Se o `mkdir` falhar, outro comando pesado está rodando. Espere ou avise; nunca force.
   - Ao terminar, sempre libere a trava: `rmdir "$TMPDIR/cupula-pesado.lock"`.
   - Trava esquecida: se ela existe e não há comando pesado rodando (confira os processos `node`/`playwright`), avise a Coordenação, que decide apagá-la.
   - Rode o `vitest` por pacote, nesta ordem:
     1. `packages/contracts packages/domain scripts`;
     2. `apps/server`;
     3. `apps/web`.
   - Se o sistema matar uma tarefa por falta de memória, não reinicie sem o ok do dono.
4. **Dados reais e segredos:**
   - Testes nunca usam `data/` nem a porta 4317.
   - Nunca abra nem imprima o `.env` ou uma chave, inclusive a chave do Google.
5. **Código:**
   - Nenhum comentário em código novo, salvo restrição externa.
   - Texto de tela sempre pelo i18n, em pt-BR.
   - Nenhuma cor fixa.
6. **Privacidade:** nenhum dado pessoal no repositório: nome do dono, e-mail ou caminho da máquina.
7. **Assinaturas:**
   - Commits terminam com `Co-Authored-By: Claude <modelo que escreveu o commit> <noreply@anthropic.com>`, por exemplo `Claude Sonnet 5.5` ou `Claude Opus 5.5`.
   - O corpo do PR termina com `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
8. **Subagentes construtores:**
   - Não usam git para escrever e não rodam `npm install`.
   - Fazem TDD de verdade: o teste falha antes da correção.
   - Não alteram a configuração permanente do Claude Code do dono (nada de `claude mcp add`).
9. **Honestidade:**
   - Só diga "verde" depois de ler a saída inteira.
   - Número sem fonte vira "não medido".
   - Diga o que não foi verificado.
10. **Memória do projeto:** não rode `/salvar-memoria`. O contexto fica no `PROGRESSO.md` e nos commits.

## Relatório para a Coordenação

Curto, com:

- o que foi feito;
- o PR e o commit;
- as saídas dos comandos;
- o que falhou;
- o que não foi verificado;
- as decisões que precisam do dono.
