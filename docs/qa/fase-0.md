# QA — Fase 0

Data: 14/11/2026. Escopo: app real (servidor `apps/server` + build de `apps/web`) no Chrome instalado, com Playwright. Esta rodada resolve o achado REV-0-03 (`npm run e2e` sem configuração nem testes) e registra o que foi encontrado. Nenhum código de `apps/` ou `packages/` foi alterado; só testes e configuração de teste.

## Como rodar

Pré-requisitos: Node 26 (o projeto já usa), Google Chrome instalado em `C:\Program Files\Google\Chrome\Application\chrome.exe` e as dependências já instaladas. Nada é baixado: o projeto usa `channel: 'chrome'`, e `npx playwright install` não é necessário (nem deve ser rodado).

```sh
npm run e2e
```

O que a configuração faz, sozinha:

- Cria uma pasta de dados nova em `%TEMP%\cupula-e2e-*` por execução (`CUPULA_DATA_DIR`). A pasta `data/` do repositório nunca é usada.
- Compila o front (`npm run build -w @cupula/web`) e sobe o servidor em `http://cupula.localhost:4450` (`CUPULA_PORT=4450`), esperando `/api/v1/status` responder.
- Roda em um trabalhador só, na ordem dos arquivos, nos projetos `desktop` (1280×800) e `mobile` (390×844, toque).
- Ao terminar, o `e2e/run-e2e.ts` apaga a pasta temporária depois que o processo do Playwright (e o servidor) sai. Restos de uma execução interrompida à força com mais de 2 horas são varridos na execução seguinte.

Comandos úteis (rode dentro de `e2e/`):

```sh
npx playwright test --project=desktop       # só o computador
npx playwright test -u                      # regravar as baselines visuais
npx playwright show-report                  # relatório HTML da última execução
```

Observação: a suíte depende da ordem. `01-primeiro-acesso` cria o cofre, então rodar um arquivo isolado sem antes rodar `01` encontra o servidor em estado `uninitialized` (login devolve `409`). O projeto `mobile` pula o primeiro acesso de propósito (o cofre já existe), e as telas de dados usam nomes próprios por projeto para não colidirem entre `desktop` e `mobile` na mesma pasta.

## O que os testes cobrem

Arquivos em `e2e/tests/`. Cada fluxo é feito como usuário: clique, teclado e leitura de tela, não chamada interna.

| Arquivo                              | Testes | O que verifica                                                                                                                                                                                                         |
| ------------------------------------ | -----: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `01-primeiro-acesso.spec.ts`         |      1 | Tela de primeiro acesso; senha curta recusada com a mensagem do mínimo; confirmação diferente recusada; criação do cofre e entrada na casca com saudação e cartão de lembretes.                                        |
| `02-entrar-e-sair.spec.ts`           |      2 | Sair pelo menu; senha errada com mensagem genérica; entrar de novo; cinco falhas seguidas e a sexta com `429`, contagem "Aguarde 0:30" e botão desabilitado.                                                           |
| `03-bloqueio.spec.ts`                |      1 | Bloquear pelo menu "Sessão"; tela de bloqueio; senha errada mantém bloqueado; senha certa devolve o app.                                                                                                               |
| `04-paleta-de-comandos.spec.ts`      |      1 | `Ctrl+K` abre a paleta focada; busca "config"; `Enter` navega para Configurações (sem mouse).                                                                                                                          |
| `05-configuracoes-aparencia.spec.ts` |      1 | Tema claro/escuro e densidade mudam na hora e continuam depois de recarregar (atributos `data-theme`/`data-density` e radio marcado).                                                                                  |
| `06-tags-e-areas.spec.ts`            |      2 | Criar/renomear tag; criar duas áreas e reordenar (persiste ao recarregar); Atividades mostra os resumos; desfazer renomeação; desfazer fora de ordem mostra o conflito amigável sem perder o nome novo.                |
| `07-lembretes.spec.ts`               |      1 | Validação do formulário; criar e concluir lembretes; paginação do cartão com "Ver mais" até carregar tudo.                                                                                                             |
| `08-notificacoes.spec.ts`            |      1 | Lembrete vencido vira notificação pelo agendador; sino lista; marcar como lida reduz o contador.                                                                                                                       |
| `09-backup-e-exportacao.spec.ts`     |      1 | Backup manual, verificação de integridade, pasta no disco; exportação pede a senha (senha errada recusada) e grava `exports/<carimbo>/data.json` sem `.partial`.                                                       |
| `10-seguranca-no-navegador.spec.ts`  |      2 | Todas as telas com zero erro de console, zero violação de CSP e zero requisição fora de `cupula.localhost`; cabeçalhos de segurança e cookie `__Host-`; `127.0.0.1`/`localhost` recebem `308` para o nome canônico.    |
| `11-acessibilidade.spec.ts`          |      2 | Tab no login chega ao campo, ao botão de mostrar senha e a "Entrar" com foco visível; na casca o primeiro Tab é "Pular para o conteúdo", que aparece com foco, e trocar de tela leva o foco ao conteúdo (`#conteudo`). |
| `90-regressao-visual.spec.ts`        |     10 | `toHaveScreenshot` de login, Tela Inicial, Configurações, Atividades e `/styleguide`, cada uma em claro e escuro (5 × 2), desktop e celular.                                                                           |

Total: 12 arquivos, 25 testes por projeto, 50 execuções por rodada (1 pulada no celular).

Infraestrutura: `e2e/tests/fixtures.ts` registra `console`, `pageerror` e `request` em toda página e falha o teste se houver erro de console, violação de CSP ou requisição HTTP para outro host; `e2e/tests/helpers.ts` concentra login pela API, dados de apoio e o relógio fixo das telas.

## Resultado das rodadas

Duas execuções seguidas de `npm run e2e`, sem atualizar baselines:

| Rodada | Resultado                         | Duração |
| ------ | --------------------------------- | ------- |
| 1      | 49 passaram, 1 pulada, 0 falharam | 4,0 min |
| 2      | 49 passaram, 1 pulada, 0 falharam | 4,1 min |

A pulada é `01-primeiro-acesso` no projeto `mobile` (o cofre já foi criado pelo projeto `desktop`).

Regressão visual: 20 imagens em `e2e/tests/90-regressao-visual.spec.ts-snapshots/` (5 telas × 2 temas × 2 tamanhos). As baselines foram geradas com `npx playwright test -u` e as duas rodadas acima compararam contra elas sem diferença. Tolerância: `maxDiffPixelRatio: 0.01`. Animations desligadas, relógio fixo em 14/11/2026 10:00 (São Paulo) e todos os `<time>` mascarados; a data da saudação e os formatadores ficam determinísticos. As capturas de Atividades mostram os primeiros 30 registros, então a comparação assume a mesma sequência de testes na mesma pasta de dados (uma falha no meio muda o histórico e derruba as capturas seguintes — foi observado e é esperado).

## Achados

Legenda de severidade: Crítico, Alto, Médio, Baixo. Nenhum Crítico, Alto ou Médio foi encontrado. Não corrigi nada no app.

### QA-0-01 — Cartão de lembretes mostra "20 pendentes" mesmo com mais de 20 (Baixo)

**Onde provavelmente está:** `apps/web/src/pages/reminders-card.tsx:189-203` (a contagem usa `open.length`, que só tem as páginas já carregadas) e `apps/web/src/api/hooks.ts:161` (página de 20).

**Reproduzir:**

1. Tenha 21 ou mais lembretes abertos (pendentes ou disparados).
2. Abra a Tela Inicial.
3. O cartão diz "20 pendentes", embora existam mais; o botão "Ver mais" aparece.
4. Ao clicar em "Ver mais" e carregar tudo, a contagem salta para o total (ex.: 23).

**Evidência:** nas capturas `tela-inicial-light-mobile-win32.png` e `tela-inicial-dark-mobile-win32.png` a base tinha 22 lembretes abertos no projeto `desktop` e 23 no `mobile` (21 do lote semeado mais os disparados), e o cabeçalho mostrou "20 pendentes".

**Por que importa:** o número do cartão é a única visão rápida de quantos lembretes estão abertos; ele mente enquanto a pessoa não clica em "Ver mais". Baixo porque nada se perde e o botão revela o resto.

### QA-0-02 — Avisos anunciam o texto "Avisos ({hotkey})" e prometem um atalho F8 que não existe (Baixo)

**Onde provavelmente está:** `packages/ui/src/components/toast.tsx:65-66,101` (a região recebe `regionLabel` com o placeholder sem interpolar), `apps/web/src/app.tsx:13` (passa `t('common.notifications')` sem `{hotkey}`) e `packages/i18n/src/locales/pt-BR.ts` (`common.notifications: 'Avisos ({hotkey})'`). O comentário do componente diz que F8 leva o foco à região, mas não há tratador de teclado para F8 em `apps/web/src` nem em `packages/ui/src`.

**Reproduzir:**

1. Abra qualquer tela com leitor de tela (ou inspecione o `aria-live` depois de criar um lembrete).
2. Ouça a região de avisos: ela é anunciada como "Avisos ({hotkey})".
3. Pressione F8: nada acontece.

**Por que importa:** o texto entre chaves vaza para quem usa leitor de tela e anuncia um atalho inexistente. Baixo porque os toasts continuam sendo anunciados pelo Radix.

### QA-0-03 — Faixa de seções das Configurações corta um item no celular, sem sinal de rolagem (Baixo)

**Onde provavelmente está:** `apps/web/src/pages/settings/settings-page.tsx:122-127` (nav com `overflow-x-auto` e itens `whitespace-nowrap`, sem máscara/indicador nas bordas).

**Reproduzir:**

1. Em 390×844, abra Configurações.
2. A faixa de seções mostra "Aparência · Segurança · Backup · Exportar dados…"; o último item aparece cortado na borda direita, com o ícone pela metade, e não há sombra/seta indicando que a faixa rola.

**Evidência:** `configuracoes-light-mobile-win32.png` e `configuracoes-dark-mobile-win32.png`.

**Por que importa:** a pessoa pode achar que a seção está quebrada ou não descobrir as seções seguintes (Áreas, Tags, Privacidade, Sistema). Baixo porque a rolagem horizontal funciona.

### QA-0-04 — Não existe controle de fuso horário nem de moeda na interface (Baixo)

**Onde provavelmente está:** `apps/web/src/pages/settings/` (nenhuma tela expõe `locale`, fuso ou moeda), `packages/contracts/src/settings.ts:42` (só há `locale` no contrato) e `packages/i18n/src/format.ts:5-6` (fuso `America/Sao_Paulo` e moeda `BRL` fixos).

**Reproduzir:** abra Configurações e percorra as oito seções; não há campo de fuso horário, de idioma nem de moeda. A tarefa de QA pedia "mudar fuso/moeda", o que não é possível nesta fase.

**Por que importa:** o formato de data/hora e de dinheiro não pode ser conferido nem ajustado pelo usuário; é o mesmo tema do REV-0-23, que já registra `locale` sem uso. Baixo porque as próximas fases (finanças, calendário) é que vão depender disso; o contrato da fase 0 não promete a tela.

## Problemas visuais observados nas capturas

- Nenhum texto cortado, sobreposição ou layout quebrado nas cinco telas, nos dois temas e nos dois tamanhos, com a exceção da faixa de seções no celular (QA-0-03).
- A Tela Inicial no celular usa duas linhas por lembrete (título na primeira; selo "Vencido" e horário na segunda) e mantém o botão de excluir alinhado à direita; nada se sobrepõe, mas a linha fica alta. Não tratei como defeito.
- Contraste de texto secundário no tema escuro (por exemplo "Você · Registro · Sessão" em Atividades) é baixo mas legível; não medi com ferramenta, então não virou achado.
- A contagem "20 pendentes" (QA-0-01) é a única informação visivelmente incorreta nas imagens.

## O que não foi possível testar

- **Fuso horário e moeda:** não há controle na interface (QA-0-04).
- **Espera completa de 30 s do `429`:** o teste faz as cinco falhas reais e verifica a sexta resposta, a contagem na tela e o botão desabilitado; não espera os 30 s para tentar de novo. O estado `auth-state.json` é devolvido ao normal no fim do teste para não travar a suíte.
- **Notificação em tempo real:** depende do trabalho `reminders.fire` do agendador (a cada 60 s). O teste cria um lembrete vencido e espera até 120 s, consultando a API; por isso esse teste leva entre 10 s e 60 s.
- **Leitor de tela real:** a acessibilidade foi verificada por teclado e foco (`:focus-visible`), sem NVDA/VoiceOver.
- **Firefox, Edge e Safari:** só o Chrome instalado foi usado, como o próprio app documenta em `SECURITY.md`.
- **Restauração/importação por CLI, MCP e IA:** ficam fora do navegador e da fase 0.
- **Popover de notificações, paleta e toasts nas baselines:** são estados transitórios; entram nos testes funcionais, não na regressão visual.
- **Isolamento entre usuários:** o app é de um usuário só; a garantia está nos testes de domínio.

## Situação das verificações do repositório

Na hora de fechar esta rodada:

- `npm run typecheck`: **exit 0**. A linha do script passou a incluir `tsc -p e2e/tsconfig.json`; o `package.json` da raiz é o único arquivo fora de `e2e/` e `docs/` que mudou.
- `npx eslint e2e` e `npx prettier --check "e2e/**/*.ts"`: **limpos**.
- `npx eslint .` e `npx prettier --check .`: **exit 0** (o trabalho do editor que estava no working tree foi commitado durante esta QA; as falhas de lint/format que apareceram no meio do caminho eram só dele, nunca de `e2e/`).
- `npx vitest run`: **1 falha e 885 testes passando (54 arquivos)**. A falha é `apps/web/src/pages/pages.test.tsx > /styleguide > renderiza tudo sem erro nem aviso no console` ("Unable to find role=heading and name Guia de estilo"), na tela do guia de estilo que o agente do editor acabou de mexer; nas verificações anteriores desta sessão a suíte passou inteira (50 arquivos, 835 testes). Nenhuma falha vem do e2e, que não é coletado pelo Vitest — vale olhar essa tela quando o trabalho do editor fechar.

## Arquivos criados ou alterados

- `e2e/playwright.config.ts`, `e2e/tsconfig.json`, `e2e/support.ts`, `e2e/run-e2e.ts`, `e2e/global-teardown.ts`, `e2e/cleanup-data-dir.ts`.
- `e2e/package.json`: o script `test` passou a chamar `node run-e2e.ts` (mesmo `playwright test`, com a limpeza garantida).
- `e2e/tests/`: `fixtures.ts`, `helpers.ts`, 12 arquivos `*.spec.ts` e as 20 baselines em `90-regressao-visual.spec.ts-snapshots/`.
- `package.json` (raiz): `typecheck` também compila `e2e/tsconfig.json`.
- `docs/qa/fase-0.md` (este arquivo).

Nenhum arquivo em `apps/` ou `packages/` foi tocado. Nenhum `npm install` foi rodado e `package-lock.json` não foi alterado por esta tarefa.

## Sugestões para a próxima rodada

1. Corrigir QA-0-01 (contar o total pelo `nextCursor`/contador do servidor, ou deixar claro que é "20+").
2. Corrigir QA-0-02 (passar o atalho de verdade ou remover o placeholder; implementar o F8 se a intenção for mantê-lo).
3. Resolver a faixa de seções no celular (QA-0-03) com máscara nas bordas ou uma seta.
4. Levar `npm run e2e` para o CI depois de estabilizar `packages/editor` (REV-0-34), com cache do Chrome e `--project=desktop` no mínimo.
5. Quando existir tela de fuso/moeda, cobrir a troca e a persistência como foi feito com tema e densidade.

## Correções aplicadas

Data: 14/11/2026. Esta seção fecha QA-0-01, QA-0-02, QA-0-03 e os dois testes instáveis citados na seção anterior. QA-0-04 ficou fora por decisão da tarefa: pt-BR, BRL e `America/Sao_Paulo` são o padrão do produto; a tela de fuso/moeda entra quando finanças e calendário precisarem dela.

### QA-0-01 — contagem de lembretes

**Escolha:** a solução mais simples e segura, no cliente. Enquanto `hasNextPage` for verdadeiro, o cartão mostra `20+ pendentes` (chave nova `reminders.countMore`, com plural); ao carregar tudo pelo "Ver mais", mostra o total exato (`23 pendentes`). O piso nunca afirma um número menor que o real, e a soma deixa de "saltar" de 20 para 23 quando a última página chega.

**Por que não a contagem do servidor:** o total exato exigiria um campo novo no contrato da lista, uma segunda consulta `count` no serviço de domínio e o repasse pela rota — três arquivos que o trabalho da fase 1 está editando ao mesmo tempo (`packages/contracts/src/reminders.ts` já ganhou `blockId` durante esta rodada e `packages/domain/src/services/reminders.ts` também mudou). Um "20+" honesto resolve o defeito observado sem criar conflito e sem custo de consulta. O total exato continua possível depois, se a fase 1 quiser o contador no contrato.

**Teste:** `features.test.tsx > conta "20+" enquanto houver páginas e o total exato depois de carregar tudo` — 23 lembretes, espera `20+ pendentes`, clica em "Ver mais", espera `23 pendentes` e o botão sumir.

### QA-0-02 — rótulo e F8

**Causa real:** o Radix Toast já interpola `{hotkey}` no `aria-label` da região e já escuta F8 no documento (o `ToastViewport` é focável). O texto cru vazava por outro caminho: o `label` do `ToastPrimitive.Provider` alimenta o anúncio do `aria-live` (o `ToastAnnounce` concatena esse rótulo antes do título de cada aviso), e o nosso componente passava o rótulo sem interpolar para o Provider. O F8 não parecia existir porque ninguém tinha como descobrir/conferir o atalho, mas o foco já funcionava no primitivo.

**Correção:** `packages/ui/src/components/toast.tsx` interpola o rótulo uma vez (`TOAST_HOTKEY_LABEL = 'F8'`) e passa o mesmo texto ao Provider e ao Viewport, com o `hotkey` explícito. Nada de placeholder em leitor de tela; o F8 continua sendo o atalho padrão do Radix e agora o nome anuncia isso.

**Testes:** em `packages/ui/src/components/components.test.tsx`, a região é encontrada por `Avisos (F8)`, o anúncio `aria-live` não contém `{hotkey}` e um `keydown` de F8 coloca o foco dentro da região.

### QA-0-03 — faixa de seções no celular

**Máscara:** utilitário `.scroll-fade-x` em `packages/ui/src/styles/base.css`, com `mask-image` em gradiente cujas paradas usam `var(--paper)` — a máscara só consome a opacidade do token, então vale nos dois temas e não depende de saber qual fundo está atrás. Em `lg` (64rem) a faixa vira coluna fixa e a máscara é anulada. Nenhum `<style>` em tempo de execução e nenhuma cor fixa; o teste de cores do app continua valendo.

**Seção ativa:** `apps/web/src/pages/settings/settings-page.tsx` guarda a referência da faixa e, quando ela realmente transborda (`scrollWidth > clientWidth`), centraliza o link `aria-current="page"` com `scrollIntoView({ block: 'nearest', inline: 'center' })`. Sem transbordo nada se move, e `block: 'nearest'` não mexe na rolagem vertical da página. O `scrollIntoView` é conferido antes de chamar porque o jsdom não o implementa.

**Teste:** `features.test.tsx > no celular, a faixa de seções avisa que rola e traz a seção atual para a vista` — confere a classe da máscara e, com a faixa simulada estreita e `scrollIntoView` instrumentado, verifica que a seção "Sistema" é a trazida para a vista ao navegar.

### Testes instáveis

- `pages.test.tsx`: o bloco do `/styleguide` é resolvido com `await import(...)` antes de montar e as esperas usam `{ timeout: 10_000 }`. Nada de `retry`.
- `session.test.tsx`: as telas lazy usadas no arquivo (Atividades e Configurações) são pré-carregadas antes da navegação, e os `waitFor` de foco usam `{ timeout: 10_000 }`, que cobre a fila de efeitos e o diálogo do Radix sob carga.

Prova: `npx vitest run` inteiro, três vezes seguidas, sem `retry` — **59 arquivos e 986/986/994 testes passando**, exit 0 nas três (o total subiu na terceira porque outro agente acrescentou testes em paralelo). `npm run typecheck` exit 0 e `npx eslint`/`npx prettier` limpos nos arquivos tocados. A rodada final, já com o trabalho da fase 1 no repositório, fechou em **64 arquivos e 1057 testes passando**, exit 0 — uma rodada intermediária reprovou um teste de `packages/domain/src/services/files.test.ts` enquanto aquele serviço estava sendo editado por outro agente, e a rodada seguinte já passou sem intervenção desta tarefa.

### Regressão visual e e2e

`npm run e2e`: **49 passaram, 1 pulada** (`01-primeiro-acesso` no `mobile`), sem atualizar baselines, duas vezes.

As baselines foram regravadas de propósito só nas telas que mudaram: `tela-inicial` (claro e escuro, desktop e celular) por causa do `20+ pendentes`, e `configuracoes` no celular (claro e escuro) por causa da máscara. As de `login`, `atividades` e `styleguide` foram mantidas — na rodada com `--update-snapshots=all` o Playwright regravou todas, e as que não eram desta correção foram restauradas byte a byte do `HEAD` antes da confirmação. A rodada seguinte, sem `--update-snapshots`, comparou contra as baselines novas e passou.

Observação: a linha de prontidão da captura da Tela Inicial em `e2e/tests/90-regressao-visual.spec.ts` passou a aceitar `20+` (`/^\d+\+? pendentes?$/`), com autorização do coordenador da tarefa; sem isso o teste esperaria por um texto que a tela não mostra mais. Os valores de `maxDiffPixelRatio` e o resto do arquivo não mudaram.

### Arquivos desta correção

- `apps/web/src/pages/reminders-card.tsx`, `apps/web/src/pages/settings/settings-page.tsx`.
- `apps/web/src/pages/features.test.tsx`, `apps/web/src/pages/pages.test.tsx`, `apps/web/src/session/session.test.tsx`.
- `packages/ui/src/components/toast.tsx`, `packages/ui/src/components/components.test.tsx`, `packages/ui/src/styles/base.css`.
- `packages/i18n/src/locales/pt-BR.ts` (só `reminders.countMore`).
- `e2e/tests/90-regressao-visual.spec.ts` (uma linha) e as 6 baselines de `tela-inicial`/`configuracoes` no celular.
