# Progresso da Cúpula

Atualizado em 15/11/2026. Este arquivo permite retomar o trabalho em qualquer sessão.

## Estado: fase 2 (calendário local, tarefas e rotinas) em andamento

Contrato em `docs/contratos/fase-2.md` (commit `52e36c6`), perguntas respondidas (decisão 11). Construção em andamento pela onda 1 (A1 recorrência e tempo, A3 migração 0006).

### Fase 0 (fundação): concluída

- Monorepo npm workspaces, TypeScript estrito, ESLint, Prettier, Vitest, Playwright, CI, varredura de segredos no pre-commit.
- Cofre cifrado (SQLCipher, Argon2id, AES-256-GCM), servidor Hono só em `127.0.0.1` com nome `cupula.localhost`, sessão, CSRF, CSP, arquivos, agendador, backup, exportação, restauração e importação.
- Design system Ateliê (`packages/ui`), i18n pt-BR, casca do app, Configurações, Atividades, notificações e lembretes.
- Auditoria, revisão e QA da fase 0 com correções (`docs/seguranca/fase-0.md`, `docs/revisao/fase-0.md`, `docs/qa/fase-0.md`).

### Fase 1 (Anotações): concluída

Contrato: `docs/contratos/fase-1.md`. Arquitetura: seção "Anotações" de `docs/arquitetura.md` e ADR 0008.

- Banco: migrações `0004_notes` (páginas, conteúdo, versões, modelos, banco do bloco, vínculos pendentes, lembrete de bloco) e `0005` (índice de recentes).
- Domínio e API: páginas em árvore, conteúdo com revisão otimista (`409`), versões (automática, manual, antes de restaurar, fim de sessão), lixeira com purga em 30 dias, vínculos `[[ ]]` com backlinks e grafo, modelos (7 embutidos + próprios), banco de dados do bloco (7 tipos de campo), anexos com `pageId` e prévia de PDF, exportação `.md`, `GET /pages/link-targets`.
- Editor (`packages/editor`, TipTap 3, `injectCSS: false`): vocabulário fechado, menu `/`, markdown ao digitar, colagem saneada, imagem, arquivo e PDF, callout, toggle, colunas, tabela (`role="grid"`), wikilink com sugestões, banco de dados com 4 visões, celular (toque longo, barra fixa, teclado virtual).
- Telas (`/anotacoes/*`, bloco lazy): casca com árvore (teclado, arrastar, "Mover para…"), captura rápida, início da área, nota aberta (autosave 800 ms com flush, barra de conflito, capa, ícone, tags, favorito, fixar, lembrete de bloco), versões, backlinks, grafo, lixeira, modelos (duplicar, editar, salvar nota como modelo), celular e acessibilidade.
- Desempenho (`docs/medicoes/fase-1.md`): p95 do salvamento de nota ~10 ms (meta 50 ms); grafo de 500 nós p95 12,5 ms.
- Auditoria de segurança (`docs/seguranca/fase-1.md`): 0 crítico/alto, 1 médio, 3 baixos, 9 informativos; todos corrigidos, menos o SEG-1-12, que era só documentação e foi resolvido no `SECURITY.md`.
- Revisão de código (`docs/revisao/fase-1.md`): 1 alta, 8 médias, 14 baixas; corrigidas (REV-1-14 mapeado, sem remoção).
- QA no Chrome (`docs/qa/fase-1.md`): 13 achados (1 bloqueante de perda de dado no toggle) corrigidos e retestados; achados do reteste (QA-1-14 a 17) corrigidos no commit `890bd72`.
- Testes no fechamento (15/11/2026): Vitest 95 arquivos / 1 497 testes verdes; e2e (Playwright) 95 passaram, 0 falharam, 19 pulados, em duas rodadas seguidas; 9 fluxos de Anotações e 28 baselines visuais (claro/escuro, 1280 e 360 px).
- A verificação no navegador foi feita pelo QA (Chrome real, 1280 e 360 px, reteste de todos os achados) e pelo e2e; o orquestrador revisou as capturas, mas não fez uma passada manual própria antes de encerrar, a pedido do dono.

## Próximos passos (fase 2: calendário local, tarefas e rotinas)

1. Ler `docs/arquitetura.md`, `docs/contratos/fase-1.md` (como modelo de contrato) e este arquivo.
2. Escrever `docs/contratos/fase-2.md` no mesmo formato (decisões, esquema, migração, serviços, rotas, testes de segurança, telas, pistas paralelas, perguntas ao dono).
3. Levar as perguntas de produto ao dono antes de construir.
4. Construir em pistas paralelas, depois auditoria de segurança, revisão de código, QA no Chrome, correções, e2e e baselines, documentação, resumo ao dono.

## Como relançar os subagentes (Orca + OpenCode)

- Orquestrador: Claude Opus 5.5 nesta conversa. Subagentes: DeepSeek V4.1 Flash pelo OpenCode Go, como workers do Orca (o dono quer vê-los no Orca).
- Modelo: `~\.config\opencode\opencode.json` com `"model": "opencode-go/deepseek-v4.1-flash"`. Não passar `--model` ao Orca (ele recusa).
- O CLI do OpenCode é o do app Desktop, exposto como `opencode` por `~\.local\bin\opencode.cmd`.
- Lançar: `"$env:LOCALAPPDATA\Programs\orca\resources\bin\orca.exe" orchestration worker-start --spec-file <arquivo.md> --task-title "<título>" --worktree current --agent opencode --keep-open --json`. Run atual: `run_6f65eff9a480` (ou criar outro com `orchestration run-create`).
- Acompanhar: `orchestration check --run <run>`, `orchestration reply --id <msg>`, `orchestration send --to dispatch:<ctx> ...`, `orchestration worker-read --dispatch <ctx> --json`.
- O CLI do Orca sai com código 255 mesmo quando dá certo; confira o `"ok":true`. No PowerShell 5.1, aspas duplas dentro de `--body` quebram o argumento: aponte para um arquivo de especificação em vez disso.
- Encerrar cada worker com `orchestration worker-release --dispatch <ctx>` assim que o trabalho dele for aprovado e commitado.
- Cada especificação termina com as regras comuns: português, Node `.ts` com extensão, só arquivos listados, sem `npm install`, sem git que altere o repositório, nunca a pasta `data/`, verificação antes do `worker_done`. Só um agente por vez roda `npm run build`/`npm run e2e` (eles usam `apps/web/dist`); os outros usam build temporário.

## Como rodar

- Depois de clonar: `npm ci` e, uma vez, `npm run prepare` (ativa o hook de varredura de segredos).
- `npm start` sobe tudo. O app abre em `http://cupula.localhost:4317`.
- Verificações: `npm run typecheck`, `npm run lint`, `npm test`, `npm run e2e` (Chrome instalado, pasta de dados temporária).

## Regras de trabalho dos agentes

- Orquestrador planeja, integra, verifica e commita. Vários agentes em paralelo, desde que não editem os mesmos arquivos.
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
7. (14/11/2026) Subagentes: orquestrador em Opus 5.5; subagentes no Orca com DeepSeek V4.1 Flash (OpenCode Go), vários em paralelo sem sobrepor arquivos. O envio de código ao provedor foi aceito pelo dono.
8. (14/11/2026) Fase 1: aceitas as 7 recomendações da seção 11 de `docs/contratos/fase-1.md` (pasta = página, lixeira com purga em 30 dias, 50+100 versões, `[[ ]]` cria nota, anexos 50 MiB/200 por nota, PDF com cartão de reserva, banco de dados com 7 campos e 4 visões).
9. (14/11/2026) Parar ao fim da fase 1 e retomar depois a partir deste arquivo.
10. (15/11/2026) As áreas devem interagir entre si quando houver relação que faça sentido (ex.: lembretes, inclusive os de notas, aparecem no calendário). Todo contrato de fase tem uma seção de integração com as outras áreas.
11. (15/11/2026) Fase 2: aceitas as 8 recomendações da seção 11 de `docs/contratos/fase-2.md` (tarefas e rotinas como abas de `/calendario`; CSP com hash do CSS do FullCalendar no app inteiro, e `unsafe-inline` em `style-src` só voltando ao dono se o hash falhar; semana no domingo, configurável; rotina ocupa bloco na grade; tarefa recorrente rola depois de concluir; lembretes de item 30 dias à frente com soneca por ocorrência; histórico de 2 anos; arrastar muda só a ocorrência, com desfazer).

## Depende do dono do produto

- GitHub: o `gh` não está autenticado neste computador. Para criar o repositório privado e ativar o CI, rodar `gh auth login`.
- Apagar as pastas `C:\localhost` e `C:\127.0.0.1`, criadas por engano durante a auditoria de segurança da fase 0 (cópias cifradas de um backup de teste, sem dados reais).

## Achados abertos e adiados

- `npm audit`: avisos moderados só em dependências de desenvolvimento (`drizzle-kit`, `minimatch`). Não entram no app em execução.
- QA-0-04: fuso horário e moeda nas Configurações.
- Recorrência de lembretes (`rrule`) é guardada, mas ainda não é expandida: fase 2.
- Nota perto do teto de 512 KiB salva com p95 ~61 ms (volume de JSON, não validação).
- Bloco de Anotações com ~790 kB (~242 kB gzip), acima do aviso de 500 kB do Vite; é lazy e não pesa a Tela Inicial.
- Leitor de tela real (NVDA/VoiceOver) não foi testado; a acessibilidade foi conferida por papéis, nomes e teclado.
- Firefox e Edge não foram testados com o nome `cupula.localhost`.
- Linhas antigas de `activity_log` com texto extraído de arquivo são limpas na leitura (API e exportação), não no banco.
- Grafo: para evitar sobreposição, alguns nós de uma cadeia ficam sem rótulo no desenho (o nome aparece no foco e na lista ao lado); o layout com poucos nós ainda espalha muito. Melhorar numa fase futura.
- Modelos: o bloco de banco de dados dentro de um modelo mostra só a configuração, sem dados (decisão da D8).
- Métodos de serviço sem rota nem tela (REV-1-14): mapeados em `docs/revisao/fase-1.md`, ficam para as fases que os usarem.

## Próximas fases

2 Calendário local, tarefas e rotinas · 3 Google Calendar · 4 Metas e Hábitos · 5 Finanças · 6 Projetos · 7 Pessoas (CRM) · 8 Viagens · 9 Quadro dos Sonhos · 10 Início, busca, diário, revisão semanal · 11 MCP e chat · 12 Automações e integrações · 13 Módulos extras e insights · 14 Auditoria final, Tauri e documentação.

## Ideias futuras

- Baselines visuais com tolerância menor nas telas de nota (a de 1% não pegou os marcadores de lista sumidos).
- Fórmulas e relações no banco de dados do bloco, se fizer falta (hoje travado em 7 tipos e 4 visões).
