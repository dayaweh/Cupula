# Cúpula

A Cúpula é um painel de vida pessoal que roda só neste computador. Guarda anotações, finanças, projetos, pessoas, rotinas e documentos em um banco criptografado, aberto pela sua senha mestra.

**Local-first, na prática:** os dados ficam nesta máquina, cifrados, e não vão para servidor nenhum. Nesta fase não há integração externa ligada: nada sai do computador. Quando Google e IA entrarem, cada envio será opcional e ligado por módulo.

Fase atual: 0 (fundação). O que já funciona e o que vem depois está em [PROGRESSO.md](PROGRESSO.md).

## Requisitos

- **Node.js 24 ou superior.** O `package.json` exige `>=24` e o `.npmrc` tem `engine-strict=true`: com uma versão antiga, a instalação falha de propósito. O servidor roda TypeScript direto, sem etapa de compilação, por isso a versão mínima.
- **npm** (vem com o Node) e **Git**.
- **Windows** é o ambiente testado nesta fase (com Node 26). Outros sistemas não foram validados.

## Instalação

```powershell
git clone <url-do-repositorio>
cd <pasta-do-projeto>
npm ci
npm run prepare
```

`npm ci` instala exatamente as versões do `package-lock.json`.

O `.npmrc` tem `ignore-scripts=true`: nenhum pacote executa script durante a instalação. É uma proteção contra pacote malicioso, mas tem um efeito colateral: o hook de Git não se ativa sozinho.

`npm run prepare` roda **uma vez** e aponta os hooks do Git para `.githooks/`. A partir daí, todo commit passa por `scripts/scan-secrets.mjs`, que procura chaves privadas, tokens e senhas em literal e recusa um `.env` real. A varredura mostra arquivo e linha, nunca o valor. Se você clonar o projeto de novo, rode `npm run prepare` de novo.

## Rodar

```powershell
npm start
```

O comando compila a interface e sobe o servidor em uma porta só. Abra **http://cupula.localhost:4317**.

**Por que esse nome e não `localhost`?** O navegador resolve qualquer nome `*.localhost` para esta máquina, sem DNS. Cookies não se separam por porta: com `localhost`, o cookie de sessão da Cúpula iria para qualquer outro serviço local aberto no mesmo navegador. Com um nome próprio, o cookie fica só com a Cúpula. Quem abrir `127.0.0.1` ou `localhost` é redirecionado para o nome certo.

No primeiro acesso, a tela pede para criar a senha mestra (mínimo de 10 caracteres), pede a confirmação e exige marcar o aviso. É essa senha que abre o banco.

> **Atenção: não existe recuperação de senha.** A senha mestra é a única coisa que abre os dados. Se você esquecer, o conteúdo e os backups ficam perdidos: não há "esqueci minha senha", suporte nem chave de reserva. Anote a senha em um gerenciador de senhas.

Por padrão, a sessão bloqueia depois de 15 minutos sem uso e pede a senha de novo. Esse tempo muda em Configurações. Reiniciar o servidor também exige login.

## Desenvolvimento

| Comando                | O que faz                                                                                                                   |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`          | Sobe o servidor com `--watch` e o Vite juntos. Abra `http://cupula.localhost:5173` (API na porta configurada, padrão 4317). |
| `npm run typecheck`    | Confere os tipos do servidor/pacotes e da interface.                                                                        |
| `npm run lint`         | ESLint e Prettier em modo conferência (não altera arquivos).                                                                |
| `npm test`             | Roda os testes com Vitest.                                                                                                  |
| `npm run e2e`          | Roda a suíte de ponta a ponta com Playwright, em `e2e/`.                                                                    |
| `npm run build`        | Compila a interface para `apps/web/dist`.                                                                                   |
| `npm run db:generate`  | Gera uma migração SQL a partir do schema do banco (Drizzle).                                                                |
| `npm run format`       | Escreve a formatação do Prettier nos arquivos.                                                                              |
| `npm run check`        | Roda `typecheck`, `lint` e `test` em sequência.                                                                             |
| `npm run scan-secrets` | Roda a varredura de segredos à mão (o hook de commit usa o mesmo script).                                                   |
| `npm run restore`      | Restaura um backup. Servidor parado. Veja o [guia de backup](docs/guia-backup.md).                                          |
| `npm run import`       | Importa uma exportação em uma pasta de dados vazia. Veja o [guia de backup](docs/guia-backup.md).                           |

## Configuração

As variáveis são lidas do ambiente do processo. O servidor também carrega o arquivo `.env` da raiz do projeto, se ele existir, antes de ler a configuração. Para usar o arquivo, copie `.env.example` para `.env` e preencha. Uma variável já definida no terminal tem prioridade sobre o valor do arquivo, e é ela que vale. O `.env` está no `.gitignore`: não commite.

```powershell
$env:CUPULA_PORT = "4400"
$env:CUPULA_DATA_DIR = "D:\Cupula\dados"
npm start
```

Valem só naquela janela do terminal. Abra a Cúpula no endereço com a porta escolhida (`http://cupula.localhost:4400` no exemplo).

| Variável          | Padrão         | Para que serve                                                                                                 |
| ----------------- | -------------- | -------------------------------------------------------------------------------------------------------------- |
| `CUPULA_PORT`     | `4317`         | Porta do servidor e do endereço canônico. Precisa ser um número entre 1 e 65535.                               |
| `CUPULA_DATA_DIR` | `data` na raiz | Pasta de dados. Caminho relativo vale a partir da raiz do projeto, não da pasta de onde você chamou o comando. |

O `.env.example` lista também `ANTHROPIC_API_KEY`, `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`. Essas três ainda não são lidas pelo código: ficam reservadas para as integrações das próximas fases.

Os comandos `npm run restore` e `npm run import` rodam em outro processo e leem só as variáveis do terminal, não o `.env`. Se você usa uma pasta de dados diferente da padrão, defina `CUPULA_DATA_DIR` na mesma janela antes de restaurar ou importar; o [guia de backup](docs/guia-backup.md) mostra o passo a passo. No modo de desenvolvimento (`npm run dev`), o Vite e o `scripts/dev.mjs` também leem a porta só do terminal: se você definir `CUPULA_PORT` no `.env`, exporte a mesma variável antes de rodar `npm run dev`.

## Onde ficam os dados

Por padrão, em `data/` na raiz do projeto (fora do Git). A pasta é criada no primeiro acesso.

| Caminho           | O que é                                                                                                                       |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `keystore.json`   | O cofre: parâmetros da senha e a chave mestra embrulhada. Não tem a senha nem a chave em claro, mas sem ele o banco não abre. |
| `auth-state.json` | Contador de tentativas erradas e a espera atual. Apagar zera a espera; não guarda dado seu.                                   |
| `cupula.db`       | Todo o conteúdo, em um banco SQLite cifrado (SQLCipher).                                                                      |
| `files/`          | Anexos cifrados, um arquivo por vez, em subpastas de dois caracteres (`files/ab/<id>`).                                       |
| `backups/`        | Backups automáticos e manuais, uma pasta por carimbo de data e hora. Pode ir para outra pasta, escolhida em Configurações.    |
| `exports/`        | Exportações em claro, gravadas só quando você pede.                                                                           |

Depois de uma restauração, aparece também `_antes-da-restauracao-<carimbo>/` com o que estava na pasta antes. Ela não é um backup completo (não tem manifesto) e não é aceita pelo comando de restauração.

## Estrutura do monorepo

| Pasta                | O que é                                                                            |
| -------------------- | ---------------------------------------------------------------------------------- |
| `apps/server`        | API Hono, middlewares de segurança, agendador e entrega da interface compilada.    |
| `apps/web`           | Interface em React + Vite.                                                         |
| `packages/contracts` | Schemas Zod de entrada e saída da API, tipos compartilhados e OpenAPI.             |
| `packages/domain`    | Regras e serviços: cofre, backup, exportação, restauração, importação, atividades. |
| `packages/db`        | Schema Drizzle, migrações, abertura do banco cifrado e busca FTS5.                 |
| `packages/storage`   | Interface `FileStore` e a implementação em disco.                                  |
| `packages/crypto`    | Argon2id, cofre de chaves, AES-256-GCM e tokens.                                   |
| `packages/ui`        | Design system Ateliê: tokens, componentes e `/styleguide`.                         |
| `packages/i18n`      | Textos em pt-BR.                                                                   |
| `e2e`                | Testes de ponta a ponta com Playwright.                                            |
| `scripts`            | `dev`, `restore`, `import` e a varredura de segredos.                              |

## Segurança

- O servidor escuta só em `127.0.0.1` e só atende pelo nome `cupula.localhost`. Não há opção para abrir na rede.
- O banco inteiro é cifrado (SQLCipher) e cada anexo é cifrado com AES-256-GCM. A chave é derivada da senha mestra com Argon2id e vive só na memória do processo.
- A sessão usa cookie `HttpOnly`, `Secure` e `SameSite=Strict`; há proteção de CSRF, CSP restritiva e limite de tentativas de senha.
- Backups são sempre cifrados. A exportação em claro só sai a pedido e com a senha mestra. Logs e mensagens de erro não levam conteúdo sensível.

O resumo completo, as ameaças e os riscos aceitos estão em [SECURITY.md](SECURITY.md).

## Documentação

- [Guia de backup e restauração](docs/guia-backup.md): backup diário, manual, restaurar, exportar, importar e o que fazer quando algo dá errado.
- [Arquitetura](docs/arquitetura.md): o contrato técnico da fundação, com banco, API, estados e segurança HTTP.
- [Decisões (ADRs)](docs/adr/): por que cada escolha da fundação foi feita.
- [Progresso](PROGRESSO.md): o que está feito, o que está em andamento e as próximas fases.
- [Segurança](SECURITY.md): o que protegemos, de quem e como.
