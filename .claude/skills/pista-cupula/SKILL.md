---
name: pista-cupula
description: 'Modelo de especificação, regras e checklist para trabalhar numa pista da Cúpula (app local-first em pt-BR, com contrato por fase, pistas paralelas, TDD, PR e revisão por modelo diferente). Use ao escrever a especificação de uma pista, ao revisar um PR ou ao conferir se uma entrega pode ser aceita.'
---

# Pista da Cúpula

Uma pista é uma unidade de trabalho de uma fase da Cúpula: tem um objetivo, arquivos exclusivos, uma especificação de cinco partes e uma entrega verificável. O contrato da fase manda; a pista não reinterpreta a decisão do dono.

## Quando usar

- Ao escrever a especificação de uma pista (contrato → pista).
- Ao revisar um PR de pista (checklist abaixo).
- Ao decidir se uma entrega pode ser aceita.
- Ao transformar um achado de revisão, QA ou segurança em correção.

## Regras que não se negociam

1. **Leia o contrato da fase e o `PROGRESSO.md` antes de escrever.** A pista não reabre decisão do dono.
2. **Só os arquivos da pista.** O que é de outra pista não se toca; se precisar, peça.
3. **Sem git de escrita, sem `npm install`, sem `data/`, sem a porta 4317** quando a especificação for de worker. Não leia nem escreva dados reais.
4. **Um worktree por agente e um comando pesado por vez.** Cada pista e cada construtor trabalham no próprio worktree (`npm run wt -- novo <branch> [base]`), com `dist` e testes próprios; ninguém edita a pasta principal. A trava de comando pesado vale para a máquina inteira.
5. **TDD de verdade:** o teste falha antes da correção. Se nasceu verde, diga isso e por quê.
6. **Quem muda peça compartilhada roda todos os testes que a usam.** Servidor falso, i18n, tipos e helpers entram nessa regra.
7. **Nenhum comentário em código novo**, salvo restrição externa (SQLite, Google, navegador, CSP, Windows, Intl, biblioteca). Texto de tela em pt-BR pelo i18n; nada de cor fixa.
8. **Nenhum dado pessoal real, nome do dono, e-mail, caminho da máquina, id de sessão ou terminal.** O repositório é público.
9. **Número sem fonte vira "não medido".** Não estime, não arredonde para parecer melhor; se duas fontes divergem, mostre as duas.
10. **Dúvida que muda o desenho:** pergunte antes; não adivinhe.

## Modelo de especificação de pista

Copie e preencha. O que não se aplica, diga "não se aplica"; não deixe em branco.

```markdown
ATENÇÃO: sessão nova. Ignore tarefas anteriores. Faça só o que está aqui.

# Pista <letra> (fase <N>): <resultado em uma frase>

## Objetivo

<O que existe no fim, para quem, e o que NÃO é feito nesta pista.>

## Contexto

<Contrato, seção e decisões que valem. Arquivos e comportamentos existentes.>
<O que já foi tentado e por que falhou, se houver.>

## Regras

- Não toque em: <arquivos de outras pistas>.
- Não use git de escrita, não rode `npm install`, não leia nem escreva em `data/`, não use a porta 4317.
- Não rode <testes pesados/e2e/Stryker> nesta pista; rode <o que a pista exige>.
- Só um comando pesado por vez.
- Sem dependência nova. Sem comentário em código novo. Texto em pt-BR pelo i18n.
- Sem dado pessoal real, nome do dono, e-mail ou caminho da máquina.
- <Regra específica: fuso, relógio, acesso, CSP, tamanho, rede.>

## O que fazer

1. <Arquivo: comportamento esperado.>
2. <Arquivo: comportamento esperado.>
3. <Teste que deve falhar antes; cenário e asserção.>

## Verificação

- Testes: <arquivos e o que cada um prova; inclua o caso que falha sem a correção.>
- `npx tsc -p <tsconfig>`, `npx eslint <arquivos>`, `npx prettier --check <arquivos>`.
- <Build, e2e, medição ou captura, conforme a pista.>
- <O que conferir na saída: número de testes, código de saída, tamanho, console.>

## Entrega

`worker_done` com: arquivos criados e alterados, saídas dos comandos, o que não funciona (lista honesta), o que ficou "não medido" e dúvidas.
Dúvida que mude o desenho: `ask`, não adivinhe.
```

## Modelo de especificação de revisão

A revisão é **somente leitura**. Ela não corrige, não instala, não roda teste que altere o repositório e não comenta no GitHub.

```markdown
ATENÇÃO: sessão nova. Ignore tarefas anteriores. Faça só o que está aqui.

# Revisão independente do PR <número/branch>, commit <sha>

Somente leitura: não edite, não rode instalação, testes, build nem e2e, não altere o repositório com git, não comente no GitHub, não leia `data/`.
Leia por `git show <sha>:<arquivo>`, `git diff <sha>~1 <sha>` e `gh pr view <número>`.

## O que procurar

1. <Contrato: o diff cumpre a decisão? O que ficou de fora sem justificativa?>
2. <Correção: o teste falha sem a correção? A asserção prova o comportamento, ou só o caminho?>
3. <Segurança: acesso, papel, escopo, segredo, dado pessoal, caminho de máquina, rede.>
4. <Dados e tempo: fuso, relógio fixo, virada de mês/ano, 29/02, dia 1/31, semana.>
5. <Falso vs real: o `fake-api` e os servidores falsos seguem o domínio?>
6. <Visual: 1280/360, claro/escuro, teclado, console, CSP, rolagem.>
7. <Afirmações do PR: cada número e cada "verde" tem saída que prove?>

## Relatório

Veredito e achados por gravidade (bloqueante, importante, sugestão), com arquivo:linha, cenário que falha e correção proposta.
Sem achado, diga isso; não invente.
Diga o que você **não** conseguiu verificar.
Dúvida: `ask`.
```

## Checklist de revisão

- [ ] O diff cumpre o contrato e não reabre decisão do dono.
- [ ] O teste novo falha sem a correção (ou o PR diz por que não falha).
- [ ] A asserção prova o comportamento, não a implementação.
- [ ] O caso de borda está coberto: vazio, limite, erro, concorrência, desfazer.
- [ ] Data, fuso e relógio: teste com relógio fixo; nada lê o dia real sem pedido. No e2e, navegador e servidor partem do mesmo instante.
- [ ] Acesso: papel, escopo, 404/403, nota especial, cúpula, membro removido.
- [ ] O falso segue o domínio real; o que não segue está declarado.
- [ ] Nenhum segredo, dado pessoal, nome do dono, e-mail ou caminho de máquina.
- [ ] Nenhum comentário em código novo, salvo restrição externa.
- [ ] Texto em pt-BR pelo i18n; nenhuma cor fixa fora dos tokens.
- [ ] 1280 e 360, claro e escuro, teclado, console e CSP, quando há tela.
- [ ] A imagem de regressão foi regravada só se a mudança foi de propósito, com motivo; o limite é de 20 pixels por imagem, não uma porcentagem.
- [ ] A mudança visível foi conferida na captura, não só no teste.
- [ ] O CI foi lido job a job; `verificar`, `telas` e `segredos` são obrigatórios, e `continue-on-error` não conta como verde.
- [ ] Cada número do PR tem fonte; o que não foi medido está escrito.
- [ ] O relatório de revisão diz o que não foi verificado.
- [ ] O PR não toca área sensível sem aprovação explícita do dono.

## Checklist do PR

- [ ] Branch por pista, commits convencionais, sem push direto na `main`.
- [ ] Modelo de `.github/pull_request_template.md` preenchido: o que, por quê, verificação, riscos, revisão, merge.
- [ ] Verificação local antes do PR: testes, tipos, lint, build; e2e quando mexe em tela.
- [ ] Mudança visível com evidência de tela.
- [ ] Revisor diferente do autor, contexto limpo; achados classificados.
- [ ] Correções como novos commits, com resposta a cada achado.
- [ ] CI verde nos jobs exigidos; nada de desligar teste ou relaxar regra.
- [ ] Área sensível (auth, cofre, sessão, exportação/importação/backup, migração, segurança HTTP, CI, dependências) com aprovação do dono.
- [ ] Merge squash, branch apagada, nada em aberto.

## Erros que já custaram caro

- Teste que lê a data real e quebra na virada do mês, no Vitest ou no e2e.
- Tema conferido no começo da medição; o servidor aplica o tema depois do login.
- Tolerância larga em imagem (1% ou mais): esconde tela velha. O limite é de 20 pixels por imagem.
- E2E com o navegador em um instante e o servidor no dia real.
- Spec visual que depende do cofre de outra spec.
- Mudar o servidor falso e rodar só os próprios testes.
- Dizer "verde" sem ler a saída inteira ou sem ler cada job do CI.
- Revisão de código tratada como prova de runtime.
- Número sem fonte ou "não medido" escondido.

## Onde estão as fontes

- Contrato: `docs/contratos/fase-<N>.md`.
- Estado e decisões: `PROGRESSO.md`.
- Revisão: `docs/revisao/`.
- Segurança: `docs/seguranca/`.
- QA: `docs/qa/`.
- Medição: `docs/medicoes/`.
- Arquitetura e ADRs: `docs/arquitetura.md`, `docs/adr/`.
- Lições e placar: `docs/licoes.md`.
- Estudo de caso: `docs/processo.md`.
