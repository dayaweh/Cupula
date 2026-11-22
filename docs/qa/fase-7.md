# QA — Fase 7 (Pessoas)

Data: 22/11/2026. Escopo: QA manual dirigido de **Pessoas** no app real (`apps/server` +
`apps/web/dist`) no Chrome instalado, dirigido por Playwright como uma pessoa usaria: lista,
círculos, criação rápida e formulário completo, foto com recorte/troca/remoção/desfazer, busca,
filtros e ordenação, teclado, detalhe e abas, menção `@` com chip, tarefa e evento com pessoas,
cartão da Início, Ctrl+K pelos dígitos, cadência vencida, aniversários, fonte "Pessoas" do
calendário, sino, importação/exportação de vCard, apagar com impacto e desfazer, 1280/360 px,
claro/escuro, console e CSP.

Base: commit de código **`ebb451f`** mais as correções desta rodada (working tree, ainda não
commitadas); o HEAD `e221178` é o commit de docs da pista D, sem código. O build servido pela
instância e pelo e2e é o da árvore de trabalho depois das correções. Nenhum arquivo de outra
pista foi tocado. Regra respeitada: **sem Google, sem rede externa, sem `data/`, sem a porta
4317**; a skill subiu o servidor com o Google neutralizado, dados em `%TEMP%` e porta própria.

## Como rodar

1. **Build** (a skill não roda build). O build final foi feito depois das correções e é o que a
   instância e o e2e serviram:

   ```powershell
   npm run build
   ```

   Vite 8.3.8, 2 855 módulos, **0,83 s**; o `apps/web/dist` foi regravado por inteiro e o
   `doctor` conferiu o novo `mtime` na subida.

2. **Instância isolada**:

   ```powershell
   node .claude/skills/verify-cupula/scripts/launch.mjs
   node .claude/skills/verify-cupula/scripts/doctor.mjs --run <run>
   ```

   A rodada final foi `20261122-033823-hmpm1d`, em `http://cupula.localhost:4460`, cofre em
   `%TEMP%\cupula-verify-20261122-033823-hmpm1d-*`. O `doctor` deu `PRONTO` em todas as
   conferências. A rodada anterior (`20261122-020354-ub12bm`) guardou a prova do defeito de
   desfazer antes da correção.

3. **Fluxos**. A skill não tem fluxo de Pessoas; o roteiro foi dirigido por um driver fora do
   repositório (`%TEMP%\opencode\qa7\qa7.mjs`), importando `playwright`/`@playwright/test` do
   repo e as bibliotecas da skill por caminho absoluto:

   ```powershell
   node %TEMP%\opencode\qa7\qa7.mjs --run 20261122-033823-hmpm1d --flow jornada
   node %TEMP%\opencode\qa7\qa7.mjs --run 20261122-033823-hmpm1d --flow cadencia
   node %TEMP%\opencode\qa7\qa7.mjs --run 20261122-033823-hmpm1d --flow vcard
   node %TEMP%\opencode\qa7\qa7.mjs --run 20261122-033823-hmpm1d --flow visual
   ```

   Os quatro resumos terminaram com `"passed": true`, **zero** erro de console, zero `pageerror`
   e zero violação de CSP — inclusive o fluxo que apaga a pessoa (QA-7-04 corrigido).

4. **e2e** (as duas suítes de Pessoas, no mesmo build):

   ```powershell
   npm run e2e -- tests/pessoas.spec.ts tests/97-regressao-visual-pessoas.spec.ts
   ```

   **48 testes passaram, 48 ficaram pulados e nenhum falhou** (3,9 min). Nenhuma baseline de 97
   mudou: as telas de detalhe das baselines usam uma pessoa **atrasada** ("Atrasada há 10 dias"),
   que o QA-7-01 não altera; o formulário da baseline não chega ao estado de foto removida e a
   rolagem das abas em 360 já era a do contrato.

5. **Encerramento**:

   ```powershell
   node .claude/skills/verify-cupula/scripts/cleanup.mjs --run 20261122-033823-hmpm1d
   ```

6. **Evidência** em `.claude/skills/verify-cupula/evidence/20261122-033823-hmpm1d/`
   (gitignored, preservada): **60 PNGs**, 58 árvores ARIA, 13 JSONs de fluxo + `run.json` e
   `doctor.json`. A rodada anterior ficou em `…/20261122-020354-ub12bm/`.

## O que foi coberto

|   # | Fluxo                                                             | Como terminou                                                                                                                                                                                                                                                                                                                                |
| --: | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | Lista vazia, criação rápida (`N`) e formulário completo da Helena | ok: "Nenhuma pessoa ainda", Tomás com iniciais "TV"; Helena com apelido, empresa, cargo, "como nos conhecemos", foto recortada, 2 e-mails, 2 telefones, Instagram, aniversário 25/11/1992, "Casamento" 03/05/2018, área, 2 tags, 2 círculos e cadência de 30 dias                                                                            |
|   2 | Círculos                                                          | ok: "Vizinhança" presente; "Trabalho" recolorido para verde (API confirmou); "Conhecidos" apagado com 1 pessoa — ela continuou na lista, só saiu do círculo — e o desfazer devolveu o vínculo                                                                                                                                                |
|   3 | Busca, filtro de círculo e ordenação por último contato           | ok: "helena" devolve 1; filtro "Vizinhança" devolve 1; ordenação por último contato muda a lista sem quebrar a linha                                                                                                                                                                                                                         |
|   4 | Teclado na lista                                                  | ok: setas/Home/End movem o foco e `Enter` abre o detalhe; o foco fica visível                                                                                                                                                                                                                                                                |
|   5 | Detalhe: abas, contato, nota ligada, foto, interação e datas      | ok com o achado QA-7-01: contato abre link seguro, "Copiar" funciona, nota ligada por "Criar nota"; recorte troca a foto; remover + desfazer devolve; interação e "Datas" com "Faz 34 anos" (do aniversário)                                                                                                                                 |
|   6 | Menção `@` e chip                                                 | ok: "Almocei com @Hel" abriu a lista de pessoas, o chip "Helena Prado" virou link, abriu `/pessoas/<id>` e a nota apareceu em "Notas e menções"                                                                                                                                                                                              |
|   7 | Tarefa e evento com pessoas; concluir tarefa; evento passado      | ok: tarefa com 2 pessoas, concluir não mexeu no último contato; evento de ontem com as duas virou "Do calendário" e o último contato ficou no dia do evento (API `20-api-ultimo-contato.json`)                                                                                                                                               |
|   8 | Início e Ctrl+K                                                   | ok: cartão "Pessoas" com aniversários e "A contatar"; Ctrl+K com "98765" achou a Helena como "Pessoa" e abriu o detalhe                                                                                                                                                                                                                      |
|   9 | Apagar com impacto, menção vira texto e desfazer                  | ok: o diálogo listou 1 menção/1 nota, 1 evento, 1 tarefa e 1 interação; a menção virou texto sem link; a tarefa ficou sem a pessoa; "Desfazer" restaurou pessoa, foto, menção e vínculos, sem 404 no console                                                                                                                                 |
|  10 | Cadência vencida, "A contatar", contato, adiamento e desfazer     | ok **depois da correção QA-7-02**: "Sem contato há 40 dias"/"Atrasada há 10 dias"; "Falei com ela" e "Adiar 3 dias" mostraram "Desfazer"; o desfazer devolveu o prazo e a pessoa à lista                                                                                                                                                     |
|  11 | Aniversários, fonte "Pessoas" do calendário e abertura em "Datas" | ok: lista de aniversários com "Faltam 3 dias"; o marcador do calendário apareceu, desligar a fonte o escondeu e religar o trouxe; clicar abriu `/pessoas/<id>?aba=datas`                                                                                                                                                                     |
|  12 | Início com aniversário e "A contatar"                             | ok: "Aniversários próximos" com 25/11 · Faz 34 anos · Faltam 3 dias e "A contatar" com a Helena                                                                                                                                                                                                                                              |
|  13 | Sino                                                              | ok: o aviso foi entregue pelo job real `reminders.fire` (até 2,5 min), o botão mostrou "Notificações, 1 não lida", a lista exibiu o título e "Marcar como lida" zerou o contador                                                                                                                                                             |
|  14 | vCard pela tela                                                   | ok: exportou `pessoas.vcf` com `FN`, e-mail/telefone com rótulo e `BDAY`; exportou sem fotos; importou um `.vcf` real com foto, acento (`João Conceição`), duplicado por e-mail e cartão sem nome, mostrou "3 cartões · 1 duplicado · 1 com erro", importou 2 com "criar mesmo assim", exportou com `PHOTO`, desfez o lote e voltou à Helena |
|  15 | 1280/360 e claro/escuro                                           | ok: sem rolagem lateral em 360 (`scrollWidth = 360`); lista, detalhe, folha de filtros e importação (1280/360, claro/escuro); as abas em 360 rolam (contrato 7.11) e a última aparece cortada até rolar                                                                                                                                      |
|  16 | Console, CSP e acessibilidade                                     | zero erro de console (inclusive ao apagar), zero CSP e zero `pageerror`; nomes/rótulos das ações, `article` das linhas, `aria-live` dos avisos e foco do diálogo conferidos pela árvore ARIA                                                                                                                                                 |

**Círculos em detalhe (linha 2):** a pessoa "Bia do Círculo" foi criada no círculo padrão
"Conhecidos"; o diálogo avisou "1 pessoa sairá deste círculo; ela não será apagada", apagou, a
pessoa continuou em `/pessoas` e a API confirmou que ela ficou sem o círculo; "Desfazer" devolveu
o círculo e o vínculo (`02a-circulo-apagar.png`, `02b-circulo-desfeito.png`). Depois a Bia foi
removida por API para não contaminar as contagens da jornada.

## Achados

Legenda: Bloqueante, Alta, Média, Baixa, Cosmética. Os quatro fluxos terminaram sem erro de
console/CSP; os achados abaixo foram observados antes das correções (as capturas "antes" ficam
na rodada `20261122-030309-p5em5l` ou na `20261122-020354-ub12bm`) e retestados no run final.

### QA-7-01 — "Próximo prazo" na Visão geral mostrava "Vence hoje" para qualquer prazo futuro (Média) — corrigido e retestado

**Onde estava:** `apps/web/src/pages/people/person-detail-overview.tsx` usava
`overdueLabel(person.nextDueDay, t)`. Em `people-format.ts`, `overdueLabel` calcula
`daysBetween(nextDueDay, today)` e devolve "Vence hoje" quando o resultado é `<= 0` — ou seja,
todo prazo futuro cai no "hoje". O cabeçalho usa a função certa (`cadenceLabel`), por isso a
contradição na mesma tela.

**Reproduzir (antes):**

1. Crie a Helena com cadência de 30 dias e sem contato.
2. Abra `/pessoas/<id>` e olhe o cabeçalho e o cartão "Interações".

**Esperado (7.5, "resumo das interações — próximo prazo"):** "Vence em 30 dias" no cartão,
como no cabeçalho.

**Obtido antes:** o cabeçalho dizia "Vence em 30 dias" e o cartão dizia "PRÓXIMO PRAZO: Vence
hoje". O mesmo acontecia com prazo de 7 dias e com a Bia no diálogo de exclusão (a tela de trás).

**Evidência antes:** `…/20261122-030309-p5em5l/jornada/09-detalhe-visao-geral.png`,
`…/visual/03-detalhe-360-claro.png`, `…/visual/08-detalhe-1280-escuro.png`.

**Correção:** o cartão passou a usar `cadenceLabel`, que distingue atraso, hoje e futuro. O teste
novo de `person-detail-overview.test.tsx` falhava antes e passa; no Chrome do run final
(`033823-hmpm1d`) o cartão mostra "Vence em 30 dias" em 1280 e 360, e o e2e de Pessoas passa.

**Evidência depois:** `…/20261122-033823-hmpm1d/jornada/09-detalhe-visao-geral.png` e
`…/visual/03-detalhe-360-claro.png` (o cartão e o cabeçalho agora concordam).

**Por que importa:** é o número que a pessoa usa para decidir com quem falar; "vence hoje" para
quem vence em um mês inverte a urgência.

### QA-7-02 — "Desfazer" do contato e do adiamento em "A contatar" não funcionava (Média)

**Onde provavelmente está:** `packages/domain/src/services/people.ts` — `markContacted` e
`snooze` criavam a atividade com `undoable: false` e `snapshot: () => null`; a tela
`to-contact-page.tsx` oferecia "Desfazer" para qualquer atividade `person_contact`/
`person_cadence` sem olhar `undoable`. O `POST /activity/:id/undo` recusava
("Esta ação não pode ser desfeita") e o cartão já tinha saído da lista; sem retorno visual.

**Reproduzir (antes da correção):**

1. Semeie uma pessoa com cadência vencida e abra `/pessoas/a-contatar`.
2. Clique "Falei com ela" e, no aviso, "Desfazer".
3. Confira o detalhe: o contato continua registrado e a pessoa não volta à lista.

**Esperado (7.3 e 2.11):** o aviso "Desfazer" desfaz o contato ou o adiamento e devolve a pessoa
à lista e o prazo anterior.

**Obtido antes:** o aviso aparecia, o clique não desfazia nada; a API mostrava
`undoable: false` e `undoneAt: null`. Depois da correção, o desfazer devolve o prazo e o cartão,
e o aviso confirma "Ação desfeita".

**Evidência antes:** `…/20261122-020354-ub12bm/cadencia/falha-undo-contato-antes.png`,
`…/falha-undo-contato-resultado.png` e o `summary.json` daquele fluxo.
**Evidência depois:** `…/20261122-033823-hmpm1d/cadencia/04-contato-com-desfazer.png`,
`05-contato-desfeito.png`, `06-adiada-com-desfazer.png`, `07-adiamento-desfeito.png`; a API
`04-api-contatada.json`/`06-api-adiada.json`, o toast "Ação desfeita" e os `expect.poll` do fluxo.

**Por que importa:** o contrato promete o desfazer no aviso e a pessoa depende dele para corrigir
um clique errado; sem isso, o único caminho era editar a interação depois.

### QA-7-03 — O "Desfazer" da foto removida dentro do diálogo de edição era anunciado mas não era alcançável (Baixa) — corrigido e retestado

**Onde estava:** `apps/web/src/pages/people/person-form.tsx` disparava um toast com ação
"Desfazer" depois de `DELETE /people/:id/photo`. O toast é renderizado fora do diálogo e o Radix
Dialog marca tudo o que está fora como `aria-hidden` + prende o foco. A sonda no Chrome mostrou a
cadeia `BUTTON[data-radix-toast-announce-exclude]` → … → `DIV[role=region][aria-hidden=true]`;
`getByRole('button', { name: 'Desfazer' })` devolveu **0** e o foco estava dentro do diálogo.

**Reproduzir (antes):**

1. Abra o detalhe de uma pessoa com foto, clique "Editar" e "Remover foto".
2. No aviso "Foto removida", tente alcançar "Desfazer" por Tab ou por leitor de tela.

**Esperado (7.11, foco e anúncios):** a ação de desfazer acessível por teclado e leitor de tela,
como as demais ações da tela.

**Obtido antes:** o anúncio oculto lia "Desfazer a remoção da foto de …", mas o botão visível não
estava na árvore de acessibilidade e não recebia foco (só o clique por ponteiro funcionava). A
captura mostrava o aviso sobre o diálogo.

**Evidência antes:** `…/20261122-030309-p5em5l/jornada/13-foto-removida.png` e
`14-toast-foto-aria-hidden.png`/`.json` (sonda com `roleQueryCount: 0` e `dialogOpen: true`).

**Correção:** o toast perdeu a ação; o `PersonPhotoField` ganhou **"Desfazer remoção da foto"**
dentro do diálogo e `person-form.tsx` restaura o `photoFileId` anterior. O teste de
`person-photo` clica no botão inline e confirma que o botão do toast não existe. No Chrome do run
final a ação aparece junto de "Enviar foto" e o toast só mostra "Foto removida"; o e2e de Pessoas
passa.

**Evidência depois:** `…/20261122-033823-hmpm1d/jornada/13-foto-removida.png` e
`14-foto-restaurada.png` (a foto volta pelo botão inline).

**Por que importa:** quem usa teclado ou leitor de tela ouvia a promessa do desfazer e não tinha
como cumpri-la; a ação agora mora dentro do diálogo, junto da foto.

### QA-7-04 — Apagar a pessoa deixava 404 de `impact`, `tasks`, `events` e do detalhe no console antes de sair da tela (Baixa) — corrigido

**Onde estava:** `apps/web/src/api/people-hooks.ts` — `useDeletePerson` removia o detalhe exato e
invalidava `peopleKeys.all` (`['people']`), que também casa com `['people', id, 'tasks']`,
`['people', id, 'events']`, `['people', id, 'impact']` e o próprio detalhe. O diálogo fecha/navega
depois do `onSuccess` do hook, então o detalhe ainda estava montado quando as consultas refaziam e
recebiam 404. A remoção do detalhe também disparava um refetch do observador ativo.

**Reproduzir (antes):**

1. Abra o detalhe da pessoa, clique "Apagar pessoa" e confirme.
2. Olhe o console do navegador antes de a lista aparecer.

**Esperado (7.11 e "console sem erro"):** nenhum erro de console ao concluir a exclusão.

**Obtido antes:** cinco `Failed to load resource: 404` para `/api/v1/people/<id>`, `/impact`,
`/tasks?status=open`, `/events?from=…&to=…` (duas vezes o detalhe). A exclusão, a menção como
texto, os vínculos e o desfazer funcionavam; era ruído de console/observabilidade.

**Evidência antes:** `…/20261122-030309-p5em5l/jornada/summary.json` (campo `consoleErrors`) e
`…/jornada/25-pessoa-apagada.png`.

**Correção:** `useDeletePerson` agora invalida só as coleções que mudam com a exclusão —
`['people','list']`, `['people','birthdays']`, `['people','mention-targets']`, overview, A
contatar, feeds da agenda e busca de notas — e **não toca** em `['people', id]` nem em
`['people']`. O detalhe e as consultas da pessoa seguem no cache até a navegação desmontar a
página (e o garbage collector limpá-las); nada refaz contra a pessoa apagada. O teste do hook
foi atualizado para provar que `detail`, `impact`, `tasks` e `events` **não** são invalidados e
que as coleções são.

**Evidência depois:** `…/20261122-033823-hmpm1d/jornada/summary.json` com `consoleErrors: []`, e
o e2e de Pessoas sem erro de console. O `25-pessoa-apagada.png` do run final continua mostrando a
exclusão e o desfazer funcionando.

**Por que importa:** o console é a primeira coisa que se abre para investigar; 404 em cascata
depois de uma ação normal esconde erro de verdade. A correção ficou restrita ao cache, sem mudar
o contrato nem o fluxo de navegação.

## O que funcionou bem

- **Lista e criação:** a lista vazia, a criação rápida por `N` e o formulário completo gravam
  tudo o que o contrato pede; Tomás sem foto mostra as iniciais e a Helena com foto mostra a
  imagem. Círculos, tags e área aparecem no detalhe.
- **Foto:** o recorte quadrado no navegador grava 512 px (`photoFileId` na API), trocar e remover
  funcionam, e o desfazer da remoção agora mora dentro do diálogo ("Desfazer remoção da foto"),
  acessível por teclado e leitor de tela.
- **Menção:** o menu de `@` filtra por nome, insere o chip como link e a aba "Notas e menções"
  lista a nota; a menção de uma pessoa apagada vira texto e volta com o desfazer.
- **Tarefa e evento:** o seletor de pessoas busca e mostra os chips; concluir a tarefa não mexe no
  último contato; o evento local passado vira encontro derivado sem interação duplicada.
- **Apagar:** o diálogo lista o impacto exato (menções/notas, eventos, tarefas, interações),
  avisa da nota e restaura tudo pelo desfazer, inclusive a foto e os vínculos.
- **Cadência:** "A contatar" ordena pelo mais atrasado, mostra "sem contato há X dias" e
  "atrasada há X dias"; contato e adiamento funcionam e, depois do QA-7-02, desfazem.
- **Calendário e Início:** a fonte "Pessoas" liga/desliga só os marcadores, o chip tem idade e
  abre `/pessoas/<id>?aba=datas`; o cartão da Início mostra aniversário e atraso; o Ctrl+K acha
  pelos dígitos do telefone.
- **vCard:** exportar (com/sem foto, nome de arquivo `pessoas.vcf`), importar com prévia,
  duplicado pulado, "criar mesmo assim", foto, acento e erro, e desfazer o lote; o `.vcf` com
  foto volta com `PHOTO;ENCODING=b`.
- **Responsivo e temas:** lista/detalhe/folha de filtros/importação sem rolagem lateral em 360,
  tabela e duas colunas em 1280; claro e escuro coerentes.

## Problemas visuais observados nas capturas (antes das correções)

- **QA-7-01:** "Vence hoje" no cartão de interações enquanto o cabeçalho diz "Vence em 30 dias"
  (`030309/jornada/09-detalhe-visao-geral.png`, `030309/visual/03-detalhe-360-claro.png`,
  `030309/visual/08-detalhe-1280-escuro.png`). No run final os dois dizem "Vence em 30 dias".
- **QA-7-03:** o aviso "Foto removida" com "Desfazer" fica sobre o diálogo de edição
  (`030309/jornada/13-foto-removida.png`, `14-toast-foto-aria-hidden.png`). No run final o
  desfazer está dentro do diálogo e o aviso não tem ação.
- **Abas em 360:** a quarta aba aparece como "Dat" até rolar; o contrato 7.11 pede "abas
  roláveis", então não foi tratado como defeito (a rolagem horizontal funciona e o teclado
  alcança a aba).
- **Capturas `fullPage`:** a barra lateral fixa se repete nas páginas longas e "Pular para o
  conteúdo" aparece flutuando; é artefato do `fullPage`, não do app.
- **Diálogos durante a animação:** a primeira captura da importação em 360 saiu translúcida
  porque o Radix ainda animava; a captura após ~500 ms saiu nítida (`06-importar-360-claro.png`).
  É artefato do roteiro, não do app.

## O que não foi possível testar

- **Leitor de tela real (NVDA/VoiceOver):** a conferência foi por árvore ARIA, papéis, nomes,
  ordem de foco e `aria-live`, com uma árvore por captura.
- **Firefox, Edge e Safari:** só o Chrome instalado.
- **Larguras intermediárias (768–1024 px):** a rodada cobriu 1280 e 360.
- **O caminho "sino → abrir a pessoa":** só o horizonte horário cria lembretes
  `person_birthday`/`person_cadence` com link para a pessoa; um lembrete manual aceita apenas
  entidades vinculáveis e `person` (tipo `person`) não gera link. O aviso foi entregue e lido no
  sino, mas o clique que abriria `/pessoas/<id>?aba=datas` não foi exercitado em tela nesta
  rodada. O domínio cobre a criação e o link em
  `apps/server/src/routes/people-integration.test.ts` (linhas 110–138).
- **A hora cheia do `agenda.reminder_horizon`:** não esperei o job horário; o `reminders.fire`
  foi exercitado de verdade (até 2,5 min). O e2e cobre o restante da cadência.
- **Google:** fora do escopo de Pessoas; o ambiente estava sem credenciais.

## Observações de instrumentação

- **Instância isolada:** `launch.mjs` escolheu a porta 4460, criou a pasta temporária e
  neutralizou o Google; o `cleanup` matou só o PID guardado. A pasta `data/` e a porta 4317 não
  foram usadas. A rodada final é `20261122-033823-hmpm1d`; a anterior `20261122-030309-p5em5l`
  guardou o estado de domínio já corrigido e as capturas "antes" do QA-7-01/03/04;
  `20261122-020354-ub12bm` guardou a prova do QA-7-02 antes da correção.
- **Build:** o `dist` final é o do build de 22/11 após as correções (0,83 s), o mesmo que a
  instância e o e2e serviram. A skill não roda build; o `doctor` conferiu o `mtime` do
  `index.html` na subida.
- **Driver fora do repo:** `%TEMP%\opencode\qa7\qa7.mjs`, com os fluxos `jornada`, `cadencia`,
  `vcard` e `visual`; ele importa `@playwright/test` do repo e as funções `apiExpect`, `capture`,
  `saveApi` e `ensureVault` da skill. O driver não foi adicionado a `scripts/flows/` nem ao
  `drive.mjs`.
- **Sino:** o aviso da prova é um lembrete `person` criado pela API e entregue pelo job real
  `reminders.fire` (espera até 2,5 min). O `person_birthday` criado à mão é recusado pela rota
  ("Tipo de entidade desconhecido") e o `person_date` não é vinculável; o horizonte é quem cria
  esses avisos.
- **Tema:** é preferência persistida; os fluxos pedem `PATCH /settings { theme: 'light' }` antes
  das capturas claras e alternam para escuro só onde a captura pede.
- **Cofre da prova:** novo por run. Os números citados são do run final `hmpm1d`; a rodada de
  vCard/visual limpa as pessoas da jornada, por isso cada fluxo é auto-suficiente.
- **E2E:** o `run-e2e.ts` sobe o próprio servidor e usa o mesmo `apps/web/dist`; as duas suítes
  rodaram no build final e nenhuma baseline de 97 foi regravada.

## Situação das verificações do repositório

- `npx vitest run apps/web/src/pages/people apps/web/src/api/people-hooks.test.tsx packages/domain/src/services/people.test.ts packages/domain/src/entities.test.ts`:
  **18 arquivos, 185 testes verdes**, incluindo os novos testes do prazo futuro, do desfazer do
  contato/adiamento, do desfazer da foto no diálogo e do cache na exclusão.
- `npm run typecheck`: limpo (`tsconfig.json`, `tsconfig.web.json` e `e2e/tsconfig.json`).
- `npm run lint`: limpo (`eslint` + `prettier --check`), depois de `npx prettier --write` nos
  arquivos alterados.
- `npm run build`: **0,83 s**, 2 855 módulos; `dist/index.html` atualizado.
- `npm run e2e -- tests/pessoas.spec.ts tests/97-regressao-visual-pessoas.spec.ts`:
  **48 testes passaram, 48 pulados, 0 falharam** (3,9 min); **nenhuma baseline de 97 mudou** —
  as baselines de detalhe usam uma pessoa atrasada, que o QA-7-01 não altera, e o formulário da
  baseline não chega ao estado de foto removida. Os PNGs de detalhe (1280/360, claro/escuro)
  foram abertos e conferidos.
- `npm run test` (suíte inteira): não rodado; os arquivos tocados foram cobertos pelo comando
  direcionado acima.

## Arquivos criados ou alterados

- `docs/qa/fase-7.md` (este arquivo).
- `apps/web/src/pages/people/person-detail-overview.tsx` e `.test.tsx` — QA-7-01.
- `apps/web/src/pages/people/to-contact-page.tsx` e `.test.tsx` — QA-7-02 (filtro `undoable`,
  alt do adiamento e confirmação do desfazer).
- `apps/web/src/pages/people/person-form.tsx`, `person-photo.tsx` e `person-photo.test.tsx` —
  QA-7-03 (desfazer dentro do diálogo).
- `apps/web/src/api/people-hooks.ts` e `people-hooks.test.tsx` — QA-7-04 (invalidação restrita às
  coleções e teste do cache).
- `packages/domain/src/entities.ts`, `services/people.ts` e `services/people.test.ts` — QA-7-02
  (handlers `person_contact`/`person_cadence`, snapshots e teste do desfazer).
- `packages/i18n/src/locales/pt-BR.ts` — textos do desfazer da foto e do adiamento.
- Fora do repositório: `%TEMP%\opencode\qa7\qa7.mjs` (driver) e as sondas descartáveis
  (`probe-*.mjs`); o cofre temporário foi apagado no `cleanup`.
- A pasta `.claude/skills/verify-cupula/evidence/20261122-033823-hmpm1d/` ficou preservada
  (gitignored): 60 PNGs, 58 árvores ARIA, 13 JSONs de fluxo, `run.json` e `doctor.json`.

## Sugestões para a próxima rodada

1. **Sino:** criar um gancho de QA/e2e para disparar o horizonte (ou aguardar uma execução) e
   provar o clique "Aniversário · …" → `/pessoas/<id>?aba=datas`; hoje só o domínio cobre o link.
2. **Abas em 360:** se o produto quiser evitar o rótulo cortado, decidir entre manter a rolagem
   (como o contrato 7.11 descreve) ou quebrar em duas linhas; a rolagem já funciona por teclado.
3. **Cobertura que ficou:** leitor de tela real, 768–1024 px, Firefox/Edge/Safari e a cadência
   real do horizonte no navegador.
4. **Cache da pessoa apagada:** o detalhe fica no cache até a navegação desmontar a página; se o
   produto quiser limpar na hora, fazer isso depois do unmount (não durante) para não refazer a
   consulta contra a pessoa apagada.

## Status depois das correções

Data: 22/11/2026. Base: `ebb451f` + as alterações desta rodada. O build final (0,83 s), o Chrome
(`20261122-033823-hmpm1d`) e o e2e das duas suítes de Pessoas rodaram sobre as correções; os
quatro fluxos terminaram com zero erro de console/CSP/pageerror.

| Achado  | Estado    | Correção / evidência                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QA-7-01 | Corrigido | `person-detail-overview.tsx` passou a usar `cadenceLabel` (atraso/hoje/futuro) em vez de `overdueLabel`; o teste novo "mostra o prazo futuro da cadência sem dizer que vence hoje" falhava antes e passa. No Chrome do run final, `jornada/09-detalhe-visao-geral.png` e `visual/03-detalhe-360-claro.png` mostram "Vence em 30 dias" no cartão e no cabeçalho; o e2e passou.                                                                                                                      |
| QA-7-02 | Corrigido | `markContacted`/`snooze` agora gravam snapshot e são desfazíveis; `personContactUndo` remove a interação criada e restaura o adiamento; `personCadenceUndo` restaura `snoozedUntil`; `to-contact-page.tsx` só oferece o desfazer quando `item.undoable`, usa alt próprio no adiamento e confirma com `mutateAsync`. Testes do domínio e da tela passam; no Chrome, `05-contato-desfeito.png`/`07-adiamento-desfeito.png` mostram a pessoa de volta com o prazo anterior e o aviso "Ação desfeita". |
| QA-7-03 | Corrigido | O toast da foto não tem mais ação; o `PersonPhotoField` ganhou "Desfazer remoção da foto" dentro do diálogo, e `person-form.tsx` restaura o `photoFileId` anterior. O teste de `person-photo` clica no botão inline e confirma que o botão do toast não existe; no Chrome, `jornada/13-foto-removida.png` mostra o botão no diálogo e o aviso sem ação, e `14-foto-restaurada.png` mostra a foto de volta. O e2e passou.                                                                           |
| QA-7-04 | Corrigido | `useDeletePerson` invalida só as coleções (`list`, `birthdays`, `mention-targets`, overview, A contatar, feeds, busca de notas) e não toca em `['people', id]`; o teste de `people-hooks` garante que `detail`/`impact`/`tasks`/`events` não são invalidados. No run final, `jornada/summary.json` tem `consoleErrors: []`, e o e2e de Pessoas passou sem 404.                                                                                                                                     |

**Veredito:** os quatro achados estão corrigidos e cobertos por teste, build, e2e e reteste no
Chrome; nenhuma baseline de 97 mudou. Nenhum achado crítico, alto ou médio está aberto. A única
cobertura que ficou é a de sempre (leitor de tela real, 768–1024 px, outros navegadores e o clique
do sino no horizonte horário).
