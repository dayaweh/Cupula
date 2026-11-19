# Metas e hábitos

Metas e Hábitos permite criar um hábito diário de caixa, marcá-lo como feito pela Tela Inicial e
ver a sequência de dias no detalhe. A área também guarda metas e a Roda da Vida, mas a receita
abaixo prova apenas o caminho do hábito.

## Sub-features

- `metas-habito-criar` cria um hábito de caixa (“feito ou não”) que começa hoje e vale todo dia.
- `metas-marcar` marca o hábito como feito pelo cartão “Hábitos de hoje” da Início.
- `metas-sequencia` mostra a sequência atual de 1 dia no detalhe do hábito.
- `metas-api` confirma o dia marcado em `/api/v1/habits/today` e a sequência em
  `/api/v1/habits/:id/stats`.

## How to get to it (user POV)

- Escolha “Metas e Hábitos” na barra lateral; `/metas` abre a aba “Hoje”.
- Escolha “Hábitos” (ou `/metas/habitos`) e o botão “Novo hábito” para abrir o diálogo.
- Abra o hábito na lista ou em `/metas/habitos/<habitId>` para ver o detalhe e a sequência.
- Na Tela Inicial, use o cartão “Hábitos de hoje” para marcar o dia (caixa “Feito hoje”).
- As abas “Metas”, “Roda da Vida” e “Hoje” da mesma área ficam em `/metas/metas`,
  `/metas/roda-da-vida` e `/metas`.

## Driving it with verify-cupula

Preconditions:

- A instância está `PRONTO` no doctor; o fluxo garante o cofre e a sessão.
- Use o mesmo `--run`.
- A data usada é o dia local de São Paulo do momento da execução.

```sh
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow metas
```

- **Abrir a lista.** O comando vai a `/metas/habitos`; a tela mostra o título `Metas e Hábitos` e o
  botão `Novo hábito`. Artefato `01-lista-de-habitos.*`.
- **Criar o hábito.** O comando escolhe `Novo hábito`, preenche `Nome` com
  `Hábito de verificação <run>`, escolhe `Tipo` = `check` (caixa), `Frequência` = `daily` e
  `Começa em` = hoje, e escolhe `Salvar`; aparece `Hábito criado`. Artefato
  `02-habito-criado.*`.
- **Achar o hábito na API.** O comando lê `GET /api/v1/habits?archived=true` e exige o hábito pelo
  título; o `id` fica em `02-api-habits.json`.
- **Marcar pela Início.** O comando vai a `/` e usa o cartão `Hábitos de hoje`; dentro do item com
  `[data-habit="<id>"]`, a caixa `Marcar Hábito de verificação <run> como feito` é marcada. A tela
  anuncia `Hábito cumprido: …` e o item mostra `Cumprido`. Artefato `03-marcado-na-inicio.*`.
- **Confirmar o dia e a sequência.** O comando lê `GET /api/v1/habits/today?day=<hoje>` e
  `GET /api/v1/habits/<id>/stats?from=<sete dias antes>&to=<hoje>&bucket=day`; a resposta de stats
  precisa ter `streak.current: 1`. Evidência `03-api-habits-today.json` e
  `03-api-habit-stats.json`.
- **Ver o detalhe.** O comando abre `/metas/habitos/<id>`; o título de nível 2 é o nome do hábito e a
  linha `Sequência atual` mostra `1 dia`. Artefato `04-detalhe-com-sequencia.*`.
- **Prova.** `<run>/metas/summary.json` com `"passed": true`, o `habitId` e `streakDias: 1` no
  resultado.

## Gotchas

- O registro do hábito de caixa é um **checkbox** (“Feito hoje”), não um botão. O botão de registrar
  quantidade só existe em hábito de quantidade.
- Escolher o tipo `check` esconde meta, unidade e incremento; o formulário de quantidade tem outros
  campos e outro rótulo de botão (`Registrar <quantidade> em <título>`).
- “Começa em” precisa ser hoje para o hábito aparecer em “Hábitos de hoje”; um dia futuro esconde o
  cartão, e um dia passado pode mudar a sequência esperada.
- O cartão da Início só lista hábitos devidos no dia; a fonte “Hábitos” também aparece na Agenda,
  mas fora da grade por padrão.
- Títulos iguais são permitidos. O fluxo cria com o `run` no nome e busca pela API; se rodar o mesmo
  `--run` duas vezes, pode achar a primeira ocorrência. Prefira instância nova por prova.
- A sequência é em dias (frequência diária) e vale a partir do primeiro dia cumprido; não espere
  `1 dia` se outro registro do mesmo hábito já existir.
- `stats` exige janela (`from`, `to`) de até três anos; sem query a rota recusa. Use o fuso de São
  Paulo para os dias.
- Ainda sem fluxo próprio: metas numéricas/marcos/check-in e metas financeiras, Roda da Vida,
  registro retroativo e “Salvar o dia”, calor e séries, lembretes de hábito, arquivar/editar, e o
  cartão dentro da agenda. O e2e `metas-habitos.spec.ts` cobre esses caminhos; não os declare
  verificados por este fluxo.
