# Lições da Cúpula

Este documento registra o que deu errado na construção da Cúpula, por que deu errado e qual barreira ficou para impedir que volte. Ele cobre as fases 0 a 10 e a fase 10.5 (qualidade, vitrine e processo). É um retrato de 03/12/2026. A regra é simples: **todo número tem fonte ao lado**. Quando não há medição, está escrito "não medido"; quando duas fontes divergem, as duas aparecem.

O contexto importa: a Cúpula é um app local-first, em pt-BR, com banco cifrado, construído por um orquestrador (Claude Opus 5.5) e agentes trabalhadores (DeepSeek V4.1 Flash), com revisão de PR por outro modelo (GPT-6 Luna) e revisão ampla de fim de fase com Opus 5.5. As decisões de produto são do dono. O método está em [`docs/processo.md`](processo.md); o modelo de pista e o checklist estão na skill [`.claude/skills/pista-cupula/SKILL.md`](../.claude/skills/pista-cupula/SKILL.md).

## 1. Lições que atravessam as fases

### 1.1 Teste que lê a data real quebra sozinho

**Contexto:** o fechamento da fase 10 foi em 01/12/2026, e a `main` ficou vermelha sem nenhuma mudança de código.

**O que aconteceu:** três testes falharam na virada do mês (`account-detail-page` duas vezes e `life-area-page`). O `FakeApi` usava um "agora" padrão de 13/11, enquanto o teste calculava os meses com o dia real. O PR #4 registra os três e a causa.

**Causa:** o teste dependia do relógio da máquina, não de um instante escolhido. O mesmo defeito aparecia de formas diferentes: `Date.now()`, `new Date()` sem argumento, `Date()` sem `new`, `globalThis.Date`, `window.Date`, `Intl.DateTimeFormat().format()` sem data, `Temporal.Now` e `performance.timeOrigin`.

**Barreira que ficou:** relógio fixo em 31/12/2026 23:30 em São Paulo (já 01/01/2027 em UTC, virada de mês, ano e fuso no mesmo instante), ligado nos dois projetos do Vitest; 75 arquivos e 300 ocorrências migrados; regra de lint que recusa os relógios que o `Date` falso não controla (PR #4). A regra precisou de **três rodadas** de revisão para fechar a mesma classe: `Date()` sem `new` e `globalThis`/`window` na rodada 1 e 2, `Intl`/`Temporal`/`performance.timeOrigin` na rodada 3 (PR #4, seção Revisão).

**Barreira que ficou no e2e:** desde o PR #22, os projetos `telas-desktop` e `telas-360` prendem navegador e servidor no mesmo instante (02/12/2026, 15:00 UTC), com a semeadura derivada dele e um teste que falha se algum sair do dia; o job `telas` perdeu o `continue-on-error` e virou obrigatório na proteção da `main` (PR #22; `docs/qa/fase-10.5-telas.md`). A medição de 03/12/2026 deu 69 verdes por largura, e o `telas-desktop` também passou inteiro com o instante um ano antes da data real (PR #22). **O que ficou de fora:** três usos de `new Date()` sem argumento no servidor do e2e continuam com a hora real e não mudam as telas medidas (PR #22). A barreira é forte no Vitest e no e2e de telas, mas não cobre todo o servidor.

### 1.2 O tema do servidor chega depois do login

**Contexto:** a pista B da 10.5 media cada tela no claro e no escuro.

**O que aconteceu:** a rodada escura das telas com login media o claro em quatro telas (Rotinas, Metas e hábitos, Lista de metas e Pessoas). O defeito apareceu como falha intermitente no CI (run 47008759749, Rotinas) e foi confirmado depois. As contagens publicadas antes disso **não provavam** o tema escuro (PR #11; `docs/qa/fase-10.5-telas.md`).

**Causa:** o teste gravava o tema só no `localStorage`; depois do login, o app aplicava o tema do servidor (padrão `system`) e voltava a tela para o claro. O teste conferia o tema no começo da medição, não no fim.

**Barreira que ficou:** o teste emula a preferência do sistema e **falha se o tema medido no fim não for o pedido** (commit `a39aceb`, PR #11). Depois da correção: 67 testes verdes por largura, 134 no total, no CI (run 47006482720). O defeito escapou de duas rodadas de revisão e só foi corrigido depois; a lição é que revisão de código não vê estado de runtime.

### 1.3 Tolerância de imagem larga esconde tela velha

**Contexto:** as imagens de regressão visual eram comparadas com 1% de pixels diferentes.

**O que aconteceu:** em uma tela de 1280 × 1149, 1% aceita cerca de 14.700 pixels diferentes (PR #17). O PR #17 regravou 142 imagens, muitas desatualizadas: menu sem "Diário", modelo "Sonho", seletores em "Todos os sonhos", barra de zoom no quadro. Entrou na `main` em 03/12/2026.

**Causa:** a tolerância foi escolhida para evitar ruído de ambiente e acabou aceitando mudança real de interface. O limite não era revisto quando a interface mudava de propósito.

**Barreira que ficou:** o limite passou a **20 pixels por imagem** (`maxDiffPixels: 20` em `e2e/playwright.config.ts`), com as 142 imagens regravadas e os specs visuais 95, 96, 97 e 100 isolados com servidor próprio (PR #17). O limite continua sendo um limiar local: as imagens valem para esta máquina, e outra placa de vídeo ou versão do Chrome pode passar de 20 pixels (risco declarado no PR #17).

### 1.4 Imagem visual que depende de outra spec

**Contexto:** as specs visuais dividiam o mesmo cofre e o mesmo servidor.

**O que aconteceu:** a imagem de uma tela mudava conforme os dados que outra spec tinha criado e conforme a ordem de execução. O PR #6 deu servidor e cofre próprios às specs 90, 92, 94, 98 e 99 (portas 4460 a 4465) e semeou os dados no próprio teste. O PR #17 estendeu o isolamento às specs 95, 96, 97 e 100, e entrou na `main` em 03/12/2026.

**Causa:** estado compartilhado entre specs e imagens que não declaravam o próprio cenário. Havia também máscaras de data com largura variável: a data do painel de versões mudava a geometria e gerava 38 a 40 pixels de diferença (PR #17).

**Barreira que ficou:** cada spec visual tem servidor e cofre próprios, semeia o que precisa e compara com asserção exata ("3 pendentes", 3 linhas), não com "existe algum" (PR #6). O PR #6 rodou 6 specs juntas: 165 testes verdes; a suíte e2e inteira deu 491 passaram, 0 falharam e 272 pulados em 28 min (PR #6).

### 1.5 Quem muda peça compartilhada roda todos os testes que a usam

**Contexto:** a pista E1 mudou o servidor falso dos testes (`fake-api.ts`) para a demonstração.

**O que aconteceu:** na segunda entrega, que mudou o fuso do servidor falso, a pista rodou só testes direcionados, todos verdes. A suíte completa, rodada pelo orquestrador, mostrou **3 falhas em `agenda.test.ts`** (registro do orquestrador; não está no PR #18). As correções pedidas pela revisão causaram mais **2 falhas da própria mudança** (PR #18); a divisão, uma na Agenda e uma nos dados da demonstração, vem do registro do orquestrador. Todas foram corrigidas antes do merge.

**Causa:** a regra de posse cobria arquivos, não o comportamento de uma peça compartilhada. O servidor falso é usado por muitas telas; mudar o fuso dele muda a expectativa de testes que não são da pista.

**Barreira que ficou:** a regra entrou no modelo de pista (skill): quem muda peça compartilhada roda todos os testes que a usam e lista isso no PR. O PR #18 também registra a mudança de 07:00 para 04:00 no teste da rotina, o mesmo instante no fuso de São Paulo.

### 1.6 Teste verde não é tela certa

**Contexto:** a primeira entrega da demonstração estática tinha verdes os testes direcionados que a pista rodou. A suíte completa só foi rodada na segunda entrega (item 1.5).

**O que aconteceu:** a demonstração abriu com ícones renderizados como texto, aviso cobrindo o menu e rotina às 04:00. Só apareceu nas capturas de tela, não na suíte (notas do orquestrador; PR #18).

**Causa:** os testes cobriam o seed e o aviso, não a aparência final; o servidor falso divergia do real no fuso e em detalhes de cor e duração. Nenhum e2e automatiza a demonstração até hoje (PR #18 declara isso como risco).

**Barreira que ficou:** conferência manual de 14 rotas em 1280 e 360 px e capturas de 9 telas (PR #18); servidor falso mais fiel ao real; a skill de revisão manda abrir a tela, não só ler o teste. É uma barreira humana, não automática.

### 1.7 Teste de mutação acha defeito que teste de exemplo não acha

**Contexto:** a pista B mediu mutação nos módulos puros do domínio.

**O que aconteceu:** ao escrever testes para os arquivos abaixo de 70%, apareceu um defeito real: `nextAfter` perdia a última ocorrência de uma série com `UNTIL` quando ela caía exatamente no término, porque o limite final da busca era exclusivo. O PR #16 corrigiu e somou 64 testes. A nota geral medida foi 76,45% (27 arquivos, 4.161 alterações válidas; 819 sobreviveram e 161 não têm teste que passe pela linha) (`docs/qa/fase-10.5-telas.md`).

**Causa:** os testes cobriam o meio da série, não o último dia. Exemplo feliz não prova limite.

**Barreira que ficou:** comando `npm run test:mutation` (Stryker) nos módulos puros, com relatório por arquivo. A nota é registrada, **não imposta** nesta fase; os arquivos abaixo de 70% são os próximos candidatos.

### 1.8 Teste instável tem causa; espere a condição, não o relógio

**Contexto:** dois testes falhavam de forma intermitente na suíte completa.

**O que aconteceu:** o teste de buscas recentes falhava com "Found multiple elements" porque, depois de "Limpar", o aviso flutuante e a lista vazia mostravam o mesmo texto; o teste só passava quando um aparecia antes do outro (PR #15). Dois testes de "Desfazer" falhavam com `pointer-events: none` porque o diálogo de confirmação ainda estava fechando quando o teste clicava (PR #19).

**Causa:** texto acessível duplicado e clique antes de a página liberar a interação. Nenhuma das falhas era aleatória.

**Barreira que ficou:** procurar o texto na região certa ("Buscas recentes") e esperar o diálogo liberar os cliques; 3 execuções seguidas de cada arquivo, sem espera fixa (PR #15 e #19). Os dois PRs não mudam o app.

**O que ficou de fora:** outros testes clicam em "Desfazer" depois de um diálogo e podem ter a mesma corrida; não foram procurados um a um (PR #19, riscos).

### 1.9 Guarde a saída inteira do teste

**Contexto:** a pista B rodou a suíte da web quatro vezes.

**O que aconteceu:** em uma das quatro execuções, 1 de 3.175 testes falhou. O nome do teste não foi guardado e a causa não é conhecida (PR #11; `docs/qa/fase-10.5-telas.md`).

**Causa:** a saída foi resumida e o nome se perdeu. Sem nome, não há investigação.

**Barreira que ficou:** a regra é guardar a saída completa e reler a falha antes de classificar como instável. Ainda assim, este caso continua **não medido**.

### 1.10 Código 0 de quem espera o CI não quer dizer CI verde

**Contexto:** o job `telas` do CI nasceu com `continue-on-error: true` (`.github/workflows/ci.yml`), para não bloquear enquanto a taxa de falha falsa fosse desconhecida.

**O que aconteceu:** um comando que espera o CI pode terminar com código 0 mesmo com o job `telas` vermelho; é preciso ler cada job, não só o resultado do workflow (notas do orquestrador; PR #11).

**Causa:** `continue-on-error` muda o resultado do workflow, não o do job.

**Barreira que ficou:** ler `verificar`, `segredos` e `telas` separadamente. O PR #22 tirou o `continue-on-error` do `telas`, e a proteção da `main` passou a exigir os três jobs (ruleset "main protegida", conferida em 03/12/2026). Antes de tornar o job obrigatório, 26 execuções concluídas desde `48d9291` tiveram o `telas` verde, e o CI da `main` ficou verde em `e753ec0` (PR #22).

### 1.11 Um comando pesado por vez

**Contexto:** a máquina de desenvolvimento tem memória limitada, e várias pistas rodam ao mesmo tempo.

**O que aconteceu:** o e2e completo não rodou de uma vez com a árvore final da pista B por falta de memória; os fluxos foram divididos em blocos, em momentos diferentes (PR #11; `docs/qa/fase-10.5-telas.md`). O `npm run lint` completo também estourou o heap padrão localmente e passou no CI com 6 GB (PR #11).

**Causa:** build, e2e e lint montam programas grandes; dois ou três ao mesmo tempo estouram a máquina.

**Barreira que ficou:** só um comando pesado por vez na máquina, com a trava em `$TMPDIR`; desde 27/12/2026 cada agente tem o próprio worktree e o próprio `dist`, e o build temporário deixou de ser preciso (decisão 32); os comandos vão em blocos de até 10 minutos (PROGRESSO.md, "Como relançar os subagentes"). O CI dá 6 GB só ao passo de lint, de propósito (`.github/workflows/ci.yml`).

### 1.12 Servidor falso que diverge do real esconde defeito

**Contexto:** a demonstração usa o mesmo servidor falso dos testes.

**O que aconteceu:** as rotinas e os lembretes da Agenda no falso usavam UTC, enquanto o real usa o fuso do usuário; as cores e a duração também divergiam, e a categoria "Viagem" nascia com ícone. A revisão do PR #18 achou; a correção mudou o teste da rotina de 07:00 para 04:00 (o mesmo instante em São Paulo) e aproximou o falso do real.

**Causa:** o falso foi escrito por suposição, não comparado com `routines.ts`, `reminders.ts` e o serviço real.

**Barreira que ficou:** o checklist de revisão manda comparar o falso com o código de domínio; o PR #18 declara no corpo o que o falso ainda não cobre (imagens por `<img>`, Google, clima, mapa).

### 1.13 Documento ausente é número ausente

**Contexto:** o placar de retrabalho depende de relatórios de revisão, segurança, QA e medição.

**O que aconteceu:** `docs/revisao/fase-6.md` não existe; os achados da revisão da fase 6 estão só nos commits `05fc8c6`, `71d1d4f` e `a177968`, e o total não é conhecido (PROGRESSO.md, "Fase 6, documentação"). O PROGRESSO registra que `docs/qa/fase-8.md` não estava na árvore quando a documentação da fase 8 foi escrita; hoje o arquivo existe.

**Causa:** o relatório não era portão de merge; a documentação vinha depois, e às vezes não vinha.

**Barreira que ficou:** o modelo de PR exige a seção "Revisão" com revisor, achados e o que ficou em aberto (`.github/pull_request_template.md`). A skill de pista manda dizer onde o relatório fica. Ainda assim, a fase 6 ficou sem número; está registrada como "não medido".

### 1.14 Revisão por modelo diferente não substitui prova de execução

**Contexto:** cada PR é revisado por um modelo diferente do autor (GPT-6 Luna), e a fase inteira passa por `/code-review high` com Opus 5.5.

**O que aconteceu:** a revisão do PR #11 não viu o defeito do tema escuro; ele só apareceu como falha intermitente no CI e foi corrigido depois, sem nova revisão (PR #11). A revisão do PR #19 aceitou que o teste deixa de cobrir a janela em que o diálogo está fechando (PR #19).

**Causa:** revisão de código lê diff, não executa a tela; um teste errado pode parecer uma prova.

**Barreira que ficou:** o checklist de revisão pergunta "que saída prova isso?" e "o teste falha sem a correção?"; mudança visível leva evidência de tela (PROGRESSO.md, regras de PR). A revisão continua valendo, mas não é a última palavra.

### 1.15 A captura do README pegou o que a suíte não pegou

**Contexto:** o README ganhou capturas de tela geradas a partir da demonstração local, com dados inventados e relógio fixo (PR #24).

**O que aconteceu:** ao olhar as capturas, o orquestrador viu **4 defeitos** que a suíte inteira não acusava: o plural do zero aparecia como "0 projeto" em todo o app (o `Intl.PluralRules` de pt-BR devolve `one` para zero); o nome do evento curto era cortado no meio da letra no bloco de 1 hora; o "Fim do quadro" encostava na borda; e o intervalo da semana era truncado no celular ("21/03/20…"). O PR #23 corrigiu os quatro e regravou **42 imagens**.

**Causa:** os testes verificavam estrutura, classes e textos, não a aparência final na largura real. O plural errado passava porque ninguém tinha escrito o caso do zero; o corte de letra só existe no desenho do bloco.

**Barreira que ficou:** a captura passou a fazer parte da verificação da vitrine: `e2e/capturas-readme.ts` serve o build da demonstração com relógio fixo, espera fontes e carregamento e recorta a faixa de demonstração; as 10 imagens foram abertas uma a uma (PR #24). É uma barreira **humana**: o script não tem teste automático e depende de alguém olhar (risco declarado no PR #24).

### 1.16 Correção de revisão pode criar defeito novo

**Contexto:** a revisão de fim de fase pediu a limpeza da pasta `.restauracao-*` que sobra de uma restauração interrompida (achado F).

**O que aconteceu:** a limpeza entrou no PR #25, e a revisão desse mesmo PR (GPT-6 Luna) achou que ela podia apagar a pasta de preparo se um login rodasse no meio — cenário possível com o servidor em outra porta — e a restauração responder **sucesso sem instalar o backup**. Corrigido em `437697d`, com um teste que simula a pasta sumindo no meio (`cli-stage.test.ts`): ele falhava com "promise resolved instead of rejecting" e passou depois. Na rodada seguinte, o teste ganhou a conferência de que um dado gravado depois do backup continua lá quando a troca falha (`be55824`).

**Causa:** a correção foi tratada como limpeza isolada, sem perguntar quem mais usa a pasta no mesmo instante. A primeira versão do teste cobria só o caminho feliz.

**Barreira que ficou:** a restauração confere que a cópia está lá antes de mexer nos dados atuais e desfaz o que já moveu se a cópia sumir; o teste simula a corrida. A lição vale para qualquer limpeza nova: apagar é uma escrita e precisa de prova de que o alvo não está em uso.

### 1.17 A afirmação do orquestrador foi corrigida antes da revisão

**Contexto:** o PR #24 publicou as 10 capturas do README e o orquestrador escreveu no corpo que as imagens tinham saído **iguais byte a byte** em relação à geração anterior.

**O que aconteceu:** a comparação mostrou **6 imagens diferentes e 4 iguais**; das 6, duas mudaram só pela compressão (1 e 4 pixels acima do limiar de comparação, sem diferença visível). O orquestrador corrigiu o texto **antes** de mandar o PR para a revisão.

**Causa:** a frase foi escrita de memória e não conferida contra a saída da comparação imagem por imagem.

**Barreira que ficou:** quem escreve "igual", "verde" ou "sem mudança" mostra a comparação ou a saída que prova. Aqui a correção foi do próprio autor, não do revisor; a revisão do #24 achou outro defeito (o servidor de capturas aceitava `..`), mas não teria como saber da contagem de imagens sem refazer a comparação.

### 1.18 Quem pegou cada achado, agora medido — em uma fase

**Contexto:** o contrato da 10.5 pediu anotar, para cada achado de revisão, se era real e **qual revisor pegou**, para decidir com números se a segunda opinião fica (decisão 5).

**O que aconteceu:** a revisão de fim da fase 10.5 foi a primeira com esse registro completo (`docs/revisao/fase-10.5.md`). O Opus achou **13**, a Luna **6**, e os dois pegaram **2** iguais (restauração conferindo o servidor só pela porta; falta de `docs/contratos/fase-0.md`), num total de **17 distintos**. O Opus teve **6 defeitos de código corrigidos** e a decisão de texto que virou o #26; a Luna **não corrigiu nenhum** e acrescentou **3 riscos reais** que só ela viu (manifesto sem anexo, layout com `overflow: hidden`, Defender no CI), além de 1 item que não era defeito (Pages).

**Causa do registro:** os relatórios anteriores não separavam autor e revisor por achado, e a comparação ficava impossível.

**Barreira que ficou:** a tabela de triagem entra no relatório da revisão de fase, com revisor, gravidade real, destino e resultado. **Limite:** é uma fase só, com modelos diferentes e sem medição de tempo ou custo; os números permitem dizer que, nesta fase, a segunda opinião não mudou o código e mudou o registro de risco, mas não permitem generalizar a taxa de acerto nem decidir sozinhos se a segunda opinião fica.

## 2. Lições por fase

### Fase 0 — fundação

**Contexto:** monorepo, cofre cifrado, servidor local, backup, exportação, design system e CI.

**O que aconteceu:** a revisão aprovou com ressalvas e apontou três problemas antes de a fase 1 construir em cima: o desfazer genérico apagava alterações mais novas sem aviso, uma exportação que falhava no meio deixava texto puro no disco e o `npm run e2e` estava quebrado (`docs/revisao/fase-0.md`). A auditoria de segurança registrou 4 médios e 6 baixos (0 crítico, 0 alto) e o QA achou 4 baixos (`docs/seguranca/fase-0.md`, `docs/qa/fase-0.md`).

**Causa:** a verificação de "dá para construir em cima" não cobria o caminho de falha da exportação nem o comando de e2e.

**Barreira que ficou:** os três foram corrigidos antes da fase 1; a revisão passou a ser portão de fase, e o e2e virou parte do critério de pronto. O QA-0-04 (fuso e moeda na interface) ficou parcialmente aberto até hoje (PROGRESSO.md, "Achados abertos").

### Fase 1 — Anotações

**Contexto:** editor de blocos, `[[ligações]]`, backlinks, grafo, versões, lixeira.

**O que aconteceu:** o caminho de dados dos wikilinks estava completo e testado, mas **nenhuma extensão inseria o nó**; backlinks, grafo e `[[ ]]` ficavam sempre vazios no uso real. A revisão deu 1 alta, 8 médias e 14 baixas (23 no total); o QA achou 13, e o reteste achou mais 4 (`docs/revisao/fase-1.md`; PROGRESSO.md).

**Causa:** os testes cobriam serviços e rotas, não a entrada real do editor. O teste passava porque testava a peça, não o fluxo.

**Barreira que ficou:** o achado virou teste de editor e o fluxo foi coberto; o QA passou a abrir a tela e usar o caminho real, com reteste dos achados (commit `9a0d51d`).

### Fase 2 — calendário local, tarefas e rotinas

**Contexto:** grade com FullCalendar, recorrência, fusos, lembretes.

**O que aconteceu:** a grade posicionava o evento pelo fuso do **processo**, não pelo fuso do usuário. O bug não apareceu nos testes locais; apareceu no CI em UTC e só foi corrigido na fase 5, no commit `60c4f54`, com plugin de fuso nomeado e o dia da célula vindo da própria biblioteca (PROGRESSO.md, fase 5).

**Causa:** o ambiente local e o CI estavam no mesmo fuso por acaso; nenhum teste fixava um fuso diferente do processo.

**Barreira que ficou:** o FullCalendar usa fuso nomeado e a célula usa o dia da biblioteca; o tema "fuso" entrou nas revisões e nos testes de calendário. O QA-2-09 ficou registrado como resolvido.

### Fase 3 — Google Calendar

**Contexto:** OAuth, sincronização nos dois sentidos, espelho de séries fora da gramática.

**O que aconteceu:** o spike P0 na conta real, num calendário de teste, achou um bug que o servidor falso não reproduzia: "só este" sem mudar horário mandava ao Google o início da primeira ocorrência. O `409 duplicate` também só existia no falso (PROGRESSO.md, fase 3).

**Causa:** o falso do Google era mais permissivo que o real em casos de borda.

**Barreira que ficou:** spike P0 autorizado na conta real, só no calendário de teste, antes de fechar a fase; o que o falso não reproduz fica declarado (ex.: `409 duplicate`).

### Fase 4 — Metas e Hábitos

**Contexto:** metas, hábitos, Roda da Vida, estatísticas no servidor.

**O que aconteceu:** o QA achou 6 defeitos, um alto: marco e check-in davam erro na tela. A revisão achou 22 (2 altas) e a auditoria 1 médio, 3 baixos e 4 informativos. O QA não refez os roteiros depois das correções (PROGRESSO.md, fase 4).

**Causa:** o teste de tela cobria o caminho feliz; o erro só aparecia no fluxo completo de marcar e conferir.

**Barreira que ficou:** o defeito alto virou teste automatizado; a fase 4 também criou o `FIX-F` para o teste do sino que lia antes da consulta resolver. A lição de "QA depois da correção" só voltou a ser tratada na fase 10.5, com o job `telas`.

### Fase 5 — Finanças

**Contexto:** oito tabelas, dinheiro em centavos, fatura, recorrência, orçamento, importação, seis relatórios.

**O que aconteceu:** a auditoria deu 1 alto: a importação não estava ligada ao app. A revisão de código do repositório inteiro achou 7 defeitos de domínio (zero no par débito/crédito, vírgula no modo ponto, transferência recebida no duplicado, duplicados por contagem, orçamento com soma dupla, recorrência nos dias 29/30 e 29/02, fusos IANA) e 10 dos e2e de Finanças. O QA achou 9 e **não foi refeito** depois das correções (PROGRESSO.md, fase 5; `docs/seguranca/fase-5.md`).

**Causa:** a importação foi construída como peça isolada; a fiação com o app não estava no caminho de teste. A regra do gasto do mês também estava duplicada entre a Início e o relatório — o que só foi resolvido na pista C da 10.5.

**Barreira que ficou:** o alto foi corrigido com teste de regressão; a pista C criou um teste que exige o mesmo número na Início e no relatório (PR #12), e a pista C estendeu a regra à revisão semanal (PR #14).

### Fase 6 — Projetos

**Contexto:** cúpulas como espaço, papéis, quadro, tarefas, blocos de tempo, nota de cúpula.

**O que aconteceu:** a auditoria achou **2 altos** (blocos de banco de dados da nota fora do papel e desfazer sem conferir a cúpula), 3 médios, 1 baixo e 1 informativo; os 7 foram corrigidos em `790cdae` e `e8ec16f` (PROGRESSO.md, fase 6). A revisão de código achou 10 achados de domínio no CR1, além de R1 e CR2, mas **o relatório `docs/revisao/fase-6.md` não existe**. O QA achou 4.

**Causa:** o controle de acesso estava espalhado por rotas e serviços; cada caminho novo (bloco de banco, `/links`, arquivos, busca) precisava lembrar do papel, e alguns não lembravam.

**Barreira que ficou:** `page-access.ts` como resolvedor único da nota de cúpula, `assertUndoDestination` para revalidar o destino no desfazer e teste de regressão na fronteira HTTP. A falta do relatório é uma lacuna de processo, não de código: o número da revisão da fase 6 ficou "não medido".

### Fase 7 — Pessoas

**Contexto:** contatos, círculos, interações, cadência, datas, vCard, menção `@`, privacidade.

**O que aconteceu:** a fase teve **0 crítico, 0 alto e 0 médio** na auditoria, 4 baixos corrigidos e 2 informativos aceitos; a revisão achou 19 (2 altas, 2 médias, 15 baixas), todos fechados; o QA achou 4 (PROGRESSO.md, fase 7). A decisão "Pessoas é sempre pessoal" foi tomada antes do código e sustenta o resultado.

**Causa do bom resultado:** a regra de escopo estava no contrato e no ADR 0014 antes da construção; o teste de acesso usava usuário sintético no mesmo banco.

**Barreira que ficou:** a regra "sempre pessoal" virou teste de rota e de domínio; a fase 13.5 só reavalia a agenda de contatos da cúpula. O efeito colateral é que a fase 7 não prova nada sobre papéis no navegador, porque não há tela de papel.

### Fase 8 — Viagens

**Contexto:** 14 tabelas, roteiro, reservas, câmbio, orçamento, globo, fotos, checklists, lugares.

**O que aconteceu:** a maior carga de retrabalho até aqui: **45 achados de revisão (9 altos, 26 médios, 10 baixos), todos fechados**; 11 defeitos de QA; 1 médio, 2 baixos e 4 informativos na auditoria (PROGRESSO.md, fase 8; `docs/revisao/fase-8.md`; `docs/qa/fase-8.md`). Os altos incluíam moeda trocada para BRL mantendo a taxa estrangeira, reserva em BRL fora do previsto, membro sem gastar/pagar com a conta da viagem e desfazer perdendo filhos de outros membros.

**Causa:** a superfície era grande (14 tabelas, 19 decisões do dono, câmbio, mapa, arquivos, papéis) e a revisão chegou depois da construção inteira. Muitos defeitos eram de composição entre áreas, não de peça isolada.

**Barreira que ficou:** as correções trouxeram a fonte única do orçamento, a lista sem N+1 com cursor estável, a matriz de ações por papel e o teste de zero requisição ao Google. A lição de processo é que 45 achados no fim custam mais do que revisões menores por pista; a 10.5 adotou PR por pista, mas a revisão de fase inteira continua.

### Fase 9 — Quadro dos Sonhos

**Contexto:** Konva, área livre, mosaico, imagens, Openverse, realizados, exportação PNG.

**O que aconteceu:** a revisão achou **25 (4 altos, 12 médios, 9 baixos)**; os altos e médios foram corrigidos nos FX1–FX4 e 3 baixos foram aceitos. O QA achou 6, sendo **2 altos** que nenhum teste unitário viu: arrastar encolhia o cartão para 40 × 40 e as alças de redimensionar/girar não existiam (PROGRESSO.md, fase 9; `docs/qa/fase-9.md`). O e2e final achou uma regressão real na Roda da Vida (salvar a avaliação apagava `dreamCounts` do cache) e ela foi corrigida com teste.

**Causa:** interação por ponteiro e geometria de canvas não são visíveis em teste de componente; o teste de unidade não simula a mão da pessoa. A regressão da Roda foi um efeito de cache fora do caminho testado.

**Barreira que ficou:** o QA no Chrome com Playwright virou obrigatório para área com arrastar; o e2e cobre a jornada e 36 baselines. Ficaram aceitos R9-17 (miniatura), R9-19 (regra duplicada entre domínio e front) e R9-22 parcial (contagem de consultas do quadro).

### Fase 10 — Início, busca, diário e revisão

**Contexto:** 15 cartões, diário como nota, revisão semanal, foco, busca, clima, frases, Meu ano, painel por área.

**O que aconteceu:** a auditoria achou **1 alto**: diário e revisão podiam vazar para uma cúpula pelo vínculo de projeto, o único caminho real que move nota. Também 1 médio, 1 baixo e 1 informativo. A revisão achou 23 (1 alta, 3 médias, 19 baixas); 21 corrigidos e 2 aceitos/parciais. O QA achou 4 (PROGRESSO.md, fase 10; `docs/seguranca/fase-10.md`). Depois do fechamento, a `main` ficou vermelha na virada do mês pelos testes de data — o gatilho da 10.5.

**Causa do vazamento:** a nota especial era protegida na criação e na busca, mas o vínculo com projeto movia a nota por outro caminho. O guarda estava em vários lugares, não num só.

**Barreira que ficou:** `special-page-guard.ts` como guarda único, usado por `pages.update`/`pages.move`, pelo vínculo de projeto e pela busca; a importação recusa página especial em cúpula. A `main` vermelha virou o relógio fixo e a regra de lint do PR #4.

## 3. Lições da fase 10.5

| Pista                                | Contexto                                                                          | O que aconteceu                                                                                                                                                                                                                                                                                                                                                                                        | Causa                                                                                                    | Barreira que ficou                                                                                                                                                                                                                          |
| ------------------------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A — testes sem data e ordem          | Testes liam o dia real, imagens dependiam de outra spec e o CI oscilava.          | A `main` ficou vermelha em 01/12 sem mudança de código; 3 testes de data falharam. O PR #4 pôs relógio fixo e lint; o #6 deu servidor próprio às specs visuais; o #5 e o #10 trataram antivírus e disco do runner; o #15 e o #19 corrigiram testes instáveis; o #16 corrigiu o `nextAfter`; o #17 entrou com 20 px e 142 imagens regravadas.                                                           | Data real, estado compartilhado, tolerância de 1%, runner lento.                                         | Relógio fixo + lint (PR #4), um servidor por spec (PR #6 e #17), pasta temporária no disco rápido (PR #10), teste escopado e espera de condição (PR #15/#19), limite de 20 px (`maxDiffPixels`).                                            |
| B — layout, acessibilidade e mutação | Vazamento e acessibilidade dependiam de olho humano.                              | A primeira execução do spec 12 deu **28 vermelhos de 59 testes**, 1.613 nós de acessibilidade e 79 vazamentos de layout; todos corrigidos. O job `telas` nasceu com `continue-on-error`; o tema escuro foi medido como claro em 4 telas e corrigido depois da revisão. Stryker deu 76,45%. O PR #22 prendeu as telas no mesmo instante e tornou o `telas` obrigatório: 69 verdes por largura em 03/12. | Sem portão automático; grid implícito e falta de papel/nome; teste de tema conferia o começo, não o fim. | 55 telas × 2 temas × 1280/360 no e2e (67 testes por largura, 134 no total), axe sem exceção, verificador de layout, `telas` obrigatório e comando de mutação. O escuro falha se o tema final não for o pedido.                              |
| C — finanças amarradas               | A Início somava compra no cartão pelo dia; o relatório, pela fatura.              | O PR #12 fez a Início usar as funções do relatório e um teste exigir o mesmo número; o #14 fez a revisão semanal seguir a fatura. A revisão manteve de propósito a diferença do corte de 50 previstos e o resumo recalculado. O PR #14 afirma que o servidor falso ainda calculava pelo dia; a afirmação estava errada (seção 6).                                                                      | Regra copiada em dois lugares.                                                                           | Fonte única (`monthTotalsOf`, `scheduledBills`), teste que compara os dois lados e valor literal. Diário e "Meu ano" continuam pelo dia da compra, por decisão declarada (PR #12/#14).                                                      |
| D — pacote do front                  | Não havia orçamento de tamanho.                                                   | A medição mostrou que editor, mapa e quadro **já** carregavam sob demanda; nada saiu da carga inicial. O PR #13 criou o orçamento de 5% acima do medido: inicial 414,3 kB, editor 260,5 kB, mapa 546,8 kB e quadro 138,3 kB (gzip).                                                                                                                                                                    | Suposição de que as áreas pesadas estavam na carga inicial; a medição desmentiu.                         | `check-bundle-size.mjs` no fim do build, `bundle-budget.json`, teste no navegador de que a Início não baixa editor/mapa/quadro. Aumentar limite exige PR com motivo.                                                                        |
| E — vitrine                          | A Cúpula precisava ser vista de fora, com dados inventados e aviso.               | O PR #18 criou o build estático (`dist-demo`, ~7 MB), com o servidor falso, seed para todas as áreas, aviso fixo e `404.html`; 14 rotas conferidas em 1280/360, 9 capturas; o #19 corrigiu 2 testes instáveis; o #24 pôs 10 capturas no README, o `README.en.md` e o gerador `e2e/capturas-readme.ts` com relógio fixo. Não há e2e da demonstração.                                                    | Reuso do servidor falso; a aparência não era testada; o falso divergia do real.                          | Build normal sem código da demo, CSP que bloqueia pedido automático, revisão do falso contra o domínio, conferência manual e capturas geradas por script. As imagens por `<img>` não são interceptadas e ficaram de fora (risco declarado). |
| F — processo                         | O processo não estava escrito de forma reaproveitável.                            | O PR #20 criou `docs/licoes.md`, `docs/processo.md` e a skill `pista-cupula`, com três rodadas de revisão (a última autorizada pelo dono). A documentação de fechamento da 10.5 fecha os números e as tabelas.                                                                                                                                                                                         | Conhecimento espalhado em PROGRESSO, PRs e relatórios.                                                   | Documento e skill com modelos de especificação e checklist; a revisão de fim de fase agora tem tabela de triagem por revisor.                                                                                                               |
| V — correções visuais                | As capturas e as imagens de comparação mostravam defeitos reais.                  | O PR #21 corrigiu a barra de zoom do quadro, o nome cortado na Agenda de hoje, o calendário em 360 px e o fuso do servidor falso (a revisão achou a tarefa de dia inteiro em UTC e a meia-noite inexistente no horário de verão). O #23 corrigiu o plural do zero, o evento curto, o "Fim do quadro" e o intervalo no celular, com 42 imagens regravadas.                                              | A suíte não olhava a aparência final; o falso divergia do real em dia inteiro.                           | Capturas do README e comparação de imagens abertas uma a uma; 32 imagens no #21 e 42 no #23; regra do plural do zero no i18n.                                                                                                               |
| T — telas no mesmo instante          | Antes do #22, o job `telas` podia falhar sem bloquear e as telas liam o dia real. | O PR #22 prendeu navegador e servidor em 02/12/2026 15:00 UTC, pôs um teste que falha se algum sair do dia, tirou o `continue-on-error` e tornou o `telas` obrigatório; 26 execuções desde `48d9291` com o `telas` verde e 69 testes por largura em 03/12.                                                                                                                                             | Teste obrigatório não pode depender do dia; `continue-on-error` escondia o job.                          | Relógio fixo no navegador e no servidor do e2e, `telas` na proteção da `main` com `verificar` e `segredos`.                                                                                                                                 |
| R — correções da revisão de fase     | A revisão de fim de fase achou 17 achados distintos.                              | O PR #25 corrigiu o relógio dos testes, a exportação `0600`, a pasta de restauração órfã, o prefixo do backup, a rolagem do quadro e as falhas empilhadas do Google falso; o #26 trocou o texto de Pessoas. A revisão do #25 achou que a limpeza nova podia responder sucesso sem instalar o backup.                                                                                                   | Uma limpeza nova é uma escrita nova; o teste cobria só o caminho feliz.                                  | Cada correção com teste visto falhando antes; restauração confere a cópia e desfaz a troca; teste que simula a pasta sumindo.                                                                                                               |

## 4. Placar de retrabalho por pista

Como ler:

- **Rodadas de revisão:** passagens de revisão registradas. Antes da 10.5, os relatórios raramente numeram rodadas; "1" quer dizer "um relatório de revisão", não que houve só uma leitura.
- **Achados reais:** achados de revisão registrados e não descartados como falso positivo; inclui sugestões de melhoria e riscos aceitos. Não inclui o que o revisor propôs e foi recusado sem defeito.
- **Correções depois da entrega:** o que foi corrigido em PR ou commit posterior à primeira entrega da pista.
- **Defeitos que escaparam:** o que o autor não pegou e outro portão pegou (segurança, QA, e2e, CI, mutação ou fase seguinte). Os números por portão estão na seção 5.

| Pista                  | Rodadas de revisão                                       | Achados reais                                                                                     | Correções depois da entrega                                                                         | Defeitos que escaparam                                                                                                                                                                             |
| ---------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fase 0                 | 1 (`docs/revisao/fase-0.md`)                             | 35 (`REV-0-01` a `REV-0-35`)                                                                      | 0 registradas; QA-0-04 (fuso/moeda) segue parcialmente aberto (PROGRESSO.md)                        | 4 de QA e 10 de segurança (4 médios + 6 baixos), fora os informativos                                                                                                                              |
| Fase 1                 | 1 (`docs/revisao/fase-1.md`)                             | 23 (1 alta, 8 médias, 14 baixas)                                                                  | 4 do reteste de QA, no commit `9a0d51d`                                                             | 17 de QA (13 + 4 do reteste) e 4 de segurança (1 médio + 3 baixos)                                                                                                                                 |
| Fase 2                 | 1 (`docs/revisao/fase-2.md`)                             | 20                                                                                                | 0 na fase; o bug de fuso foi corrigido na fase 5 (`60c4f54`)                                        | 18 de QA; 5 de segurança (2 médios + 3 baixos); 1 achado pelo CI em UTC                                                                                                                            |
| Fase 3                 | 1 (`docs/revisao/fase-3.md`)                             | 22 (1 alta, 9 médias, 12 baixas)                                                                  | 0 registradas; REV-3-18 e parte do REV-3-06 aceitos                                                 | 11 de QA; 5 de segurança (1 médio + 4 baixos); 1 no spike da conta real                                                                                                                            |
| Fase 4                 | 1 + conferência das correções (`docs/revisao/fase-4.md`) | 22 (2 altas); 19 fechados, 1 com ressalva, 2 aceitos                                              | 0 registradas; QA não refez os roteiros                                                             | 6 de QA (1 alto); 4 de segurança (1 médio + 3 baixos)                                                                                                                                              |
| Fase 5                 | 1 + conferência das correções (`docs/revisao/fase-5.md`) | 26 (2 altas, 12 médias, 12 baixas); 25 fechados, 1 aceito                                         | 17 na revisão do repositório inteiro (7 de domínio + 10 de e2e) antes do fechamento                 | 9 de QA (1 alto); 6 de segurança (1 alto + 1 médio + 4 baixos); o alto era a importação não ligada ao app                                                                                          |
| Fase 6                 | **não medido** (relatório ausente)                       | **não medido**; 10 de domínio no CR1, mais R1 e CR2 sem total                                     | 2 correções antes da fase 7 (grade do calendário e ordem por teclado)                               | 4 de QA; 7 de segurança (2 altos + 3 médios + 1 baixo + 1 informativo)                                                                                                                             |
| Fase 7                 | 2 (`docs/revisao/fase-7.md`, "em duas rodadas")          | 19 (2 altas, 2 médias, 15 baixas), todos fechados                                                 | 0 na fase; o teste instável de pessoa foi corrigido no PR #19 (10.5)                                | 4 de QA; 4 de segurança (4 baixos)                                                                                                                                                                 |
| Fase 8                 | 1 (`docs/revisao/fase-8.md`)                             | 45 (9 altos, 26 médios, 10 baixos), todos fechados                                                | 0 registradas                                                                                       | 11 de QA; 3 de segurança (1 médio + 2 baixos)                                                                                                                                                      |
| Fase 9                 | 1 (`docs/revisao/fase-9.md`)                             | 25 (4 altos, 12 médios, 9 baixos); 3 baixos aceitos                                               | 0 registradas; R9-17, R9-19 e R9-22 parcial ficaram abertos                                         | 6 de QA (2 altos); 1 de segurança (1 baixo); 1 regressão achada pelo e2e (Roda da Vida)                                                                                                            |
| Fase 10                | 1 (`docs/revisao/fase-10.md`)                            | 23 (1 alta, 3 médias, 19 baixas); 21 corrigidos, 2 aceitos/parciais                               | 6 baselines regravadas depois das correções de QA; a `main` vermelha de 01/12 virou o PR #4         | 4 de QA; 3 de segurança (1 alto + 1 médio + 1 baixo, fora o informativo); testes de data quebraram a `main`                                                                                        |
| 10.5 A — testes        | 3 no PR #4; 2 no #6; 2 no #17; 1 em #5, #10, #15 e #19   | 7 nos PRs revisados (#4: 3; #6: 2; #17: 2)                                                        | #15 (texto duplicado), #19 (2 testes de desfazer), #10 (CI), #7/#8 (diagnóstico), #16 (`nextAfter`) | 142 imagens velhas regravadas no #17, e 1 teste instável sem nome (PR #11)                                                                                                                         |
| 10.5 B — layout e a11y | 2 no PR #11, mais 1 correção depois da revisão; 2 no #22 | 4 (3 na rodada 1 e 1 baixa na rodada 2)                                                           | 12 imagens regravadas na B; #22 pôs o relógio fixo e tornou o `telas` obrigatório                   | 28 de 59 testes vermelhos no baseline; 1.613 nós de a11y e 79 vazamentos; tema escuro medido como claro em 4 telas; 1 instável sem nome                                                            |
| 10.5 C — finanças      | 2 no #12 e 2 no #14                                      | 2 (1 médio no #12, 1 P2 no #14)                                                                   | #14, no mesmo dia, continuou a regra na revisão semanal                                             | 0 registrados. O PR #14 diz que o `fake-api` ainda calculava pelo dia e o PR #18 diz que já era pela fatura; o histórico confirma o #18 (o cálculo pela fatura entrou em `67d7a91`, em 30/11/2026) |
| 10.5 D — pacote        | 2 no #13                                                 | 2 (import dinâmico de bloco compartilhado; `import()` na abertura)                                | 0                                                                                                   | 0; a medição mostrou que nada saiu da carga inicial                                                                                                                                                |
| 10.5 E — vitrine       | 2 no #18, 1 no #19 e 2 no #24                            | 5 no #18 (4 tratados, 1 mantido: imagens por `<img>`); 1 importante no #24 (`..`)                 | #19 (2 testes instáveis); #24 (contenção do servidor de capturas e textos)                          | 4 defeitos vistos nas capturas; falso divergente em fuso/cor/duração; 2 testes instáveis; demo sem e2e                                                                                             |
| 10.5 F — processo      | 3 no #20 (a terceira autorizada pelo dono)               | 4 (2 importantes + 1 sugestão na rodada 1; 1 importante na rodada 2)                              | 0 fora do PR; esta entrega fecha os números da 10.5                                                 | 0; a rodada 2 não foi aprovada por contradição no texto e a 3 foi aprovada                                                                                                                         |
| 10.5 V — visual        | 2 no #21 e 2 no #23                                      | 2 no #21 (dia inteiro em UTC; meia-noite do horário de verão); 1 no #23 (nome do projeto sumindo) | 32 imagens regravadas no #21 e 42 no #23                                                            | 4 defeitos vistos nas capturas do README; 1 importante em cada revisão                                                                                                                             |
| 10.5 T — telas         | 2 no #22                                                 | 0 bloqueantes ou importantes; 2 sugestões registradas                                             | 69 verdes por largura em 03/12; 26 execuções desde `48d9291` com o `telas` verde                    | 0; riscos declarados (mais 4 servidores no e2e, `new Date()` no servidor)                                                                                                                          |
| 10.5 R — revisão       | 2 no #25                                                 | 1 importante (a limpeza nova da restauração) e 1 sugestão                                         | Correção no mesmo PR (`437697d`), teste novo `cli-stage.test.ts` e reforço `be55824`                | 1 defeito criado pela própria correção, achado pela revisão do #25                                                                                                                                 |

## 5. O que os outros portões pegaram

Números de segurança são os das tabelas de `docs/seguranca/fase-N.md`; "informativos" ficam fora desta tabela porque não são defeito. Números de QA são os IDs `QA-N-*` de `docs/qa/fase-N.md`.

| Fase   | Segurança (crítico/alto/médio/baixo) | QA                     | Outros                                                                                              |
| ------ | ------------------------------------ | ---------------------- | --------------------------------------------------------------------------------------------------- |
| 0      | 0 / 0 / 4 / 6                        | 4                      | —                                                                                                   |
| 1      | 0 / 0 / 1 / 3                        | 17 (13 + 4 do reteste) | —                                                                                                   |
| 2      | 0 / 0 / 2 / 3                        | 18                     | 1 fuso achado pelo CI na fase 5                                                                     |
| 3      | 0 / 0 / 1 / 4                        | 11                     | 1 bug no spike da conta real                                                                        |
| 4      | 0 / 0 / 1 / 3                        | 6                      | —                                                                                                   |
| 5      | 0 / 1 / 1 / 4                        | 9                      | 17 na revisão do repositório inteiro                                                                |
| 6      | 0 / 2 / 3 / 1                        | 4                      | 2 correções antes da fase 7                                                                         |
| 7      | 0 / 0 / 0 / 4                        | 4                      | —                                                                                                   |
| 8      | 0 / 0 / 1 / 2                        | 11                     | —                                                                                                   |
| 9      | 0 / 0 / 0 / 1                        | 6                      | 1 regressão no e2e                                                                                  |
| 10     | 0 / 1 / 1 / 1                        | 4                      | 1 `main` vermelha por data; 6 baselines regravadas                                                  |
| 10.5 A | —                                    | —                      | 3 rodadas de CI vermelho sem relação; 142 imagens no #17                                            |
| 10.5 B | —                                    | —                      | 1.613 nós de a11y + 79 vazamentos; tema escuro; 1 instável; `telas` obrigatório                     |
| 10.5 C | —                                    | —                      | 0                                                                                                   |
| 10.5 D | —                                    | —                      | 0                                                                                                   |
| 10.5 E | —                                    | —                      | 4 de revisão; falso divergente; 2 instáveis; `..` no #24                                            |
| 10.5 F | —                                    | —                      | 3 rodadas no #20, a última autorizada pelo dono                                                     |
| 10.5 V | —                                    | —                      | 4 defeitos nas capturas; 1 importante em cada revisão; 32 + 42 regravações                          |
| 10.5 T | —                                    | —                      | 0 bloqueantes; 2 sugestões; 26 execuções com o `telas` verde desde `48d9291`                        |
| 10.5 R | —                                    | —                      | 17 achados distintos (13 Opus + 6 Luna − 2); 7 corrigidos; 7 riscos; 1 avaliado; 2 não eram defeito |

O valor **1.613** da pista B é a soma dos oito itens da tabela de regras do baseline: 1.480 + 82 + 14 + 12 + 12 + 7 + 4 + 2 (`docs/qa/fase-10.5-telas.md`). Os 79 vazamentos são contados à parte.

Somas úteis, com a ressalva de que são **somas das fontes citadas**, não uma medição independente:

- Segurança nas fases 0 a 10: 93 achados registrados nas tabelas de `docs/seguranca/`, informativos incluídos; sem os informativos, esta tabela soma 51. São 4 altos (fase 5: 1; fase 6: 2; fase 10: 1) e 0 críticos.
- QA nas fases 0 a 10: 94 achados (soma dos IDs `QA-N-*`).
- Revisão nas fases com contagem (0 a 5 e 7 a 10): 260 achados; a fase 6 não tem total.
- Revisão de fim da fase 10.5: 17 achados distintos (13 do Opus + 6 da Luna − 2 em comum), 7 corrigidos (6 de código no #25 e o texto no #26), 7 registrados como risco, 1 avaliado sem mudança e 2 que não eram defeito (`docs/revisao/fase-10.5.md`).

## 6. Erros do orquestrador

O orquestrador também errou. Estes são os casos registrados, com a consequência e o que ficou. Alguns são de agentes sob a coordenação dele e estão indicados:

| Erro                                                                                                                                                  | Consequência                                               | Correção ou barreira                                                                                  | Fonte                                               |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Contar 65 testes por largura quando eram 67                                                                                                           | Número errado no documento da pista B                      | O revisor pegou; a contagem foi corrigida para 67 por largura, 134 no total                           | PR #11, seção Revisão; `docs/qa/fase-10.5-telas.md` |
| Dizer "tipos limpos" tendo rodado o comando errado                                                                                                    | Alegação de verificação sem prova                          | Reler o comando e a saída antes de escrever o número                                                  | Notas do orquestrador                               |
| Comparar imagens por nome repetido                                                                                                                    | Comparação de pares errados, sem detectar a troca          | Usar o caminho completo da imagem, não só o nome                                                      | Notas do orquestrador                               |
| Escrever no PR #14 que o servidor falso calculava o gasto do mês pelo dia e pedir esse ajuste à pista E, quando ele já usava a fatura desde `67d7a91` | Trabalho desnecessário e um teste que não ficava vermelho  | Conferir o comportamento antes de pedir a mudança; o PR #18 registra "o comportamento já era esse"    | Notas do orquestrador; PR #18                       |
| Auditoria da fase 0 (agente, não o orquestrador) criou duas pastas na raiz do disco                                                                   | Sujeira na máquina, com cópias cifradas de backup de teste | O dono precisa apagar; a auditoria passou a usar pasta temporária                                     | PROGRESSO.md, "Depende do dono"                     |
| Deixar sessões fantasmas do OpenCode escrevendo                                                                                                       | Escritores duplicados e mensagens trocadas na fase 2       | `--standalone` no atalho do OpenCode e conferência de sessões ao encerrar                             | PROGRESSO.md, "Como relançar"                       |
| Fechar o PR #1 e reabrir como #3 depois da reescrita do e-mail                                                                                        | Retrabalho de PR e histórico                               | PR #3 registra que o conteúdo é o mesmo e as duas rodadas valem                                       | PR #1 e #3                                          |
| Subir um commit com o `ci.yml` vazio                                                                                                                  | CI vermelho por erro de edição                             | O commit seguinte corrigiu; o PR #10 registra                                                         | PR #10                                              |
| Dizer na descrição do PR #3 que o CI não mudava                                                                                                       | Descrição falsa; o PR mexia no job `segredos`              | A revisão pegou e a descrição foi corrigida                                                           | PR #3, seção Revisão                                |
| Publicar contagens de tela que não provavam o tema escuro                                                                                             | Número verdadeiro para o claro, falso para o escuro        | O teste passou a conferir o tema no fim; as contagens antigas foram anotadas como não probatórias     | PR #11; `docs/qa/fase-10.5-telas.md`                |
| Rodar `npx playwright test` da raiz e concluir que o e2e estava quebrado                                                                              | Comando errado não carrega `e2e/playwright.config.ts`      | Usar `npm run e2e -- tests/...` ou rodar de `e2e/`                                                    | PROGRESSO.md, fase 6                                |
| Passar `--body` com aspas no PowerShell 5.1                                                                                                           | Argumento quebrado                                         | Apontar para um arquivo de especificação                                                              | PROGRESSO.md, "Como relançar"                       |
| Escrever no PR #24 que as 10 imagens do README saíram iguais byte a byte, quando 6 mudaram                                                            | Afirmação falsa sobre a própria verificação                | Corrigido antes da revisão: 6 mudaram, 2 só pela compressão (1 e 4 pixels)                            | PR #24                                              |
| A limpeza nova da pasta de restauração (correção do achado F) podia responder sucesso sem instalar o backup                                           | Risco de perda de dado na restauração                      | A revisão do #25 pegou; a restauração confere a cópia e desfaz a troca, com teste `cli-stage.test.ts` | PR #25, seção Revisão; `docs/revisao/fase-10.5.md`  |

## 7. O que ficou sem medida

- **Custo e duração por fase:** não há registro de horas nem de tokens por fase. As datas de commit existem (`git log`), mas não medem esforço.
- **Rodadas de revisão antes da 10.5:** os relatórios não numeram rodadas de forma consistente; "1" na tabela quer dizer "um relatório", não "uma única leitura".
- **Achados da revisão da fase 6:** o relatório não existe; o total é desconhecido.
- **Quem pegou cada achado antes da 10.5:** o contrato da 10.5 pediu esse registro para decidir com números se a segunda opinião fica. A revisão de fim da 10.5 foi a primeira com a tabela completa (17 distintos: 13 Opus, 6 Luna, 2 em comum), e o resultado está em `docs/revisao/fase-10.5.md`; as fases anteriores continuam **não medidas**. Uma fase não decide a regra.
- **QA formal da pista E:** não houve rodada de QA no Chrome; foram 14 rotas e 9 capturas manuais (PR #18), depois 10 capturas do README conferidas a olho (PR #24).
- **Teste instável da pista B:** 1 de 3.175, nome não guardado; **não medido**.
- **Modo `0600`/`0700` em POSIX:** a correção da exportação foi testada fora do Windows, mas nem a máquina de desenvolvimento nem o runner do CI são POSIX; **não medido** (PR #25).
- **Leitor de tela real, Firefox/Edge/Safari e larguras de 768–1024 px:** não medidos em várias fases (PROGRESSO.md, limitações de cada fase).
- **Demonstração:** sem e2e, sem axe e sem orçamento de tamanho; as imagens por `<img>` não são interceptadas (PR #18).

## 8. Regras que ficaram

1. Todo teste tem relógio fixo; data real só com pedido explícito e justificativa.
2. Quem muda peça compartilhada roda todos os testes que a usam.
3. Teste visual tem servidor e cofre próprios, dados semeados e asserção exata.
4. Teste instável se resolve pela causa; espera fixa não é correção.
5. A saída completa do teste é guardada; sem nome, não há diagnóstico.
6. Revisão de código não substitui tela; mudança visível leva captura.
7. O CI é lido job a job; `continue-on-error` não é verde.
8. Um comando pesado por vez; cada agente no próprio worktree, com o próprio `dist`.
9. O servidor falso se compara com o domínio real; o que ele não cobre fica declarado.
10. Relatório ausente vira "não medido", nunca número inventado.
11. Mudança visível se confere na captura, não só no teste; a suíte pode passar com a tela errada.
12. Quem escreve "igual", "verde" ou "sem mudança" mostra a comparação ou a saída que prova.
13. Limpeza nova é escrita nova: o teste simula a corrida, não só o caminho feliz.

O modelo de pista, o modelo de revisão e o checklist estão em [`.claude/skills/pista-cupula/SKILL.md`](../.claude/skills/pista-cupula/SKILL.md). O estudo de caso com os números do processo está em [`docs/processo.md`](processo.md).
