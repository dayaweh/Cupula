# QA — Fase 5 (Finanças)

Data: 18/11/2026. Escopo: QA manual exploratório de **Finanças** — contas e cartão, lançamentos com anexo, transferências, faturas e parcelas, recorrências e assinaturas, orçamento, meta financeira, importação CSV/OFX e exportação, os seis painéis, busca/paleta, agenda, sino, nota, estados, teclado e responsivo —, com o app real (`apps/server` + build de `apps/web`) no Chrome instalado, dirigido por Playwright, como uma pessoa usaria. Nenhum arquivo de `apps/` ou `packages/` foi alterado por esta tarefa; o único arquivo do repositório criado é este.

Base da rodada: **começou** no commit `aa9f705` (`perf(domain): saldo da conta por agregado e estorno abatendo a fatura na agenda e nos lembretes…`). No início, a árvore tinha alterações **não commitadas de outro agente (R3)** em `apps/web/src/pages/finance/import-page.tsx`, `import-mapping-step.tsx`, `packages/contracts/src/finance-import.ts`, `services/finance-budgets.ts`, entre outros. Durante a rodada, R3 commitou **`ae7d40d`** (`fix: tela de importacao usa o mapeamento da previa, orcamento do mes e alertas por indice…`) às 17:29. No encerramento, `HEAD` era **`7db19ef`** (`ci: lint com 6 GB de heap e ganchos de orcamento sem expressao void`), que mexe em `.github/workflows/ci.yml` e em `packages/domain/src/services/index.ts` e **não foi retestado**.

Por causa disso, a rodada usou **dois builds**: o primeiro às 16:56 (árvore como estava), e o segundo às 17:48, já com o commit `ae7d40d` (o `7db19ef` é posterior ao segundo build). Os fluxos que o R3 tocou (importação, orçamento), os achados de fatura, desfazer e calendário foram **refeitos no segundo build**; os números e capturas citados abaixo são do build final, salvo indicação em contrário.

Regra que esta rodada respeitou: **sem Google, sem rede externa**. O servidor subiu com `Google` desligado (`clientId`/`clientSecret` nulos), cofre e banco temporários em `%TEMP%`, e o único Chrome foi o instalado, em `channel: 'chrome'`.

## Como rodar

Pré-requisitos: Node 26.13.0, Google Chrome em `C:\Program Files\Google\Chrome\Application\chrome.exe` e as dependências já instaladas. Nada foi baixado (sem `npm install`, sem `npx playwright install`).

1. Build temporário, **nunca** em `apps/web/dist` (outro agente usa):

   ```powershell
   cd apps/web
   npx vite build --outDir "$env:TEMP\opencode\qa5\web-dist" --emptyOutDir
   ```

   O primeiro build levou 2,88 s; o segundo (depois do commit do R3), 4,20 s, em `…\qa5\web-dist-b`. O aviso de sempre do bloco de Anotações (828 kB).

2. **Servidor real da Cúpula** pela composição do `main.ts` (`createCupula` + `createApp`), num lançador de QA de ~120 linhas (`…\qa5\scripts\servidor.mjs`), porque o `main.ts` não aceita `webDist` por ambiente. Porta **4485**, cofre em `…\qa5\data`, Google desligado:

   ```powershell
   $env:QA5_PORT='4485'
   $env:QA5_DATA="$env:TEMP\opencode\qa5\data"
   $env:QA5_WEB_DIST="$env:TEMP\opencode\qa5\web-dist-b"
   node scripts/servidor.mjs
   ```

   O app abre em `http://cupula.localhost:4485`. O lançador também expõe dois canais **de QA** (`GET /qa5/run-horizon` e `GET /qa5/run-job?kind=…`), usados só para enfileirar e rodar jobs reais (`agenda.reminder_horizon`, `reminders.fire`, `finance.materialize`) na hora — o app entregue não tem essas rotas (ver "Observações de instrumentação").

3. Conta de teste criada pelo fluxo de primeiro acesso (`/` → "Boas-vindas à Cúpula"), com senha gerada por esta rodada e não registrada aqui. O cadastro é rápido; o gargalo é o Argon2 do login (~0,4 s).

4. Chrome real via `@playwright/test` do `node_modules` da raiz (importado por caminho absoluto, `…/node_modules/playwright/index.mjs`) em scripts temporários: `channel: 'chrome'`, `headless: true`, `locale: 'pt-BR'`, `timezoneId: 'America/Sao_Paulo'`. Cada script coleta console, `pageerror`, respostas ≥ 400 e requisições falhas.

5. Capturas em `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa5\shots\`; passos em `…\qa5\passos.jsonl`. A pasta foi removida no encerramento (ver o fim).

## O que foi coberto

|   # | Fluxo                                                                                                   | Como terminou                                                                                                                           |
| --: | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | Critério, contas: Nubank (corrente, R$ 2.000,00), Carteira (dinheiro) e cartão Visa (fecha 3, vence 10) | ok: patrimônio R$ 2.000,00; cartão com limite R$ 5.000,00 e "Fecha dia 3 · Vence dia 10"                                                |
|   2 | Despesa de R$ 45,90 em Alimentação › Mercado com foto do cupom (anexo)                                  | ok: "1 anexo", `cupom.png` no formulário e `attachments: 1` na API                                                                      |
|   3 | Transferência de R$ 100,00 corrente → carteira e os dois saldos                                         | ok: Nubank R$ 1.854,10 e Carteira R$ 100,00 na tela e na API                                                                            |
|   4 | Compra de R$ 600,00 em 3× no cartão; três parcelas em faturas seguidas; pagar a fatura pela corrente    | ok: 3 × R$ 200,00 em dez/2026, jan/2027 e fev/2027; fatura paga e dívida R$ 400,00. O diálogo de pagamento **não fecha** (QA-5-02)      |
|   5 | Recorrência "Aluguel, R$ 1.500,00, todo dia 5"; vencimento no calendário, aviso no sino e confirmação   | ok: 05/12 na grade e na Agenda (fonte ligada), lembrete 03/12 e sino com "Aluguel"; pago pela lista (Aluguel) e pela Início (Netflix)   |
|   6 | "Netflix" como assinatura, com custo anual no painel                                                    | ok: R$ 39,90/mês, custo anual R$ 478,80, "1 assinatura ativa"                                                                           |
|   7 | Orçamento de R$ 800,00 em Alimentação, barra e alerta de 80 %                                           | ok: barra em 80,11%, selo "Entre 80 % e 100 %" e notificação "Orçamento de Alimentação: 80%"                                            |
|   8 | Meta "Reserva de emergência R$ 10.000" pela fonte finanças, mudando com um depósito                     | ok: 5% (R$ 500,00 de R$ 10.000,00) depois da transferência para a Poupança; "Contas da meta: Poupança"                                  |
|   9 | Importar OFX e CSV com duplicados na segunda importação                                                 | ok: OFX "Já importado" (3 de 3) e CSV "Provável duplicado" (2 de 2); refeito do zero no build final com arquivos novos                  |
|  10 | Exportar CSV (BOM, `;`, vírgula decimal, fórmula neutralizada)                                          | ok: BOM `EF BB BF`, 8 colunas com `;`, `-10,00`, `'=SOMA(A1)`                                                                           |
|  11 | Os seis painéis                                                                                         | ok: Gastos, Receita × despesa, Patrimônio, Projeção, Maiores gastos e Fluxo, cada um com tabela equivalente                             |
|  12 | Desfazer um lançamento                                                                                  | **falhou**: "Não deu para desfazer a exclusão" (QA-5-01)                                                                                |
|  13 | Teclado: critério inteiro sem mouse nos pontos principais                                               | ok: `N`, Tab/Enter, seleção de conta/categoria, descrição, `Lançar`, Esc e paleta com `Ctrl+K`                                          |
|  14 | 1280 e 360 px, claro e escuro                                                                           | ok em geral: sem rolagem lateral, gráficos rolam no cartão, listas viram cartões; **alvos de toque < 44 px** em vários botões (QA-5-04) |
|  15 | Integrações: Agenda e grade com a fonte "Finanças", busca/paleta, nota, Atividades, sino                | ok, com ressalvas: fonte vem desligada (QA-5-06), clique na grade não abre (QA-5-03), só lançamento liga a nota (QA-5-08)               |
|  16 | Estados vazio, carregando e erro em cada tela; console sem CSP                                          | ok: os sete erros com "Tentar de novo"; vazios vistos no começo; **nenhum erro de CSP** em nenhuma tela                                 |

Total: 54 scripts no total (roteiros, diagnósticos, `lib.mjs` e o lançador); **88 capturas** em `shots/` e 71 linhas em `passos.jsonl`. Vários passos foram refeitos por seletor do próprio roteiro (por exemplo `getByLabel('Conta', { exact: true })` batia no filtro e no formulário; o título da nota só salva com digitação real, não com `fill`). Esses foram refeitos e não entram como achado.

## Achados

Legenda de severidade: Bloqueante, Alta, Média, Baixa, Cosmética. Nada foi corrigido por esta tarefa. Nos achados sem menção a console ou rede, não houve erro de console nem requisição falha no momento da reprodução (os `net::ERR_ABORTED` de navegação e os erros provocados de propósito no roteiro de estados não contam).

### QA-5-01 — "Desfazer" a exclusão de um lançamento falha e o lançamento não volta (Alta)

**Onde provavelmente está:** o log de Atividades grava as escritas de Finanças com o tipo `finance_transaction_edit` (e não `finance_transaction`), mas o desfazer procura o tipo sem sufixo:

- `apps/web/src/pages/finance/finance-undo.ts` — `undoFinanceTransactionDeletion` filtra `item.entityType === 'finance_transaction'` (linha 22) e `action === 'delete'`;
- `packages/domain/src/services/finance-transactions.ts:109` grava a atividade com o tipo `_edit`; a API de Atividades devolve, por exemplo, `{ action: 'delete', entityType: 'finance_transaction_edit', entityId: '<id da transação>' }`.

Como nenhuma entrada casa, o desfazer desiste e mostra o aviso de falha.

**Reproduzir:**

1. Abra `/financas/lancamentos` com pelo menos um lançamento.
2. No cartão do lançamento, use "Apagar …" e confirme "Apagar lançamento".
3. No aviso "Lançamento apagado", clique **"Desfazer"**.

**Esperado (7.2 e critério de pronto: "desfazer um lançamento"):** o lançamento volta para a lista, com o mesmo valor, data e anexos, e o aviso confirma "Lançamento restaurado".

**Obtido:** o aviso vira **"Não deu para desfazer a exclusão"**, e a lista continua sem o lançamento (`GET /api/v1/finance/transactions` antes 1, depois 0; depois do clique continua 0). A entrada correspondente existe em Atividades ("Lançamento excluído", com "Desfazer"), mas o desfazer do aviso de Finanças não a encontra. Confirmei no build final, com a transação importada "Cafe exemplo" e, antes, com a "Padaria do bairro".

**Evidência:** `…\qa5\shots\qa5-36-desfazer-final.png` (aviso de falha) e `qa5-22b-aviso-desfazer-1280.png` (aviso com "Desfazer"); `passos.jsonl` com `"passo":"build final: desfazer e clique na grade"` (`aviso: "Lançamento apagado\nDesfazer"`, `avisoDepois: "Não deu para desfazer a exclusão"`, `depois: 0`) e `"passo":"atividade e fluxo"`, com a entrada `entityType: "finance_transaction_edit"`.

**Por que importa:** é item explícito do critério de pronto e é o caminho que a própria tela oferece logo após excluir; o aviso "Desfazer" aparece como se fosse funcionar, e quem apaga por engano não tem retorno por ali. A correção é alinhar o filtro ao tipo que o serviço grava (ou gravar o tipo canônico e ajustar os rótulos), com um teste que apague e desfaça pela tela.

### QA-5-02 — Pagar a fatura deixa o diálogo aberto, já apontando para a fatura seguinte (Média)

**Onde provavelmente está:** `apps/web/src/pages/finance/statement-panel.tsx` recalcula a fatura selecionada a cada leitura (`selected = currentMonth`, linhas 92–101) e monta o `StatementPayDialog` com `key={month:paidCents}` (linhas 327–332); ao pagar, a fatura paga deixa de ser "aberta", o mês selecionado passa para a seguinte e o corpo do diálogo é remontado com o novo valor. O `onOpenChange(false)` do `onSuccess` (`statement-pay-dialog.tsx`, ~linha 141) não chega a fechar a janela nesse remonte.

**Reproduzir:**

1. Abra um cartão com fatura em aberto (aqui, "QA Cartão", fatura de dez/2026, R$ 50,00).
2. Clique "Pagar fatura" e confirme "Pagar" com a conta corrente.
3. Espere o aviso de sucesso e olhe a janela.

**Esperado:** o diálogo fecha com o aviso "Fatura paga" (o padrão do próprio `onSuccess`), e a tela mostra a fatura paga e a próxima.

**Obtido:** o diálogo **continua aberto**, agora com o título "…fatura de **jan/2027**", "Falta pagar R$ 50,00" e o botão "Pagar" habilitado — um segundo clique pagaria a fatura seguinte sem a pessoa ter pedido. A lista atrás já mostra dez/2026 "Paga". Repetiu igual na Visa (dez paga, janeiro em foco).

**Evidência:** `…\qa5\shots\qa5-14-fatura-paga-1280.png` (dez/2026 com selo "Paga" atrás e o diálogo em jan/2027) e `qa5-35-pagar-fatura-final.png`; `passos.jsonl` com `"passo":"pagar fatura no build final"` (`dialogoAberto: 1`, `depois` com "fatura de jan/2027", `faturas` com dez `paid` e jan `open`).

**Por que importa:** o critério pede "pagar a fatura"; pagar duas por engano mexe no saldo da conta e na dívida do cartão, e o desfazer desse pagamento não é oferecido na tela. Além disso, o comportamento contraria o código do próprio diálogo e o padrão dos outros formulários.

### QA-5-03 — Clicar num vencimento na grade do mês do calendário não abre nada (Média)

**Onde provavelmente está:** `apps/web/src/pages/calendar/calendar-shell.tsx` (`openOccurrence`, linhas 1755–1797) trata `event`, `task`, `routine`, `habit` e `reminder`, mas **não tem `case 'bill'`**; o provedor de Finanças (`packages/domain/src/agenda/providers/finance.ts`) monta `navigable: true` e `meta` sem `link`, então o caminho do servidor (`internalOccurrenceLink`) também não resolve. A Agenda (fora da grade) usa `BillAgendaRow`, que navega e oferece "Pagar"; a grade usa o chip e cai no `switch`.

**Reproduzir:**

1. Ligue a fonte "Finanças" na barra lateral do calendário (ver QA-5-06).
2. Abra `/calendario?view=mes`, novembro de 2026.
3. Clique no chip "Aluguel" (05/12) ou "Netflix" (18/11).

**Esperado (I1 e o padrão da Agenda/Início):** o clique abre o destino do vencimento — a conta ou a recorrência (`/financas/contas/…` ou `/financas/recorrencias?recorrencia=…`).

**Obtido:** nada acontece: a URL continua `…/calendario?view=mes`, nenhum diálogo abre e nenhum aviso aparece. Na visão Agenda, o mesmo item é uma linha acionável (com "Pagar") e leva ao destino.

**Evidência:** `…\qa5\shots\qa5-36-grade-clique-final.png` e `qa5-23c-grade-mes-com-financas-1280.png`; `passos.jsonl` com `"passo":"build final: desfazer e clique na grade"` (`urlAntes` igual a `urlDepois`, `dialogos: 0`) e `"passo":"agenda e grade com Finanças ligada"` (3 contas na Agenda, chips "Netflix" e "Aluguel" na grade).

**Por que importa:** o vencimento na grade é o lugar mais visível da integração (I1) e a expectativa criada pela Agenda e pela Início é a mesma; um chip que parece botão e não faz nada é pior que um chip somente leitura.

### QA-5-04 — Vários botões ficam abaixo de 44 px no celular (Média)

**Onde provavelmente está:** os controles de página não herdam o mínimo de 44 px que os diálogos aplicam (`max-lg:[&_button]:min-h-11`). Medidos a 360 px, no build final:

- Orçamento: "Editar orçamento de …" com **32 px** e "Mês anterior"/"Mês seguinte" com **38 px**;
- Recorrências: abas "Recorrências"/"Assinaturas" com **40 px**;
- Relatórios: setas de mês e "Ver como tabela" com **32 px**;
- Importar: etapas "1 Envio / 2 Mapeamento / 3 Prévia" com **36 px** e "Escolher arquivo" com 32 px;
- Lançamentos: "Limpar filtros" com **32 px**.

**Reproduzir:**

1. Abra o app em 360 px (§7.3 e critério "toque de 44 px").
2. Em cada tela acima, meça a altura dos botões (ou tente tocar com o dedo).

**Esperado:** alvos de toque de pelo menos 44 × 44 px nas ações de página, como já acontece dentro dos diálogos (todos os botões do lançamento e da conta medem 44 px a 360).

**Obtido:** os botões listados medem 32–40 px de altura; os de ícone (setas) medem 32 × 42 px. O restante do layout está correto: sem rolagem lateral em nenhuma tela, listas viram cartões e gráficos rolam dentro do cartão.

**Evidência:** `passos.jsonl` com `"passo":"responsivo e temas"` (`totalPequenos` 3 no orçamento, 2 nas recorrências, 3 nos relatórios, 5 no importar, 1 nos lançamentos a 360) e `qa5-29-orcamento-360-claro.png`, `qa5-29-relatorios-360-claro.png`, `qa5-29-importar-360-claro.png`.

**Por que importa:** o critério desta fase repete "toque de 44 px"; o contraste entre diálogo (44) e página (32–40) mostra que é ajuste local, não decisão de design.

### QA-5-05 — O fluxo de caixa padrão (janela começando hoje) ignora os saldos iniciais das contas (Baixa)

**Onde provavelmente está:** `packages/domain/src/finance/reports.ts:544–549` — o saldo inicial é `nonCardBalanceFromTotals(accounts, totals, from - 1)`. Quando `from` é o **dia de abertura** das contas, o dia anterior não tem saldo (as contas ainda não existiam) e os saldos iniciais não entram como movimento do dia; a série inteira fica sem os R$ 2.059,10 iniciais.

**Reproduzir:**

1. Com as contas abertas hoje e um lançamento previsto hoje, chame `GET /api/v1/finance/reports/cash-flow` (sem parâmetros; padrão "próximos 90 dias").
2. Compare com a mesma chamada começando amanhã: `?from=<amanhã>&to=<+7 dias>`.

**Esperado (2.8):** "saldo das contas não-cartão dia a dia", começando pelo saldo de hoje — R$ 1.159,10 de saldo não-cartão neste cofre, com o previsto de hoje aplicado.

**Obtido:** sem parâmetros, `initialBalanceCents: 0` e o primeiro ponto (18/11) em **-R$ 39,90** (só a saída do Netflix); com `from=2026-11-19`, `initialBalanceCents: 115910`, correto. A tela de Relatórios não sofre disso porque consulta a partir de **amanhã** (`report-cash-flow.tsx`, `from = shiftDay(today, 1)`), mas a rota documentada como "próximos dias (padrão 90)" devolve números errados para quem abre a conta no dia.

**Evidência:** `passos.jsonl` com `"passo":"fluxo de caixa: janelas"` (`sem.initial: 0`, `sem.primeiro.balanceCents: -3990`, `comecandoAmanha.initial: 115910`).

**Por que importa:** é o painel "Fluxo de caixa futuro" (critério de pronto). Hoje o defeito fica escondido pelo deslocamento de um dia na tela, mas qualquer reuso da rota (ou uma mudança de "+1 dia") mostra um patrimônio a menos.

### QA-5-06 — A fonte "Finanças" do calendário começa desligada e a Agenda aparece vazia (Baixa)

**Onde provavelmente está:** a preferência da fonte nasce desligada (como "Hábitos", por decisão da fase 4), mas a decisão 15 da fase 5 só diz "vencimentos na grade com a fonte Finanças", sem esconder por padrão. O provedor entrega os itens; a barra lateral os filtra.

**Reproduzir:**

1. Crie a recorrência "Aluguel" (dia 5) e abra `/calendario?view=agenda`.
2. Sem tocar na barra lateral, leia o período.

**Esperado (critério: "ver o vencimento no calendário"):** o vencimento aparece na primeira visita, ou a tela indica que há uma fonte desligada.

**Obtido:** "18/11/2026 – 18/12/2026: nada marcado" e a grade "nada marcado", embora existam Netflix (18/11), Aluguel (05/12) e Netflix (18/12). A fonte "Finanças" está na barra lateral, desmarcada; ao ligá-la, a Agenda passa a "3 contas" e a grade mostra os chips.

**Evidência:** `…\qa5\shots\qa5-23b-financas-desligada-1280.png` e `qa5-23c-agenda-com-financas-1280.png`; `passos.jsonl` com `"passo":"fonte Finanças no calendário"` (`estadoInicial: "false"`, `tinhaAluguelAntes: false`, `temAluguelDepois: true`).

**Por que importa:** a pessoa cria a recorrência, abre o calendário e conclui que não funcionou; a descoberta depende de um controle lateral. Se a intenção for esconder por padrão (como hábitos), vale um aviso; se não, a fonte deveria nascer ligada para Finanças.

### QA-5-07 — Relatórios sem dados desenham um eixo "R$ 0,00 … R$ 0,01" em vez de um estado vazio (Baixa)

**Onde provavelmente está:** `packages/ui`/`apps/web/src/pages/finance/report-*.tsx` — os gráficos de linha/barra recebem uma série vazia e o componente calcula escala com mínimo/máximo iguais (0 e 1 centavo). O painel "Gastos por categoria" tem estado vazio próprio ("Sem dados no período"), mas os outros cinco não.

**Reproduzir:**

1. Abra `/financas/relatorios` num cofre sem lançamentos (ou antes de criar as contas).
2. Olhe os eixos de "Receita × despesa", "Evolução do patrimônio", "Projeção do mês" e "Fluxo de caixa futuro".

**Esperado:** uma mensagem de vazio no cartão, como em "Gastos por categoria", ou eixo com escala legível.

**Obtido:** os cartões mostram os eixos "R$ 0,00 / R$ 0,00 / R$ 0,01 / R$ 0,01" e datas sem série; o "Sem dados no período" só existe no primeiro painel e em "Maiores gastos".

**Evidência:** `…\qa5\shots\qa5-02-relatorios.png` (primeiro estado, antes de haver dados) e o texto de `passos.jsonl` `"passo":"descoberta relatorios"`.

**Por que importa:** é cosmético, mas o primeiro contato com a área é justamente o cofre vazio; quatro cartões parecem quebrados.

### QA-5-08 — Só o lançamento pode ser ligado a uma nota pela tela; conta e recorrência não têm o campo (Baixa)

**Onde provavelmente está:** `apps/web/src/pages/finance/transaction-form.tsx` tem `NotePickerDialog` e "Nota ligada"; `account-form.tsx` e `recurrence-form.tsx` não têm campo de nota. O painel da nota (`apps/web/src/pages/notes/attached-panel.tsx:176–240`) já lista contas, lançamentos e recorrências, e o contrato (I4) pede os três ligados.

**Reproduzir:**

1. Abra "Nova conta" ou "Nova recorrência".
2. Procure onde ligar a nota.
3. Compare com "Editar lançamento" → "Mais opções" → "Nota ligada".

**Esperado (I4):** os três tipos ligam à nota pelo mesmo caminho, e a nota mostra os três no painel.

**Obtido:** o lançamento liga (testado: "1 item ligado · Lançamentos · Mercado"); conta e recorrência só apareceriam no painel se o vínculo fosse gravado por API — a tela não oferece o campo.

**Evidência:** `…\qa5\shots\qa5-25-nota-com-itens-1280.png` (painel com o lançamento) e `qa5-03-conta.png`/`qa5-15a-recorrencia-form.png` (formulários sem nota); `passos.jsonl` com o dicionário de campos dos dois formulários.

**Por que importa:** o painel da nota é um dos pontos de integração da fase; hoje ele exibe tipos que a interface não deixa criar, como já aconteceu com metas na fase 4.

### QA-5-09 — A prévia da importação deixa confirmar linhas sem categoria e só o servidor recusa, com 400 (Baixa)

**Onde provavelmente está:** `apps/web/src/pages/finance/import-preview-step.tsx` — o botão "Importar N lançamentos" fica habilitado com linhas "Sem categoria"; a validação existe no commit (`Escolha a categoria da linha X`) e volta como erro de formulário, mas só depois de uma chamada que responde `400`.

**Reproduzir:**

1. Importe um OFX (aqui, `extrato-exemplo.ofx`) numa conta.
2. Na prévia, sem escolher categoria em nenhuma linha, clique "Importar 3 lançamentos".

**Esperado:** a própria prévia marca as linhas sem categoria (como faz com erro/duplicado) ou desabilita a confirmação, com a mensagem no lugar.

**Obtido:** a chamada `POST /api/v1/finance/imports/commit` responde **400** (console: "Failed to load resource… 400"), a tela volta ao envio com "Não deu para importar o extrato. Escolha a categoria da linha 20." e o arquivo continua escolhido. Escolhendo as categorias, a importação funciona.

**Evidência:** `…\qa5\shots\qa5-18-ofx-previa-1280.png` e `passos.jsonl` `"passo":"importação OFX e duplicados"` da primeira tentativa (`resultado` com a mensagem e `saude.http: ["400 …/imports/commit"]`).

**Por que importa:** a mensagem é clara, mas o caminho "clicar e falhar" custa uma ida ao servidor e um erro no console em um fluxo que a tela já sabe validar (as colunas e a data são validadas localmente). É baixa porque a importação completa funciona assim que a categoria é escolhida.

## O que funcionou bem

- **Contas e saldos:** as três contas nascem com o tipo certo, o cartão com "Fecha dia 3 · Vence dia 10", e o patrimônio líquido soma só as contas ativas (R$ 2.000,00 → R$ 1.954,10 depois da transferência, com o cartão negativo).
- **Lançamento rápido:** `N` abre com o foco no valor, aceita "45,90", mantém o formulário aberto depois de "Lançar" (como o contrato pede) e o anexo `cupom.png` sobe e aparece como "1 anexo".
- **Transferência:** uma linha só, "Transferência" com as duas pontas; os dois saldos mudam na hora (Nubank R$ 1.854,10, Carteira R$ 100,00).
- **Parcelas e fatura:** R$ 600,00 em 3× vira 3 × R$ 200,00 com o mesmo grupo, em dez/2026, jan/2027 e fev/2027; a página do cartão mostra dívida, limite usado, disponível e as três faturas, com os itens "1/3", "2/3", "3/3". Pagar pela corrente reduz a dívida para R$ 400,00 e marca dez/2026 como "Paga".
- **Recorrência e assinatura:** "Aluguel, todo dia 5" gera a ocorrência de 05/11 (paga depois) e a de 05/12; o job real de materialização criou os previstos, o horizonte criou os lembretes (03/12 para o aluguel, 16/12 para o Netflix) e o de lembretes entregou o aviso ao sino. O painel de Assinaturas mostra R$ 39,90/mês e **R$ 478,80/ano**.
- **Orçamento:** R$ 800,00 em Alimentação; com R$ 640,90 gastos a barra fica em 80,11%, o selo diz "Entre 80 % e 100 %" e a notificação "Orçamento de Alimentação: 80%" nasce na escrita.
- **Meta financeira:** o formulário agora oferece "Por finanças" (a lacuna apontada na revisão fechou), aceita "Valor alvo em reais" e as contas; o detalhe mostra "5% · R$ 500,00 de R$ 10.000,00", o gráfico, a tabela e "Contas da meta: Poupança".
- **Importação:** OFX lê `NAME`/`MEMO` e `FITID`; a segunda importação do mesmo arquivo mostra as três linhas como "Já importado", trava as caixas e desabilita "Importar 0 lançamentos". CSV detecta `;`, decimal vírgula, `DD/MM/AAAA` e cabeçalho, começa do mapeamento da prévia, e a segunda vez mostra "Provável duplicado" desmarcado. Desfazer o lote é oferecido no resultado.
- **Exportação:** BOM, `;`, decimal vírgula e CRLF; a descrição `=SOMA(A1)` sai como `'=SOMA(A1)`, neutralizada.
- **Painéis:** os seis aparecem com dados, cada um com "Ver como tabela"; a tabela de "Gastos por categoria" detalha subcategorias (Restaurante R$ 595,00, Mercado R$ 45,90); a projeção mostra "Calculada em 18/11/2026".
- **Nota:** ligar um lançamento pelo `NotePickerDialog` (busca por título) funciona; a nota mostra "1 item ligado · Lançamentos · Mercado", com link para `/financas/lancamentos?lancamento=…`.
- **Busca e paleta:** "Nubank" acha a Conta; "Aluguel" acha Recorrência, Lançamento e Lembrete; "Mercado" acha o Lançamento; "Novo lançamento" aparece em "Ir para" e abre o diálogo; `Ctrl+K` + seta + Enter abre o resultado.
- **Atividades:** os rótulos de Finanças estão legíveis ("Lançamento excluído", "Conta criada", "Extrato importado", "Orçamento padrão definido", "Lançamento efetivado"), sem os tipos crus da revisão.
- **Sino:** mostra o aviso do orçamento e, com o relógio em 03/12, o aviso "Aluguel" do vencimento de 05/12 (antes do dia); a Início lista os lembretes ("Aluguel 3 de dez., 00:00") e o botão "Pagar" da agenda efetiva o previsto.
- **Teclado:** o fluxo inteiro do lançamento (valor → tipo → conta → categoria → data → descrição → "Lançar") funciona sem mouse, com anel de foco visível (2 px) e foco preso no diálogo; Esc fecha.
- **Responsivo:** em 360 px nenhuma tela rola para o lado (`scrollWidth = 360`), as listas viram cartões e os seis gráficos rolam dentro do cartão (286 px de caixa, 576 px de conteúdo); em 1280 idem. Claro e escuro coerentes (`data-theme` e `color-scheme` certos).
- **Sinal e texto, não só cor:** despesas saem com "−" e o tipo por extenso ("Despesa", "Transferência"), receitas com "↗" e "Receita"; o cartão mostra "Dívida" e "Disponível", e a barra de orçamento tem selo textual ("Entre 80 % e 100 %").
- **Estados:** as sete telas mostram erro próprio com "Tentar de novo" quando as APIs de Finanças caem; os vazios aparecem no primeiro acesso (contas, lançamentos, orçamento sem valor, recorrências, relatórios, importação sem conta).
- **Console:** nenhum erro de CSP em nenhuma tela, inclusive no calendário (o defeito da fase 4 não voltou); nenhum `pageerror` na rodada.

## Problemas visuais observados nas capturas

- **Diálogo de pagar fatura** (QA-5-02): depois do pagamento, a lista mostra dez/2026 "Paga" e o diálogo continua em jan/2027 com o botão "Pagar" ativo (`qa5-14-fatura-paga-1280.png`).
- **Relatórios vazios** (QA-5-07): eixos "R$ 0,00 / R$ 0,01" em quatro cartões, enquanto "Gastos por categoria" tem o próprio "Sem dados no período".
- **Rodapé das abas em 360:** "Visão geral · Lançamentos · Contas · Orçamento" — a última aba aparece cortada na borda direita, mas o bloco é uma faixa com rolagem própria (`scroll-area`), não uma quebra de layout; em 360 ele rola dentro da faixa.
- **Capturas `fullPage`:** a barra lateral fixa se repete no meio da imagem e o "Pular para o conteúdo" aparece flutuando (por exemplo `qa5-31-lancamentos-360.png`). É artefato do modo `fullPage` com `position: fixed`, não defeito do app; as capturas de viewport mostram o layout certo.
- **Título da nota com `fill`:** o autosave da nota não grava quando o título é preenchido por `fill` do Playwright; com digitação real (`pressSequentially`) grava. Artefato do roteiro, não do app — o mesmo aconteceu na fase 3.

## O que não foi possível testar

- **Leitor de tela real (NVDA/VoiceOver):** a acessibilidade foi conferida por papéis, nomes, foco, ordem de Tab, `aria-live` e `aria-valuenow` das barras.
- **Firefox, Edge e Safari:** só o Chrome instalado.
- **Larguras intermediárias (768–1024 px):** a rodada cobriu 1280 e 360.
- **A cadência real do job diário de lembretes e da materialização:** não esperei 24 h; os jobs reais foram enfileirados e rodados na hora pelo canal de QA, e o aviso do aluguel foi visto com o relógio do servidor adiantado em 15 dias (ver instrumentação).
- **Desfazer a importação:** o botão "Desfazer importação" apareceu no resultado, mas não foi clicado (o desfazer de lançamento já falha por QA-5-01, e não quis apagar lotes usados nas outras provas).
- **Editar/apagar parcela com escopo "só esta"/"esta e as próximas":** o diálogo existe, mas não foi exercitado.
- **Ajuste mensal de orçamento e a série de meses anteriores:** só o valor padrão (R$ 800,00) foi usado.
- **Importação:** OFX 2.x (XML) e CSV com débito/crédito em colunas separadas não foram exercitados; o CSV testado usa uma coluna com sinal.
- **Exportação filtrada por conta/categoria:** só o período (novembro) foi usado; o BOM, o separador, o decimal e a fórmula foram conferidos no arquivo baixado.
- **Conta de investimento e "Atualizar saldo" (ajuste):** fora do roteiro.
- **Meta financeira "Só o que entrou desde o início":** só a métrica "Saldo das contas" foi exercitada.
- **Backup/restauração e exportação completa:** fora do roteiro.
- **e2e (`npm run e2e`):** não rodei — a tarefa pediu QA exploratório com build e scripts próprios; a suíte usa `apps/web/dist`, que outro agente pode estar usando.

## Observações de instrumentação

- **Canal de QA para os jobs:** o app não tem rota nem botão para rodar `agenda.reminder_horizon`, `reminders.fire` ou `finance.materialize`. O lançador temporário expôs `GET /qa5/run-horizon` e `GET /qa5/run-job?kind=…`, que enfileiram e chamam `scheduler.tick()`. O job executado é o de produção; o que não existe no app é a rota.
- **Relógio adiantado:** para ver o aviso do aluguel sem esperar 03/12, o servidor subiu com `QA5_SHIFT_DAYS=15` (relógio do processo 15 dias à frente), no mesmo cofre. O lembrete existia para 03/12 e o sino recebeu "Aluguel"; como o navegador continuava em 18/11, o aviso apareceu como "em 2 semanas" e a Início marcou o lembrete como "Vencido" — artefatos do deslocamento, não do app. Depois disso o servidor voltou ao relógio normal e a sessão foi refeita.
- **Dois builds e o R3:** o primeiro build (16:56) foi feito com as alterações não commitadas do R3; o commit `ae7d40d` (17:29) trouxe a tela de importação usando o mapeamento da prévia e ajustes de orçamento. O segundo build (17:48) foi usado para refazer importação (arquivos novos, conta "Importação QA"), orçamento, pagar fatura (cartão "QA Cartão"), desfazer e o clique na grade. QA-5-01, 02 e 03 foram confirmados no segundo build; QA-5-05 foi medido antes dele (o commit não toca em `finance/reports.ts`); QA-5-04, 06, 07 e 08 não dependem dos arquivos que o R3 tocou; QA-5-09 foi observado no primeiro build e o fluxo completo (com categorias) foi refeito no segundo.
- **Dados de roteiro:** o cofre de QA acumulou contas, lançamentos, importações de exemplo e dois cartões. Os arquivos OFX/CSV são anonimizados e foram criados em `%TEMP%` (`extrato-exemplo.*`, `extrato-b.*`); o "cupom" é uma imagem de exemplo gerada pela própria QA.
- **Seletores do roteiro:** `getByLabel('Conta')` sem escopo batia no filtro e no formulário; `getByRole('checkbox', { name: /Finanças/ })` exigiu clique em vez de `uncheck()` porque o Radix usa `aria-checked` com `button`; e `page.keyboard.press('n')` precisa do foco na página (um clique no corpo antes). Corrigidos no roteiro, não são achados.
- **Título da nota:** `fill` não disparou o autosave; `pressSequentially` + `Tab` gravou. O título só entrou assim.
- **Usuário de QA:** a senha foi gerada pela rodada e não está neste relatório; o cofre fica em `%TEMP%` e foi apagado no fim.

## Situação das verificações do repositório

A tarefa fixou **só** `npx prettier --write docs/qa/fase-5.md`; a suíte inteira não era necessária. Assim:

- `npx prettier --write docs/qa/fase-5.md` e `npx prettier --check docs/qa/fase-5.md`: limpos.
- `npm run typecheck`, `npx eslint` e `npx vitest run`: **não rodei** — nenhum arquivo de `apps/` ou `packages/` foi tocado por esta tarefa, e o build/servidor de QA rodaram fora do repositório. O `npm run typecheck` também capturaria o trabalho em andamento do R3, que não é desta pista.
- `npm run e2e` e `npm run build` de `apps/web/dist`: não rodados; o build desta QA foi para `…\qa5\web-dist` e `web-dist-b`.
- `package.json`/`package-lock.json` intocados; nenhum `npm install`; nenhum comando git que altere o repositório.
- No encerramento, `git log -1` era `7db19ef` e `git status --porcelain` mostrava apenas arquivos de outras pistas (`apps/web/src/api/finance-import.test.ts`, `packages/domain/src/services/finance-transactions.test.ts`, `packages/domain/src/transaction-guard.test.ts`) além deste relatório — nada disso foi tocado por esta rodada.

## Arquivos criados ou alterados

- `docs/qa/fase-5.md` (este arquivo), único arquivo do repositório.
- Fora do repositório, em `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa5\`: `web-dist/` e `web-dist-b/` (builds), `data/` (cofre de QA), `scripts/` (lançador, `lib.mjs`, 52 roteiros e diagnósticos), `shots/` (88 capturas), `passos.jsonl`, os extratos de exemplo e o cupom. **A pasta foi apagada no encerramento**, junto com o servidor; os caminhos citados acima são os de onde as capturas foram tiradas.
- Nada em `apps/` ou `packages/` foi alterado por esta tarefa.

## Sugestões para a próxima rodada

1. **QA-5-01 antes de tudo:** alinhar o `entityType` do desfazer ao que o serviço grava (ou o contrário) e cobrir com um teste de tela que apague e desfaça; hoje o critério "desfazer um lançamento" não fecha.
2. **QA-5-02:** fechar o diálogo de pagamento no sucesso e só então atualizar a fatura selecionada (ou travar a seleção durante a mutação); um segundo clique não pode pagar a fatura seguinte.
3. **QA-5-03:** `case 'bill'` em `openOccurrence` usando `billDestination` (ou `meta.link` no provedor), com teste de clique na grade, não só na Agenda.
4. **QA-5-04:** aplicar o mesmo `min-h-11` dos diálogos nas ações de página em `max-sm` (orçamento, recorrências, relatórios, importar, filtros).
5. **QA-5-05 e QA-5-06:** incluir o saldo inicial como movimento do `opening_day` no fluxo de caixa e decidir se a fonte "Finanças" nasce ligada, com aviso quando houver item escondido.
6. **QA-5-07 a 09:** estado vazio nos cinco gráficos, campo de nota em conta/recorrência e validação local da categoria na prévia.
7. **Cobertura que ficou:** desfazer importação, edição de parcela com escopo, ajuste mensal de orçamento, OFX 2.x, CSV com débito/crédito separados, exportação filtrada, investimento/ajuste, métrica "só o que entrou", 768–1024 px e leitor de tela.

## Status depois das correções

Data: 18/11/2026. Base conferida: `f47473f`, com os commits de correção `7ce0997` (QA-5-03/05/06), `444b3f3` (QA-5-01/02/04/07/08/09) e `eb0dd0a` (QA-2-09, que não é desta fase). O estado foi conferido **no código e nos testes de tela**, não só na mensagem do commit; esta rodada de QA não refez os roteiros no Chrome.

| Achado  | Estado    | Correção / evidência                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QA-5-01 | Corrigido | `444b3f3`: `finance-undo.ts` passou a casar `entityType` `finance_transaction_edit` (o tipo que o serviço grava), com o filtro por `action === 'delete'` e o id da transação; "Desfazer" restaura lançamento, anexos e tags. `transactions-page.test.tsx` cobre apagar e desfazer pela tela.                                                                                                                                                                                                       |
| QA-5-02 | Corrigido | `444b3f3`: o painel guarda a **fatura em pagamento** no estado (`paying` é a fatura, não um booleano), então a atualização da lista depois do sucesso não remonta o diálogo na fatura seguinte; o `onSuccess` fecha primeiro. Um segundo clique não alcança outra fatura. `account-detail-page.test.tsx` cobre pagar e ver o diálogo fechado com a fatura seguinte em foco.                                                                                                                        |
| QA-5-03 | Corrigido | `7ce0997`: `calendar-shell.tsx` ganhou `case 'bill'` em `openOccurrence`, com destino para a conta do cartão ou a recorrência; o clique na grade abre o mesmo destino da Agenda. `calendar-shell.test.tsx` cobre o clique no chip de vencimento.                                                                                                                                                                                                                                                   |
| QA-5-04 | Corrigido | `444b3f3`: as ações de página de Orçamento, Recorrências, Relatórios, Importar e Lançamentos ganharam o mínimo de 44 px no celular (`max-sm:min-h-11`), como os diálogos; os testes de 360 px conferem as classes e o layout.                                                                                                                                                                                                                                                                      |
| QA-5-05 | Corrigido | `7ce0997`: o fluxo de caixa considera o saldo inicial da conta aberta **dentro** da janela, no módulo puro; a rota padrão deixa de começar em −R$ 39,90. `finance/reports.test.ts` cobre a conta aberta hoje e a aberta antes da janela.                                                                                                                                                                                                                                                           |
| QA-5-06 | Corrigido | `7ce0997`: o padrão de cofre novo é `hiddenSources: []` (nada escondido), então "Finanças" aparece na primeira visita; quem desliga grava a escolha e continua desligado. `calendar-shell.test.tsx` ("fonte Finanças nasce ligada e o vencimento aparece na Agenda e na grade") prende o comportamento, e `contracts.test.ts`/`settings-calendar.test.ts` prendem o padrão (`habitsInGrid` segue `false`, desenho da fase 4). O estado "desligado" que o QA viu não é reproduzível num cofre novo. |
| QA-5-07 | Corrigido | `444b3f3`: os cinco gráficos sem dados mostram estado vazio próprio ("Sem dados no período"), em vez de eixo "R$ 0,00 … R$ 0,01"; `reports-page.test.tsx` percorre os seis cartões vazios.                                                                                                                                                                                                                                                                                                         |
| QA-5-08 | Corrigido | `444b3f3`: o campo comum `linked-note-field.tsx` entrou em conta e recorrência, no mesmo padrão de busca, vínculo e "desligar" do lançamento; o painel da nota passa a receber os três tipos criados pela tela. `account-detail-page.test.tsx` e `recurrences-page.test.tsx` cobrem o campo.                                                                                                                                                                                                       |
| QA-5-09 | Corrigido | `444b3f3`: a prévia marca as linhas sem categoria e desabilita "Importar N lançamentos" enquanto houver linha pendente, com a mensagem no lugar; o `400` do servidor deixa de ser o primeiro aviso. `import-page.test.tsx` cobre a confirmação bloqueada e a liberação ao escolher a categoria.                                                                                                                                                                                                    |

**Veredito depois das correções:** os **nove** achados estão corrigidos no código e cobertos por teste de tela ou de rota; nenhum foi aceito. O QA **não** refez a rodada no Chrome depois dos commits `7ce0997` e `444b3f3` — a evidência desta seção é a suíte automatizada e o código, não uma nova captura. Continuam fora da cobertura: desfazer importação, edição de parcela com escopo, ajuste mensal de orçamento, OFX 2.x, CSV com débito/crédito separados, exportação filtrada, investimento/ajuste, métrica "só o que entrou", 768–1024 px, leitor de tela real e o e2e de Finanças.
