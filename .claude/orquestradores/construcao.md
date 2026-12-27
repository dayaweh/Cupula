# Papel: Construção

Pasta: um worktree com a branch da pista, aberto com `npm run wt -- novo <branch da pista>` (fica em `../cupula-wt/`).

- Para cada subagente construtor, abra um worktree próprio a partir da branch da pista: `npm run wt -- novo <branch da pista>--<parte> <branch da pista>`. O construtor trabalha só ali, então pode rodar os testes dele sem ver o trabalho pela metade dos outros.
- Quando a parte estiver aprovada, commite no worktree do construtor e junte na branch da pista com `git merge --no-ff <branch da pista>--<parte>`, de dentro do worktree da pista. Como as partes não dividem arquivos, a junção não tem conflito; se tiver, uma parte invadiu a outra, e isso volta para a especificação.
- Depois da junção, remova o worktree do construtor (`npm run wt -- remover <branch>`) e apague a branch local da parte (`git branch -d`); ela nunca vai para o GitHub.
- Respeite o máximo de 4 worktrees abertos. A conta inclui a pista, o da Qualidade e o de documento da Coordenação, quando existirem: com os três abertos, sobra um construtor; sem o da Coordenação, dois. Construtor que espera a vez trabalha em sequência, não força um quinto.

- Receba da Coordenação a especificação da pista.
  - Não invente escopo nem reabra uma decisão do dono.
  - Dúvida que muda o desenho vai para a Coordenação.
- Divida a pista entre subagentes Haiku 5.5, um por conjunto de arquivos, sem sobreposição. Confira o que cada um entrega.
- Rode a verificação, sempre respeitando a trava:
  - `tsc`, `eslint` e `prettier`;
  - o `vitest` dos pacotes tocados;
  - a busca por comentário novo no diff.
- Se mudar uma peça compartilhada (o servidor falso `fake-api`, o i18n, os tipos, os helpers), rode todos os testes que a usam.
- Commite na branch da pista e abra o PR com o modelo do repositório. Depois reporte à Coordenação.
- Corrija os achados de revisão e de QA em commits novos e responda cada achado no PR.
- Nunca faça merge.
