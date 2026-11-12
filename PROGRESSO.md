# Progresso da Cúpula

Atualizado em 12/11/2026. Este arquivo permite retomar o trabalho em qualquer sessão.

## Fase atual: 0 (fundação)

### Feito

- Etapa 1 aprovada pelo dono do produto (arquitetura, esquema, fases, ameaças, direções visuais).
- Monorepo npm workspaces, TypeScript estrito, ESLint, Prettier, Vitest.
- Contrato da fundação em `docs/arquitetura.md` e ADRs 0001 a 0007.
- Verificado neste computador (Node 26, Windows): SQLCipher com FTS5 funciona; Argon2id (64 MiB, 3 iterações) leva cerca de 90 ms.

### Em andamento

- Três protótipos visuais em `design/prototipos/` (Ateliê, Névoa, Jardim de Inverno).
- `packages/crypto`, `packages/storage`, `packages/db`.

### Pendente na fase 0

- `packages/contracts`, `packages/domain`, `apps/server` (auth, segurança HTTP, arquivos, log de atividades, vínculos, tags, lembretes, agendador, backup, exportação, busca).
- Escolha da direção visual pelo dono do produto.
- `packages/ui` (tokens, componentes, `/styleguide`), `packages/i18n`, `apps/web` (casca, login, configurações, Ctrl+K).
- e2e com Playwright e regressão visual.
- Auditorias de Segurança, QA e Revisão; correções.
- README, guia de backup e restauração.

## Decisões do dono do produto

1. A chave do banco depende só da senha mestra. Cofre do sistema operacional fica como opção futura.
2. Servidor só em `127.0.0.1`. Celular fica para depois (Tailscale).
3. IA: construir a parte do agente; a integração com provedores (embeddings, transcrição) ele decide e faz depois.
4. Repositório git com commits e registro de tudo; criar repositório remoto no GitHub.
5. Projeto fica em `Documents\prj_IA\my_notes`, que não é sincronizada pelo OneDrive.

## Depende do dono do produto

- GitHub: o `gh` não está autenticado neste computador. Para criar o repositório privado e ativar o CI, rodar `gh auth login`.
- (resolvido em 12/11/2026) Direção visual: Ateliê como base, com a saudação grande e a atmosfera por área do Jardim de Inverno em versão discreta.

## Achados abertos

- `npm audit`: 4 avisos moderados, todos em dependências de desenvolvimento (`esbuild` antigo dentro do `drizzle-kit`, `minimatch`). Não entram no app em execução. Reavaliar na auditoria da fase 0.
- Sanitização de SVG: na fase 0 o SVG enviado nunca é servido como documento (vai como anexo, com CSP `sandbox`). A sanitização do conteúdo entra na fase 1, junto com os anexos das notas.

## Ideias futuras

(nenhuma ainda)
