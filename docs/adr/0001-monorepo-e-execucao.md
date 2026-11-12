# ADR 0001: Monorepo e execução

Data: 11/11/2026. Estado: aceito.

## Decisão

Monorepo com npm workspaces (`apps/*`, `packages/*`, `e2e`). Node 24+ executa TypeScript direto, sem etapa de build no servidor. Pacotes internos exportam o código-fonte. Um processo serve API e front na mesma porta.

## Motivo

Um comando sobe tudo, sem ferramenta extra de monorepo. Menos dependências significa menos superfície na cadeia de suprimentos.

## Consequências

- Somente sintaxe TypeScript apagável (sem `enum`, `namespace`, parameter properties) e imports com extensão `.ts`.
- TypeScript fixado em 6.0.x: o `typescript-eslint` 8 ainda não aceita o TypeScript 7.
- O empacotamento desktop (fase 14) vai gerar um bundle do servidor para rodar como sidecar do Tauri.
