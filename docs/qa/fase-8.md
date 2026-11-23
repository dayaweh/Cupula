# QA — Fase 8 (Viagens)

Data: 23/11/2026. Escopo: QA manual dirigido de **Viagens** no app real (`apps/server` + build do
`apps/web`) no Chrome instalado, dirigido por Playwright como uma pessoa usaria: lista, criação
com paradas, teclado e foco, roteiro com arrastar/menu/desfazer/"Sem dia", reservas com fuso,
anexo PDF, pagamento e extrato, orçamento e gasto em moeda estrangeira com taxa manual e troca de
moeda, checklists e modelos, galeria e capa, diário e nota ligada, Ctrl+K, globo com e sem rede e
sem WebGL, movimento reduzido, "Quero conhecer"/"Por onde andei", interruptor "Recursos online",
cartão de embarque antes/durante/sem viagem, cúpula e papéis, 1280/1024/768/360 px, claro/escuro,
console e CSP.

Base: árvore de trabalho com as correções desta rodada (ainda não commitadas) sobre o HEAD
`bfc7b56`. As capturas "antes" usam o build do repositório de 23/11 00:13 (o `apps/web/dist` que
existia); as capturas "depois" e o roteiro final usam um build da mesma árvore feito **fora** de
`apps/web/dist` (`vite build --outDir %TEMP%\…\dist-fix`, 1,5 s) porque a skill não roda build e o
`dist` do repositório não foi regravado nesta rodada. O asset final servido foi
`/assets/index-BnX3vj4G.js`. Regra respeitada: **sem Google, sem rede externa, sem `data/`, sem a
porta 4317**; a instância subiu com os fakes de cotação, busca e mapa do e2e (`CUPULA_E2E=1`),
dados em `%TEMP%` e porta 4460.

## Como rodar

1. **Instância isolada com os fakes.** A skill sobe `apps/server/src/main.ts` sem fakes; para esta
   rodada foi usado um harness em `%TEMP%\opencode\qa8\` (fora do repositório) que monta
   `createCupula` + `createApp` com `travel-fake-{rates,places,maps}`, `CUPULA_WEB_DIST` apontando
   para o build temporário e a mesma guarda de isolamento da skill (`CUPULA_DATA_DIR` em
   `%TEMP%\cupula-verify-*`, porta livre em 4460–4479, Google neutralizado):

   ```
   node C:\Users\…\Temp\opencode\qa8\launch-temp.mjs
   ```

   A rodada final foi `20261123-011621-qmfiod-fix`, em `http://cupula.localhost:4460`, cofre em
   `%TEMP%\cupula-verify-20261123-011621-qmfiod-fix-*`. A rodada do build antigo (prova "antes")
   foi `20261123-000725-agoqdr`, com a `launch-fakes.mjs` equivalente servindo `apps/web/dist`.

2. **Fluxos.** O driver também ficou em `%TEMP%\opencode\qa8\`, importando `@playwright/test` do
   repositório e as utilidades da skill (`ensureVault`, `api`, `localDay`), um fluxo por arquivo:

   ```
   node flow-lista.mjs --run <run>
   node flow-roteiro.mjs --run <run>
   node flow-reservas.mjs --run <run>
   node flow-orcamento.mjs --run <run>
   node flow-checklists-fotos.mjs --run <run>
   node flow-diario-busca.mjs --run <run>
   node flow-globo.mjs --run <run>
   node flow-online.mjs --run <run>
   node flow-inicio.mjs --run <run>
   node flow-papeis.mjs --run <run>
   node flow-depois.mjs --run <run>
   ```

   Cada fluxo cria o cofre quando preciso, reseta os dados de Viagens pela API e dirige a tela pelo
   caminho da pessoa. Os onze `summary.json` terminaram com `"passed": true`, **zero CSP, zero
   `pageerror` e zero requisição para fora do app**; os três `409` de `/travel/geocode`,
   `/map/style.json` e `/travel/rates/refresh` no fluxo `online` e o `409` do `PATCH` de lançamento
   no fluxo `reservas` são deliberados (recursos desligados e leitura só no Finanças).

3. **Evidência.** As capturas desta rodada estão em `docs/qa/fase-8/` (comprimidas: 1280 → 0,69× e
   64 cores; 360/768 com menos redução; 116 PNGs, 15,2 MB). As árvores ARIA, os `summary.json` e os
   `server.log` ficaram em `.claude/skills/verify-cupula/evidence/<run>/` (gitignored, preservadas).

4. **Encerramento.**

   ```
   node .claude/skills/verify-cupula/scripts/cleanup.mjs --run 20261123-011621-qmfiod-fix
   ```

## O que foi coberto

|   # | Fluxo                                                                       | Como terminou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --: | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | Lista vazia, atalho `V` e criação só pelo teclado                           | ok: "Nenhuma viagem ainda"; ordem de tabulação registrada (Pular → barra → áreas → busca); `V` abre `/viagens/nova`; nome de **120 caracteres** digitado (rolagem interna de 121 px), duas paradas (destino de 120 caracteres), cúpula "Casa", área "Lazer", 2 tags, conta e orçamento 12.000,00; "Criar viagem" por Enter no botão focado; API confirma 03/03–09/03 e 7 dias                                                                                                                                          |
|   2 | Lista, teclado e responsivo                                                 | ok: foco visível no cartão (outline 2 px sólido); setas/Home/End movem o foco na seção; `Enter` abre o detalhe; 1280/1024/768/360 e escuro; **0 px** de rolagem lateral em 360                                                                                                                                                                                                                                                                                                                                         |
|   3 | Roteiro: criar, mover por teclado, arrastar, desfazer, "Sem dia"            | ok: item criado só com Enter; menu "Ações de … → Mover para…" com rádios e "Fim do dia"; anúncio "Item movido para 05/03/2027, posição 2 de 2."; desfazer devolve o dia 04; arrastar reordena e desfaz; encurtar para 04/03 manda os itens dos dias 05+ para "Sem dia" (2 itens) e a Visão geral avisa; 1024/768/360 e escuro                                                                                                                                                                                          |
|   4 | Reservas: voo com fuso, anexo PDF, pagamento, extrato e desfazer            | ok: 22:40 em Lisboa = 19:40 para você; viagem vira "Reservada"; cotação 6,12 com aviso "Cotação de 3 mar 2027"; PDF na moldura (`GET /files` com `nosniff` e CSP `sandbox`); anexo removido e **desfazer devolve o PDF**; pago cria gasto 257.040 e lançamento; desmarcar pago apaga os dois; selo "✈ …", valor original e leitura no extrato (0 botões Salvar), `PATCH` 409; apagar reserva paga mantém o gasto e o desfazer devolve reserva + anexo; 360/768/1024/escuro                                             |
|   5 | Orçamento, gasto em euro com taxa manual, troca de moeda e correção da taxa | ok: planejado/previsto/realizado por categoria, barra (`aria-valuenow`), "Quem pagou"; € 45,00 a 6,50 = R$ 292,50 com selo "Manual"; troca para US$ 50,00 a 5,40 = R$ 270,00; correção para 5,50 = R$ 275,00 (nunca sobrescrita); o lançamento acompanha; apagar e desfazer devolve gasto + lançamento; 360/768/1024/escuro                                                                                                                                                                                            |
|   6 | Checklists e galeria                                                        | ok: 3 de 5 marcados (um por Espaço no checkbox); item vira tarefa com link; checklist do zero com item; apagar e **desfazer devolve a checklist**; duas fotos, primeira vira capa, troca de capa e **desfazer devolve a capa anterior**; legenda/dia; apagar e desfazer devolve a foto; prévia abre e **setas trocam a foto**; 360/768/escuro                                                                                                                                                                          |
|   7 | Diário, Ctrl+K                                                              | ok: 7 cabeçalhos "Dia N — data" no modelo; texto digitado com autosave; desvincular não apaga a nota e o **desfazer religa**; Ctrl+K acha viagem pelo nome, "Porto", reserva pelo código `ABC123` (abre `?aba=reservas&reserva=`) e lugar "El Chaltén"; 360/768/1024                                                                                                                                                                                                                                                   |
|   8 | Globo, busca, pino, países e sem WebGL                                      | ok: rotação para/volta; "Sintra" só no Enter, "Ir para Sintra", cartão e "Adicionar a Quero conhecer"; segunda busca "Lisboa" com o botão habilitado; "Marcar como visitado" marca **Lisboa**; "1 país, 1 cidade" e linha do tempo; pino por setas + Enter anuncia "Pino em 4°, 8°" e abre o cartão (em Quero conhecer); "Criar viagem para cá" cria a viagem sonho; 360/768/1024/escuro; `prefers-reduced-motion` começa com "Girar a Terra"; sem WebGL mostra "Não foi possível carregar o globo" e a lista continua |
|   9 | Interruptor "Recursos online"                                               | ok: ligado por padrão, desliga e persiste; globo só com contornos, sem busca, "Abrir no mapa" nos dois locais; geocode/style/refresh respondem 409; gasto em euro exige taxa manual e grava; religar devolve a busca (200); 360                                                                                                                                                                                                                                                                                        |
|  10 | Início: cartão de embarque, agenda e sem viagem                             | ok: "Faltam 100 dias…" (img com texto equivalente) e "Checklist Mala: 2 de 5"; link abre a viagem por teclado; durante vira "Dia 3 de 7" com 3 itens de hoje; a agenda do dia cita a viagem; sem viagem mostra o lugar sorteado e "Planejar viagem" cria a sonho; sem viagem e sem lugar o cartão não aparece; 360/768/escuro                                                                                                                                                                                          |
|  11 | Cúpula e papéis                                                             | ok parcial: a cúpula "Casa" lista o dono "Você — Dono"; o menu da viagem tem "Cancelar viagem" e "Excluir viagem"; a sessão é de um usuário só ("Bloquear agora"/"Sair"); a companheira aparece no detalhe da pessoa sem interação (0 explícitas). A matriz editor/leitor não é alcançável na interface (limitação, ver abaixo)                                                                                                                                                                                        |
|  12 | Console, CSP e acessibilidade                                               | zero erro de console (fora os 409 deliberados), zero CSP e zero requisição externa em todos os fluxos; nomes acessíveis conferidos por árvore ARIA (tabs, regiões, checkboxes, diálogos, `aria-live` do roteiro e do pino); foco visível em cartão, menu, "Desfazer" e globo                                                                                                                                                                                                                                           |

## Achados

Legenda: Bloqueante, Alta, Média, Baixa, Cosmética. As capturas "antes" ficam em
`docs/qa/fase-8/defeitos/` e as "depois" em `docs/qa/fase-8/depois/` ou na pasta do fluxo.

### QA-8-01 — O cartão do lugar no globo reaproveitava o lugar anterior (Alta) — corrigido e retestado

**Onde estava:** `apps/web/src/pages/travel/globe/globe-place-card.tsx` guardava `createdId` (o
lugar recém-criado) em estado próprio e o cartão é reutilizado quando o `draft` muda (mesma posição
na árvore, sem `key`). Ao buscar Sintra e adicionar a "Quero conhecer", `createdId` virava o id de
Sintra. Ao buscar Lisboa em seguida, `createdId` continuava Sintra.

**Reproduzir:**

1. Em `/viagens/quero-conhecer`, busque "Sintra", Enter, "Ir para Sintra" e "Adicionar a Quero
   conhecer".
2. Sem recarregar, busque "Lisboa" e clique "Ir para Lisboa".
3. Olhe o cartão: ele mostra "Lisboa, Portugal", mas "Adicionar a Quero conhecer" está desabilitado.
4. Clique "Marcar como visitado".

**Esperado (2.8 e 7.8):** o cartão age sobre o lugar que está mostrando; Lisboa entra em "Por onde
andei" e Sintra continua em "Quero conhecer".

**Obtido antes:** o botão de adicionar ficava desabilitado (o `done` de Sintra permanecia) e
"Marcar como visitado" marcava **Sintra**; a lista de visitados ficava só com Sintra e Lisboa nunca
era adicionada.

**Evidência antes:** `fase-8/defeitos/01-lugar-cartao-antes.png` (cartão de Lisboa com o botão
desabilitado), `02-lugar-visitado-antes.png` e `03-lugar-errado-antes.png` ("1 país, 1 cidade" e
"Sintra · 23 nov 2026" depois de marcar Lisboa).

**Correção:** o cartão passou a reiniciar `createdId`, `done`, `tripOpen`, `error` e o formulário
quando a identidade do lugar (`placeId`/nome/lat/lon) muda, no próprio render (padrão de ajuste de
estado por prop, sem efeito e sem novo render em cascata). Teste novo em
`place-search.test.tsx` ("não reaproveita o lugar anterior quando o cartão muda de lugar") falhava
antes e passa.

**Evidência depois:** `fase-8/depois/01-cartao-lisboa.png` (botão habilitado),
`02-lisboa-visitada.png` (linha do tempo com Lisboa) e a API com `desejados=["Sintra"]` e
`visitados=["Lisboa"]`.

**Por que importa:** marcava o lugar errado no mapa de vida e escondia a segunda ação sem aviso; os
dados ficavam com o lugar errado.

### QA-8-02 — "Desfazer" da exclusão de checklist (e de item) não fazia nada (Média) — corrigido e retestado

**Onde estava:** `apps/web/src/pages/travel/trip-checklists.tsx` procurava a atividade com
`entityType === 'travel_checklist'`, mas o domínio grava as escritas de checklist como
`travel_checklist_apply` (`packages/domain/src/services/travel-checklists.ts`). O
`api/travel-place-hooks`… não; a busca nunca encontrava a entrada, `undoChecklistDelete` devolvia
`false` e a checklist ficava apagada.

**Reproduzir:**

1. Em `/viagens/:id?aba=checklists`, crie a checklist "Extras" e apague pelo menu.
2. No aviso "Checklist apagada", clique "Desfazer".

**Esperado (2.9):** a checklist volta com os itens.

**Obtido antes:** o aviso sumia, a checklist continuava apagada e a atividade seguia
`undoable=true`/`undoneAt=null`. O mesmo valia para "Apagar item" (o contador e o item não voltavam).

**Evidência antes:** `fase-8/defeitos/04-checklist-apagada-antes.png` e
`05-checklist-desfazer-antes.png` (a checklist não voltou); o log do fluxo registra
`entityType=travel_checklist_apply` e `Desfazer` sem efeito.

**Correção:** as duas buscas passaram a usar `travel_checklist_apply` (constante própria), com
testes que trocam a atividade registrada pela fake pela atividade real do domínio e exigem o
`POST /activity/:id/undo` na exclusão da checklist e na exclusão do item. Os três testes falhavam
antes e passam.

**Evidência depois:** `fase-8/depois/03-checklist-restaurada.png` e o aviso "Checklist restaurada";
`checklists/04-checklists-360.png` com as três checklists.

**Por que importa:** o contrato promete desfazer em toda exclusão de checklist e de item; sem isso, o
erro de clique era definitivo e o anúncio mentia.

### QA-8-03 — "Desfazer" da remoção de anexo da reserva era inalcançável e mirava a atividade errada (Média) — corrigido e retestado

**Onde estava:** dois problemas no mesmo caminho. `reservation-attachment.tsx` oferecia o desfazer
só no toast, que fica **fora** do diálogo de reserva: com o diálogo aberto, o Radix marca o toast
como `aria-hidden` e prende o foco, então nem teclado nem leitor de tela alcançam o botão (0
"Desfazer" na página). Além disso, a busca usava `travel_reservation` + id da reserva, mas o
domínio grava o anexo como `travel_reservation_file` + **fileId**
(`packages/domain/src/services/travel-reservations.ts`), então a atividade encontrada podia ser a
criação da reserva (desfazendo a reserva inteira) em vez da remoção do arquivo.

**Reproduzir:**

1. Abra uma reserva com PDF, remova o anexo pelo "x" e olhe o aviso "Anexo removido".
2. Tente alcançar "Desfazer" por Tab ou leitor de tela (o diálogo continua aberto).

**Esperado (2.3 e 7.11):** desfazer a remoção devolve o anexo, com a ação acessível por teclado.

**Obtido antes:** `Desfazer dentro do diálogo=0; na página=0`; o anexo não voltava e a prévia não
reaparecia.

**Evidência antes:** `fase-8/defeitos/11-anexo-desfazer-antes.png` (aviso sem ação alcançável) e o
log do fluxo.

**Correção:** o aviso perdeu a ação; o bloco de anexos ganhou o botão inline **"Desfazer remoção do
anexo"** (com o nome do arquivo ao lado), que busca `travel_reservation_file` pelo `fileId` e
invalida reservas e detalhe. O teste de `trip-reservations` ("envia e remove anexos") passou a exigir
o botão dentro do diálogo, a atividade real e o `POST /undo`; falhava antes e passa.

**Evidência depois:** `fase-8/reservas/04-anexo-pdf-1280.png` (anexo e prévia), o aviso "Anexo
restaurado" no log e a prévia de volta.

**Por que importa:** a promessa de desfazer existia, mas quem usa teclado/leitor não a alcançava, e
o alvo errado podia apagar a reserva em vez do anexo.

### QA-8-04 — "Desvincular" o diário não oferecia desfazer (Média) — corrigido e retestado

**Onde estava:** `apps/web/src/pages/travel/trip-overview.tsx` fazia o `PATCH` com `pageId: null` e
mostrava só "Nota desvinculada". O contrato 2.12 diz que o desfazer religa, e o domínio grava a
edição como `travel_trip_edit` (desfazível).

**Reproduzir:** em `/viagens/:id?aba=visao`, clique "Desvincular" no bloco "Diário".

**Esperado (2.12):** o aviso oferece desfazer e religa a mesma nota.

**Obtido antes:** o aviso não tinha ação (`Desfazer` = 0) e a nota ficava sem vínculo até religar à
mão (não há "ligar nota existente" na tela).

**Evidência antes:** `fase-8/defeitos/08-diario-sem-desfazer-antes.png`.

**Correção:** o aviso ganhou "Desfazer" (`undoDiaryUnlink` procura `travel_trip_edit` da viagem e
invalida o detalhe); teste em `trip-page.test.tsx` exige o botão e o `POST /undo` (falhava antes).
Chaves novas em `travel.overview` (`diaryUndo`, `diaryUndoAlt`, `diaryRelinked`).

**Evidência depois:** `fase-8/depois/06-diario-com-desfazer.png`, "Nota religada" e o link "Abrir o
diário" de volta.

**Por que importa:** o diário é a nota viva da viagem; desvincular sem volta é fácil de fazer por
engano.

### QA-8-05 — Trocar a capa não tinha desfazer (Baixa) — corrigido e retestado

**Onde estava:** `apps/web/src/pages/travel/trip-photos.tsx` mostrava "Capa alterada" sem ação; a
2.1 diz que trocar a capa é um `mutate` com desfazer, e o domínio grava `travel_cover` com o id da
viagem.

**Reproduzir:** na aba Fotos, use "Ações de Foto 2 → Usar como capa".

**Esperado:** o aviso oferece desfazer e devolve a capa anterior.

**Obtido antes:** nenhum "Desfazer" (`0`); a capa só voltava escolhendo outra foto.

**Evidência antes:** `fase-8/defeitos/06-capa-sem-desfazer-antes.png`.

**Correção:** `undoCoverChange(tripId)` procura `travel_cover` (`action=update`, `entityId=tripId`) e
o aviso ganhou a ação; teste de `trip-photos` cobre o `PUT /cover` e o `POST /undo` (falhava antes).

**Evidência depois:** `fase-8/depois/04-capa-com-desfazer.png` e "Capa anterior restaurada"; a API
confirma `coverFileId` da primeira foto.

**Por que importa:** a capa é o que a lista e a Início mostram; trocar por engano mudava duas telas
sem volta.

### QA-8-06 — As setas não navegavam na prévia da foto (Média) — corrigido e retestado

**Onde estava:** `PhotoPreview` em `trip-photos.tsx` só tinha os botões "Foto anterior"/"Próxima
foto"; o contrato 7.10 pede "prévia em diálogo com a navegação por teclado (setas)".

**Reproduzir:** abra uma foto da galeria e pressione →.

**Esperado:** a próxima foto aparece.

**Obtido antes:** o título continuava "Foto 1 de 2" depois de → e ←.

**Evidência antes:** `fase-8/defeitos/07-previa-setas-antes.png`.

**Correção:** `onKeyDown` no `DialogContent` trata ←/→ (com `preventDefault`, envolvendo o índice);
teste novo em `trip-photos` exige o título "Segunda" depois de → e "Primeira" depois de ← (falhava
antes).

**Evidência depois:** `fase-8/depois/05-previa-setas.png` ("Foto 2 de 2" no título) e
`fotos/03-previa-seta-1280.png`.

**Por que importa:** a prévia é o único jeito de ver a foto inteira; quem usa teclado ficava preso
na primeira.

### QA-8-07 — Em 360 px as quatro telas de Viagens rolavam 33 px na horizontal (Média) — corrigido e retestado

**Onde estava:** a navegação de Viagens (`TravelNav` em `travel-page.tsx`) é item de uma grade
(`grid gap-5`) e o `ul` rolável usa margens negativas (`-mx-4 px-4`); sem `min-w-0`, a coluna
mínima do `ul` esticava o documento para 393 px numa tela de 360. Só a fonte de Viagens tem essa
navegação em grade; as outras áreas usam bloco.

**Reproduzir:** abra `/viagens`, `/viagens/quero-conhecer`, `/viagens/por-onde-andei` e
`/viagens/modelos` em 360 px.

**Esperado (7.14 e 1280/360):** nada de rolagem lateral; a última aba aparece ao rolar a própria
lista.

**Obtido antes:** `scrollWidth − clientWidth = 33 px` nas quatro telas (a "Modelos" aparecia como
"Mode" e o conteúdo vazava à direita).

**Evidência antes:** `fase-8/defeitos/10-nav-360-antes.png` (lista em 360 com o canto cortado).

**Correção:** `min-w-0` no `<nav>`; teste em `travel-page.test.tsx` garante o `min-w-0` na
navegação e o `ul` como contêiner de rolagem (falhava antes).

**Evidência depois:** `fase-8/depois/08-lista-360.png`, `lista/07-lista-360.png`,
`globo/08-por-onde-andei-360.png`; 0 px nas quatro telas.

**Por que importa:** a barra horizontal tira o alinhamento e esconde o fim das abas no celular.

### QA-8-08 — O cartão de embarque colapsava a linha do voo com nome longo (Média) — corrigido e retestado

**Onde estava:** a rota do cartão da Início (`apps/web/src/pages/home/today-trip.tsx`) usava
`grid-cols-[auto_minmax(1.75rem,1fr)_auto]`; a coluna do destino (`auto`) crescia até o
max-content do nome da viagem, sobrando ~28 px para a linha tracejada. Com "Portugal em família:
Lisboa, Porto…" o trecho virava um traço de 28 px e o nome era cortado à direita.

**Reproduzir:** crie uma viagem com nome de 100–120 caracteres e uma reserva de voo (GRU → LIS);
abra `/` em 1280 px.

**Esperado (7.11, desenho aprovado):** GRU ———✈——— LIS, com o nome truncado sob o destino.

**Obtido antes:** `{"width":28,"height":52}` para a coluna do meio; a linha aparecia como um
traço no canto.

**Evidência antes:** `fase-8/defeitos/12-embarque-linha-antes.png`.

**Correção:** as colunas passaram a `[auto_minmax(1.75rem,1fr)_minmax(0,50%)]` (e
`[minmax(1.75rem,1fr)_minmax(0,55%)]` sem origem), limitando o bloco do destino; teste em
`today-trip.test.tsx` fixa o template da rota e o `min-w-0` do bloco (falhava antes).

**Evidência depois:** `fase-8/depois/07-embarque-nome-longo.png` e `inicio/01-embarque-antes-1280.png`
(linha de 297 px em 1280 e 83 px em 360).

**Por que importa:** o cartão é a vitrine da próxima viagem; com nome longo (permitido, até 120) a
rota desaparecia.

### QA-8-09 — `Esc` com um aviso na tela fecha o aviso, não o diálogo (Baixa) — aberto

**Onde estava:** `packages/ui/src/components/toast.tsx` — o toast do Radix é uma camada dispensável;
enquanto ele está visível, o primeiro `Esc` é consumido por ele. Não é específico de Viagens.

**Reproduzir:** abra "Editar reserva", envie um anexo e pressione `Esc` uma vez.

**Esperado:** o diálogo fecha.

**Obtido:** o diálogo continua aberto; o segundo `Esc` fecha. Sem aviso na tela, o primeiro `Esc`
fecha normalmente.

**Evidência antes:** `fase-8/defeitos/09-esc-aviso-antes.png` (diálogo aberto depois do primeiro
`Esc`); o log do fluxo registra `aberto=true; segundo Escape fechou=true`.

**Por que importa:** é um atalho universal de cancelar; o usuário precisa de dois. A correção é no
componente de toast (fora dos arquivos desta pista): opções são abrir mão do `Esc` no toast ou
fechar o diálogo de baixo quando o toast for o alvo.

### QA-8-10 — "Por onde andei" não abre o cartão do lugar para o pino solto (Baixa) — aberto

**Onde estava:** `apps/web/src/pages/travel/globe/visited-page.tsx` — o `onPick` só guarda o pino;
não há `GlobePlaceCard`. O contrato 7.8 lista o pino solto e o cartão do lugar (com "Criar viagem
para cá", "Adicionar a Quero conhecer" e "Marcar como visitado") nas duas telas do globo.

**Reproduzir:** em `/viagens/por-onde-andei`, foque o globo, mova com as setas e pressione Enter.

**Esperado:** o pino é anunciado ("Pino em …") e o cartão abre com as ações.

**Obtido:** o pino é anunciado (`Pino em 4°, 8°.`) mas o cartão não existe; só o marcador. Em
"Quero conhecer" o mesmo gesto abre o cartão completo.

**Evidência:** `fase-8/globo/05-pino-teclado-1280.png` (sem cartão) e
`06-pino-teclado-quero-conhecer-1280.png` (com cartão).

**Por que não corrigi:** exige decidir o que o cartão faz nessa tela (o lugar já é visitado? cria um
novo?) e é uma funcionalidade, não um ajuste; fica registrado para a próxima rodada.

### QA-8-11 — O cartão de embarque ocupa 768 px de largura, e o protótipo previa 460 px (Cosmética) — aberto

**Onde estava:** `today-trip.tsx` não limita a largura do cartão; o `NOTAS.md` do protótipo
aprovado registra "largura máxima 460 px (o palco largo)" e capa 480/170. Em 1280 o cartão mede
**768×582 px** e a capa 766×271, empurrando o rodapé do cartão para baixo da dobra (800 px).

**Reproduzir:** abra `/` com uma viagem futura em 1280×800.

**Esperado:** o cartão na largura do desenho aprovado (460 px), com a capa em 480/170.

**Obtido:** o cartão ocupa a coluna inteira; a primeira captura de viewport mostra só o topo da
capa.

**Evidência:** `fase-8/inicio/02-inicio-antes-1280.png` (viewport) e
`01-embarque-antes-1280.png` (cartão inteiro, 768 px).

**Por que não tratei como defeito:** o e2e e a baseline de 1280 foram aprovados com essa largura e o
contrato 7.11 não repete a medida; registro a divergência para o dono decidir entre a baseline e o
protótipo.

## Papéis numa cúpula de dois usuários — o que deu para testar

O app é de um usuário só nesta fase (ADR 0014: até a 13.5 o uso real é de uma pessoa) e a sessão
não oferece troca de usuário: o menu "Sessão" só tem "Bloquear agora" e "Sair". Não existe rota
pública para criar o segundo usuário; a matriz 404/403 do contrato é exercitada com **usuário
sintético no mesmo banco, sem sessão**, pelos testes de rota — rodei
`apps/server/src/routes/travel-security.test.ts` (+ `travel-integration`) e os **18 testes passam**,
incluindo `viewer` escrevendo, `editor` apagando a viagem e membro removido voltando a 404.

No navegador foi possível conferir: a cúpula "Casa" aparece no bloco "Cúpula" com "Você — Dono"; as
ações de dono (Cancelar/Excluir viagem, "Compartilhar no globo") aparecem para o dono; a companheira
ligada (Helena) aparece no detalhe da pessoa e a viagem não cria interação (0 explícitas). O que
**não** deu para dirigir no Chrome: entrar como editor ou leitor e ver as ações proibidas
desaparecerem — isso depende de login multi-usuário, que só chega na 13.5. Evidência:
`fase-8/papeis/01-cupula-membros-1280.png`.

## O que funcionou bem

- **Criação e lista:** o atalho `V`, o formulário com paradas e o nome de 120 caracteres; a lista em
  cartões com status, destino, datas, dias e anel da mala; o sonho em seção própria; o filtro por
  status/cúpula/área/tag/ano e a ordenação; o foco visível (2 px) e as setas/Home/End na seção.
- **Roteiro:** arrastar nativo e o menu "Mover para…" equivalente por teclado, com anúncio
  `aria-live` ("Item movido para 05/03/2027, posição 2 de 2.") e desfazer; "Sem dia" aparece com a
  explicação e o aviso na Visão geral.
- **Reservas:** campos por tipo, os dois fusos na lista (22:40 no lugar · 19:40 para você), o item
  derivado no roteiro e na agenda, o pagamento com conta e conversão, o selo e a leitura no
  Finanças.
- **Dinheiro:** taxa manual preservada, troca de moeda recalculando gasto e lançamento, cotação de
  outro dia avisada, orçamento por categoria e "quem pagou".
- **Checklists:** marcar por Espaço, progresso do servidor, item vira tarefa com link.
- **Globo:** busca só no Enter, cartão com as três ações, pino por teclado, países visitados em
  água-marinha com contagem em texto, rotação parada por `prefers-reduced-motion`, fallback legível
  sem WebGL e modo contornos com "Abrir no mapa" quando a rede está desligada.
- **Início:** contagem com texto equivalente ("Faltam 100 dias…"), "Dia 3 de 7" com o roteiro do
  dia, lugar sorteado e "Planejar viagem".
- **Diário:** 7 cabeçalhos "Dia N — data" criados pelo modelo, autosave, desvincular e religar.
- **Responsivo e temas:** 1280/1024/768/360 sem rolagem lateral nas telas de Viagens e na Início,
  claro e escuro coerentes.

## Problemas visuais observados nas capturas

- **Toasts empilhados:** nos fluxos que encadeiam ações rápidas, até 4 avisos cobrem o rodapé em
  360 (`roteiro/11-roteiro-360.png` da rodada anterior). É artefato do roteiro (cada ação abre um
  aviso por 5 s), não do app; o fluxo final fecha os avisos antes das capturas.
- **Captura de viewport:** as primeiras capturas da Início só mostram o topo da capa; o fluxo final
  passou a capturar o cartão inteiro (`inicio/01-…`, `03-…`, `06-…`).
- **Capa ausente:** o cartão sem capa fica com o véu água-marinha vazio (não há imagem), como no
  protótipo sem foto; o "LIS/GRU" e a contagem continuam legíveis.

## O que não foi possível testar

- **Leitor de tela real (NVDA/VoiceOver):** a conferência foi por árvore ARIA, papéis, nomes, ordem
  de foco e `aria-live`, uma árvore por captura de 1280.
- **Firefox, Edge e Safari:** só o Chrome instalado.
- **Editor e leitor numa cúpula de dois usuários no navegador:** ver a seção de papéis; a matriz é
  coberta pelos testes de rota (18 verdes).
- **Sino de reserva no navegador:** o horizonte roda de hora em hora e não esperei a execução; o
  toque e o texto do bloco "Sino" foram conferidos, mas o aviso entregue e o clique não. O e2e não
  cobre o sino de Viagens.
- **Tiles reais do OpenFreeMap e Nominatim:** proibidos (decisão 19); o globo usou o estilo vazio e
  os lugares falsos do e2e. O zip real de tiles/glifos/sprites fica para o e2e/E2E real.
- **Sobreposição de 4 avisos e o `Esc`:** o comportamento do QA-8-09 foi medido, mas a correção
  fica no componente de toast, fora desta pista.
- **Desfazer de todas as escritas:** foram exercitados os desfazer de roteiro (mover e apagar),
  "Sem dia" por encurtamento, exclusão de viagem, gasto, reserva paga/apagar, checklist/item,
  anexo, capa, foto e diário. **Não** foram exercitados nesta rodada: criação de viagem, item e
  reserva, cancelar/descancelar a viagem, companheiros, orçamento e as edições de modelo — a tela
  não oferece ação de desfazer para alguns deles (o domínio registra `travel_trip_edit` com
  retrato).
- **Tela `/viagens/modelos`:** só foi usada indiretamente (criar checklist a partir do modelo);
  criar/renomear/reordenar/apagar modelo com desfazer não foi dirigido além do que o e2e cobre.

## Observações de instrumentação

- **Instâncias:** `20261123-000725-agoqdr` serviu o `apps/web/dist` de 00:13 (prova "antes");
  `20261123-011621-qmfiod-fix` serviu o build temporário com as correções (rodada final). As duas
  usaram os fakes, dados em `%TEMP%` e portas 4460/4461. O `doctor` da skill não vale para a
  instância de build temporário (ele confere o `dist` do repositório); a conferência foi o `asset`
  servido (`index-BnX3vj4G.js`) e o `GET /api/v1/status`.
- **Build:** `apps/web/dist` está desatualizado em relação às correções desta rodada (build de
  00:13; as correções são de 00:47–01:16). É preciso um `npm run build` do orquestrador antes de
  mesclar/e2e — o QA não roda build.
- **fake-api infiel (fora desta pista):** `apps/web/src/test/fake-api.ts` registra atividades com
  tipos que o domínio não grava — `travel_checklist` (real: `travel_checklist_apply`),
  `travel_trip` nas edições (real: `travel_trip_edit`) e `travel_reservation` nos anexos com o id
  da reserva (real: `travel_reservation_file` com o `fileId`), e não registra a troca de capa
  (`travel_cover`). Foi o que escondeu o QA-8-02/03/05 dos testes de tela. Não editei o `fake-api`
  (arquivo da pista F1) — os testes desta rodada semeiam a atividade real com `api.log(...)` antes
  do desfazer; a fake deve ser corrigida pela dona.
- **Driver fora do repo:** `%TEMP%\opencode\qa8\*.mjs`, sem entrada em `scripts/flows/`; o servidor
  temporário é `server-fakes-temp.ts` + `launch-temp.mjs` e o build em `%TEMP%\…\dist-fix`.
- **Tema:** preferência persistida; os fluxos pedem `PATCH /settings { theme }` antes das capturas
  claras/escuros.
- **Fakes:** cotação (série de 19–21/11/2026, 6,12 para EUR), lugares (Sintra/Lisboa) e mapa
  (estilo vazio). Por isso a cotação de uma reserva de 2027 é marcada "de outro dia" (21/11) e o
  globo desenha só os contornos + pinos/arcos do app.

## Situação das verificações do repositório

- `npx vitest run apps/web/src/pages/travel apps/web/src/pages/home/today-trip.test.tsx`:
  **19 arquivos, 117 testes verdes**, incluindo os testes novos de lugar do globo, desfazer da
  checklist/item, desfazer do anexo, desfazer do diário, desfazer da capa, setas da prévia,
  navegação em 360 e rota do cartão de embarque.
- `npx vitest run apps/server/src/routes/travel-security.test.ts apps/server/src/routes/travel-integration.test.ts`:
  **2 arquivos, 18 testes verdes** (matriz 404/403 com usuário sintético e nada ao Google).
- `npm run typecheck`: limpo (`tsconfig.json`, `tsconfig.web.json` e `e2e/tsconfig.json`).
- `NODE_OPTIONS=--max-old-space-size=8192 npm run lint`: limpo (`eslint .` + `prettier --check .`).
- Build de verificação (fora de `apps/web/dist`): `vite build --outDir %TEMP%\…\dist-fix`,
  **1,5 s**; é o que a instância final serviu.
- `npm run e2e` / suíte inteira: não rodados (regra da fase). Os specs de Viagens não foram
  rodados nesta rodada porque o `dist` do repositório não tem as correções.

## Arquivos criados ou alterados

- `docs/qa/fase-8.md` (este arquivo) e `docs/qa/fase-8/**` (116 PNGs).
- `apps/web/src/pages/travel/globe/globe-place-card.tsx` e `place-search.test.tsx` — QA-8-01.
- `apps/web/src/pages/travel/trip-checklists.tsx` e `.test.tsx` — QA-8-02.
- `apps/web/src/pages/travel/reservation-attachment.tsx` e `trip-reservations.test.tsx` — QA-8-03.
- `apps/web/src/pages/travel/trip-overview.tsx` e `trip-page.test.tsx` — QA-8-04.
- `apps/web/src/pages/travel/trip-photos.tsx` e `.test.tsx` — QA-8-05 e QA-8-06.
- `apps/web/src/pages/travel/travel-page.tsx` e `.test.tsx` — QA-8-07.
- `apps/web/src/pages/home/today-trip.tsx` e `.test.tsx` — QA-8-08.
- `packages/i18n/src/locales/pt-BR.ts` — chaves de desfazer do diário, do anexo e da capa (bloco
  `travel.*`).
- Fora do repositório: `%TEMP%\opencode\qa8\` (driver, harness do servidor com fakes, build
  temporário, sondas). As pastas temporárias de dados foram apagadas no `cleanup`; a evidência
  completa ficou em `.claude/skills/verify-cupula/evidence/` (gitignored).

## Sugestões para a próxima rodada

1. **Corrigir o `fake-api`** (F1) para os quatro tipos de atividade reais; sem isso os testes de
   tela continuam cegos para desfazer de checklist, edição de viagem, anexo e capa.
2. **`Esc` com toast** no componente de toast (QA-8-09), para o primeiro `Esc` fechar o diálogo.
3. **Cartão do lugar em "Por onde andei"** (QA-8-10), decidindo o efeito do "Marcar como visitado"
   para um pino solto.
4. **Largura do cartão de embarque** (QA-8-11): alinhar a implementação ao protótipo (460 px) ou
   atualizar o `NOTAS.md` e a baseline.
5. **Sino** de reserva no navegador (horizonte horário) e **papéis** editor/leitor quando houver
   login multi-usuário na 13.5.
6. **E2E** de Viagens depois do `npm run build` do orquestrador; a baseline de 1280 pode mudar se a
   largura do cartão for ajustada.

## Status depois das correções

Data: 23/11/2026. Base: `bfc7b56` + as correções desta rodada. O roteiro final
(`20261123-011621-qmfiod-fix`) rodou sobre o build da árvore corrigida, com os fakes; os onze fluxos
terminaram com zero erro de console/CSP/pageerror fora os 409 deliberados e zero requisição externa.

| Achado  | Severidade | Estado    | Correção / evidência                                                                                                                                                                                                  |
| ------- | ---------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QA-8-01 | Alta       | Corrigido | O cartão do globo reinicia o estado quando o lugar muda; teste novo em `place-search` falhava e passa. No Chrome, Lisboa é marcada como visitada e Sintra continua em Quero conhecer (`fase-8/depois/01-…` e `02-…`). |
| QA-8-02 | Média      | Corrigido | As buscas de desfazer usam `travel_checklist_apply`; testes de checklist e item falhavam e passam. No Chrome, "Desfazer" restaura a checklist (`depois/03-…`).                                                        |
| QA-8-03 | Média      | Corrigido | A ação virou botão inline "Desfazer remoção do anexo" dentro do diálogo e procura `travel_reservation_file` pelo `fileId`; teste de anexos falhava e passa. No Chrome, o PDF volta (`reservas/04-…`).                 |
| QA-8-04 | Média      | Corrigido | O aviso do diário ganhou "Desfazer" com `travel_trip_edit`; teste de `trip-page` falhava e passa. No Chrome, "Nota religada" e o link voltam (`depois/06-…`).                                                         |
| QA-8-05 | Baixa      | Corrigido | O aviso da capa ganhou "Desfazer" com `travel_cover`; teste falhava e passa. No Chrome, a capa anterior volta (`depois/04-…`).                                                                                        |
| QA-8-06 | Média      | Corrigido | ←/→ no `DialogContent` da prévia; teste novo falhava e passa. No Chrome, a seta troca para "Foto 2 de 2" (`depois/05-…`).                                                                                             |
| QA-8-07 | Média      | Corrigido | `min-w-0` na navegação; teste novo garante o contrato. No Chrome, 0 px de rolagem nas quatro telas em 360 (`depois/08-…`).                                                                                            |
| QA-8-08 | Média      | Corrigido | A rota do cartão limita a coluna do destino (`minmax(0,50%)`/`55%`); teste novo fixa o template. No Chrome, a linha tem 297 px e o nome trunca (`depois/07-…`).                                                       |
| QA-8-09 | Baixa      | Aberto    | `Esc` com aviso na tela: o toast consome o primeiro; correção no `packages/ui` (fora da pista). Evidência `defeitos/09-…`.                                                                                            |
| QA-8-10 | Baixa      | Aberto    | "Por onde andei" sem cartão para o pino solto; contrato 7.8 pede o cartão nas duas telas. Evidência `globo/05-…` e `06-…`.                                                                                            |
| QA-8-11 | Cosmética  | Aberto    | Cartão de embarque com 768 px em vez dos 460 do protótipo; baseline aprovada mantém. Evidência `inicio/01-…`.                                                                                                         |

**Veredito:** os oito defeitos de código foram corrigidos e cobertos por teste, com reteste no
Chrome sobre o build corrigido; nenhum crítico, alto ou médio de produto ficou aberto. Restam dois
achados baixos e um cosmético, todos fora do caminho principal (toast global, cartão do pino em "Por
onde andei" e largura do cartão de embarque), além das limitações de sempre: leitor de tela real,
outros navegadores, papéis editor/leitor no navegador (multi-usuário só na 13.5), sino de reserva no
horário e os tiles/lugares reais (proibidos por teste). O `apps/web/dist` precisa ser regravado pelo
orquestrador antes do e2e.
