# Fase 10.5: qualidade, vitrine e processo

Fase curta entre a 10 e a 11, sem funcionalidade nova de produto. O objetivo é deixar os testes confiáveis, transformar em checagem automática o que hoje depende de olho humano, preparar a Cúpula para ser vista de fora e registrar o processo de construção com IA como algo reaproveitável.

## 1. Decisões do dono (01/12/2026)

1. Fazer as seis pistas abaixo antes da fase 11, na ordem A → (B ∥ C ∥ D) → E → F.
2. A demonstração pública fica no GitHub Pages do próprio repositório, com dados fictícios e o aviso de que nada é salvo.
3. O README em inglês é um arquivo separado, `README.en.md`, com link no topo do `README.md`.
4. Importar do Notion e do Obsidian é funcionalidade de produto e vai para o roteiro da fase 12 ou 13, com contrato próprio.
5. Ao fim de cada fase, antes do push, o orquestrador lança pelo Orca uma sessão separada do Claude Code com Opus 5.5 (worker `--agent claude`, sem o contexto do orquestrador), que roda `/code-review high` sobre o diff da fase contra o resto do código, mais uma auditoria rotativa de uma área antiga inteira. Os achados reais viram correção com teste; cada lição vai para `docs/licoes.md` e, quando der, vira barreira automática (lint, teste ou CI) ou regra das especificações de pista. A segunda opinião é o GPT-6 Luna pelo opencode, com o mesmo escopo; para cada achado se anota se era real e qual revisor pegou, para decidir com números se ela fica. A fase 10.5 é a primeira a seguir esse fluxo.
6. A partir da fase 10.5, cada pista segue o fluxo de branch e PR registrado em `PROGRESSO.md` ("Regras de trabalho dos agentes"): branch por pista, PR com o modelo do repositório, verificação local antes do PR, revisão de PR por agente separado com modelo diferente do autor (GPT-6 Luna), no máximo duas rodadas antes de o dono decidir, CI verde como portão, merge só com tudo isso e, nas áreas sensíveis, só com a aprovação explícita do dono.

## 2. Pistas

### A. Testes sem dependência de data e de ordem

- Nenhum teste de unidade, tela ou integração depende do dia real: relógio fixo por padrão e regra de lint que recusa o uso da data real sem relógio controlado.
- Cada teste do e2e cria os dados de que precisa; as imagens de comparação não dependem do que outras specs deixaram no cofre.
- Os testes instáveis conhecidos (`apps/web/src/pages/projects/board.test.tsx` arrastar e desfazer, `apps/web/src/shell/app-shell.test.tsx` Ctrl+K, `e2e/tests/93-regressao-visual-google.spec.ts` cartão com erro no escuro) são endurecidos pela causa, sem espera fixa.

### B. Checagens automáticas

- Verificador de layout no e2e: falha se um elemento vaza do contêiner ou se a página cria rolagem lateral.
- Acessibilidade com axe nas telas do e2e, com as correções do que ele achar.
- Teste de mutação (Stryker) no domínio, com comando próprio e relatório; a nota mínima é medida e registrada, não imposta nesta fase.

### C. Lógica de finanças amarrada

- Teste que exige que `home.finance` e `financeReports.overview` deem o mesmo gasto do mês e as mesmas contas a vencer para os mesmos dados.

### D. Pacote do front

- As áreas pesadas (mapa, quadro dos sonhos, editor) carregam sob demanda; o build tem orçamento de tamanho que falha se crescer além do limite medido.

### E. Vitrine

- Build estático da Cúpula com o servidor falso e dados de exemplo, publicado no GitHub Pages, com o aviso de demonstração.
- Capturas no README e `README.en.md`.

### F. Processo

- Skill do projeto com os modelos de especificação, as regras das pistas e o checklist de revisão.
- `docs/processo.md` com o estudo de caso e os números reais.
- `docs/licoes.md` com as lições das fases anteriores e o placar de retrabalho por pista.

## 3. Critério de pronto

Testes de unidade, tela e integração verdes; typecheck, lint e build limpos; `npm run e2e` completo verde; `/code-review high` rodado em sessão separada e os achados tratados; documentação atualizada; CI verde.
