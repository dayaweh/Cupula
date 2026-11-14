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

| Ameaça                           | Defesa                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSRF e DNS rebinding             | servidor só em `127.0.0.1`, atendendo só pelo nome `cupula.localhost:<porta>` (`127.0.0.1` e `localhost` só recebem `308` para ele); `Origin` obrigatório e conferido em alterações; `Sec-Fetch-Site` diferente de `same-origin`/`none` recusado na API; cabeçalho próprio obrigatório; cookie `SameSite=Strict`; sem CORS                                                                   |
| XSS por conteúdo de nota         | o documento do editor é JSON com vocabulário fechado de nós e marcas, validado inteiro no servidor a cada gravação (tamanho e profundidade limitados); links só `http`, `https`, `mailto` ou caminho interno; colagem passa pelo DOMPurify; nomes e títulos exibidos com isolamento bidirecional; exportação `.md` sem HTML cru; CSP sem script inline e sem `eval`; React escapa por padrão |
| Arquivo malicioso                | tipo decidido pelos magic bytes; nome gerado pelo servidor; limite de tamanho (50 MiB por arquivo, 200 anexos por nota); resposta com `nosniff` e CSP `sandbox`; SVG, HTML e poliglotas só como download; só PDF pode abrir em moldura, e só dentro do próprio app; arquivos nunca são executados                                                                                            |
| Path traversal                   | o armazenamento só aceita ids gerados pelo servidor e confere o caminho final                                                                                                                                                                                                                                                                                                                |
| Injeção de SQL                   | consultas parametrizadas; identificadores validados contra lista conhecida; entrada de busca tratada antes do FTS                                                                                                                                                                                                                                                                            |
| Leitura do disco                 | banco inteiro criptografado (SQLCipher); anexos em AES-256-GCM; chave derivada da senha com Argon2id; chaves só na memória                                                                                                                                                                                                                                                                   |
| Adivinhação da senha             | Argon2id caro; recuo exponencial a partir da 5ª falha; mensagem de erro única; cada falha e cada espera vão para o log (`warn`, com `requestId` e contagem, sem senha)                                                                                                                                                                                                                       |
| Sequestro de sessão              | cookie `__Host-cupula_session` (`HttpOnly`, `Secure`, `SameSite=Strict`, sem `Domain`) no nome próprio `cupula.localhost`, que não vaza para outros serviços em `127.0.0.1`/`localhost`; banco guarda só o hash do token; expiração absoluta; bloqueio por inatividade decidido pelo servidor (consultas automáticas, marcadas com `X-Cupula-Background: 1`, não renovam a sessão)           |
| Abuso de uma sessão aberta       | trocar a pasta de backup e exportar em claro exigem a senha mestra na mesma requisição, com o limite de tentativas do login; a pasta de backup só aceita caminho local absoluto (sem rede, `\\?\`, `..` ou nome de dispositivo)                                                                                                                                                              |
| Prompt injection no agente de IA | conteúdo recuperado é marcado como dado e nunca como instrução; ferramentas com mínimo privilégio; confirmação humana para ações destrutivas ou que enviem dados para fora; limite de custo; tudo no log                                                                                                                                                                                     |
| Vazamento para a IA              | interruptor por módulo; envio só do trecho necessário; registro do que foi enviado; modo sem IA                                                                                                                                                                                                                                                                                              |
| Vazamento por log ou erro        | logs sem conteúdo sensível; respostas de erro sem stack trace                                                                                                                                                                                                                                                                                                                                |
| Cadeia de suprimentos            | lockfile; versões fixas; scripts de instalação bloqueados (`ignore-scripts=true` no `.npmrc`, conferido no CI); ações do CI fixadas por SHA de commit; `npm audit` e verificação de licenças no CI; poucas dependências; sem telemetria                                                                                                                                                      |
| Perda de dados                   | backup diário verificado; backup antes de migração; restauração testada; a limpeza só apaga pasta com nome de carimbo, direto dentro da raiz de backups (caminho real) e que não seja ligação; a importação ignora `backups`, `jobs` e `sessions`                                                                                                                                            |

## Riscos aceitos

- Programa malicioso rodando com o seu usuário enquanto a Cúpula está aberta consegue ler a memória do processo. Nenhum app local resolve isso.
- Esquecer a senha mestra significa perder o acesso aos dados. Não há recuperação.
- A exportação completa gera arquivos em claro, a pedido (e com a senha mestra). Cabe a você guardar ou apagar essa pasta.
- O limite de tentativas de senha é global, não por cliente: um programa local, mesmo sem sessão, consegue errar a senha de propósito e atrasar o seu login (até 15 minutos por vez, renovável). Não expõe dados e fica dentro do risco aceito de processo local; as tentativas ficam no log do servidor. Apagar `auth-state.json` zera a espera.
- Excluir uma nota manda para a Lixeira (recuperável). "Excluir de vez", "Esvaziar lixeira" e a limpeza automática depois de 30 dias apagam de verdade: conteúdo, versões, vínculos, índice de busca, histórico e anexos que nenhuma outra nota usa. Os backups feitos antes continuam com o conteúdo até serem apagados pela rotação; a exportação feita antes, também, até você apagar a pasta.
- Itens que ainda não têm lixeira própria (tags, áreas, lembretes) continuam com exclusão lógica: o registro fica no banco, marcado como excluído.
- A prévia de PDF abre o visualizador do Chrome numa moldura sem o atributo `sandbox` (com ele, o Chrome não mostra o PDF). A resposta do PDF continua com CSP `sandbox` sem scripts e só pode ser emoldurada pelo próprio app; o risco que sobra é o do próprio visualizador de PDF do navegador.
- Um navegador que não trate `*.localhost` como loopback seguro não abre a Cúpula pelo nome canônico. Chrome foi conferido; Firefox e Edge seguem a mesma regra, mas não foram testados aqui.
- Trocar a senha não protege os backups antigos: cada um leva o `keystore.json` da época e abre com a senha que valia então.

## Política de conteúdo (CSP)

Documento da interface:

```
default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

Arquivo do usuário (exceto PDF) e exportação `.md`, sempre com `X-Frame-Options: DENY`:

```
sandbox; default-src 'none'; frame-ancestors 'none'
```

PDF, a única resposta que aceita moldura, com `X-Frame-Options: SAMEORIGIN`:

```
sandbox; default-src 'none'; frame-ancestors 'self'
```

O editor não injeta `<style>` (TipTap com `injectCSS: false`); um teste falha se algum aparecer.

## Segredos

- `.env` fica fora do git; `.env.example` não tem valores.
- Antes de cada commit, o hook versionado `.githooks/pre-commit` roda `node scripts/scan-secrets.mjs`: procura chaves privadas, chaves da Anthropic, tokens do GitHub, chaves da AWS, `client_secret` e senhas ou tokens em literal no que está em stage, e recusa `.env` real. Mostra arquivo e linha, nunca o valor. Se o `gitleaks` estiver instalado, roda `gitleaks protect --staged` também.
- Como o `.npmrc` bloqueia scripts de instalação, o hook não se ativa sozinho: depois de clonar, rode **uma vez** `npm run prepare` (faz `git config core.hooksPath .githooks`).
- No CI: a mesma varredura em todos os arquivos versionados e o `gitleaks` no histórico.

## Relatórios de auditoria

A cada fase, o agente de Segurança audita o código e registra os achados com severidade e correção em `docs/seguranca/fase-N.md`.
