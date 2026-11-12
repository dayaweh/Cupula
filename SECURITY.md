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
| Dependência comprometida                     | pacote npm malicioso                                                     |

## Ameaças e defesas

| Ameaça                           | Defesa                                                                                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSRF e DNS rebinding             | servidor só em `127.0.0.1`; lista fechada de `Host`; `Origin` obrigatório e conferido em alterações; cabeçalho próprio obrigatório; cookie `SameSite=Strict`; sem CORS                                   |
| XSS por conteúdo de nota         | saneamento do conteúdo rico (DOMPurify); CSP sem script inline e sem `eval`; React escapa por padrão                                                                                                     |
| Arquivo malicioso                | tipo decidido pelos magic bytes; nome gerado pelo servidor; limite de tamanho; resposta com `nosniff` e CSP `sandbox`; tipos perigosos só como download; arquivos nunca são executados                   |
| Path traversal                   | o armazenamento só aceita ids gerados pelo servidor e confere o caminho final                                                                                                                            |
| Injeção de SQL                   | consultas parametrizadas; identificadores validados contra lista conhecida; entrada de busca tratada antes do FTS                                                                                        |
| Leitura do disco                 | banco inteiro criptografado (SQLCipher); anexos em AES-256-GCM; chave derivada da senha com Argon2id; chaves só na memória                                                                               |
| Adivinhação da senha             | Argon2id caro; recuo exponencial a partir da 5ª falha; mensagem de erro única                                                                                                                            |
| Sequestro de sessão              | cookie `HttpOnly`; banco guarda só o hash do token; expiração absoluta; bloqueio por inatividade                                                                                                         |
| Prompt injection no agente de IA | conteúdo recuperado é marcado como dado e nunca como instrução; ferramentas com mínimo privilégio; confirmação humana para ações destrutivas ou que enviem dados para fora; limite de custo; tudo no log |
| Vazamento para a IA              | interruptor por módulo; envio só do trecho necessário; registro do que foi enviado; modo sem IA                                                                                                          |
| Vazamento por log ou erro        | logs sem conteúdo sensível; respostas de erro sem stack trace                                                                                                                                            |
| Cadeia de suprimentos            | lockfile; versões fixas; scripts de instalação bloqueados por padrão; `npm audit` e verificação de licenças no CI; poucas dependências; sem telemetria                                                   |
| Perda de dados                   | backup diário verificado; backup antes de migração; restauração testada                                                                                                                                  |

## Riscos aceitos

- Programa malicioso rodando com o seu usuário enquanto a Cúpula está aberta consegue ler a memória do processo. Nenhum app local resolve isso.
- Esquecer a senha mestra significa perder o acesso aos dados. Não há recuperação.
- A exportação completa gera arquivos em claro, a pedido. Cabe a você guardar ou apagar essa pasta.

## Segredos

- `.env` fica fora do git; `.env.example` não tem valores.
- Varredura de segredos (gitleaks) no CI e antes de cada commit.

## Relatórios de auditoria

A cada fase, o agente de Segurança audita o código e registra os achados com severidade e correção em `docs/seguranca/fase-N.md`.
