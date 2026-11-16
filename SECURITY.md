# Segurança da Cúpula

A Cúpula guarda finanças, dados de outras pessoas, documentos e diário. O objetivo é que esses dados só sejam lidos por quem sabe a senha mestra, neste computador.

Referências: OWASP ASVS nível 2 e OWASP Top 10, adaptados a um app local de um usuário. Os detalhes de implementação estão em `docs/arquitetura.md`.

## O que protegemos

- Banco de dados (todo o conteúdo).
- Arquivos anexados.
- Tokens de integrações (Google) e chave de API da Anthropic.
- Backups.

## De quem

| Adversário                                   | Exemplo                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| Site malicioso aberto no mesmo navegador     | página que dispara requisições para `localhost`                          |
| Conteúdo hostil que entra no app             | texto colado, arquivo enviado, e-mail importado, página resumida pela IA |
| Quem obtém o disco ou o computador desligado | roubo do notebook, descarte do HD, cópia da pasta de dados               |
| Outro programa neste computador              | processo que tenta conversar com a porta local                           |
| Outro serviço local que você visita          | servidor de desenvolvimento ou app em `127.0.0.1:<outra porta>`          |
| Dependência comprometida                     | pacote npm malicioso                                                     |

## Ameaças e defesas

| Ameaça                           | Defesa                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSRF e DNS rebinding             | servidor só em `127.0.0.1`, atendendo só pelo nome `cupula.localhost:<porta>` (`127.0.0.1` e `localhost` só recebem `308` para ele); `Origin` obrigatório e conferido em alterações; `Sec-Fetch-Site` diferente de `same-origin`/`none` recusado na API; cabeçalho próprio obrigatório; cookie `SameSite=Strict`; sem CORS                                                                                                                                                            |
| XSS por conteúdo de nota         | o documento do editor é JSON com vocabulário fechado de nós e marcas, validado inteiro no servidor a cada gravação (tamanho e profundidade limitados); links só `http`, `https`, `mailto` ou caminho interno; colagem passa pelo DOMPurify; nomes e títulos exibidos com isolamento bidirecional; exportação `.md` sem HTML cru; CSP sem script inline e sem `eval`; React escapa por padrão                                                                                          |
| Arquivo malicioso                | tipo decidido pelos magic bytes; nome gerado pelo servidor; limite de tamanho (50 MiB por arquivo, 200 anexos por nota); resposta com `nosniff` e CSP `sandbox`; SVG, HTML e poliglotas só como download; só PDF pode abrir em moldura, e só dentro do próprio app; arquivos nunca são executados                                                                                                                                                                                     |
| Path traversal                   | o armazenamento só aceita ids gerados pelo servidor e confere o caminho final                                                                                                                                                                                                                                                                                                                                                                                                         |
| Injeção de SQL                   | consultas parametrizadas; identificadores validados contra lista conhecida; entrada de busca tratada antes do FTS                                                                                                                                                                                                                                                                                                                                                                     |
| Leitura do disco                 | banco inteiro criptografado (SQLCipher); anexos em AES-256-GCM; chave derivada da senha com Argon2id; chaves só na memória                                                                                                                                                                                                                                                                                                                                                            |
| Adivinhação da senha             | Argon2id caro; recuo exponencial a partir da 5ª falha; mensagem de erro única; cada falha e cada espera vão para o log (`warn`, com `requestId` e contagem, sem senha)                                                                                                                                                                                                                                                                                                                |
| Sequestro de sessão              | cookie `__Host-cupula_session` (`HttpOnly`, `Secure`, `SameSite=Strict`, sem `Domain`) no nome próprio `cupula.localhost`, que não vaza para outros serviços em `127.0.0.1`/`localhost`; banco guarda só o hash do token; expiração absoluta; bloqueio por inatividade decidido pelo servidor (consultas automáticas, marcadas com `X-Cupula-Background: 1`, não renovam a sessão)                                                                                                    |
| Abuso de uma sessão aberta       | trocar a pasta de backup e exportar em claro exigem a senha mestra na mesma requisição, com o limite de tentativas do login; a pasta de backup só aceita caminho local absoluto (sem rede, `\\?\`, `..` ou nome de dispositivo)                                                                                                                                                                                                                                                       |
| Prompt injection no agente de IA | conteúdo recuperado é marcado como dado e nunca como instrução; ferramentas com mínimo privilégio; confirmação humana para ações destrutivas ou que enviem dados para fora; limite de custo; tudo no log                                                                                                                                                                                                                                                                              |
| Vazamento para a IA              | interruptor por módulo; envio só do trecho necessário; registro do que foi enviado; modo sem IA                                                                                                                                                                                                                                                                                                                                                                                       |
| Vazamento por log ou erro        | logs sem conteúdo sensível; respostas de erro sem stack trace                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Cadeia de suprimentos            | lockfile; versões fixas; scripts de instalação bloqueados (`ignore-scripts=true` no `.npmrc`, conferido no CI); ações do CI fixadas por SHA de commit; `npm audit` e verificação de licenças no CI; poucas dependências; sem telemetria                                                                                                                                                                                                                                               |
| Regra de repetição hostil        | gramática fechada em `packages/contracts/src/rrule.ts`, usada pela rota e pelo domínio: alfabeto restrito, lista fechada de partes, `COUNT` ≤ 500, `COUNT` e `UNTIL` juntos recusados, `UNTIL` entre hoje − 5 anos e hoje + 50 anos; parser roda uma vez, na escrita, e o texto gravado é canônico; expansão com teto de 400 ocorrências e 1 000 iterações por série e janela de 62 dias por consulta; regra corrompida no banco é pulada com `warn` só com o id, sem derrubar o feed |
| Fuso vindo do cliente            | formato (`/^[A-Za-z][A-Za-z0-9_+\-/]{1,63}$/`) e lista IANA de `Intl.supportedValuesOf('timeZone')`, montada uma vez no processo; nome fora da lista é `400` com mensagem genérica que não ecoa o valor; instantes chegam como inteiro ou `AAAA-MM-DD` validado, nunca `new Date(texto)`; fuso corrompido na leitura cai no fuso do usuário com `warn` sem o nome do evento                                                                                                           |
| Link do evento                   | `safeEventLink` aceita só `http`/`https`, sem usuário ou senha na URL, sem espaço, controle ou protocolo relativo; até 2 048 caracteres; a tela renderiza em `<a rel="noreferrer noopener" target="_blank">` com o `href` canônico, nunca em `iframe` nem em imagem                                                                                                                                                                                                                   |
| Item de outra área na nota       | `events.page_id`, `tasks.page_id` e `routines.page_id` são conferidos como do usuário e vivos (`404`); `GET /pages/:id/attached` filtra `user_id` além de `page_id`; a purga da nota desliga a ligação e não apaga o item                                                                                                                                                                                                                                                             |
| Corpo da API em tipo errado      | `contentTypeGuard` vale para **todo método com corpo** (`POST`, `PUT`, `PATCH` e `DELETE`); `text/plain` e formulário respondem `415` antes da rota, e o upload só aceita `multipart/form-data`                                                                                                                                                                                                                                                                                       |
| Perda de dados                   | backup diário verificado; backup antes de migração; restauração testada; a limpeza só apaga pasta com nome de carimbo, direto dentro da raiz de backups (caminho real) e que não seja ligação; a importação ignora `backups`, `jobs` e `sessions`                                                                                                                                                                                                                                     |

## Riscos aceitos

- Programa malicioso rodando com o seu usuário enquanto a Cúpula está aberta consegue ler a memória do processo. Nenhum app local resolve isso.
- Esquecer a senha mestra significa perder o acesso aos dados. Não há recuperação.
- A exportação completa gera arquivos em claro, a pedido (e com a senha mestra). Cabe a você guardar ou apagar essa pasta.
- O limite de tentativas de senha é global, não por cliente: um programa local, mesmo sem sessão, consegue errar a senha de propósito e atrasar o seu login (até 15 minutos por vez, renovável). Não expõe dados e fica dentro do risco aceito de processo local; as tentativas ficam no log do servidor. Apagar `auth-state.json` zera a espera.
- Excluir uma nota manda para a Lixeira (recuperável). "Excluir de vez", "Esvaziar lixeira" e a limpeza automática depois de 30 dias apagam de verdade: conteúdo, versões, vínculos, índice de busca, histórico e anexos que nenhuma outra nota usa. Os backups feitos antes continuam com o conteúdo até serem apagados pela rotação; a exportação feita antes, também, até você apagar a pasta.
- Itens que ainda não têm lixeira própria (tags, áreas, lembretes) continuam com exclusão lógica: o registro fica no banco, marcado como excluído.
- A prévia de PDF abre o visualizador do Chrome numa moldura sem o atributo `sandbox` (com ele, o Chrome não mostra o PDF). A resposta do PDF continua com CSP `sandbox` sem scripts e só pode ser emoldurada pelo próprio app; o risco que sobra é o do próprio visualizador de PDF do navegador.
- Um navegador que não trate `*.localhost` como loopback seguro não abre a Cúpula pelo nome canônico. Chrome foi conferido; Firefox e Edge seguem a mesma regra, mas não foram testados aqui.
- O hash do `<style>` vazio na CSP autoriza **qualquer** `<style>` vazio, não só o do FullCalendar (SEG-2-06, informativo). Hoje não há sink de HTML para criar o elemento e preenchê-lo por CSSOM sem executar script; com `script-src 'self'` e sem script inline, isso já significaria comprometimento da origem, quando a política de estilo deixa de ser a defesa relevante.
- O CSSOM do FullCalendar não é reavaliado pela CSP: as regras entram por `insertRule`. Montar CSS a partir de dado do usuário seria canal de injeção de estilo (ainda sem script e sem rede). Não há esse caminho hoje, e a regra é não montar CSS a partir de dado.
- SEG-2-01 (médio) foi corrigido no custo por série (avanço de `dtstart`) e ganhou orçamento de trabalho no provedor de eventos; o **orçamento agregado de iterações por consulta** segue não existindo. O que sobra é aceito: cada página do feed reexpande a janela, limitada por 62 dias, 400 séries varridas e 1 000 iterações por série.
- SEG-2-02 (médio) foi corrigido: cada série é expandida isolada e `UNTIL` antigo é série terminada, não regra inválida. O resíduo aceito é de disponibilidade — uma linha com regra corrompida deixa de aparecer no calendário até ser corrigida, com `warn` que leva só o id, nunca título, local ou texto da regra.
- `GET /events` descarta série já terminada em até 20 rodadas (`LIST_SCAN_ROUNDS`); num cofre em que quase toda série acabou, a lista pode devolver menos que o `limit`. A tela do calendário não usa essa rota (lê o feed).
- O texto novo da agenda é desenhado com isolamento bidi (`<bdi>`, `dir="auto"`) e a validação continua aceitando marcas de direção no dado (SEG-2-04 corrigido na exibição, não na escrita). O risco que sobra é de exportação ou tela futura que não use o mesmo cuidado.
- Trocar a senha não protege os backups antigos: cada um leva o `keystore.json` da época e abre com a senha que valia então.

## Política de conteúdo (CSP)

Documento da interface (a mesma para API, erro e 404):

```
default-src 'self'; script-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

É a CSP da fase 1 com **um** acréscimo: o hash SHA-256 da string vazia em `style-src`. Nada mais afrouxou. O texto exato vive em `apps/server/src/security.ts` (`CONTENT_SECURITY_POLICY`) e é afirmado por teste.

Por que o hash da string vazia:

- O FullCalendar 6.1.22 não publica arquivo CSS. Na montagem ele cria **um** `<style data-fullcalendar>` sem texto e insere as regras por `sheet.insertRule`; a CSP confere o texto do elemento, que é vazio, e não o texto das regras. O hash do conteúdo das regras não autorizaria o elemento.
- `style-src-attr 'unsafe-inline'` continua porque o FullCalendar posiciona evento e célula por `style=""` (só geometria, nenhum dado do usuário no atributo). `style-src` segue sem `unsafe-inline`.
- O adaptador remove do CSSOM o `@font-face` embutido dos ícones (`fcicons`, uma fonte em `data:application/x-font-ttf`), que `font-src 'self'` bloquearia. Sem essa regra a política não precisa aceitar `data:` em `font-src`, e os ícones do tema padrão não são usados (não há barra de ferramentas do FullCalendar).
- Subir a versão do FullCalendar exige recalcular: `scripts/calendar-csp-hashes.mjs --check` e o teste da CSP falham quando o elemento deixa de ser vazio.

Arquivo do usuário (exceto PDF) e exportação `.md`, sempre com `X-Frame-Options: DENY`:

```
sandbox; default-src 'none'; frame-ancestors 'none'
```

PDF, a única resposta que aceita moldura, com `X-Frame-Options: SAMEORIGIN`:

```
sandbox; default-src 'none'; frame-ancestors 'self'
```

O editor não injeta `<style>` (TipTap com `injectCSS: false`); um teste falha se algum aparecer. O calendário injeta **um** `<style>` vazio, coberto pelo hash, e nenhum outro.

## Segredos

- `.env` fica fora do git; `.env.example` não tem valores.
- Antes de cada commit, o hook versionado `.githooks/pre-commit` roda `node scripts/scan-secrets.mjs`: procura chaves privadas, chaves da Anthropic, tokens do GitHub, chaves da AWS, `client_secret` e senhas ou tokens em literal no que está em stage, e recusa `.env` real. Mostra arquivo e linha, nunca o valor. Se o `gitleaks` estiver instalado, roda `gitleaks protect --staged` também.
- Como o `.npmrc` bloqueia scripts de instalação, o hook não se ativa sozinho: depois de clonar, rode **uma vez** `npm run prepare` (faz `git config core.hooksPath .githooks`).
- No CI: a mesma varredura em todos os arquivos versionados e o `gitleaks` no histórico.

## Relatórios de auditoria

A cada fase, o agente de Segurança audita o código e registra os achados com severidade e correção em `docs/seguranca/fase-N.md`. Revisão de código e QA ficam em `docs/revisao/` e `docs/qa/`.

| Fase | Segurança                  | Revisão                  | QA                  | Medições                  |
| ---- | -------------------------- | ------------------------ | ------------------- | ------------------------- |
| 0    | `docs/seguranca/fase-0.md` | `docs/revisao/fase-0.md` | `docs/qa/fase-0.md` | —                         |
| 1    | `docs/seguranca/fase-1.md` | `docs/revisao/fase-1.md` | `docs/qa/fase-1.md` | `docs/medicoes/fase-1.md` |
| 2    | `docs/seguranca/fase-2.md` | `docs/revisao/fase-2.md` | `docs/qa/fase-2.md` | `docs/medicoes/fase-2.md` |

Da fase 2 também fazem parte o spike de CSP (`docs/seguranca/fase-2-spike-csp.md`), as decisões estruturais (`docs/adr/0009-series-excecoes-e-feed-por-provedores.md` e `docs/adr/0010-rotina-evento-e-habito.md`) e o contrato (`docs/contratos/fase-2.md`).
