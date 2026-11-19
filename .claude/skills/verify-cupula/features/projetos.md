# Projetos

Projetos reúne cúpulas, status, projetos com tarefas e marcos, o quadro e a lista, a página de
detalhe com a nota ligada e o calendário na fonte "Projetos". A área também é o destino das
tarefas (`/projetos/tarefas`, com "Avulsas"), o que antes morava em `/calendario/tarefas`.

Este arquivo cobre a jornada da fase 6 no harness. A prova é dividida em fluxos porque a
jornada inteira passa de dez minutos e cada parte tem um dono claro; todas rodam no **mesmo
cofre e no mesmo run**, e os nomes levam o sufixo do run para a parte seguinte achar o que a
anterior criou.

## Sub-features

- `projetos-cupolas` cria a cúpula e mostra a pessoal com os seis status iniciais.
- `projetos-status` renomeia, recolore, cria, reordena e apaga status (com e sem `moveTo`).
- `projetos-criar` cria o projeto com nome, descrição, ícone, cor, status, início, prazo,
  prioridade, área e nota ligada pelo seletor.
- `projetos-quadro` arrasta o card entre colunas, desfaz e move pelo menu "Mover para…" no
  teclado.
- `projetos-lista` filtra por tipo de status, área e prazo em 1280 e em 360; o arquivo lista os
  cancelados e "Reabrir" devolve o projeto ao quadro.
- `projetos-detalhe` cria marcos, tarefas por marco (com arrastar e menu), conclui, move de
  marco, reordena, mostra o progresso e o manual sem tarefa contável.
- `projetos-nota` abre a nota pelo projeto, confere o selo e prova que `[[ ]]` sugere só notas da
  mesma cúpula.
- `projetos-calendario` liga a fonte "Projetos" (prazo e marco), mostra a tarefa com o nome do
  projeto e cria o bloco de tempo arrastando a tarefa para a grade.
- `projetos-tarefas` mostra a visão Tarefas com "Avulsas" e o redirecionamento de
  `/calendario/tarefas` preservando `?tarefa=`.
- `projetos-metas` cria a meta de fonte "Projeto" e vê o valor subir ao concluir uma tarefa.
- `projetos-sino` recebe o aviso do projeto no sino e o horizonte cria/limpa os lembretes de
  prazo e marco.
- `projetos-inicio` mostra o cartão da Início com projetos ativos e próximos prazos.
- `projetos-busca` acha o projeto no Ctrl+K e abre o detalhe.
- `projetos-apagar` apaga o projeto pelo menu do card, confere as tarefas em "Avulsas" e desfaz.
- `projetos-tema` alterna claro/escuro em 1280 e 360.
- `projetos-papeis` mostra os membros `viewer`/`editor` em leitura e prova a matriz de permissões
  pelo domínio.

## How to get to it (user POV)

- "Projetos" na barra lateral abre o quadro em `/projetos`; "Lista" e "Arquivo" ficam em
  `/projetos/lista` e `/projetos/arquivo`.
- "Cúpulas" no cabeçalho abre `/projetos/cupulas`, com "Nova cúpula", "Renomear", "Apagar" e
  "Membros de…".
- "Novo projeto" (ou `N`) abre o diálogo; o card leva ao detalhe `/projetos/:id`.
- No detalhe, as abas são "Tarefas", "Marcos", "Agenda" e "Nota"; "Nova tarefa" e "Novo marco"
  ficam nas duas primeiras.
- `/calendario/tarefas` (endereço antigo) redireciona para `/projetos/tarefas`.
- "Status" abre o editor de status da cúpula; o card tem "Mover para…" e "Apagar projeto".

## Driving it with verify-cupula

Preconditions:

- Instância `PRONTO` no `doctor`, com `apps/web/dist` do build que se quer verificar e o mesmo
  `--run` em todos os fluxos.
- O fluxo garante o cofre e a sessão (a primeira passada cria pelo `/acesso`).
- A data é o dia local de São Paulo do momento da execução; os nomes carregam os seis últimos
  caracteres do run.
- Os fluxos de papéis precisam do seed de membros pelo domínio (ver "Gotchas").

```sh
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow acesso
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow projetos
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow projetos-detalhe
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow projetos-fim
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow projetos-bloco
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow projetos-papeis
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow projetos-360
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow projetos-escuro
```

- **Primeiro acesso.** `acesso` cria o cofre pela tela e volta. Artefato `acesso/03-inicio-*`.
- **Cúpulas e status.** `projetos` cria a cúpula `Casa QA <run>`, confere os seis status da
  pessoal, renomeia "Em andamento" para "Mãos à obra", recolore, cria/reordena/apaga "Em
  revisão" e cria o projeto com todos os campos e a nota. Artefatos `02` a `09` e
  `04-api-cupolas.json`/`08-api-project-detail.json`.
- **Quadro e lista.** O mesmo fluxo arrasta o card para "Pausado", desfaz pelo aviso, move para
  "Concluído" pelo menu no teclado, filtra a lista em 1280 e em 360, manda o projeto ao arquivo
  e o reabre. Artefatos `10` a `17`.
- **Detalhe.** `projetos-detalhe` cria o marco "Demolição", três tarefas (duas no marco, uma sem
  marco), conclui "Comprar piso", move "Lavar a louça" de marco, reordena por menu e arrasto,
  confere a Agenda, cria o projeto manual com 40% e apaga o status "Para revisar" movendo o
  manual para "Pausado". Artefatos `18` a `24b`.
- **Nota.** O mesmo fluxo abre a nota pelo projeto, confere o selo "Nota do projeto · <nome>" e
  digita `[[Nota`: o listbox mostra "Notas do manual <run>" e não "Nota pessoal <run>".
  Artefatos `25`, `26` e `26-api-link-targets.json`.
- **Calendário e bloco.** O mesmo fluxo confere prazo e marco na fonte "Projetos", desliga e
  religa a fonte, arrasta a tarefa para a quarta-feira às 14h e cria o bloco (14h–15h), conclui a
  tarefa e vê o bloco marcado. Artefatos `27` a `33`; `projetos-bloco` refaz a conferência do
  bloco concluído (`45`/`46`).
- **Tarefas, metas, sino, Início, busca e apagar.** `projetos-fim` abre `/calendario/tarefas`
  com `?tarefa=`, confere "Avulsas", cria a meta de fonte "Projeto" e a vê subir, recebe o aviso
  no sino, vê o cartão da Início, acha o projeto no Ctrl+K, apaga pelo menu do card, confere as
  tarefas em "Avulsas" e desfaz. Artefatos `34` a `39`.
- **Tema e foco.** O mesmo fluxo liga o tema escuro, percorre o menu do card por Tab (com anel
  de foco), confere `aria-valuenow` da barra e os rótulos dos membros. Artefatos `40` a `44`.
- **Papéis.** O seed pelo domínio escreve `papeis/papeis.json` (viewer lê e recebe 403 em
  escrita; editor cria tarefa e não apaga projeto; dono inalterado); `projetos-papeis` mostra os
  membros na tela do dono (`47` a `49`).
- **360 e escuro.** `projetos-360` confere detalhe, calendário e Tarefas a 360 px sem rolagem
  lateral, no claro e no escuro (`50` a `53`); `projetos-escuro` é a captura do detalhe em 1280
  no escuro, já carregada (`54`).
- **Prova.** Cada fluxo termina com `summary.json` `"passed": true`; o relatório cita os PNGs e
  os JSONs de API de cada pasta.

## Gotchas

- **O quadro não cabe em 1280.** Com os cinco status visíveis (o cancelado sai) o quadro rola na
  horizontal: `scrollWidth` 1648 contra `clientWidth` 944 no cofre da prova. Para arrastar até
  uma coluna fora da janela, role o destino para o centro antes do gesto (o fluxo faz
  `scrollIntoView`); sem isso o `drop` não acontece e parece defeito do app.
- **Editor de status com sobreposição.** As linhas do diálogo "Status da cúpula" desenham o nome,
  o seletor de cor e as ações no mesmo espaço; o centro do "Apagar <status>" cai sobre o
  `<select>` de cor e o clique é interceptado. O fluxo aciona o botão por foco + Enter; um
  conserto do layout não muda a prova.
- **O nome carrega o run.** Cúpula, projeto, projeto manual, notas, tarefa avulsa e meta usam os
  seis últimos caracteres do `--run`. Rodar as partes com runs diferentes faz a parte seguinte
  não achar o projeto; use o mesmo `--run` (ou uma instância nova para uma prova inteira).
- **A ordem importa.** `projetos` cria a cúpula/projeto/nota; `projetos-detalhe` cria o manual, o
  marco e as tarefas; `projetos-fim` pressupõe tudo isso. Os fluxos são idempotentes nos pontos
  de retomada, mas não recriam o que foi apagado sem o desfazer.
- **Papéis não têm sessão.** O cofre é de um usuário só; `viewer`/`editor` são linhas sintéticas
  em `users` + `cupola_members`, semeadas pelo domínio (o mesmo desenho dos testes). A tela do
  dono mostra os membros em leitura; a matriz 403/404 está em `papeis/papeis.json`.
- **O sino não tem botão de job.** O aviso da prova é uma linha de `reminders` criada pela API e
  entregue pelo job real `reminders.fire` (o Playwright espera até 2,5 min). O horizonte em si é
  exercitado pelo domínio em `horizonte/horizonte.json` (cria prazo/marco às 09:00, limpa com
  `remindEnabled = false` e volta ao religar).
- **Capturas de diálogo em movimento.** O Radix anima a entrada; uma captura imediata pega o
  diálogo translúcido. Espere ~400 ms depois do `toBeVisible` quando a prova for visual.
- **Tema.** O tema é uma preferência persistida; um fluxo que termina no escuro deixa o próximo
  escuro. Os fluxos que precisam do claro fazem `PATCH /settings { theme: 'light' }` antes de
  capturar.
- **Ainda sem fluxo:** apagar o bloco de tempo e conferir que a tarefa fica, tarefa recorrente e
  subtarefa fora do progresso, lixeira/restauração/purga da nota de projeto, renomear/apagar
  cúpula, editar/remover membro pela tela, `[[ ]]` a partir da nota pessoal, e o e2e. Não os
  declare verificados por estes fluxos.
