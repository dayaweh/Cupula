# Finanças

Finanças permite criar uma conta com saldo inicial, lançar uma despesa pelo diálogo de lançamento e
conferir o mesmo dado na lista, na API e no saldo da conta. A área tem cartões, fatura, recorrências,
orçamento, importação e relatórios; a receita abaixo prova conta + despesa.

## Sub-features

- `financas-conta` cria uma conta corrente pela tela “Nova conta” com saldo inicial.
- `financas-lancamento` lança uma despesa de `R$ 25,50` na categoria “Alimentação”.
- `financas-lista` mostra o lançamento na lista do período.
- `financas-api` confirma tipo `expense`, `amountCents: 2550` e o saldo de `R$ 974,50` na conta.
- `financas-saldo` mostra “Saldo atual” na tela da conta.
- `financas-persistir` mantém o lançamento na lista depois de recarregar.

## How to get to it (user POV)

- Escolha “Finanças” na barra lateral; a visão geral abre em `/financas`.
- Escolha “Contas” (ou `/financas/contas`) e o botão “Nova conta”.
- Escolha “Lançamentos” (ou `/financas/lancamentos`) e o botão “Novo lançamento”, ou pressione `n`
  com o foco fora de um campo.
- Abra a conta em `/financas/contas/<accountId>` para ver o saldo atual e o extrato.
- As demais telas ficam em `/financas/orcamento`, `/financas/recorrencias`, `/financas/relatorios` e
  `/financas/importar`.

## Driving it with verify-cupula

Preconditions:

- A instância está `PRONTO` no doctor; o fluxo garante o cofre e a sessão.
- O cofre pode estar vazio: as categorias padrão (“Alimentação” entre elas) são semeadas na primeira
  leitura da tela.
- Use o mesmo `--run`; a data é o dia local de São Paulo.

```sh
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow financas
```

- **Abrir contas.** O comando vai a `/financas/contas`; a tela mostra o título `Finanças` e o botão
  `Nova conta`. Artefato `01-contas-antes.*`.
- **Criar a conta.** O comando escolhe `Nova conta`, preenche `Nome` com
  `Conta de verificação <run>`, `Tipo` = `checking`, `Saldo inicial` = `1.000,00` e
  `Data do saldo inicial` = hoje, e escolhe `Salvar`; aparece `Conta criada` e o diálogo fecha.
  Artefato `02-conta-criada.*`.
- **Achar a conta na API.** O comando lê `GET /api/v1/finance/accounts` e exige a conta pelo nome; o
  `id` fica em `02-api-accounts.json`.
- **Abrir o lançamento rápido.** O comando vai a `/financas/lancamentos`, espera o botão
  `Novo lançamento` e o escolhe; o diálogo `Novo lançamento` abre.
- **Preencher a despesa.** O comando preenche `Valor` = `25,50`, escolhe o botão `Despesa`, escolhe
  `Conta` pelo nome da conta criada, `Categoria` = `Alimentação`, `Data` = hoje e `Descrição` =
  `Despesa de verificação <run>`. Artefato `03-formulario-preenchido.*`.
- **Salvar.** O comando foca `Valor` e pressiona `Enter`; aparece `Lançamento salvo`. O formulário
  continua aberto de propósito (é o comportamento do app); o comando escolhe `Cancelar`.
- **Ver na lista.** O comando espera um item da lista `Lançamentos do filtro` com a descrição e o
  valor `25,50`. Artefato `04-lancamento-na-lista.*`.
- **Confirmar pela API.** O comando lê
  `GET /api/v1/finance/transactions?from=<hoje>&to=<hoje>&limit=50`, acha a descrição e exige
  `kind: "expense"` e `amountCents: 2550`; depois lê `GET /api/v1/finance/accounts/<id>` e exige
  `balanceCents: 97450`. Evidência `04-api-transactions.json` e `04-api-account-detail.json`.
- **Recarregar.** O comando recarrega `/financas/lancamentos`; o lançamento continua na lista.
  Artefato `05-depois-de-recarregar.*`.
- **Ver o saldo.** O comando abre `/financas/contas/<id>`; o título é o nome da conta e a linha
  `Saldo atual` mostra `R$ 974,50`. Artefato `06-saldo-da-conta.*`.
- **Prova.** `<run>/financas/summary.json` com `"passed": true`, `accountId`, `transactionId` e
  `saldoCents: 97450` no resultado.

## Gotchas

- O formulário de lançamento **não fecha ao salvar**: ele fica aberto para o próximo. Use `Cancelar`
  para fechar; `Esc` pode não funcionar com o foco no aviso.
- Dinheiro é digitado em reais com vírgula (`25,50`), mas a API devolve centavos inteiros
  (`amountCents: 2550`) e o saldo em centavos (`balanceCents`). Não compare string de tela com
  número de API.
- As categorias padrão são semeadas na primeira leitura (decisão de produto REV-5-19). Em cofre
  vazio, a primeira tela pode demorar um pouco mais; o fluxo espera o diálogo, não um tempo fixo.
- O saldo esperado depende do saldo inicial e da data: `1.000,00` de abertura hoje menos `25,50`
  hoje = `974,50`. Não mude a conta/data sem recalcular a asserção.
- Se rodar o mesmo `--run` duas vezes, a segunda conta/lançamento terá o mesmo nome e a primeira
  ocorrência da API pode ser a antiga. Prefira instância nova por prova.
- O atalho `n` só vale depois que a tela de lançamentos montou; espere o botão `Novo lançamento`
  antes de pressionar. O fluxo usa o botão para não depender disso.
- Ainda sem fluxo próprio: cartão e fatura (fechamento, parcelas, pagar fatura), recorrências e
  assinaturas, orçamento mensal e alertas, metas financeiras, importação CSV/OFX e desfazer do lote,
  exportação, os seis painéis de relatórios, ajuste de saldo, arquivar conta e anexos. O e2e
  `financas.spec.ts` cobre o critério de pronto; não declare esses caminhos verificados por este
  fluxo.
