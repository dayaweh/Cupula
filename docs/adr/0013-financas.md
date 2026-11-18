# ADR 0013: Dinheiro em centavos, fatura com mês próprio, recorrência materializada e orçamento versionado

Data: 18/11/2026. Estado: aceito.

## Contexto

A fase 5 traz o dinheiro para dentro do produto: contas e cartões, lançamentos, transferências, faturas e parcelas, recorrências e assinaturas, orçamento mensal, metas financeiras, importação de extrato e seis painéis. Quatro forças disputam o desenho:

- **Erro de centavo é inaceitável.** Soma, divisão de parcelas, média de projeção e juros invisíveis de ponto flutuante aparecem no saldo e no patrimônio, que são o número que a pessoa confere contra o banco.
- **O cartão tem um tempo próprio.** A compra acontece num dia, mas o gasto pertence à fatura de outro mês; o orçamento, a projeção e o calendário precisam concordar sobre qual mês é esse, antes e depois de a ocorrência ser materializada.
- **A recorrência convive com o dia em que ainda não existe.** O aluguel precisa aparecer no calendário e no fluxo de caixa antes de virar linha; ao mesmo tempo, o saldo só pode contar o que foi efetivado.
- **Arquivo de banco é a maior superfície não confiável da fase.** CSV e OFX vêm de fora, com formato, codificação e volume imprevisíveis, e o app não pode guardar o extrato em claro nem confiar no que veio.

O contrato da fase 5 fixa o resultado nas seções 2, 3, 4 e 6; a decisão do dono é a 15 do `PROGRESSO.md`. Este ADR registra as cinco decisões estruturais e o que elas custam.

## Decisão

### 1. Dinheiro é inteiro em centavos, só em BRL

Todo valor é `integer` em **centavos** (`amount_cents`), nunca `real`: 1 a `MONEY_MAX_CENTS` = R$ 999.999.999,99, com sinal só em `adjustment`. Uma moeda só, BRL, a de `formatCurrency` (`packages/i18n/src/format.ts`), que já recebe centavos inteiros. O formulário lê reais por **texto**, com `parseBrl` em `packages/contracts/src/money.ts`, sem `parseFloat` em lugar nenhum; a mesma função serve ao domínio e ao front.

- **Divisão**: parcelas dividem o total em partes iguais e o **resto em centavos vai para a primeira** (`splitInstallments`); médias, projeções e percentuais arredondam **meio para cima no módulo** no último passo.
- **Soma**: cada passo é conferido em `Number.isSafeInteger`. Estourar responde `409` com mensagem fechada (`SUM_OVERFLOW_MESSAGE`), nunca um número truncado; a escrita que levaria o saldo a estourar é recusada antes, e a leitura de um dado antigo que já estoure responde erro fechado em vez de devolver um valor errado.
- **Saída**: saldo, patrimônio, gasto e totais de relatório são **agregados**, então o schema deles é o do inteiro seguro (`aggregateCentsSchema`), não o teto de um valor isolado. Foi o SEG-5-03: o cliente recusava o corpo inteiro da resposta quando a soma passava de R$ 999.999.999,99.

### 2. O cartão tem mês de fatura calculado e gravado na escrita

Conta `credit_card` tem `closing_day` e `due_day` entre 1 e 28. A compra no dia `d` cai na fatura que fecha naquele mês se `d` ≤ `closing_day`; senão, na seguinte. O vencimento é o `due_day` depois do fechamento. A regra vive em `finance/card.ts`, pura, com tabela de casos para fevereiro, virada de ano e fechamento depois do vencimento.

- O **`statement_month` é calculado e gravado na escrita**. É ele que o orçamento, a projeção, o painel de categorias, a agenda e o horizonte leem — nunca o mês do dia da compra. A consulta de fatura ganha índice próprio (`(user_id, account_id, statement_month)`).
- **Mudar o fechamento vale para compras novas.** As já lançadas ficam onde estavam, e a tela avisa isso (REV-5-14). Mover uma compra de fatura é edição explícita, uma parcela por vez.
- **Parcelada** gera todas as parcelas na hora, na **mesma data** da compra, uma por fatura seguinte (`installmentMonths`), com grupo e índices; o resto da divisão fica na primeira. Editar "esta e as próximas" desloca o dia mantendo o mês relativo de cada parcela (REV-5-04).
- **Pagar a fatura é transferência** da conta pagadora para o cartão, com o `statement_month` da fatura, parcial permitida e teto no que falta (SEG-5-05). O total da fatura abate receita/estorno lançado no cartão (REV-5-22), e o mesmo número vale no serviço, na agenda e no horizonte.

### 3. Recorrência é virtual até o dia e materializada como prevista

`finance_recurrences` guarda o modelo do lançamento e a regra, reutilizando a gramática RRULE da fase 2 restrita a `WEEKLY`, `MONTHLY` e `YEARLY`. Não há motor novo.

- **Antes do dia a ocorrência é virtual**: aparece no calendário, no fluxo de caixa futuro e em Assinaturas, mas não é linha e não mexe no saldo.
- **No dia, o job materializa** um lançamento `planned` (ou `cleared`, quando a recorrência pede "efetivar automaticamente"), ligado por `recurrence_id`/`occurrence_day`. O único parcial `(recurrence_id, occurrence_day)` é a idempotência: duas rodadas, ou duas abas, não duplicam.
- **A materialização usa o lote** de `createMany`: conta e categoria lidas uma vez, teto da soma no fim, gancho de orçamento uma vez por categoria × mês da rodada. Cada linha grava a própria atividade — é o que o desfazer genérico consome.
- **Pausa, retomada e pulo** não deixam buraco no saldo: retomar grava o período pausado como exceções, então o atraso não vira lançamento; pular apaga o previsto ainda não efetivado.
- **Aviso** antes do vencimento entra no horizonte de lembretes com `source = 'finance'`; efetivar antes suprime o do dia. **Assinatura** é recorrência de despesa com `is_subscription` e custo anual calculado pela periodicidade.

### 4. A prévia da importação é um token em memória, preso à sessão

Importar extrato é um fluxo em três passos e **sem biblioteca nova**. O servidor recebe os bytes, decodifica (UTF-8 com fallback Windows-1252), lê CSV (RFC 4180, separador e decimal detectados) ou OFX (1.x SGML e 2.x XML, por leitor próprio que ignora DTD, entidade externa e instrução de processamento) e devolve uma **prévia**.

- **O arquivo não é gravado**, nem em claro nem cifrado. O nome saneado é o único texto que fica no banco, no lote.
- **A prévia vive só na memória do processo**, por 15 minutos, presa ao `userId` **e** ao `sessionId`, com token aleatório de 256 bits; 3 por sessão e 20 no processo. Token desconhecido/expirado responde `409 invalid_state`; de outra sessão ou dono, `404`. A confirmação apaga a prévia.
- **Duplicado certo** (FITID repetido na conta, inclusive dentro do arquivo) nunca entra, nem marcado; o **provável** (mesmo dia, valor e descrição normalizada) entra só quando marcado. A categoria é sugerida pela última usada da mesma descrição e do mesmo tipo.
- **A importação é uma transação** com `import_batch_id`; desfazer apaga o lote inteiro. O teto é de 5 MB e 10 000 linhas **antes** de ler tudo, e o multipart existe só nessa rota, com teto próprio (`FINANCE_IMPORT_MAX_BYTES + 1 MiB`), nunca o de 50 MiB dos anexos.
- **Exportar CSV** é gerado no servidor, com BOM, `;`, decimal vírgula e célula de texto neutralizada contra fórmula (`=`, `+`, `-`, `@`, tab, CR).

### 5. O padrão do orçamento é versionado, não sobrescrito

`finance_budgets` guarda um padrão por categoria a partir de um `start_month` e um ajuste opcional de um mês (`month` nulo = padrão). Definir um valor novo **não reescreve o passado**: a linha viva passa a valer do mês escolhido em diante e a versão anterior é recolhida como uma linha com `deleted_at` preenchido. Os meses anteriores continuam com o orçado que tinham (REV-5-05).

- A escolha do orçado efetivo fica **num módulo puro** (`finance/budgets.ts`): o ajuste do mês vence e, entre padrões, vale o `start_month` mais recente que já começou. O serviço não reimplementa a escolha (REV-5-21).
- O gasto soma a subcategoria na mãe, conta efetivados **e previstos** e usa o **mês da fatura** para a parcela de cartão.
- **Alertas** em 80 % e 100 % são gerados na escrita, no máximo um por categoria, mês e limiar, pelo mesmo gancho dos três caminhos que criam despesa (rota, lote da recorrência e lote da importação).
- Reiniciar o valor no mesmo mês é idempotente: não empilha versões iguais, e o desfazer devolve o `startMonth`/valor da linha viva sem apagar o histórico.

## Alternativas consideradas

- **Dinheiro em `real` (ponto flutuante)**: descartada. `0,1 + 0,2` não é `0,3`, e o erro aparece no saldo depois de algumas somas; a fase inteira teria de arredondar na exibição e torcer para o banco concordar.
- **Dinheiro em `REAL`/`NUMERIC` do SQLite**: descartada pela mesma razão; `NUMERIC` no SQLite é afinidade, não tipo decimal exato.
- **Valor em reais como texto**: descartada. Toda soma viraria parser; centavos inteiros são o menor denominador e o que o `formatCurrency` já espera.
- **Mais de uma moeda nesta fase**: descartada (pergunta 1). Câmbio e moeda estrangeira ficam para Viagens (fase 8); uma coluna de moeda sem cotação só criaria somas inválidas.
- **Mês da fatura calculado só na leitura**: descartada. A regra apareceria no orçamento, na projeção, no painel, na agenda e no horizonte, cada um com a sua cópia, e a consulta de fatura não teria índice. Gravar na escrita paga uma coluna e resolve os cinco leitores.
- **Duas linhas por transferência**: descartada. As duas pontas podem ficar desencontradas; uma linha com origem e destino é uma escrita, um desfazer e uma regra de sinal.
- **Recorrência como lançamento futuro desde o início**: descartada. Um ano de recorrências mensais encheria a lista de planejados que ninguém confirmou; a ocorrência virtual mostra o futuro sem poluir o presente, e a materialização no dia mantém o saldo correto.
- **Materializar linha a linha pelo serviço público**: era o desenho inicial e custava 344–393 ms por ocorrência (23 consultas). O lote interno derrubou para 12–14 ms; a alternativa de uma atividade por rodada reduziria mais, mas o desfazer genérico ficaria sem retrato por lançamento.
- **Prévia da importação gravada em tabela temporária**: descartada. O extrato ficaria no banco (mesmo cifrado) sem necessidade; memória com TTL e token de sessão resolve, e a confirmação é a única escrita.
- **Biblioteca de CSV/OFX/XML**: descartada. Um leitor XML genérico sobre arquivo não confiável é superfície nova, e os dois formatos usados têm gramática pequena; a fase não ganhou dependência.
- **Orçamento com uma linha por categoria sobrescrita**: era o desenho inicial e apagava o orçado dos meses anteriores ao reajustar (REV-5-05). Versionar com linha recolhida custa uma linha por mudança e preserva o histórico.
- **Orçamento em tabela de versões própria**: descartada. Uma tabela a mais, um join e um caminho de desfazer só para guardar o que o `deleted_at` da própria tabela já guarda.

## Consequências

- **O centavo é a unidade de tudo.** Saldo, fatura, orçamento, painel, meta e importação falam a mesma língua; a conversão para reais só acontece na exibição, por `formatCurrency`. O preço é que toda soma precisa passar por `addCents`/`sumCents` e que o teto de um valor não é o teto de uma soma.
- **O mês da fatura é um dado, não uma conta de tela.** Orçamento, projeção, agenda e horizonte concordam antes e depois da materialização, e a consulta de fatura usa índice. O preço é que mudar o fechamento não reorganiza o passado, o que exige o aviso na tela.
- **A recorrência é idempotente por construção.** O índice único é a garantia, e o job pode rodar duas vezes ou na abertura do cofre sem duplicar. O preço é que cada ocorrência materializada grava a própria atividade e ainda custa ~13 consultas.
- **A importação não guarda o extrato.** O arquivo só existe em memória por 15 minutos, preso à sessão; o banco recebe o lote, os lançamentos e o nome saneado. O preço é que a prévia se perde ao fechar o processo ou trocar de sessão, e a tela precisa tratar `409 invalid_state` como "envie de novo".
- **O histórico do orçamento não se perde, mas cresce em linhas recolhidas.** Reajustar o padrão todo mês deixa uma linha por versão em `finance_budgets`; não há tela de histórico, e a exportação leva as linhas como qualquer outra. O benefício é que janeiro continua com o orçado de janeiro.
- **A fase não ganha dependência.** CSV, OFX, exportação e os painéis são código do projeto; a CSP continua a da fase 4 e o único `<style>` do app segue sendo o vazio do FullCalendar.
- **As divergências de contrato ficam registradas, não escondidas:** o índice da lista está na migração `0012`, a semeadura de categorias é preguiçosa (REV-5-19, aceito), o histórico do padrão usa `deleted_at`, os tetos respondem `409` e o multipart só existe na prévia do extrato. Todas estão em `docs/arquitetura.md`, "Finanças (fase 5)".
