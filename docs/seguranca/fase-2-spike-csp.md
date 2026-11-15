# Spike P1 — o `<style>` do FullCalendar 6.1.22 e a CSP da fase 2

Data: 15/11/2026. Tarefa D1 da fase 2 (contrato `docs/contratos/fase-2.md`, seções 6.5, 7.2, 7.3,
7.4, 7.6 e 9.4). Decisão do dono: a opção 1 (hash na CSP, `style-src 'self' 'sha256-…'` no app
inteiro), sem `'unsafe-inline'` em `style-src`.

Este relatório registra **o texto final da CSP**, o que foi medido, e o que a medição mudou em
relação ao que o contrato supunha.

## 1. Resumo em uma página

1. O FullCalendar 6.1.22 **não publica CSS** (nenhum `.css` em `exports`, nenhum campo `style`).
   Ele injeta **um único** `<style data-fullcalendar>` na primeira montagem.
2. Esse elemento nasce **vazio** (`textContent` com 0 caracteres). O CSS **não** vai no texto:
   são **249 regras** inseridas por `sheet.insertRule` (CSSOM), vindas dos cinco pacotes.
3. Como a CSP confere o **texto do elemento**, o hash que autoriza o calendário é o SHA-256 da
   **string vazia** — `sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=` — e **não** o hash do
   CSS. O hash do texto das regras foi testado e **é bloqueado** (ver seção 4).
4. Com a CSP antiga (`style-src 'self'`), o Chrome bloqueia o elemento, o FullCalendar não
   consegue inserir regra nenhuma e o calendário aparece **sem estilo** (evidência na seção 3).
   Com o hash do vazio, as 249 regras entram e a grade fica estilizada; **nenhuma diretiva
   afrouxou** — só o hash entrou em `style-src`.
5. O estado do texto é estável: é sempre vazio. As **regras** são idênticas entre duas builds
   independentes e entre montagens/visões (a remontagem reaproveita o elemento, sem duplicar
   regra: continua 249).
6. Cores: saem de `var(--fc-*)` (50 das 249 regras). Só **2** regras têm cor literal e são os dois
   blocos `:root` que **definem** as variáveis. O FullCalendar usa `style=""` apenas para
   geometria (top/left/width/height); nenhum `style=""` de evento traz cor.
7. Teclado: os eventos viram `<a tabindex="0">` (alcançáveis por `Tab`), **sem** `role`, **sem**
   `aria-label` — o nome lido é o texto solto ("9a Dentista"). As células são `role="gridcell"`
   **sem** `tabindex` (nenhuma navegação por setas), a tabela é `role="grid"` sem
   `aria-rowcount`/`aria-colcount`, e não há `aria-live`. A grade do FullCalendar **não** atende
   7.6 sozinha: a visão de agenda e a navegação por teclado continuam sendo nossas (D2).
8. Uma diretiva a mais aparece no console: `font-src 'self'` bloqueia a fonte de ícones embutida
   em `data:` (`@font-face` da `fcicons`). Nenhum ícone é desenhado com ela na configuração sem
   barra do FullCalendar (a barra é nossa), então nada quebra — mas está registrado.

## 2. Como foi medido

- **Chrome real** (o navegador do app): página servida por um servidor local com a CSP escolhida
  no cabeçalho, montando o adaptador de verdade (`CalendarSurface`) empacotado com esbuild em
  duas builds independentes. Cada variante de CSP foi carregada e medida por `getComputedStyle`,
  `document.querySelectorAll` e leitura de `sheet.cssRules`. Testado em 15/11/2026.
- **jsdom** (Vitest): é a prova automatizada de estabilidade que fica no repositório
  (`apps/web/src/pages/calendar/fullcalendar-adapter.test.tsx`). O jsdom reproduziu os mesmos
  números do Chrome (1 `<style>`, texto vazio, 249 regras) e é o que roda no CI.
- **`scripts/calendar-csp-hashes.mjs`**: mede de novo a partir dos pacotes instalados, mostra o
  hash e confere contra `apps/server/src/security.ts` (`--check`). `--per-package` abre um
  processo por conjunto de pacotes porque o estado de estilo do FullCalendar é de módulo.

A comparação de "texto idêntico" foi feita por hash do texto **das regras**:
`sha256-LEfBwuM0RW6HkaQwDRQf+6bAo6e9QK9ZMQIef/XXVig=` no Chrome nas **duas** builds; no jsdom o
mesmo conjunto dá outro hash (`sha256-d90shzxVogyOKxcw0poOafbVLih+nNwlnNcSMqYihPM=`) porque a
serialização de `cssText` é de cada motor — a comparação vale sempre dentro do mesmo motor, e foi
feita assim.

## 3. O que acontece com cada CSP (Chrome, 15/11/2026)

| CSP em `style-src`                             | `<style>.sheet` | Regras | Grade estilizada | Console                       |
| ---------------------------------------------- | --------------- | ------ | ---------------- | ----------------------------- |
| `'self'` (CSP da fase 0/1)                     | `null`          | 0      | não              | violação de estilo inline (1) |
| `'self' 'sha256-<hash do CSS das regras>'`     | `null`          | 0      | não              | violação de estilo inline (1) |
| `'self' 'sha256-47DEQ…'` (hash do texto vazio) | presente        | 249    | **sim**          | violação de `font-src` (1)    |
| `'self' 'unsafe-inline'` (opção 2, não usada)  | presente        | 249    | sim              | violação de `font-src` (1)    |
| `'none'`                                       | `null`          | 0      | não              | violação de estilo inline (1) |

Mensagem do Chrome na CSP antiga (traduzida do original): aplicar estilo inline viola
`style-src 'self'`; é preciso `'unsafe-inline'`, um hash
(`'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='`) ou um nonce.

Medidas de estilo com a CSP final: `border-top` da grade `0.754717px` (vem da folha), harness
`position: relative`, 3 eventos renderizados, 3 com `tabindex="0"`. Sem o hash: `0px`, harness
`static` — a folha não existe.

## 4. O ponto que o contrato não previa: o hash é do vazio

O contrato (6.5) fala em "gerar os hashes de build a partir dos **textos** injetados". Não há
texto injetado: o FullCalendar 6 insere regra a regra via CSSOM. Consequências, medidas:

- O hash do **texto do elemento** é o da string vazia. Ele é o que o Chrome aceita.
- O hash do **texto das regras** (`sha256-LEfBwuM0…`) **não** autoriza o elemento — testado: a
  folha continua `null`. Ou seja, não existe "hash do CSS do FullCalendar" possível nesta versão.
- O CSS chega por `insertRule`, que o Chrome **não** reavalia contra a CSP. O hash, na prática,
  autoriza um elemento vazio; as regras entram porque o motor não confere CSSOM.

Isso mantém a política fechada (sem `'unsafe-inline'`, sem `'nonce'`, sem `data:` novo), que é o
que o dono pediu, mas **não** é "hash do CSS": é um hash de um elemento vazio. Os riscos, para
quem decidir depois:

- **Dependência de comportamento do motor.** Um navegador que passe a conferir `insertRule`
  contra a CSP derrubaria o estilo do calendário em silêncio (o FullCalendar só registra
  `warnOnce`). Hoje o app é verificado no Chrome; Firefox e Edge seguem não testados (já constava
  em `PROGRESSO.md`).
- **Subir a versão do FullCalendar exige recalcular.** Se a 7.x distribuir CSS em arquivo, o
  elemento deixa de existir e o hash do vazio vira ruído (ou pior, o CSS externo passa a vir de
  `link`, que `'self'` já cobre). `scripts/calendar-csp-hashes.mjs --check` e o teste S14 falham
  quando isso acontecer.
- **Alternativa mais limpa, para uma fase futura:** extrair o CSS do FullCalendar para um arquivo
  do app (servido por `'self'`) e desligar a injeção. Aí a CSP não precisa de hash nenhum e some
  a dependência do CSSOM. Custa um arquivo gerado e a manutenção dele; não foi feito aqui porque
  o escopo da D1 é medir e decidir o texto da CSP.

## 5. Texto final da CSP (decidido)

```
default-src 'self'; script-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

- Única diferença em relação à fase 0/1: o hash em `style-src`. `style-src-attr 'unsafe-inline'`
  continua (o FullCalendar posiciona evento e célula por `style=""`; nenhum desses atributos traz
  cor).
- Onde mora: `apps/server/src/security.ts` (`CALENDAR_STYLE_HASH`, `CALENDAR_STYLE_HASHES`,
  `CONTENT_SECURITY_POLICY`), aplicado a **todas** as respostas de documento e de API pelo
  middleware já existente. Não há CSP só para o calendário.
- Afirmado por teste: S14 em `apps/server/src/security.test.ts` (texto exato, hash igual ao
  SHA-256 da string vazia, um único hash, nada de `unsafe-inline` em `style-src`) e, do lado do
  front, o teste do adaptador confere o hash do elemento que o FullCalendar realmente injeta
  contra o literal publicado no servidor.
- Recalcular depois de subir a versão: `node scripts/calendar-csp-hashes.mjs --check`.

## 6. `<style>` por pacote e conteúdo

Nenhum pacote injeta `<style>` próprio: existe **um** elemento na página. O que cada pacote
acrescenta são regras nele (medido com `daygrid` como base, que é o mínimo para renderizar):

| Pacotes                   | Regras  | com `var(--fc-` | cor literal | `data:` |
| ------------------------- | ------- | --------------- | ----------- | ------- |
| `daygrid` (com o núcleo)  | 158     | 28              | 1           | 1       |
| `daygrid` + `timegrid`    | 226     | 44              | 1           | 1       |
| `daygrid` + `list`        | 181     | 34              | 2           | 1       |
| `daygrid` + `interaction` | 158     | 28              | 1           | 1       |
| **os cinco do app**       | **249** | **50**          | **2**       | **1**   |

Ou seja: `timegrid` soma 68 regras, `list` soma 23, `interaction` soma 0 (só liga gestos).

- **Cores por variável, não por `style=""`.** As duas regras com cor literal são os blocos
  `:root` que definem `--fc-page-bg-color`, `--fc-border-color`, `--fc-event-bg-color` etc. O
  app sobrescreve essas variáveis com tokens (D2); nada de `#RRGGBB` no dado nem por evento.
- **`style=""`** aparece só em geometria (`top`, `left`, `width`, `height`) e no
  `background-color: transparent` que o adaptador pede de propósito (7.3). `style-src-attr
'unsafe-inline'` já cobre isso desde a fase 0.
- **`data:`**: um único `@font-face` (`fcicons`). É o que gera a violação de `font-src 'self'` no
  console. Não é usado na configuração sem barra de ferramentas do FullCalendar; se um dia for,
  a decisão volta ao dono (permitir `data:` em `font-src`, o que este relatório **não**
  recomenda).

## 7. Teclado e leitor de tela (o que a grade do FullCalendar entrega)

Medido na montagem de mês, com `editable` e `selectable`:

- **Eventos:** `<a tabindex="0" class="fc-event …">`, sem `role`, sem `aria-label`. Chega-se por
  `Tab`, mas o nome acessível é o texto solto ("9a Dentista") e não há anúncio de fonte/tipo.
- **Células:** `<td role="gridcell">` (42 no mês em 6 semanas), **nenhuma** com `tabindex` — sem
  navegação por setas, `Home`/`End`, `PageUp`/`PageDown`.
- **Tabela:** `role="grid"` sem `aria-rowcount`/`aria-colcount`.
- **Anúncio:** nenhuma região `aria-live`.
- **Conclusão do contrato (7.6) continua valendo:** a visão de agenda é a visão acessível
  oficial, e a grade (mês/semana/dia) precisa da navegação e dos rótulos **nossos** por cima do
  FullCalendar (D2/D3). O adaptador já entrega o que a tela precisa para isso: a ocorrência volta
  por inteiro (`fromEventInput`), com paleta e ícone para o chip — a cor nunca é o único
  indicador.

## 8. O que o adaptador faz (e não faz)

`apps/web/src/pages/calendar/fullcalendar-adapter.tsx`:

- `toEventInput(occurrence)` / `toEventInputs(items)`: `id = kind:id:occurrenceAt` (a ocorrência é
  a chave), `start`/`end` como `Date` (UTC) ou **data local** `AAAA-MM-DD` no fuso do evento
  quando é dia inteiro (é o que evita o evento "andar um dia" em UTC−3), `allDay`,
  `backgroundColor: 'transparent'`, classes por fonte e por paleta, e `extendedProps.agenda` com
  paleta, ícone, `navigable` e `sourceId`.
- `parseOccurrenceEventId` / `fromEventInput`: volta para `{ kind, id, occurrenceAt }`, sem lançar
  em id estranho.
- `feedWindow(datesSet)`: a janela visível em UTC ms, pronta para `GET /agenda/feed`.
- `CalendarSurface`: a superfície mínima (views, `datesSet`, `eventClick`, `eventDrop`,
  `eventResize`, `select`), que **só repassa dados**. Nenhuma chamada de API, nenhum
  `fetch` — há teste com espião em `fetch` confirmando zero chamadas.
- `localDay(instant, timeZone)`: dia local com `Intl`, com cache por fuso e queda para UTC se o
  fuso não existir nesta máquina (6.2).

## 9. Arquivos da D1

| Arquivo                                                     | Papel                                                                       |
| ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| `apps/web/src/pages/calendar/fullcalendar-adapter.tsx`      | adaptador `AgendaOccurrence` ⇄ `EventInput` e superfície mínima             |
| `apps/web/src/pages/calendar/fullcalendar-adapter.test.tsx` | 12 testes: tradução, dia inteiro/fuso, sem API, spike do `<style>` (S14)    |
| `scripts/calendar-csp-hashes.mjs`                           | mede o `<style>` e o hash a partir dos pacotes; `--check` e `--per-package` |
| `apps/server/src/security.ts`                               | hash + CSP final                                                            |
| `apps/server/src/security.test.ts`                          | S14: CSP final afirmada por teste                                           |
| `docs/seguranca/fase-2-spike-csp.md`                        | este relatório                                                              |

## 10. Verificações

- `node scripts/calendar-csp-hashes.mjs --per-package`: 1 `<style>`, 0 caracteres, 249 regras,
  hash do vazio `sha256-47DEQ…`, 249 regras também depois de remontar.
- Chrome real: as cinco variantes de CSP medidas (seção 3), com o texto final do app aplicado.
- `npx vitest run apps/web/src/pages/calendar/fullcalendar-adapter.test.tsx`: 12 testes verdes.
- `npx vitest run apps/server/src/security.test.ts`: 58 testes verdes (S14 incluído).
