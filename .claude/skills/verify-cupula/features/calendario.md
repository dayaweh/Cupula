# Calendário

O Calendário mostra os compromissos do dia nas visões de mês, semana, dia e agenda, cria um evento
pelo diálogo “Novo evento”, exibe a ocorrência no feed da agenda e mantém o evento depois de
recarregar.

## Sub-features

- `calendario-criar` cria um evento de uma hora pelo diálogo da visão de agenda.
- `calendario-feed` mostra a ocorrência no item do dia, na mesma rota de feed que a tela lê.
- `calendario-api` confirma a ocorrência em `GET /api/v1/agenda/feed` com `sources=events`.
- `calendario-persistir` mantém o evento no feed depois de recarregar a página.

## How to get to it (user POV)

- Escolha “Calendário” na barra lateral; a área abre em `/calendario`.
- Escolha a aba “Agenda” (ou abra `/calendario?view=agenda&data=AAAA-MM-DD`) para ver o dia em lista.
- Escolha “Novo evento” no cabeçalho da área ou no painel da agenda para abrir o diálogo.
- Clique numa ocorrência da agenda para abrir “Editar evento”.

## Driving it with verify-cupula

Preconditions:

- A instância está `PRONTO` no doctor; o fluxo garante o cofre e a sessão.
- Use o mesmo `--run`.
- A data usada é o dia local de São Paulo do momento da execução.

```sh
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow calendario
```

- **Abrir a agenda.** O comando vai a `/calendario?view=agenda&data=<hoje>`; a tela mostra o título
  `Calendário` e a aba `Agenda`. Artefato `01-agenda-antes.*`.
- **Criar o evento.** O comando escolhe `Novo evento` (o primeiro dos dois botões de mesmo nome),
  preenche `Título` com `Evento de verificação <run>`, `Início` com `<hoje>T14:00` e `Fim` com
  `<hoje>T15:00`, e escolhe `Salvar`; aparece `Evento criado` e o diálogo fecha.
- **Ver na agenda.** O comando espera um botão da agenda cujo nome acessível contém o título. O item
  mostra `14:00–15:00` e o título. Artefato `02-evento-na-agenda.*`.
- **Confirmar pela API.** O comando lê
  `GET /api/v1/agenda/feed?from=<início do dia>&to=<fim do dia>&sources=events&limit=100` e exige a
  ocorrência com o título; a resposta fica em `02-api-agenda-feed.json`.
- **Recarregar.** O comando recarrega a mesma URL; o item do evento continua visível. Artefato
  `03-depois-de-recarregar.*`.
- **Prova.** `<run>/calendario/summary.json` com `"passed": true`, o `today`, o título e o
  `feedItemId` no resultado.

## Gotchas

- Há dois botões “Novo evento” (cabeçalho e painel da agenda). Sem `.first()` o Playwright acusa
  violação de modo estrito; os dois abrem o mesmo diálogo.
- `Início`/`Fim` são `datetime-local` sem fuso: use `AAAA-MM-DDTHH:MM` no fuso de São Paulo, o mesmo
  do contexto do navegador. Não passe ISO com `Z`.
- O feed é uma janela: peça um intervalo que contenha o evento (`from`/`to` em milissegundos) e
  restrinja a `sources=events`; sem isso, outros itens (tarefa, hábito, conta) podem poluir a
  leitura.
- O título tem o `run` para não colidir com execuções anteriores; não use um título fixo.
- Recarregar mantém `?view=agenda&data=…`; se a URL for trocada para a raiz, a prova deixa de ser da
  mesma tela.
- Ainda sem fluxo próprio: criar/editar evento pelo clique na grade do mês, arrastar e redimensionar
  com desfazer, escopo de série (“só este”, “este e os próximos”, “todos”), tarefas
  (`/calendario/tarefas`), rotinas (`/calendario/rotinas`), lembretes de ocorrência, busca/paleta e
  a integração com o Google Calendar. O e2e `calendario.spec.ts` cobre boa parte disso; não declare
  esses caminhos verificados por este fluxo.
