# Progresso da Cúpula

Atualizado em 13/11/2026. Este arquivo permite retomar o trabalho em qualquer sessão.

## Fase atual: 0 (fundação)

### Feito

- Etapa 1 aprovada pelo dono do produto (arquitetura, esquema, fases, ameaças, direções visuais).
- Monorepo npm workspaces, TypeScript estrito, ESLint, Prettier, Vitest, CI (`.github/workflows/ci.yml`), varredura de segredos no pre-commit.
- Contrato da fundação em `docs/arquitetura.md` e ADRs 0001 a 0007.
- `packages/crypto` (Argon2id, chave mestra embrulhada, AES-256-GCM por arquivo), `packages/storage`, `packages/db` (SQLCipher, 16 tabelas, FTS5, migrações).
- `packages/contracts` (schemas Zod, códigos de erro) e `packages/domain` (cofre, serviços, log de atividades com desfazer, agendador, backup, exportação, restauração e importação por CLI).
- `apps/server` (Hono, só em `127.0.0.1`, nome canônico `cupula.localhost`, sessão, CSRF, CSP, arquivos).
- `packages/ui` (design system Ateliê, tokens OKLCH, claro e escuro, `/styleguide`), `packages/i18n` (pt-BR), `apps/web` (primeiro acesso, login, bloqueio, casca, Ctrl+K, Configurações, Atividades, notificações, lembretes).
- Auditoria de segurança da fase 0 (`docs/seguranca/fase-0.md`): 0 Crítico, 0 Alto, 4 Médio, 6 Baixo. Médios e Baixos acionáveis corrigidos; dois viraram risco aceito em `SECURITY.md`.
- Revisão de código da fase 0 (`docs/revisao/fase-0.md`): 3 Alta, 8 Média, 24 Baixa. Aprovado com ressalvas.

### Em andamento

- Correção dos achados da revisão de código.

### Pendente na fase 0

- QA: e2e com Playwright contra o app real e regressão visual (claro e escuro, desktop e celular).
- Conferência das correções por quem revisou.
- README, guia de backup e restauração.
- Resumo da fase para o dono do produto.

## Como rodar

- Depois de clonar: `npm ci` e, uma vez, `npm run prepare` (ativa o hook de varredura de segredos).
- `npm start` sobe tudo. O app abre em `http://cupula.localhost:4317`.
- Verificações: `npm run typecheck`, `npm run lint`, `npm test`.

## Regras de trabalho dos agentes

- Orquestrador planeja, integra, verifica e commita. Um agente de construção por vez.
- Agentes não rodam `npm install` nem comandos git que alterem o repositório.
- Testes nunca usam a pasta `data/` do repositório; sempre pasta temporária.
- Quem escreve não aprova: Segurança, QA e Revisão são agentes separados do autor.

## Decisões do dono do produto

1. A chave do banco depende só da senha mestra. Cofre do sistema operacional fica como opção futura.
2. Servidor só em `127.0.0.1`. Celular fica para depois (Tailscale).
3. IA: construir a parte do agente; a integração com provedores (embeddings, transcrição) ele decide e faz depois.
4. Repositório git com commits e registro de tudo; criar repositório remoto no GitHub.
5. Projeto fica em `Documents\prj_IA\my_notes`, que não é sincronizada pelo OneDrive.
6. (12/11/2026) Direção visual: Ateliê como base, com a saudação grande e a atmosfera por área do Jardim de Inverno em versão discreta.
7. (14/11/2026) Subagentes: orquestrador em Opus 5.5; subagentes no Orca com DeepSeek V4.1 Flash (OpenCode Go), vários em paralelo sem sobrepor arquivos.
8. (14/11/2026) Fase 1: aceitas as 7 recomendações da seção 11 de `docs/contratos/fase-1.md` (pasta = página, lixeira com purga em 30 dias, 50+100 versões, `[[ ]]` cria nota, anexos 50 MiB/200 por nota, PDF com cartão de reserva, banco de dados com 7 campos e 4 visões).

## Depende do dono do produto

- GitHub: o `gh` não está autenticado neste computador. Para criar o repositório privado e ativar o CI, rodar `gh auth login`.
- Apagar as pastas `C:\localhost` e `C:\127.0.0.1`, criadas por engano durante a auditoria de segurança (cópias cifradas de um backup de teste, sem dados reais).

## Achados abertos e adiados

- `npm audit`: 4 avisos moderados, todos em dependências de desenvolvimento (`esbuild` antigo dentro do `drizzle-kit`, `minimatch`). Não entram no app em execução.
- Sanitização de SVG: na fase 0 o SVG enviado nunca é servido como documento (vai como anexo, com CSP `sandbox`). A sanitização do conteúdo entra na fase 1, junto com os anexos das notas.
- Exclusão definitiva (Lixeira com esvaziamento e limpeza do anexo): fase 1. Até lá, excluir é exclusão lógica.
- Recorrência de lembretes (`rrule`) é guardada, mas ainda não é expandida: fase 2.
- Dimensões de imagem ficam nulas no cadastro do arquivo: fase 1.
- Firefox e Edge não foram testados com o nome `cupula.localhost`.

## Próximas fases

1 Anotações e anexos · 2 Calendário local, tarefas e rotinas · 3 Google Calendar · 4 Metas e Hábitos · 5 Finanças · 6 Projetos · 7 Pessoas (CRM) · 8 Viagens · 9 Quadro dos Sonhos · 10 Início, busca, diário, revisão semanal · 11 MCP e chat · 12 Automações e integrações · 13 Módulos extras e insights · 14 Auditoria final, Tauri e documentação.

## Ideias futuras

(nenhuma ainda)
