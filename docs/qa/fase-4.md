# QA — Fase 4 (Metas e Hábitos)

Data: 17/11/2026. Escopo: QA manual exploratório de **Metas e Hábitos** — hábitos (criar, registrar, retroativo, calor, sequência, lembrete), metas (numérica, por hábito, por marcos, sim/não, redução), Roda da Vida, integração com a Início, o calendário, o sino, a busca, a paleta e o painel da nota —, com o app real (servidor de `apps/server` + build de `apps/web`) no Chrome instalado, dirigido por Playwright, como uma pessoa usaria. Nenhum arquivo de `apps/` ou `packages/` foi alterado; o único arquivo do repositório criado é este.

Base da rodada: commit `7efff49` (`feat(web): aba Hoje, habitos, detalhe com calor, cartao da Inicio, habitos na agenda e preferencia habitsInGrid; textos das telas da fase 4 (D3)`), árvore limpa (`git status --porcelain` vazio) no começo. Durante a rodada outro agente commitou (`1f17ab4`, revisão da fase 4); **nada disso foi retestado aqui** — os achados valem para o `7efff49`.

Regra que esta rodada respeitou: **sem Google, sem rede externa**. O servidor subiu com `Google` desligado (`clientId`/`clientSecret` nulos), cofre e banco temporários em `%TEMP%`, e o único Chrome foi o instalado, em `channel: 'chrome'`.

## Como rodar

Pré-requisitos: Node 26.13.0, Google Chrome em `C:\Program Files\Google\Chrome\Application\chrome.exe` e as dependências já instaladas. Nada foi baixado (sem `npm install`, sem `npx playwright install`).

1. Build temporário, **nunca** em `apps/web/dist` (outro agente usa):

   ```powershell
   cd apps/web
   npx vite build --outDir "$env:TEMP\opencode\qa4\web-dist" --emptyOutDir
   ```

   Build em 1,97 s; o aviso de sempre do bloco de Anotações (826 kB).

2. **Servidor real da Cúpula** pela mesma composição do `main.ts` (`createCupula` + `createApp`), num lançador de QA de ~70 linhas (`…\qa4\scripts\servidor.mjs`), porque o `main.ts` não aceita `webDist` por ambiente. Porta **4470**, cofre em `…\qa4\data`, build em `…\qa4\web-dist`:

   ```powershell
   $env:QA4_PORT='4470'
   $env:QA4_DATA="$env:TEMP\opencode\qa4\data"
   $env:QA4_WEB_DIST="$env:TEMP\opencode\qa4\web-dist"
   node scripts/servidor.mjs
   ```

   O app abre em `http://cupula.localhost:4470`. O lançador também expõe um canal de controle **de QA** (`GET /qa4/run-horizon?userId=…`), usado só no roteiro 7 para enfileirar e rodar o job real `agenda.reminder_horizon` na hora — o app entregue não tem essa rota (ver "Observações de instrumentação").

3. Conta de teste criada no fluxo de primeiro acesso (`/` → "Boas-vindas à Cúpula"), com senha gerada por esta rodada e não registrada aqui. O cadastro levou ~0,4 s de Argon2.

4. Chrome real via `@playwright/test` do workspace `e2e`, importado por caminho absoluto da raiz em scripts temporários (`…\qa4\scripts\*.mjs`): `channel: 'chrome'`, `headless: true`, `locale: 'pt-BR'`, `timezoneId: 'America/Sao_Paulo'`. Cada script coleta console, `pageerror`, respostas ≥ 400 e requisições falhas.

5. Capturas em `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa4\shots\`; passos em `…\qa4\passos.jsonl`. A pasta foi removida no encerramento (ver o fim).

## O que foi coberto

|   # | Fluxo                                                                                      | Como terminou                                                                                                                    |
| --: | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
|   1 | "Beber água" 3 L/dia +250 ml; registrar na Início com um toque; ver sequência e calor      | ok: 0/3 → 0,25/3 → Desfazer → 0/3; 12 toques → 3/3; detalhe 1 dia de sequência e célula "3 de 3 L"                               |
|   2 | "Ler" 20 páginas 5×/semana; retroativo em dias diferentes; dia futuro e antes do início    | ok: 20+25+20 = 65 páginas, "3 de 5 nesta semana"; as duas recusas com texto próprio                                              |
|   3 | Meta "Ler 600 páginas até março" por hábito (soma); apagar o hábito; converter e desfazer  | ok **com defeito**: 11%, chegada prevista 04/12/2026, "No ritmo"; "Hábito removido" e conversão ok; desfazer da exclusão religou |
|   4 | Meta por marcos (criar, concluir, reordenar); sim/não (concluir e reabrir); redução (peso) | metas ok; **marcos criados/concluídos não atualizam a tela e dão erro** (QA-4-01)                                                |
|   5 | Roda da Vida: avaliar o mês, radar, comparação, mês passado, futuro, área apagada          | ok: radar com 4 áreas e média 6,5; comparação com outubro; "Mês seguinte" desabilitado; histórico da área apagada                |
|   6 | Calendário: hábitos fora da grade, fonte "Hábitos", Agenda e Agenda de hoje, clique        | grade e Agenda ok; **clique na Agenda do calendário não abre nada** (QA-4-02); na Início abre                                    |
|   7 | Lembrete de hábito no sino; cumprir antes cancela                                          | ok: aviso "Beber água" às 12:41; o lembrete das 12:46 sumiu ao cumprir, sem notificação                                          |
|   8 | Busca global e paleta acham hábito e meta; nota ligada mostra os dois no painel            | ok: "Beber água · Hábito" e "Perder 8 kg · Meta" abrem os detalhes; painel "2 itens ligados"                                     |
|   9 | Arquivar hábito e meta; estados vazios; erro de rede com o servidor derrubado              | ok: lista ativa vazia, "Arquivadas", filtro sem resultado, mensagem de servidor fora do ar com "Tentar de novo"                  |
|  10 | Só teclado, leitor de tela, 360 px, tema escuro, texto com HTML literal                    | ok em geral: Tab/Enter criam hábito e registram; calor por setas; 360 sem rolagem lateral; escuro e texto literal ok             |

Total: 24 scripts de roteiro (mais `lib.mjs`, `servidor.mjs` e 17 de diagnóstico, 43 arquivos), **65 capturas** em `shots/` e 29 linhas em `passos.jsonl`. Vários passos foram refeitos por seletor do próprio roteiro (por exemplo `getByLabel('Dia', { exact: true })`, que sem `exact` batia em "Valor do dia", e esperas por texto que existia em dois lugares). Esses foram refeitos e não entram como achado.

## Achados

Legenda de severidade: Bloqueante, Alta, Média, Baixa, Cosmética. Nada foi corrigido por esta tarefa. Nos achados sem menção a console ou rede, não houve erro de console nem requisição falha no momento da reprodução (os `net::ERR_ABORTED` de navegação entre telas e o `net::ERR_CONNECTION_REFUSED` do roteiro de rede não contam).

### QA-4-01 — Criar e concluir marco (e registrar progresso manual) dá erro na tela, mas o servidor grava (Alta)

**Onde provavelmente está:** o servidor devolve a **meta inteira** nas escritas de marco e de registro —

- `apps/server/src/routes/goals.ts` (`goalMilestoneAdd`, `goalMilestoneUpdate`, `goalMilestoneRemove`, `goalCheckinAdd`, `goalCheckinRemove`) declara `200: jsonContent(goalDetailSchema, …)`;

mas o cliente espera **uma linha**:

- `apps/web/src/api/goals.ts` — `addGoalMilestone`/`updateGoalMilestone` usam `goalMilestoneSchema`; `addGoalCheckin` usa `goalCheckinSchema`; `removeGoalMilestone`/`removeGoalCheckin` usam `goalDeleteResultSchema`.

O parse do `useMutation` falha depois do `200`, então o `onSuccess` (que invalida `['goals']`) nunca roda: a tela mostra o aviso de erro e fica com o estado antigo.

**Reproduzir:**

1. Abra uma meta por marcos com três marcos e todos concluídos (`Reformar a varanda` deste cofre).
2. Desmarque "Obra" (caixa "Reabrir Obra").
3. Olhe o aviso e recarregue.

**Esperado (2.6, 4.3 e critério de pronto):** o marco reabre, o contador cai para "2 de 3 marcos" e o status deixa de ser "Concluída".

**Obtido:** a tela continua "100%", "3 de 3 marcos", "Concluída" e aparece o aviso **"Não deu para salvar o marco — Algo não saiu como esperado. Tente de novo."** A API, no mesmo instante, já tinha `Obra` com `doneAt: null`; depois de recarregar, a tela mostra 67% e "2 de 3 marcos". O mesmo acontece ao **criar** um marco (o servidor passou de 3 para 4 marcos e a tela ficou em "3 de 3") e ao **registrar progresso** numa meta manual ("Não deu para registrar o progresso", mas `percent: 25`, `current: 90` na API). O toast de erro também aparece quando o marco **é** criado/concluído, induzindo a repetir o clique — o que alterna o marco de volta.

**Evidência:** `…\qa4\shots\qa4-23-marco-reaberto-sem-atualizar-1280.png` (contador 3 de 3 + toast de erro), `qa4-60-marco-criado-sem-atualizar-1280.png` (marco novo na API, tela em 3 de 3 + erro) e `qa4-25-checkin-erro-1280.png`; `passos.jsonl` com `"passo":"meta por marcos: reabrir, concluir e reordenar"` (`aposReabrir.api` com Obra `false` e `textoAposReabrir` ainda `["100%","3 de 3 marcos"]`), `"passo":"marco criado pela tela…"` (`textosDeMarcosAntes: 3`, `textosDeMarcosDepois: 4`, `textoNaTela: "3 de 3 marcos"`) e `"passo":"meta numerica de reducao"` (`avisoCheckin` de erro, `percent: 25`).

**Por que importa:** "criar uma meta por marcos e concluir os marcos" é critério de pronto da fase. Hoje a pessoa vê falha em uma operação que funcionou e a tela mente sobre o progresso até recarregar; numa meta por marcos, repetir o clique desfaz o que ela acabou de fazer. A correção é de contrato/cliente: ou o cliente lê `goalDetailSchema` (e aplica no cache), ou as rotas devolvem a entidade única prometida pelo cliente.

### QA-4-02 — Clicar num hábito na Agenda do calendário não abre nada (Média)

**Onde provavelmente está:** `apps/web/src/pages/calendar/calendar-shell.tsx` (`openOccurrence`) trata `event`, `task`, `routine` e `reminder`, mas **não tem `case 'habit'`**; o `switch` não é exaustivo e o TypeScript não reclama. O provedor `packages/domain/src/agenda/providers/habits.ts` também não monta `meta.link` (o caminho de `internalOccurrenceLink`), então não há destino pelo servidor. A Início, em `apps/web/src/pages/home/today-agenda.tsx`, tem o `case 'habit'` e funciona.

**Reproduzir:**

1. Com um hábito agendado hoje ("Beber água"), abra `/calendario?view=agenda`.
2. Clique no item "dia inteiro, Beber água, hábito, 1,5/3 L".
3. Repita na Agenda de hoje da Início.

**Esperado (2.8, I1 e 7.4):** o item da agenda abre o detalhe do hábito, como na Início.

**Obtido:** no calendário, o clique não muda a URL (`/calendario?view=agenda` antes e depois), não abre diálogo e não mostra aviso — o item simplesmente não faz nada. Na Início, o mesmo item leva a `/metas/habitos/<id>`.

**Evidência:** `…\qa4\shots\qa4-34-calendario-agenda-habito-1280.png` e `qa4-37-agenda-clique-sem-destino-1280.png`; `qa4-36-inicio-agenda-de-hoje-habito-1280.png` e `qa4-35-habito-aberto-pela-agenda-1280.png`; `passos.jsonl` com `"passo":"clique do habito na agenda e na inicio"` (`depoisDoClique` igual a `antesDoClique`, `dialogoAberto: false`, `destinoHoje` em `/metas/habitos/…`).

**Por que importa:** a agenda é onde a decisão 14 colocou o hábito além da Início; um item que parece acionável e não faz nada é pior que um item somente leitura, e o caminho "abrir o detalhe pelo chip" só existe em uma das duas telas.

### QA-4-03 — Erro de CSP ao abrir o calendário (Média)

**Onde provavelmente está:** `apps/web/src/pages/calendar/fullcalendar-adapter.tsx` (`stripInjectedIconFont`), o mesmo de QA-3-02 da fase 3. A remoção do `@font-face` acontece por CSSOM no `useLayoutEffect`, mas o Chrome já pediu a fonte `data:` e a CSP (`font-src 'self'`) a bloqueia.

**Reproduzir:**

1. Abra `/calendario` (mês, semana, dia ou agenda).
2. Olhe o console.

**Esperado (critério desta tarefa: "Console sem erro de CSP"):** nenhum erro de CSP.

**Obtido:** um erro por abertura:

```
Loading the font 'data:application/x-font-ttf;charset=utf-8;base64,AAEAAAALAIAAAwAwT1MvMg8…
violates the following Content Security Policy directive: "font-src 'self'". The action has been blocked.
```

Nenhuma outra tela de Metas e Hábitos acusou CSP na rodada.

**Evidência:** `passos.jsonl` com `"passo":"habitos na grade do calendario"` e `"passo":"360 px e tema escuro"` (`saude.csp` com a mensagem), além de `qa4-53-calendario-360.png`; o erro é de console, não de tela.

**Por que importa:** é o mesmo defeito que a fase 2 tentou fechar e a fase 3 já tinha registrado; como o critério desta fase repete "console sem erro de CSP", ele volta como achado aberto. Some com qualquer CSP mais estrita e é ruído em toda visita ao calendário.

### QA-4-04 — O eixo vertical do gráfico real × ideal corta os números: todo nível aparece como "0 páginas" (Média)

**Onde provavelmente está:** `packages/ui/src/components/charts/line-chart.tsx` — a coluna do eixo é fixa (`LEFT = 48`) e o rótulo é desenhado com `textAnchor="end"` em `x = LEFT - 6`; com unidade no texto ("200 páginas"), a caixa começa em `x` negativo e o `viewBox` corta os primeiros caracteres. O formatador de `apps/web/src/pages/goals/goal-detail-page.tsx` (`goals.goals.chart.valueWithUnit`) põe a unidade no rótulo do eixo, o que agrava.

**Reproduzir:**

1. Abra o detalhe da meta "Ler 600 páginas até março" em 1280 px.
2. Olhe os quatro rótulos do eixo Y.

**Esperado (7.2):** os níveis do eixo legíveis (0, 200, 400, 600 páginas), como o eixo X e como o gráfico da Roda mostram os seus.

**Obtido:** os quatro rótulos aparecem como **"0 páginas"**. O DOM tem os textos completos, mas o `getBBox` deles começa fora do SVG: `0 páginas` em `x = -1`, `200 páginas` em `x = -13`, `400` e `600` em `x = -14` — o corte come o começo de cada número e só sobra o final. Em 360 px o defeito se repete igual.

**Evidência:** `…\qa4\shots\qa4-14-meta-ler-detalhe-1280.png` e `qa4-55-detalhe-meta-360.png`; `passos.jsonl` com `"passo":"medições de gráficos e aria-live"` (`eixoY.textos` com os `x` negativos e `largura` 44–56) e `"passo":"meta por habito"` (`ritmoIdeal: "0 páginas"`).

**Por que importa:** o gráfico é uma das peças exigidas (percentual, ritmo ideal, projeção). Com o eixo mentindo, não dá para ler a escala do progresso — e a tabela equivalente é o único caminho confiável. Cabe aumentar a coluna do eixo, encurtar o rótulo (unidade no cabeçalho) ou reduzir a fonte quando o texto não couber.

### QA-4-05 — Os rótulos de data do gráfico "Quantidade no tempo" se sobrepõem e viram um borrão (Baixa)

**Onde provavelmente está:** `packages/ui/src/components/charts/bar-chart.tsx` — um rótulo por barra, sem pular nem inclinar quando a série tem muitas barras; o detalhe do hábito pede 53 semanas no balde "semana" (`apps/web/src/pages/goals/habit-detail-page.tsx`).

**Reproduzir:**

1. Abra o detalhe de "Beber água".
2. No cartão "Quantidade no tempo", deixe o agrupamento em "semana".

**Esperado (7.2 e 7.5):** datas legíveis, ou menos marcas quando não couberem.

**Obtido:** são 53 rótulos de data no rodapé; **52 colidem com o seguinte** (a caixa de um termina depois de o próximo começar). Na captura o eixo vira uma faixa preta ilegível ("18/11 19/11 20/11…" encavalados). A tabela "Ver como tabela" continua correta.

**Evidência:** `…\qa4\shots\qa4-08-detalhe-agua-1280.png`; `passos.jsonl` com `"passo":"medições de gráficos e aria-live"` (`barras: { total: 57, rodape: 53, sobrepostos: 52 }`).

**Por que importa:** é baixa porque o dado existe na tabela e o gráfico ainda mostra a forma, mas o eixo deixa de informar o período — e a fase 5 vai reusar o mesmo componente.

### QA-4-06 — Não há como ligar uma meta a uma nota pela interface (Baixa)

**Onde provavelmente está:** `apps/web/src/pages/goals/goal-form.tsx` não tem campo de nota nem `NotePickerDialog`; o contrato aceita `pageId` em `goalCreateInputSchema`/`goalUpdateInputSchema`, e o painel da nota (`attached-panel.tsx`) já mostra metas. O caminho equivalente do hábito existe em `habit-editor.tsx` ("Ligar a uma nota").

**Reproduzir:**

1. Abra "Nova meta" (ou "Editar" numa meta).
2. Procure onde ligar a uma nota.

**Esperado (I5):** hábito **e** meta ligados a uma nota pelo mesmo caminho, com a nota mostrando os dois no painel existente.

**Obtido:** o formulário de meta tem título, descrição, área, tipo, unidade, valores, fonte, métrica, hábito, início e prazo — **nada de nota**. Para testar o painel, o vínculo da meta foi gravado com `PATCH /api/v1/goals/:id` (`pageId`) por fora da tela. O painel então mostra "2 itens ligados" com "Beber água" e "Perder 8 kg" e links corretos.

**Evidência:** `…\qa4\shots\qa4-13-nova-meta-num-1280.png` (formulário sem nota), `qa4-41-nota-com-habito-e-meta-1280.png` (painel com os dois) e `passos.jsonl` com `"passo":"busca, paleta e painel da nota"` (`patchMeta` 200, `pageId` preenchido).

**Por que importa:** o teste de integração I5 fica metade impossível pela tela: só o hábito ganha o campo. Quem quiser ligar a meta a uma nota depende de API.

## O que funcionou bem

- **Primeiro acesso e casca:** a conta nova criada pela tela abre a Início com a saudação, a "Agenda de hoje" e o cartão "Hábitos de hoje"; nenhum erro de console fora do calendário.
- **Hábito de quantidade na Início:** o toque em "+0,25 L" muda o valor na hora (otimista), o aviso de 5 s com "Desfazer" devolve o dia a `0,25 → 0` e o `aria-live` do item anuncia "Registro salvo: Beber água". Doze toques chegam a 3/3 com o selo "Cumprido".
- **Detalhe do hábito:** sequência "1 dia", recorde "1 dia", taxa da janela 100%, esta semana/mês/ano "1 de 1"; o calendário de calor anuncia cada célula ("terça-feira, 17 de novembro de 2026: 3 de 3 L") e pinta o dia cumprido.
- **Retroativo:** 15/11 com 20 e 16/11 com 25 páginas entram pelo mesmo serviço e a semana passa a "3 de 5 nesta semana"; as recusas de dia futuro ("Não dá para registrar um dia futuro.") e antes do início ("Esse dia é anterior ao início do hábito.") aparecem no campo, sem chamada de escrita.
- **Meta por hábito:** 65 páginas viram 11% de 600, projeção 04/12/2026 e "No ritmo", com a reta ideal e a legenda; o hábito ligado aparece com "Esta meta lê o hábito Ler" e "Conta: Soma das quantidades".
- **Hábito removido:** a meta passa a `habitRemoved: true` com o selo na lista, o aviso "O hábito desta meta foi removido. Ela continua com os registros até a remoção." e o botão "Converter para manual"; a conversão vira `source: manual`, mantém 65 páginas/11% e cria o primeiro registro.
- **Desfazer exclusão:** apagar o hábito e usar "Desfazer" no aviso devolveu o hábito e religou a meta (`source: habit`, `habitRemoved: false`).
- **Marcos (motor):** a criação grava, a conclusão grava e o reordenar grava e aparece na ordem certa depois de recarregar ("Orçamento, Obra, Material"); o defeito é só a resposta lida pelo cliente (QA-4-01).
- **Sim/não:** "Concluir meta" vira "Esta meta está concluída" e `status: completed`; "Reabrir meta" volta a "ainda não foi concluída" e `completedAt: null`.
- **Redução:** "Perder 8 kg" (92 → 84) aceita o registro de 90 kg, mostra 25% e projeção 04/01/2027.
- **Roda da Vida:** as quatro notas por teclado no controle (`aria-valuenow` 8), "Avaliação salva", radar "4 áreas avaliadas, média 6,5"; outubro avaliado e a comparação ligada ("Comparação com outubro de 2026") com as duas camadas; "Mês seguinte" desabilitado no mês corrente e o seletor de mês termina em "novembro de 2026" (nada de futuro).
- **Área apagada:** excluir "Lazer" em Configurações › Áreas deixa a Roda com "A nota de 1 área apagada continua no histórico deste mês.", o radar continua com as 4 áreas e a área não aparece mais na avaliação (`Nota de Lazer` com 0 ocorrências).
- **Calendário:** com `habitsInGrid` desligado, nenhum chip de hábito na grade; ligar "Hábitos" na barra lateral grava `calendar.habitsInGrid: true` e o chip "Beber água" aparece (1 item), com a marca de "cumprido" e o valor; desligar volta a zero.
- **Agenda:** o item "dia inteiro, Beber água, hábito, 1,5/3 L" aparece na visão Agenda e na Agenda de hoje da Início com o mesmo nome acessível; a Início leva ao detalhe (QA-4-02 é só o calendário).
- **Lembrete no sino:** com o hábito em 12:41, o job real gerou 30 lembretes diários e a notificação chegou às 12:41 ("Beber água", não lida); ao cumprir o hábito antes do lembrete das 12:46, o job seguinte removeu a linha daquele dia e **nenhuma** notificação nova apareceu (contagem 1 → 1).
- **Busca e paleta:** "Beber água" aparece como "Hábito" na paleta e abre `/metas/habitos/…`; "Perder 8 kg" aparece como "Meta" (também por `Ctrl+K`) e abre `/metas/metas/…`.
- **Arquivar e vazios:** arquivar o hábito esvazia "Ativos" ("Nenhum hábito ativo. Desarquive um abaixo ou crie outro.") e deixa o item em "Arquivados"; arquivar a meta cria "Arquivadas · 1 meta arquivada" com o selo; o filtro "Atrasada" sem resultado mostra "Nenhuma meta com esse status" e "Troque o filtro para ver as outras metas.".
- **Erro de rede:** com o servidor derrubado, o detalhe da meta mostra "Não deu para carregar a meta" e "Não foi possível falar com o servidor. O servidor da Cúpula não respondeu como esperado. Seus dados continuam neste computador." + "Tentar de novo"; o app não some nem perde a casca.
- **Teclado:** criar "Meditar 5 minutos" só com Tab e Enter (o foco entra no "Nome", percorre tipo, área, frequência, campos, "Ligar a uma nota", "Cancelar" e "Salvar"), o diálogo fecha e o hábito aparece; na aba Hoje, `Enter` no botão "+0,25 L" registra e o `aria-live` do item anuncia "Registro salvo: Beber água".
- **Calor por setas:** a célula ativa recebe foco (`tabindex=0`), `ArrowRight` anda uma semana ("domingo, 16/11/2025" → "domingo, 23/11/2025") e `ArrowDown` um dia, com o valor no `aria-label`.
- **Roda por teclado:** o slider aceita `ArrowRight` e o valor visível acompanha ("8 de 10").
- **360 px:** Início, lista e detalhe de hábito, lista e detalhe de meta, Roda e calendário com `document.documentElement.scrollWidth = 360` (sem rolagem lateral); o calendário de calor e os gráficos rolam dentro do próprio cartão (SVG 704 px numa caixa de 286 px).
- **Tema escuro:** `data-theme="dark"`, `color-scheme: dark` e legível em 1280 e 360.
- **Texto com HTML literal:** o hábito `<b>Não é negrito</b>` aparece exatamente assim na lista, na Início e na agenda, sem elemento `<b>` (`negritoDentro: 0`).

## Problemas visuais observados nas capturas

- **Eixo Y do gráfico de meta** (QA-4-04): quatro "0 páginas" empilhados; o número real só existe no DOM.
- **Eixo X de "Quantidade no tempo"** (QA-4-05): as datas do rodapé formam uma faixa preta contínua; não dá para ler um dia sequer.
- **Formulário de meta rolado:** ao preencher o prazo, o diálogo fica com o topo cortado (título e descrição fora da área visível) e o rótulo "Por marcos" cortado à direita em 1280 — o miolo é rolável, mas a abertura do formulário já chega deslocada quando o teste preenche os últimos campos (`qa4-13-nova-meta-num-1280.png`).
- **Lista de hábitos em 360 com título esquisito:** o título `<b>Não é negrito</b>` quebra uma palavra por linha na coluna estreita (`qa4-53-habitos-360.png`); é consequência do texto artificial do roteiro, mas mostra que a linha não protege títulos longos sem espaços.
- **Capturas `fullPage`:** a barra lateral fixa aparece repetida no meio da imagem e o botão "Pular para o conteúdo" surge flutuando (`qa4-08`, `qa4-27`, `qa4-29`). É artefato do modo `fullPage` do Playwright com `position: fixed`, não um defeito do app; as capturas de viewport (`qa4-61`) mostram o layout correto.

## O que não foi possível testar

- **Leitor de tela real (NVDA/VoiceOver):** a acessibilidade foi conferida por papéis, nomes, foco, ordem de Tab e `aria-live`.
- **Firefox, Edge e Safari:** só o Chrome instalado.
- **Larguras intermediárias (768–1024 px):** a rodada cobriu 1280 e 360.
- **A cadência real do job de lembretes (diária):** não esperei 24 h; o job real foi enfileirado e rodado na hora pelo canal de QA (ver "Observações de instrumentação"). O que se verificou é o comportamento do job e do sino, não o horário em que ele acorda sozinho.
- **Apagar marco e apagar registro de progresso pela tela:** o mesmo defeito de resposta (QA-4-01) os bloquearia; só criação, conclusão/reabertura e reordenação foram exercitadas na tela.
- **Exportação/backup e importação (I9):** fora do roteiro.
- **e2e (`npm run e2e`):** não rodei — a tarefa pediu QA exploratório com build e scripts próprios; a suíte usa `apps/web/dist`, que outro agente pode estar usando.
- **Meta por hábito contando "dias cumpridos"** (`habit_metric: days`): só a soma foi exercitada.
- **Meta por marcos com data** (campo "Data" do marco): os marcos desta rodada foram sem data.
- **Duplicidade de registro em duas abas:** o incremento soma no servidor e o contrato garante; não abri duas abas.
- **"Desfazer" da conversão de meta para manual:** a conversão não oferece desfazer na tela; só a exclusão do hábito tem "Desfazer".

## Observações de instrumentação

- **Canal de QA para o horizonte de lembretes:** o app não tem rota nem botão para rodar `agenda.reminder_horizon`. Para exercitar o job real sem esperar o horário diário, o lançador temporário expôs `GET /qa4/run-horizon?userId=…`, que chama `vault.scheduler.enqueue(userId, 'agenda.reminder_horizon', Date.now())` e `scheduler.tick()`. O job executado é o de produção; o que não existe no app é a rota. O `userId` veio do `actorId` de uma linha de Atividades (sessão iniciada).
- **Usuário de QA com dados de roteiro:** para bater com o critério, "Beber água" foi registrado também por API (`PUT …/logs/2026-11-17` e um incremento de 1,5 L), porque o roteiro pedia "1,5/3 L" e o teste anterior tinha deixado 3 L. Os valores aparecem nas capturas como o app os mostraria.
- **Dois scripts refeitos por seletor do roteiro:** `getByLabel('Dia')` sem `exact` batia em "Valor do dia"; `getByText('Metas ativas')` batia no título e no contador. Corrigidos com `exact`/papel; não são achados.
- **`Set-Content` do PowerShell** corrompeu um script quando usado para patch em massa (texto UTF-8 virou mojibake e o seletor passou a procurar "pÃ¡ginas"); o script foi reescrito e a rodada seguiu. Nada do relatório depende do arquivo quebrado.
- **Reteste de estado:** a rodada acumulou dados (hábitos arquivados, metas arquivadas, notas). Cada passo foi conferido por API no mesmo instante, para separar "a tela não atualizou" de "o servidor não gravou".

## Situação das verificações do repositório

A tarefa fixou **só** `npx prettier --write docs/qa/fase-4.md`; a suíte inteira não era necessária. Assim:

- `npx prettier --write docs/qa/fase-4.md` e `npx prettier --check docs/qa/fase-4.md`: limpos.
- `npm run typecheck`, `npx eslint` e `npx vitest run`: **não rodei** — nenhum arquivo de `apps/` ou `packages/` foi tocado por esta tarefa, e o build/servidor de QA rodaram fora do repositório.
- `npm run e2e` e `npm run build` de `apps/web/dist`: não rodados; o build desta QA foi para `…\qa4\web-dist`.
- `package.json`/`package-lock.json` intocados; nenhum `npm install`; nenhum comando git que altere o repositório.

## Arquivos criados ou alterados

- `docs/qa/fase-4.md` (este arquivo), único arquivo do repositório.
- Fora do repositório, em `C:\Users\Dã Yaweh\AppData\Local\Temp\opencode\qa4\`: `web-dist/` (build), `data/` (cofre de QA), `scripts/` (lançador, `lib.mjs`, 24 roteiros e 17 diagnósticos), `shots/` (65 capturas), `passos.jsonl` e o log do servidor. **A pasta foi apagada no encerramento**, junto com os servidores; os caminhos citados acima são os de onde as capturas foram tiradas.
- Nada em `apps/` ou `packages/` foi alterado por esta tarefa.

## Sugestões para a próxima rodada

1. **QA-4-01 antes de tudo:** alinhar cliente e rotas de marco/check-in (o servidor devolve a meta inteira; o cliente espera a linha). Enquanto isso, criar/concluir marco continua parecendo falha, e a tela fica desatualizada até recarregar.
2. **QA-4-02:** acrescentar `case 'habit'` em `openOccurrence` (ou `meta.link` no provedor de hábitos) e cobrir com um teste de clique na Agenda do calendário, não só na Início.
3. **QA-4-03:** fechar a corrida do `@font-face` do FullCalendar (remover antes de a folha ser anexada ou trocar por SVG) e incluir uma conferência de console por tela no e2e.
4. **QA-4-04 e QA-4-05:** dar folga ao eixo Y (ou tirar a unidade do rótulo) e reduzir/pular rótulos no eixo X quando houver muitas barras; as fases seguintes reusam esses gráficos.
5. **QA-4-06:** decidir se a meta ganha o mesmo "Ligar a uma nota" do hábito; hoje o painel da nota suporta metas que a tela não deixa criar.
6. **Cobertura que ficou:** apagar marco/check-in, marco com data, meta por "dias cumpridos" e o horário real do job diário.

## Status depois das correções

Data: 17/11/2026. Base conferida: `fe7fd55` (`git log --oneline 1f17ab4..HEAD`: `9ea56f6`, `6c3d05b`, `5c2c273`, `effcaae`, `fe7fd55`). Cada correção foi conferida no código; a rodada de QA em Chrome descrita acima **não foi refeita** depois dos commits de correção.

| Achado  | Estado    | Correção e como foi conferida                                                                                                                                                                                                                                                                                                                                                     |
| ------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QA-4-01 | Corrigido | `9ea56f6`: `apps/web/src/api/goals.ts` passou a ler `goalDetailSchema` nas escritas de check-in, marco e ordem de marcos; `goals-hooks.ts` aplica a meta inteira no cache. O teste de tela de marco/check-in cobre o contador e o status depois de criar/concluir, e o `fake-api` devolve o mesmo formato. O servidor já devolvia a meta inteira; agora cliente e rota concordam. |
| QA-4-02 | Corrigido | `6c3d05b`: `calendar-shell.tsx` ganhou `case 'habit'` em `openOccurrence`, navegando para `/metas/habitos/:id` como a Início. O provedor continua sem `meta.link`; o destino sai do id do próprio hábito.                                                                                                                                                                         |
| QA-4-03 | Corrigido | `6c3d05b`: `fullcalendar-font-guard.tsx` é importado **antes** de qualquer pacote do FullCalendar e filtra `CSSStyleSheet.insertRule`, impedindo o `@font-face` de entrar no momento do import (o FullCalendar injeta CSS no import, não no render). A remoção no `useLayoutEffect` ficou como rede de segurança, e a CSP não mudou.                                              |
| QA-4-04 | Corrigido | `9ea56f6`: o eixo Y do `line-chart.tsx` calcula a coluna pelo rótulo formatado mais largo (`axisColumnWidth`), limitada entre mínimo e máximo; "600 páginas" deixa de começar em `x` negativo.                                                                                                                                                                                    |
| QA-4-05 | Corrigido | `9ea56f6`: o `bar-chart.tsx` pula rótulos no rodapé conforme a largura disponível (`labelStep`, ancorado no fim da série), e com 53 semanas o eixo deixa de virar faixa contínua. A tabela equivalente continua sendo o caminho completo.                                                                                                                                         |
| QA-4-06 | Corrigido | `9ea56f6`: o formulário de meta ganhou o `NotePickerDialog` e o vínculo `pageId`, no mesmo padrão do editor de hábito; criar, trocar e desligar a nota passam pela tela e o painel "Itens desta nota" mostra a meta.                                                                                                                                                              |

**O que continua sem cobertura de QA:** a rodada não foi repetida no Chrome depois das correções, então os seis fluxos acima estão garantidos por teste automatizado, não por roteiro visual novo. Continuam fora do roteiro, como antes: leitor de tela real (NVDA/VoiceOver), Firefox/Edge, larguras intermediárias (768–1024 px), apagar marco/check-in pela tela, marco com data, meta por "dias cumpridos", o horário real do job diário, a importação/backup (I9) e o e2e. A pista F2 (`metas-habitos.spec.ts` e baselines `94-regressao-visual-metas.spec.ts`) fecha em paralelo a esta documentação.
