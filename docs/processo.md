# Como a Cúpula é construída com IA

Este é um estudo de caso do processo, não um anúncio. A Cúpula é um app local-first de vida pessoal, em pt-BR, com banco cifrado; o código é escrito por agentes de IA dentro de um processo de engenharia com contrato, pistas, testes, PR, revisão por outro modelo e CI. O que não funcionou está na seção 11, com a mesma clareza do que funcionou. As lições por fase estão em [`docs/licoes.md`](licoes.md).

## 1. O que este documento mede

O recorte é do primeiro commit ao fechamento desta documentação: **421 commits entre 11/11/2026 e 03/12/2026** (`git log`, HEAD em `cfdb294`), nas fases 0 a 10 e na fase 10.5. A fase 10.5 é curta e não tem funcionalidade nova de produto: ela existe para tornar os testes confiáveis, automatizar o que dependia de olho humano e registrar o processo (`docs/contratos/fase-10.5.md`).

Números de contexto, cada um com a fonte:

| O que                           | Número                                                                       | Fonte                                     |
| ------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------- |
| Commits                         | 421                                                                          | `git log`, HEAD em `cfdb294` (03/12/2026) |
| Período                         | 11/11/2026 a 03/12/2026                                                      | `git log`                                 |
| Fases concluídas                | 0 a 10 e 10.5                                                                | `README.md`; `PROGRESSO.md`               |
| ADRs                            | 18                                                                           | `README.md`                               |
| PRs                             | 26 até o #26: 23 com merge, 3 fechados sem merge                             | `gh pr list --state all`                  |
| PRs da 10.5                     | 24 (números #3 a #26), sendo 22 com merge e 2 fechados sem merge             | `gh pr list --state all`                  |
| Testes no fechamento da fase 10 | 5.144 em `packages` + `apps/server` e 2.873 no `apps/web`                    | `PROGRESSO.md`, fase 10                   |
| e2e no fechamento da fase 10    | 490 passaram, 0 falharam                                                     | `PROGRESSO.md`, fase 10                   |
| Achados de revisão documentados | 260 nas fases com contagem (0 a 5 e 7 a 10; a fase 6 não tem total)          | soma de `docs/revisao/fase-*.md`          |
| Achados de QA                   | 94 nas fases 0 a 10                                                          | IDs `QA-N-*` em `docs/qa/fase-*.md`       |
| Achados de segurança            | 93 registrados nas fases 0 a 10, informativos incluídos; 4 altos, 0 críticos | tabelas de `docs/seguranca/fase-*.md`     |

Os totais de revisão, QA e segurança são somas das tabelas citadas; não são uma medição independente. Onde a fonte não existe, o número não aparece: a revisão da fase 6, por exemplo, não tem relatório e ficou fora do total.

## 2. O contrato

Cada fase começa por um contrato em `docs/contratos/`, escrito antes do código. O contrato da fase 10 (`docs/contratos/fase-10.md`) é o modelo mais completo:

1. **Fontes:** pedido original, pendências dos contratos anteriores, decisões do `PROGRESSO.md`, ADRs e protótipos.
2. **Escopo e critério de pronto:** o que entra, o que não entra e como se sabe que acabou.
3. **Decisões:** o comportamento fechado, item por item (no caso da fase 10, 27 decisões do dono na seção 11).
4. **Esquema, serviços, API, segurança e front:** tabelas, rotas, payloads, regras de acesso e telas.
5. **Dependências novas:** declaradas; na fase 10, nenhuma.
6. **Plano de implementação:** as pistas, a ordem, o paralelismo e a **posse de arquivos**.
7. **Riscos:** cada risco com mitigação (semana/fuso, vazamento para cúpula, performance, direitos autorais das frases, proxy de clima, baselines).
8. **Decisões do dono:** numeradas, com data, e uma seção separada para as escolhas que o contrato fez onde não havia decisão do dono (11.28), aprovadas junto com o protótipo.
9. **Anexo:** o que foi conferido no código.

O contrato não é imutável: o que muda durante a construção volta para ele. A fase 10 tem "ajustes da construção" na seção 11.30 e "aceite do protótipo" na 11.29. A regra é que documento e código digam a mesma coisa; quando divergem, a divergência é registrada na arquitetura (`docs/arquitetura.md`, seções por fase).

As decisões do dono são o eixo. Exemplos: 27 decisões na fase 10, 30 na fase 9, 19 na fase 8, 14 na fase 7 (PROGRESSO.md, decisões 21, 20, 19 e 18). O dono também aprova o protótipo antes das telas e decide os casos sensíveis: o fluxo de branch e PR foi decidido em 01/12/2026, e a continuação da regra de finanças para a revisão semanal foi decidida em 02/12/2026 (PR #14).

O protótipo é uma pista separada (P) e bloqueia as pistas de tela. Na fase 10, o dono aprovou o protótipo antes de F2–F5 (contrato, 9.1). Isso reduz retrabalho de tela, mas não elimina: a fase 10 ainda teve 4 achados de QA e 6 baselines regravadas depois das correções (PROGRESSO.md, fase 10).

## 3. As pistas

A fase é dividida em pistas com **posse de arquivos**. O orquestrador distribui, integra, verifica e commita; os agentes não rodam `npm install` nem git que altere o repositório (PROGRESSO.md, "Regras de trabalho dos agentes"). Várias pistas rodam em paralelo, desde que não editem os mesmos arquivos. Desde 27/12/2026 cada agente tem o próprio worktree (decisão 32): uma pasta e uma branch por pista e por construtor, com testes e build próprios, e a pasta principal só sincroniza e faz merge.

O modelo de especificação de pista tem cinco partes. O exemplo da pista E1 da 10.5:

- **Objetivo:** um build estático da web, com o servidor falso e dados inventados, sem publicar nada nesta pista.
- **Regras:** o que não tocar (`e2e/`, `app-shell.tsx`, `docs/qa/`), sem git de escrita, sem `npm install`, sem `data/`, sem a porta 4317, sem e2e/Stryker/suíte inteira, um comando pesado por vez, sem dependência nova, sem comentário em código novo, texto em pt-BR pelo i18n, nada de dado pessoal real.
- **O que fazer:** itens numerados, com o caminho do arquivo e o comportamento esperado.
- **Verificação:** testes novos, comandos de tipo/lint/formatação, build e o que conferir na saída.
- **Entrega:** o que o `worker_done` deve trazer (arquivos, saídas, o que não funciona, dúvidas).

A pista também declara o que **não** sabe: "dúvida que mude o desenho: `ask`, não adivinhe". Isso é parte do contrato com o agente.

O plano da fase 10 mostra a ordem: P (protótipo) → A1 (contratos) → A2 (banco) → A3 (registro) → (B1 ∥ B4 ∥ F1) → (B2 ∥ B3 ∥ B5) → C (servidor) → (F2 ∥ F3 ∥ F4 ∥ F5) → F6 (e2e) → S/R (segurança e revisão) → correções → Q/M (QA e medição) → verificação completa → e2e completo → D (documentação) → push (contrato, 9.7). A posse é explícita: B1 é a única que toca `pages.ts`; B2 é a única que toca `reminder-horizon.ts`, `reminders.ts` e `tasks.ts`; F2 é a única que toca a página da Início; `pt-BR.ts` é compartilhado por blocos de chave.

A fase 10.5 trocou o eixo: em vez de áreas do produto, as pistas são **qualidade e processo** — A (testes sem data e ordem), B (layout, acessibilidade e mutação), C (finanças amarradas), D (pacote do front), E (vitrine) e F (processo), com V (correções visuais), T (telas no mesmo instante) e R (correções da revisão de fase) no fechamento (`docs/contratos/fase-10.5.md`). Uma fase sem funcionalidade nova gerou 24 PRs (#3 a #26), sendo 22 com merge e 2 fechados sem merge (#7 e #8) (`gh pr list --state all`, 03/12/2026).

## 4. TDD

O contrato manda TDD: "vermelho, verde, refatorar, um comportamento por vez, pela interface pública" (contrato da fase 10, seção 9). A fronteira principal é a rota HTTP com Hono, domínio e banco temporário real; a secundária é o e2e com Playwright; testes de tela usam o `fake-api` onde a regra é visual.

Onde o TDD segurou:

- **PR #4:** 18 testes novos (relógio, regra de lint, pausa do aviso), cada um visto vermelho antes de passar; 8 mutações confirmando que as proteções seguram.
- **PR #12:** com o `home.ts` antigo, os testes novos falham nos cenários de cartão; com o novo, passam.
- **PR #14:** os testes novos, com valores literais, falham com o `weekly-reviews.ts` antigo nos casos de cartão.
- **PR #16:** os testes novos do limite falham com o código antigo; o defeito do `nextAfter` apareceu ao escrevê-los.
- **PR #13:** 9 testes do script de orçamento, com prova de build real: baixar o limite para 400 kB faz o build falhar com código 1 e a mensagem certa.

Onde o TDD não foi TDD de verdade:

- **Pista E, item 7:** o teste do gasto do mês do servidor falso foi pedido como "escreva o teste que falha, depois corrija o falso"; o comportamento já era o correto, então o teste nasceu verde (PR #18). O orquestrador pediu um ajuste desnecessário (notas do orquestrador). Isso não é defeito do teste; é defeito de especificação.
- **Correções de revisão:** muitos achados viraram teste **depois** da correção, para provar a regressão. É válido como rede, mas não é o mesmo que vermelho antes.
- **Mutação:** a nota de 76,45% (27 arquivos, 4.161 alterações válidas, 819 sobreviventes e 161 sem cobertura) mostra que passar a suíte não quer dizer cobrir as decisões. O comando existe, mas a nota não é imposta nesta fase (`docs/qa/fase-10.5-telas.md`).

A lição prática: TDD funciona melhor onde o comportamento é novo e a costura é pura (dinheiro, recorrência, semana, relógio). Ele falha onde o teste é escrito para confirmar o que já existe, onde a regra é visual ou onde o falso diverge do real.

## 5. O PR

Desde 01/12/2026, nada vai direto para a `main` (PR #3; PROGRESSO.md, "Fluxo de branch e PR"):

1. Branch por pista (`feat/`, `fix/`, `test/`, `docs/`, `chore/`), com commits convencionais.
2. PR com o modelo de `.github/pull_request_template.md`: o que mudou, por que mudou, como foi verificado (comandos e o resultado lido), riscos conhecidos, revisão e merge.
3. Verificação local antes do PR: testes, tipos, lint e build da área; e2e quando mexe em tela; mudança visível leva evidência de tela.
4. Revisão por um agente separado, com contexto limpo e **modelo diferente do autor** (os autores são DeepSeek; o revisor de PR é GPT-6 Luna pelo OpenCode). Ele lê o diff inteiro, confere as afirmações do autor, diz o que não conseguiu verificar e classifica cada achado em bloqueante, importante ou sugestão. Só aprova sem bloqueante nem importante em aberto.
5. Correções entram como novos commits na mesma branch, com resposta a cada achado. Depois de duas rodadas com discordância, o dono decide.
6. O CI do PR é o portão: vermelho não está pronto; não se desliga teste nem se relaxa regra para passar. Mudar o CI só com o dono.
7. Merge squash, branch apagada, só com CI verde, revisão aprovada e nada em aberto. PR que toca autenticação, cofre e criptografia, sessão, exportação, importação e backup, migração de banco, segurança HTTP, CI ou dependências espera aprovação explícita do dono.

O hook `.githooks/pre-push` recusa push direto na `main`; a `main` protegida no GitHub exige PR com squash, os jobs `verificar`, `segredos` e `telas` verdes e conversas resolvidas, sem push forçado nem exclusão (PR #3; ruleset "main protegida", atualizado em 03/12/2026 no PR #22). A proteção **não** exige aprovação de revisão no GitHub: `required_approving_review_count: 0`, porque o revisor é um agente e não uma conta; a aprovação é conferida pelo orquestrador antes do merge (PR #3). É uma limitação do processo, não um detalhe.

Números do fluxo: 26 PRs no total, 23 com merge e 3 fechados sem merge (#1, #7 e #8); este PR de documentação é o #27 (`gh pr list --state all`, 03/12/2026). O PR #1 foi substituído pelo #3 depois da reescrita do e-mail no histórico; o conteúdo era o mesmo e as duas rodadas de revisão continuaram valendo (PR #3). Os PRs #7 e #8 foram diagnósticos temporários, fechados sem merge, e o #9 foi uma correção de dependência (`cross-spawn` 7.1.2, GHSA-ghv9-86vm-4v8m). Os PRs #17 e #21 a #26 entraram na `main` em 03/12/2026.

## 6. A revisão por modelo diferente

Há dois níveis:

- **Revisão de PR:** GPT-6 Luna, contexto limpo, modelo diferente do autor. É a revisão do diff inteiro, com classificação de gravidade e a obrigação de dizer o que não conseguiu verificar.
- **Revisão de fim de fase:** `/code-review high` com Opus 5.5, numa sessão separada, sobre a fase inteira contra o resto do código, mais uma auditoria rotativa de uma área antiga (contrato da 10.5, decisão 5). A segunda opinião é o GPT-6 Luna pelo OpenCode, com o mesmo escopo.

O que a revisão pegou, em números: 45 achados na fase 8 (9 altos), 25 na fase 9 (4 altos) e 23 na fase 10 (1 alto) (`docs/revisao/fase-8.md`, `fase-9.md`, `fase-10.md`). Os altos eram, em boa parte, de **composição**: desfazer que perde filhos de outro membro, moeda trocada mantendo a taxa, nota especial saindo do escopo por um vínculo, sugestão de realizado que não chega ao cartão. São coisas que um teste de unidade por peça não vê.

O que a revisão **não** pegou:

- **Segurança:** as auditorias separadas acharam 4 altos que a revisão e os testes deixaram passar — a importação de Finanças não ligada ao app (fase 5), dois altos de acesso na fase 6 (blocos de banco e desfazer sem conferir a cúpula) e o diário/revisão vazando para cúpula pelo vínculo de projeto (fase 10) (`docs/seguranca/fase-5.md`, `fase-6.md`, `fase-10.md`).
- **Runtime:** o tema escuro medido como claro (PR #11) não é visível no diff; só apareceu como falha intermitente no CI.
- **Ponteiro:** arrastar que encolhia o cartão e alças que não existiam (fase 9) só apareceram no QA no Chrome (`docs/qa/fase-9.md`).
- **Limite:** o `nextAfter` perdendo a última ocorrência (PR #16) só apareceu na mutação.
- **Ambiente:** o fuso do processo no calendário (fase 2) só apareceu no CI em UTC.

O contrato da 10.5 pede anotar, para cada achado, se era real e **qual revisor pegou**, para decidir com números se a segunda opinião fica (decisão 5). A revisão de fim da 10.5 foi a primeira com esse registro completo (`docs/revisao/fase-10.5.md`): **17 achados distintos** — 13 do Opus, 6 da Luna e 2 em comum (restauração e importação conferindo o servidor só pela porta; falta de `docs/contratos/fase-0.md`). O Opus teve **6 defeitos de código corrigidos** no PR #25 e a decisão de texto que virou o #26; a Luna **não corrigiu nenhum**, mas acrescentou **3 riscos reais** que só ela viu (manifesto sem anexo, verificação de layout com `overflow: hidden` e Defender no CI), além de 1 item que não era defeito (Pages). Dos 17, 7 foram corrigidos, 7 ficaram registrados como risco, 1 foi avaliado sem mudança e 2 não eram defeito.

A conclusão que esses números permitem, **para esta fase**: a segunda opinião não mudou o código, mas mudou o registro de risco — 3 riscos reais só ela viu, e ela confirmou os 2 achados em comum. Como revisora dos PRs de correção, a mesma Luna pegou 2 defeitos que as correções criaram (#25 e #26), ambos corrigidos com teste. A conclusão que eles **não** permitem: generalizar a taxa de acerto ou decidir sozinhos se a segunda opinião fica, porque é uma fase só, os revisores usam modelos diferentes, não houve medição de tempo ou custo por revisão e não há terceira opinião para desempatar. O limite é o de um estudo de caso, não o de uma amostra.

## 7. O CI como portão

O CI (`.github/workflows/ci.yml`) roda em `windows-latest` e tem três jobs:

- **`verificar`:** `npm ci`, varredura de segredos própria (`scripts/scan-secrets.mjs --all`), `npm run typecheck`, `npm run lint` (com 6 GB de heap só nesse passo), `npm test`, build do front com o orçamento de tamanho, `npm audit --omit=dev --audit-level=high` e licenças.
- **`telas`:** layout e acessibilidade em todas as telas, com timeout de 40 min e sem `continue-on-error` desde o PR #22. Roda o spec 12 nos projetos `telas-desktop` e `telas-360`; na primeira execução, o runner não resolvia `cupula.localhost` e o passo que registra o nome no `hosts` foi acrescentado (PR #11). Os dois projetos prendem navegador e servidor no mesmo instante e falham se algum sair do dia (PR #22).
- **`segredos`:** gitleaks, com `contents: read` e `pull-requests: read` (o segundo foi acrescentado no PR #3 para o gitleaks não receber 403).

Fora do CI de PR, desde 05/12/2026:

- **Auditoria diária** (`.github/workflows/auditoria.yml`): o mesmo `npm audit --omit=dev --audit-level=high` todo dia às 9h UTC na `main`. Nasceu do PR #29, que caiu por um alerta do DOMPurify publicado duas horas depois do último merge verde: com a auditoria diária, um alerta novo aparece no mesmo dia, por e-mail, antes de alguém abrir PR. O portão do PR não muda: enquanto o alerta existir, o `verificar` continua vermelho. Num repositório público, o GitHub desliga workflow agendado depois de 60 dias sem atividade no repositório; se o projeto parar tanto tempo, é preciso religar na aba Actions.
- **Prettier no commit** (`scripts/check-staged-format.mjs`, chamado pelo `.githooks/pre-commit`): três PRs da fase 10.5 caíram por formatação esquecida; o hook barra antes do push. Ele confere em lotes de 100 arquivos (limite de linha de comando do Windows) e confere a versão da pasta de trabalho, não a do stage, então um `git add -p` pode ser julgado pelo arquivo inteiro.

O que **não** está no CI:

- **e2e completo:** é local. O `PROGRESSO.md` registra a decisão; a consequência é que "CI verde" não quer dizer e2e verde.
- **Comparação de imagens:** é local. As baselines são comparadas na máquina, não no runner.
- **Mutação:** é comando local (`npm run test:mutation`), com nota registrada e não imposta.
- **Medições de desempenho:** são locais, com scripts e relatórios em `docs/medicoes/`.

O job `telas` nasceu com `continue-on-error` para não bloquear enquanto a taxa de falha falsa era desconhecida; o PR #22 tirou a exceção, depois de 26 execuções concluídas desde `48d9291` com o `telas` verde, e o CI da `main` ficou verde em `e753ec0` (PR #22). A proteção da `main` passou a exigir os três jobs — `verificar`, `segredos` e `telas` —, conferida no ruleset "main protegida" em 03/12/2026. O portão de acessibilidade/layout deixou de ser parcial.

Números do CI: o PR #10 mediu três rodadas verdes seguidas, com os prazos antigos, em cerca de 15, 19 e 15 min; o job `telas` rodou 130 testes em 7 min na primeira versão e 134 testes com as correções (PR #11); com o relógio fixo, a medição local de 03/12/2026 deu 69 verdes em `telas-desktop` e 69 em `telas-360` (PR #22). O e2e completo do PR #6 levou 28 min (491 passaram, 272 pulados).

O CI também ficou instável por motivo de infraestrutura: os testes do cofre estouravam prazo quando o runner ficava lento, e a `main` sem mudança nenhuma também ficou 2 a 3 vezes mais lenta na mesma madrugada. O PR #4 teve três rodadas vermelhas sem relação com o diff; os PRs #7 e #8 foram diagnósticos temporários; o #5 excluiu a pasta do repositório e a temporária do antivírus do runner; o #10 mudou `TEMP`/`TMP` para o disco rápido e devolveu os prazos de 60 s para 20 s. A medição do #8 mostrou que o custo estava no checkpoint do WAL do SQLite (cerca de 200–340 ms por banco), não no `close`, e que o disco `D:` reduzia a mediana por banco de 404–458 ms para 171–184 ms no modo antigo (PR #10). Ainda assim, três rodadas reduzem a dúvida, não provam que a travada nunca volta (PR #10, riscos).

## 8. Os outros portões

O processo não depende de um portão só. Além do CI e da revisão:

- **Segurança:** auditoria separada, com modelo de ameaça e relatório em `docs/seguranca/`. Números: 93 achados registrados nas fases 0 a 10, informativos incluídos; 4 altos e 0 críticos. Os 4 altos foram corrigidos; os das fases 6 e 10 têm teste de regressão na fronteira HTTP (PROGRESSO.md).
- **QA no Chrome:** navegador real, 1280 e 360 px, claro e escuro, teclado, console e rede. Números: 94 achados nas fases 0 a 10; 13 na fase 1 (mais 4 no reteste), 18 na fase 2, 11 na fase 8, 6 na fase 9, 4 na fase 10.
- **Medição:** scripts próprios e metas por fase, em `docs/medicoes/`. Exemplos: feed de mês cheio p95 45 ms na fase 2 (meta 80); lista de Finanças p95 18–26 ms depois das correções (meta 50); quadro de 1.000 sonhos 17,76 ms (meta 100) na fase 9; Início inteira 58,54 ms (meta 150) na fase 10 (PROGRESSO.md).
- **Documentação:** `docs/arquitetura.md`, `SECURITY.md`, ADRs e `PROGRESSO.md`. O `PROGRESSO.md` é o arquivo de retomada: estado, decisões, limitações e o que depende do dono.

O QA e a segurança são os portões que mais pegam o que o autor não vê. A fase 5 é o exemplo mais claro: a auditoria achou a importação não ligada ao app, e o QA achou 9 defeitos de tela; a revisão de código do repositório inteiro achou mais 17 (7 de domínio e 10 de e2e) (PROGRESSO.md, fase 5).

## 9. As decisões do dono

O dono decide o produto e os casos sensíveis; o orquestrador não decide no lugar dele. O registro fica no `PROGRESSO.md` (seção "Decisões do dono do produto") e nos contratos:

- 27 decisões na fase 10, 30 na fase 9, 19 na fase 8, 14 na fase 7 (PROGRESSO.md, decisões 21, 20, 19 e 18).
- 6 decisões na 10.5: fazer as seis pistas antes da fase 11; demonstração no GitHub Pages do próprio repositório; `README.en.md` separado; importação do Notion/Obsidian para a fase 12 ou 13; revisão de fim de fase com Opus 5.5 e segunda opinião GPT-6 Luna; fluxo de branch e PR (contrato da 10.5).
- Aprovação explícita para merge que toca CI, dependências, autenticação, cofre, sessão, exportação/importação/backup ou migração. Exemplos: o dono aprovou a mudança do CI no PR #5 ("sim, pode fazer"), a permissão do job `segredos` no PR #3, o merge do PR #11 (dependências e CI) e o do #13 (build) (PRs #3, #5, #11, #13).
- Decisão de produto em cima de um achado: a continuação da regra de fatura na revisão semanal foi decidida pelo dono em 02/12/2026 e virou o PR #14; o dono aprovou o limite de 20 pixels e a regravação do #17, e aprovou tornar o `telas` obrigatório no #22, em 03/12/2026 (PRs #17 e #22).

O padrão é: o contrato leva as perguntas com recomendação; o dono aceita, rejeita ou muda; a decisão volta numerada para o contrato e para o `PROGRESSO.md`; o código segue. Quando a decisão muda durante a construção, o contrato ganha uma seção de ajustes (fase 10, 11.30).

## 10. O que funcionou

- **Contrato antes do código.** As fases com contrato fechado e protótipo aprovado chegaram ao fim com menos surpresa de produto. A fase 7, com a regra "Pessoas é sempre pessoal" decidida antes, teve 0 crítico, 0 alto e 0 médio na auditoria (PROGRESSO.md, fase 7).
- **Pistas com posse de arquivos.** 421 commits entre 11/11 e 03/12/2026, com várias pistas em paralelo sem sobreposição de arquivos (`git log`; contrato, 9.7).
- **Testes em volume.** 8.017 testes no fechamento da fase 10 (5.144 + 2.873) e 490 e2e verdes (PROGRESSO.md, fase 10). O volume não é prova de qualidade, mas dá uma rede que pegou regressões reais, como a Roda da Vida na fase 9.
- **Revisão por outro modelo.** Pegou composição, contrato e falso divergente: 260 achados documentados nas fases com contagem. Ela registrou 9 achados altos na fase 8 e 4 na fase 9, corrigidos antes do fechamento. Não há medição do que outro portão teria pego sem ela.
- **Segurança separada.** 0 críticos e 4 altos, todos corrigidos. O modelo de ameaça por fase (membro de cúpula com papel menor, provedores externos, Openverse, Open-Meteo) encontrou caminhos que a revisão de código não encontrou.
- **QA no navegador.** 94 achados, muitos de interação que nenhum teste unitário vê: arrastar, alças, foco, rolagem lateral em 360 px, console.
- **Barreiras automáticas que ficaram.** Relógio fixo + lint (PR #4), servidor próprio por spec visual (PR #6), layout + axe no CI (PR #11), orçamento de pacote (PR #13), mutação (PR #11), hook de pré-push e `main` protegida (PR #3).
- **A pista D mediu antes de agir.** A medição mostrou que nada precisava sair da carga inicial; em vez de inventar trabalho, a pista criou o orçamento para não regredir (PR #13; `docs/medicoes/fase-10.5-pacote.md`).

## 11. O que não funcionou

- **A revisão chega tarde.** A fase 8 teve 45 achados, 9 altos; a fase 9, 25, 4 altos; a fase 10, 23, 1 alto. São correções em cima de uma fase já construída. Revisão por pista reduz o intervalo, mas a revisão de fase inteira continua sendo o maior evento de retrabalho.
- **Segurança não é substituta da revisão, nem o contrário.** Quatro altos escaparam dos testes e da revisão e só apareceram na auditoria: importação de Finanças não ligada, dois de acesso na fase 6 e o diário vazando para cúpula na fase 10.
- **O QA não é refeito depois das correções em toda fase.** A fase 4 e a fase 5 registraram que o QA não repetiu os roteiros; a fase 10.5 compensou com teste automatizado de tela e, no fim, tornou o `telas` obrigatório (PR #22).
- **O e2e não está no CI.** As imagens são comparadas na máquina, não no runner. "CI verde" não prova e2e verde nem regressão visual. A suíte completa já levou 28 min (PR #6) e não roda em toda mudança.
- **A tolerância de 1% escondeu tela velha.** O PR #17 regravou 142 imagens, muitas desatualizadas, e apertou o limite para 20 pixels por imagem (`maxDiffPixels: 20`); entrou na `main` em 03/12/2026. O limite continua local e vale para esta máquina: outra placa de vídeo ou versão do Chrome pode passar de 20 pixels.
- **A aparência não era verificada até a captura.** As capturas do README revelaram 4 defeitos que a suíte não pegava — plural do zero, nome cortado no meio da letra, "Fim do quadro" na borda e intervalo truncado no celular —, corrigidos no PR #23 com 42 imagens regravadas. A captura entrou como verificação, mas a conferência continua humana: o script não tem teste automático.
- **Testes instáveis sem nome.** 1 de 3.175 testes da web falhou uma vez e o nome não foi guardado (PR #11); a causa é desconhecida. A pista B também mediu 28 de 59 testes vermelhos no baseline de telas, 1.613 nós de acessibilidade (soma dos itens da tabela de regras) e 79 vazamentos — dívida que existia e não era vista.
- **O CI ficou instável por infraestrutura.** Três rodadas do PR #4 falharam sem relação com o diff; foram precisos dois PRs de diagnóstico (#7 e #8) e dois de correção (#5 e #10). O `telas` deixou de poder falhar sem bloquear no PR #22, mas a instabilidade do runner não acabou.
- **O TDD não foi universal.** A pista E pediu um teste que falhasse para corrigir o servidor falso, mas o comportamento já era o correto (PR #18). Muitas correções de revisão ganharam teste depois, não antes.
- **A segunda opinião tem número em uma fase só.** O contrato da 10.5 manda anotar qual revisor pegou cada achado. Na revisão de fim da 10.5, o Opus achou 13, a Luna 6 e os dois 2 iguais; o Opus teve 6 defeitos de código corrigidos e a Luna nenhum, mas 3 riscos reais só ela viu. Uma fase não mede taxa de acerto nem custo, e a decisão de manter ou não a segunda opinião continua sem base para generalizar.
- **Documentação faltou.** `docs/revisao/fase-6.md` não existe; o total da revisão da fase 6 é desconhecido. O `PROGRESSO.md` registrou que o QA da fase 8 não estava na árvore quando a documentação foi escrita (hoje está). O placar tem buracos por isso.
- **O orquestrador errou.** Contou 65 testes quando eram 67, disse "tipos limpos" com o comando errado, comparou imagens por nome repetido, pediu ajuste desnecessário no servidor falso e deixou sessões fantasmas escreverem. A lista está em `docs/licoes.md`, seção 6.
- **A demonstração não tem teste automatizado.** O PR #18 conferiu 14 rotas e 9 capturas à mão; não há e2e, axe nem orçamento de tamanho para os ~7 MB da demo. A primeira entrega tinha ícones como texto, aviso cobrindo o menu e rotina às 04:00 com os testes direcionados da pista verdes (notas do orquestrador; PR #18).

## 12. Custo e ritmo

O que se pode medir: 421 commits entre 11/11 e 03/12/2026 (`git log`), 26 PRs, 24 deles na 10.5 (#3 a #26) (`gh pr list`). O que não se pode medir com a fonte atual: horas de trabalho, tokens, custo por fase e tempo de parede por pista. Não há registro; é **não medido**.

O ritmo da 10.5 mostra o custo de qualidade: uma fase sem funcionalidade nova gerou 24 PRs (#3 a #26), dois deles só de diagnóstico de CI, um de dependência, um de correções visuais em duas rodadas, um de telas, um de revisão de fase e um de texto de Pessoas (#26). Em compensação, deixou barreiras que valem para as próximas fases: relógio fixo no Vitest e no e2e, lint de data, servidor por spec visual, limite de 20 pixels, layout/axe no CI com `telas` obrigatório, orçamento de pacote e o comando de mutação.

## 13. Como repetir

1. Escreva o contrato da fase com fontes, escopo, não escopo, critério de pronto, decisões, esquema, API, segurança, front, riscos e plano de pistas.
2. Leve as perguntas ao dono, cada uma com recomendação; registre as decisões numeradas.
3. Faça o protótipo e peça o aceite antes das telas.
4. Divida em pistas com posse de arquivos e uma especificação de cinco partes (objetivo, regras, o que fazer, verificação, entrega).
5. Exija TDD onde o comportamento é novo; onde não for, diga que o teste nasceu verde e por quê.
6. Rode o PR por pista: branch, modelo de PR, verificação local, revisão por modelo diferente, no máximo duas rodadas antes do dono.
7. Leia o CI job a job; não aceite `continue-on-error` como verde.
8. Rode segurança, QA no Chrome, medição e e2e separados; cada um com relatório próprio.
9. Feche a fase com `/code-review high` em sessão separada, corrija os achados reais e registre o que ficou aceito.
10. Atualize `PROGRESSO.md`, a arquitetura, o `SECURITY.md` e as lições. Se um número não tem fonte, escreva "não medido".

## 14. Fontes

- `PROGRESSO.md`: estado, decisões do dono, regras de trabalho, limitações e números de fechamento de cada fase.
- `docs/contratos/fase-0.md` a `fase-10.md` e `fase-10.5.md`: contratos e planos de pista.
- `docs/revisao/fase-*.md`: achados de revisão (a fase 6 não tem relatório; a 10.5 tem `fase-10.5.md`).
- `docs/seguranca/fase-*.md`: auditorias e contagens por gravidade.
- `docs/qa/fase-*.md` e `docs/qa/fase-10.5-telas.md`: QA no Chrome, baseline de telas e mutação.
- `docs/medicoes/fase-*.md` e `docs/medicoes/fase-10.5-pacote.md`: medições de desempenho e pacote.
- `.github/workflows/ci.yml`, `.github/pull_request_template.md` e `.githooks/pre-push`: portões.
- PRs #1 a #26 (`gh pr list --state all`, `gh pr view N`): o que mudou, a verificação e a revisão de cada um.
- `git log`: commits e datas.
- Notas do orquestrador: erros de contagem, comando, comparação de imagens e ajuste desnecessário.
