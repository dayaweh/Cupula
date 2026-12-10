# Papel: Construção

Pasta: `../wt-build`, um worktree com a branch da pista.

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
