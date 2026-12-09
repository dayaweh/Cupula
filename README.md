# Cúpula

[English version](README.en.md)

A Cúpula é um painel de vida pessoal que roda só neste computador. Guarda anotações, calendário, tarefas, metas e hábitos, finanças, projetos, pessoas, viagens, sonhos, diário e revisão semanal em um banco criptografado, aberto pela sua senha mestra.

**Hoje, na prática:** os dados ficam nesta máquina, cifrados, e não são guardados em servidor nenhum. Há dois tipos de contato com a internet, e nenhum leva o seu conteúdo:

- **Google Calendar**, **opcional e desligado por padrão**: nada vai para o Google até você conectar a sua conta. O passo a passo está em [Google Calendar (opcional)](#google-calendar-opcional).
- **Recursos online**, ligados por padrão e desligáveis em **Configurações** com um interruptor: mapa e busca de lugares das viagens (OpenFreeMap e Nominatim), cotação de moedas (AwesomeAPI e Frankfurter), busca de imagens livres para o Quadro dos Sonhos (Openverse) e clima da Início (Open-Meteo). Quem fala com esses serviços é o servidor local, com endereços fixos, e só sai o mínimo para a resposta (o termo buscado, o par de moedas, a coordenada arredondada da cidade). Com o interruptor desligado, nenhum pedido sai e o app continua funcionando com o que já está guardado. Os detalhes estão em [SECURITY.md](SECURITY.md).

A integração de IA da fase 11 é um servidor MCP para você conectar a IA que já usa (como o Claude Desktop ou o Claude Code) às suas notas, tarefas e agenda. Em 07/12/2026 o projeto ganhou um rumo novo: virar um site com contas e ter uma IA própria opcional, com RAG. O plano está em [Para onde a Cúpula vai](#para-onde-a-cúpula-vai).

**Estado:** fases 0 a 10 e 10.5 concluídas; a 11 (servidor MCP) está em fechamento: falta o QA. O detalhe de cada fase está em [PROGRESSO.md](PROGRESSO.md).

## Telas

Os dados das capturas são inventados; nada é salvo.

<table>
<tr>
<td width="33%" valign="top">
<strong>Início</strong><br>
<a href="docs/imagens/inicio.png"><img src="docs/imagens/inicio.png" alt="Início da Cúpula com saudação, captura rápida, diário do dia, agenda e tarefas atrasadas" width="100%"></a><br>
<sub>O painel do dia. Junta o que as outras áreas têm para hoje: agenda, tarefas, diário, hábitos e finanças, com cartões que você escolhe e ordena.</sub>
</td>
<td width="33%" valign="top">
<strong>Calendário</strong><br>
<a href="docs/imagens/calendario-semana.png"><img src="docs/imagens/calendario-semana.png" alt="Calendário na visão de semana, com as rotinas da manhã, um café e uma reunião" width="100%"></a><br>
<sub>Agenda, tarefas e rotinas no mesmo lugar. Recebe lembretes das notas, hábitos e datas das pessoas, e sincroniza com o Google Calendar se você quiser.</sub>
</td>
<td width="33%" valign="top">
<strong>Anotações</strong><br>
<a href="docs/imagens/anotacao.png"><img src="docs/imagens/anotacao.png" alt="Nota aberta no editor, com título, texto e o histórico de versões" width="100%"></a><br>
<sub>O caderno da Cúpula. Editor de blocos com [[ligações]] entre notas, versões e busca; outras áreas guardam texto aqui, como viagens e projetos.</sub>
</td>
</tr>
<tr>
<td width="33%" valign="top">
<strong>Projetos</strong><br>
<a href="docs/imagens/projetos-quadro.png"><img src="docs/imagens/projetos-quadro.png" alt="Quadro de projetos com colunas de status, cartões com progresso e prazos" width="100%"></a><br>
<sub>Quadro com status, progresso e prazos. Os projetos moram em cúpulas, os espaços que podem ser compartilhados com papéis.</sub>
</td>
<td width="33%" valign="top">
<strong>Metas e hábitos</strong><br>
<a href="docs/imagens/metas-habitos.png"><img src="docs/imagens/metas-habitos.png" alt="Metas e Hábitos com os hábitos de hoje e o progresso de cada um" width="100%"></a><br>
<sub>Metas com progresso e hábitos marcados no dia. Alimentam a Roda da Vida, a revisão semanal e o "Meu ano".</sub>
</td>
<td width="33%" valign="top">
<strong>Finanças</strong><br>
<a href="docs/imagens/financas.png"><img src="docs/imagens/financas.png" alt="Finanças na visão geral, com patrimônio, contas, receita e despesa do mês e orçamento por categoria" width="100%"></a><br>
<sub>Contas, lançamentos, recorrências e orçamento por categoria. O resumo do mês aparece na Início e na revisão semanal.</sub>
</td>
</tr>
<tr>
<td width="33%" valign="top">
<strong>Quadro dos Sonhos</strong><br>
<a href="docs/imagens/quadro-dos-sonhos.png"><img src="docs/imagens/quadro-dos-sonhos.png" alt="Quadro dos Sonhos em mosaico, com cartões de sonhos, frases e horizontes" width="100%"></a><br>
<sub>A visão de longo prazo, em área livre ou mosaico. Um sonho pode virar meta, viagem ou projeto quando chega a hora.</sub>
</td>
<td width="33%" valign="top">
<strong>Tema escuro</strong><br>
<a href="docs/imagens/inicio-escuro.png"><img src="docs/imagens/inicio-escuro.png" alt="Início da Cúpula no tema escuro" width="100%"></a><br>
<sub>Todas as telas têm tema claro e escuro, conferidos em teste automático de layout e acessibilidade.</sub>
</td>
<td width="33%" valign="top">
<strong>No celular</strong><br>
<a href="docs/imagens/celular.png"><img src="docs/imagens/celular.png" alt="Início e Calendário da Cúpula em tela de celular, lado a lado" width="100%"></a><br>
<sub>O mesmo app em 360 px de largura: a Início com a captura rápida e o diário, e o Calendário da semana.</sub>
</td>
</tr>
</table>

As capturas são geradas por `node e2e/capturas-readme.ts` a partir da demonstração local; o mesmo script junta as duas capturas de 360 px em `celular.png`, para a grade ter tudo no mesmo tamanho.

### Demonstração local

A demonstração é o mesmo front, com o servidor falso e dados inventados; nada é salvo e nenhum dado real é lido.

```powershell
npm run build:demo -w @cupula/web
npm run preview -w @cupula/web -- --config vite.demo.config.ts
```

Abra **http://localhost:4173/Cupula/**. O primeiro comando gera `apps/web/dist-demo`; o segundo serve essa pasta em `/Cupula/`.

## Para onde a Cúpula vai

Em 07/12/2026 o rumo mudou (decisões 25 a 29 em [PROGRESSO.md](PROGRESSO.md)). Hoje a Cúpula roda só no seu computador; o destino é um **site com contas**, sem fins lucrativos, em que cada pessoa se cadastra, cria as próprias cúpulas e convida outras pessoas para as compartilhadas. O modo local continua existindo, para desenvolver e testar.

| Fase | O que entra                                                                                                                                                                  |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 11   | Servidor MCP: a IA que você já usa (Claude Code, Claude Desktop) lê e escreve na Cúpula, com aprovação na tela para apagar. Em fechamento: falta o QA.                       |
| 11.5 | Chat com RAG sobre a documentação da Cúpula, com a API do Google: toda resposta mostra a fonte, e o chat diz "não encontrei" em vez de inventar. Feito devagar, como estudo. |
| 12   | Contas e banco: login pelo Clerk (sem senha mestra no site), Postgres nos dois modos e isolamento entre contas testado no CI.                                                |
| 13   | Segurança e deploy na Vercel: nada vai para a internet antes de uma revisão de segurança completa.                                                                           |
| 14   | MCP online com OAuth: cada pessoa conecta a própria IA à própria conta.                                                                                                      |
| 15   | A IA da Cúpula vira um agente que usa as ferramentas da fase 11 nos dados da pessoa, com as mesmas regras de aprovação.                                                      |

A IA própria é opcional e começa desligada. Cada conceito novo (RAG, embeddings, avaliação, agentes, fine-tuning) ganha primeiro uma explicação em `docs/aprendizado/` e só depois o código.

## O que já funciona

| Fase | Área                            | Em uma linha                                                                                       |
| ---- | ------------------------------- | -------------------------------------------------------------------------------------------------- |
| 0    | Fundação                        | Cofre com senha mestra, banco cifrado, backup, exportação, restauração e importação.               |
| 1    | Anotações                       | Editor de blocos, coleções, modelos, `[[ligações]]`, banco de dados no bloco e busca.              |
| 2    | Calendário, tarefas e rotinas   | Agenda local com recorrência, tarefas, rotinas, lembretes e o sino.                                |
| 3    | Google Calendar                 | Sincronização opcional nos dois sentidos, com escopo mínimo.                                       |
| 4    | Metas e hábitos                 | Metas com progresso, hábitos com marcações e a Roda da Vida.                                       |
| 5    | Finanças                        | Contas, lançamentos, recorrências, orçamento, importação de extrato e relatórios.                  |
| 6    | Projetos                        | Quadro, tarefas de projeto e cúpulas (espaços compartilháveis) com papéis.                         |
| 7    | Pessoas                         | Contatos, aniversários, encontros, menções `@` e importação de vCard.                              |
| 8    | Viagens                         | Roteiro, reservas, orçamento em moeda estrangeira, globo, lugares e fotos.                         |
| 9    | Quadro dos Sonhos               | Área livre e mosaico, imagens próprias ou do Openverse, exportação como papel de parede.           |
| 10   | Início, busca, diário e revisão | Início com 15 cartões editáveis, busca com filtros, diário com humor, revisão semanal e "Meu ano". |

## Como a Cúpula é construída

A Cúpula também é um estudo de como construir software sério com IA. O código é escrito por agentes, dentro de um processo de engenharia que não depende de confiar no agente:

- **Contrato antes do código.** Cada fase começa com uma entrevista do dono do produto, que vira um contrato em `docs/contratos/` com as decisões, a API, os limites, os riscos e as metas de desempenho. Telas novas passam por um protótipo aprovado antes de serem construídas.
- **Pistas paralelas com posse de arquivos.** Um orquestrador divide a fase em pistas (banco, domínio, servidor, telas, e2e) com arquivos exclusivos, e os agentes trabalham em paralelo sem pisar uns nos outros. Cada entrega é revisada e commitada pelo orquestrador.
- **TDD.** Onde o comportamento é novo, ele nasce de um teste que falha antes, e o PR registra essa prova. A mutação mede o que a suíte deixa passar: a nota atual é registrada, não imposta.
- **Quem escreve não aprova.** Segurança, revisão de código, QA no navegador real e medições de desempenho são pistas separadas do autor, cada uma com relatório próprio em `docs/seguranca/`, `docs/revisao/`, `docs/qa/` e `docs/medicoes/`. Os achados viram correções com teste.
- **Verificação completa antes de enviar.** Tipos, lint, cerca de 8 000 testes de unidade e integração, build e a suíte de ponta a ponta inteira (490 testes no fechamento da fase 10, com regressão visual em 1280 e 360 px, tema claro e escuro) rodam localmente antes de cada push. No CI, três jobs são obrigatórios para entrar na `main`: `verificar` (tipos, lint, testes de unidade, build com limite de tamanho, auditoria de dependências e licenças), `telas` (layout e acessibilidade de todas as telas em 1280 e 360 px) e `segredos` (varredura de segredos).
- **Decisões registradas.** Escolhas de arquitetura viram ADRs em `docs/adr/` (18 até agora), e o que mudou durante a construção volta para o contrato, para que documento e código digam a mesma coisa.

O estudo de caso, com os números e o que não funcionou, está em [docs/processo.md](docs/processo.md). As lições por fase e o placar de retrabalho estão em [docs/licoes.md](docs/licoes.md).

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
| `npm run scan-secrets` | Roda a varredura de segredos à mão (o hook de commit usa o mesmo script e também confere o Prettier nos arquivos em stage). |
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

O `.env.example` lista também `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`. As duas alimentam a integração opcional de [Google Calendar](#google-calendar-opcional) e só fazem falta se você quiser usá-la; sem elas, o app funciona igual.

Os comandos `npm run restore` e `npm run import` rodam em outro processo e leem só as variáveis do terminal, não o `.env`. Se você usa uma pasta de dados diferente da padrão, defina `CUPULA_DATA_DIR` na mesma janela antes de restaurar ou importar; o [guia de backup](docs/guia-backup.md) mostra o passo a passo. No modo de desenvolvimento (`npm run dev`), o Vite e o `scripts/dev.mjs` também leem a porta só do terminal: se você definir `CUPULA_PORT` no `.env`, exporte a mesma variável antes de rodar `npm run dev`.

## Google Calendar (opcional)

Esta parte é **opcional**. Sem ela, o app é o de sempre: calendário local, dados nesta máquina, **nenhuma requisição para fora**. Nada sai do computador até você fazer os passos abaixo e clicar em **Conectar Google** — e, mesmo depois, só vão e voltam os eventos dos calendários que você marcar.

Com a integração ligada, os eventos dos calendários escolhidos aparecem na grade com a marca de "do Google" (uma nuvem ao lado do nome), e o que você cria, move, edita ou apaga na Cúpula aparece no Google e vice-versa. A sincronização acontece a cada 5 minutos, quando a janela volta ao foco e quando você clica em **sincronizar agora**. Só o servidor local fala com o Google: nenhum script do Google roda na página e nenhum token passa pelo navegador.

**O que não vai para o Google nesta fase:** tarefas, rotinas, lembretes, hábitos, contas e aniversários continuam só aqui. Convidados, link do Meet e anexos de um evento do Google não são alterados pela Cúpula.

**Os escopos são dois, e só dois.** `https://www.googleapis.com/auth/calendar.events.owned` (ver, criar, alterar e apagar eventos nos calendários em que você é **dono**) e `https://www.googleapis.com/auth/calendar.calendarlist.readonly` (ver a lista de calendários aos quais você está inscrito). É por isso que um calendário compartilhado com você — mesmo como editor — aparece na lista desabilitado, com o motivo: o escopo mínimo não dá acesso a ele. E-mail, contatos, Drive e Gmail ficam de fora.

### O que você precisa

- Uma conta Google e o Google Calendar em uso. O projeto do Google Cloud é **seu**, não é do app e não é compartilhado com ninguém.
- O app instalado e rodando (seção [Rodar](#rodar)), com o `.env` na raiz do projeto.
- Uns 10 minutos. Não é preciso cartão de crédito: a Calendar API não exige faturamento, e a Cúpula não ativa cobrança.

### 1. Entre no Google Cloud com a conta certa

Abra `https://console.cloud.google.com/` e entre com a conta Google cujo calendário você quer sincronizar.

### 2. Selecione ou crie um projeto

No topo da página, clique no seletor de projeto › **Novo projeto** › dê um nome (por exemplo, `Cupula`) › **Criar**. Espere o console mudar para o projeto novo.

### 3. Ative a Google Calendar API

Menu ☰ › **APIs e serviços** › **Biblioteca** › procure **Google Calendar API** › **Ativar**. Se o console oferecer teste pago ou cobrança, pode ignorar: nada disso é necessário para a Cúpula.

### 4. Configure a tela de consentimento

Menu ☰ › **Google Auth Platform** (em projetos antigos, **Tela de consentimento OAuth**) › **Get started**:

- **App name**: `Cúpula`
- **User support email**: o seu e-mail
- **Audience**: **External** — é a única opção para conta pessoal
- **Contact information**: o seu e-mail
- Aceite a política de dados do usuário › **Continue** › **Create**

### 5. Marque exatamente os dois escopos

**Data Access** › **Add or remove scopes**. Marque só estes dois (pode colar cada URL no filtro da lista):

- `https://www.googleapis.com/auth/calendar.events.owned`
- `https://www.googleapis.com/auth/calendar.calendarlist.readonly`

Depois clique **Update** e **Save**. **Não** marque `https://www.googleapis.com/auth/calendar` (daria poder para apagar calendário e mexer em compartilhamento) nem `openid`, `email` ou `profile`: a Cúpula não precisa deles.

### 6. Adicione o seu e-mail como usuário de teste

**Audience** (Público-alvo) › **Test users** (Usuários de teste) › **Add users** › o seu e-mail › **Save**.

### 7. Deixe o app em "Testing" (Testando)

Não precisa publicar. O botão **Publish app** só libera com o Branding completo (logotipo, página inicial, política de privacidade e domínio), e um app local em `127.0.0.1` não tem nada disso. Em **Testing**, só os usuários de teste conseguem conectar, o que para uso pessoal é o certo.

**O que muda:** o Google expira a autorização a cada **7 dias**. Quando isso acontece, a Cúpula avisa no sino e você clica em **Reconectar** em Configurações › Integrações; nada se perde.

Ao conectar, o Google mostra **O Google não verificou este app**. É esperado: quem autoriza é você, no seu próprio projeto. Clique em **Continuar** (ou **Avançado** › **Acessar Cúpula**).

### 8. Crie a credencial de app de computador

**Google Auth Platform** › **Clients** (Clientes) › **Create client** (Criar cliente). Em projetos antigos o caminho é Menu ☰ › **APIs e serviços** › **Credenciais** › **Criar credenciais** › **ID do cliente OAuth**.

- **Application type** (Tipo de aplicativo): **Desktop app** (App para computador)
- **Name**: `Cúpula (computador)`
- **Create**

O app de computador não pede endereço de redirecionamento: a Cúpula usa o endereço de loopback (`http://127.0.0.1:4317/api/v1/integrations/google/callback`, com a sua porta se você mudou `CUPULA_PORT`), que o Google aceita sem cadastro.

### 9. Copie o Client ID e o Client secret

O diálogo mostra **Client ID** e **Client secret**. Deixe essa aba aberta até o passo seguinte; dá para voltar depois em **Credenciais** › seu cliente.

### 10. Cole no `.env`

Na raiz do projeto, abra o `.env` (se ainda não existe, copie `.env.example` para `.env`) e acrescente as duas linhas, colando cada valor no lugar do marcador:

```dotenv
GOOGLE_CLIENT_ID=<cole-aqui>
GOOGLE_CLIENT_SECRET=<cole-aqui>
```

O `.env` fica **fora do git** (está no `.gitignore`), e o hook de pré-commit recusa um `client_secret` com valor em arquivo versionado — o `.env.example` não tem valor nenhum. **Não** cole esses valores numa nota, no chat, num print ou em tela do app: a Cúpula não pede credencial na interface, ela lê do `.env`. O `client_secret` de um app de computador **não é confidencial** (ele vai junto com o programa instalado, e quem protege a conexão é o PKCE e o `state` de uso único), então guardá-lo fora do git é higiene, não é o que protege os seus eventos.

### 11. Reinicie e conecte

Rode `npm start` de novo. Em **Configurações › Integrações**, o cartão do Google deixa de dizer que falta configurar. Clique **Conectar Google** › escolha a conta › a tela do Google pede os dois acessos (eventos dos calendários que você é dono e a lista de calendários) › **Continuar**/**Permitir** › o navegador volta para a Cúpula, que mostra o status **conectado**, com o e-mail e a data da conexão.

### 12. Escolha os calendários e a cor

Na lista do cartão, marque os calendários que quer sincronizar e escolha a cor de cada um (as oito cores da Cúpula; a inicial vem da cor do Google, convertida para a mais próxima). A primeira sincronização importa o histórico do calendário e pode levar alguns segundos — o status mostra o progresso. Desmarcar **para** de sincronizar e esconde o calendário-espelho, sem apagar evento nenhum.

### Se aparecer `redirect_uri_mismatch`

Esse erro quer dizer que o endereço de volta que a Cúpula enviou não é o que está cadastrado no cliente OAuth. Copie a URL exata da mensagem, volte ao cliente (passo 8) e cadastre-a em **Authorized redirect URIs** (ou corrija a que está lá), com **Save**, e tente conectar de novo. Os dois endereços precisam ser idênticos caractere por caractere: confira a porta (a mesma `CUPULA_PORT` do `.env`) e se o endereço é `127.0.0.1`, não `localhost` nem `cupula.localhost`.

### Como revogar

**Pela Cúpula:** **Configurações › Integrações** › **desconectar**. O app revoga o acesso no Google e apaga o token desta máquina. Por padrão, os eventos já importados **ficam** como cópias locais editáveis; a confirmação oferece apagá-los, se você preferir.

**Direto no Google:** `https://myaccount.google.com/permissions` › **Cúpula** › **Remove access**. A Cúpula percebe na sincronização seguinte e passa a mostrar **precisa reconectar**. Se a revogação pela Cúpula falhar (sem rede, por exemplo), ela avisa e dá esse link.

### O que fica guardado

O token de atualização fica cifrado no banco local; o de acesso vive só na memória e some quando o app fecha. Uma exportação em claro **não** leva o token: se você importar o backup em outro computador, a conta aparece como **precisa reconectar** e basta conectar de novo. Sem os dois valores do `.env`, o botão **Conectar Google** fica desabilitado e o cartão explica o que falta.

## Conectar uma IA (MCP)

A Cúpula funciona como um **servidor MCP**: o Claude Code ou o Claude Desktop, que você já usa, ganha as ferramentas da Cúpula. Não há chat nem modelo próprio aqui. A conversa acontece no seu cliente de IA, e a Cúpula só responde às chamadas dele. O servidor escuta só em `127.0.0.1`, e cada cliente tem o próprio token.

### O que a IA pode e não pode fazer

- **Ler** as áreas que você ligou: buscar, listar e abrir notas, tarefas, projetos, agenda, metas, hábitos, finanças, pessoas, viagens, sonhos, diário e revisão.
- **Escrever**, só com um cliente de escopo **leitura e escrita**, e só em Notas, Tarefas (não projetos), Agenda e lembretes, marcar hábito, diário de hoje e um lançamento simples em Finanças. Cada escrita entra na Atividade com o selo "MCP · nome do cliente" e pode ser desfeita.
- **Apagar** e **mandar dado para fora** (criar ou editar evento num calendário ligado ao Google) **só com a sua aprovação na tela**. A IA recebe "aguardando aprovação" e você decide em **Pedidos da IA**. O pedido expira em 24 horas.
- **Nunca**: senha, cofre, backup, exportação, restauração, a conta Google (conexão e token), clientes MCP, configurações de segurança, anexos e imagens e caminhos do disco. De Pessoas, a IA lê nome, apelido, empresa, cargo, círculos, tags, "como nos conhecemos", o título da nota da pessoa e o aniversário (só dia e mês). Telefone, e-mail, foto e interações não saem. Um telefone escrito à mão no apelido, em "como nos conhecemos" ou numa nota é texto livre e sai como o resto.

O porquê da aprovação: uma nota pode trazer um texto escrito para enganar a IA. Por isso, o que apaga ou sai do computador passa por você, e não pela decisão da IA.

### Passo a passo pelo diálogo

1. Em **Configurações › IA conectada**, ligue o interruptor **IA conectada**. Ele começa desligado, e a Cúpula pede a senha mestra na primeira vez.
2. Escolha o que a IA pode alcançar. Notas, Tarefas e Projetos, Agenda, Metas e Hábitos, Viagens e Quadro dos Sonhos já vêm ligados. Finanças, Pessoas e Diário/Revisão vêm desligados, e liberar cada um pede a senha mestra.
3. Clique em **Conectar uma IA**, dê um nome ao cliente (por exemplo, `Claude Code do notebook`) e escolha o escopo em **Escopo do cliente**. O cliente começa em **Só leitura**. Para escrever, escolha **Leitura e escrita** já aqui, ou depois em **Permitir escrita** no cliente, que pede a senha mestra.
4. Confirme a senha mestra e copie o token. **O token aparece uma vez só.** O banco guarda apenas o hash SHA-256, então a Cúpula não consegue mostrá-lo de novo. Se perder o token, revogue o cliente e crie outro.
5. Siga a receita do seu cliente, abaixo.

Até 10 clientes ativos por usuário.

### Receita do Claude Code

Rode o comando trocando `cmcp_...` pelo token:

```powershell
claude mcp add --transport http cupula http://127.0.0.1:4317/mcp --header "Authorization: Bearer cmcp_..."
```

A porta é a `CUPULA_PORT` (padrão `4317`). Se você mudou a porta, use a nova no endereço. Sem `--scope`, o comando vale só para a pasta onde você o rodou; com `--scope user`, vale em todas as pastas.

**Cuidado com o token.** Com `--header`, o token fica em dois lugares: no histórico do terminal e em claro na configuração do Claude Code (`~/.claude.json`). No PowerShell, o histórico fica no arquivo que `(Get-PSReadLineOption).HistorySavePath` mostra; `Clear-History` não apaga esse arquivo. O diálogo avisa do histórico do terminal.

Uma alternativa, que não põe o token na linha de comando, é a ponte com arquivo de token. Guarde o token numa linha de texto, fora da pasta do projeto, e rode (a conferir no QA):

```powershell
claude mcp add --transport stdio --env CUPULA_MCP_TOKEN_FILE=C:\caminho\para\cupula-token.txt cupula -- node C:\caminho\para\cupula\scripts\mcp-ponte.ts
```

### Receita do Claude Desktop

O Claude Desktop só alcança programas locais pela ponte stdio. Adicione um bloco `cupula` ao arquivo `claude_desktop_config.json`, trocando o caminho da ponte e o token. O Node precisa estar instalado (versão 24 ou superior) e no `PATH`. No Claude Desktop, o arquivo abre em Configurações › Desenvolvedor › Editar configuração. O diálogo da Cúpula já mostra esse JSON com o caminho real da ponte e o token; basta copiar.

```json
{
  "mcpServers": {
    "cupula": {
      "command": "node",
      "args": ["C:\\caminho\\para\\cupula\\scripts\\mcp-ponte.ts"],
      "env": {
        "CUPULA_MCP_TOKEN": "cmcp_...",
        "CUPULA_MCP_URL": "http://127.0.0.1:4317/mcp"
      }
    }
  }
}
```

No Windows, as barras de um caminho dentro de JSON são duplas (`\\`). Reinicie o Claude Desktop depois de salvar.

**Variante sem o token no arquivo.** Guarde o token num arquivo de texto com uma linha só, fora da pasta do projeto, e troque `CUPULA_MCP_TOKEN` por `CUPULA_MCP_TOKEN_FILE`:

```json
{
  "mcpServers": {
    "cupula": {
      "command": "node",
      "args": ["C:\\caminho\\para\\cupula\\scripts\\mcp-ponte.ts"],
      "env": {
        "CUPULA_MCP_TOKEN_FILE": "C:\\caminho\\para\\cupula-token.txt",
        "CUPULA_MCP_URL": "http://127.0.0.1:4317/mcp"
      }
    }
  }
}
```

Assim o token não fica no histórico do terminal nem dentro do JSON. O arquivo continua sem cifra no disco: por isso o cliente nasce só com leitura, e revogar corta o acesso na hora.

### Variáveis da ponte

| Variável                | Padrão                      | Para que serve                                                                                                                                               |
| ----------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CUPULA_MCP_TOKEN`      | sem padrão                  | O token `cmcp_...`. É obrigatória, a não ser que `CUPULA_MCP_TOKEN_FILE` esteja definida.                                                                    |
| `CUPULA_MCP_TOKEN_FILE` | sem padrão                  | Caminho de um arquivo com o token. Quando definida, vale no lugar de `CUPULA_MCP_TOKEN`.                                                                     |
| `CUPULA_MCP_URL`        | `http://127.0.0.1:4317/mcp` | Endereço da rota `/mcp`. Aceita só `http`, os hosts `127.0.0.1` e `cupula.localhost` e o caminho `/mcp`. Mude junto com a porta, se `CUPULA_PORT` for outra. |
| `CUPULA_MCP_TIMEOUT_MS` | `60000`                     | Tempo máximo de espera por uma resposta, em milissegundos. Acima de `600000` ou com valor inválido, volta ao padrão.                                         |

### Revogar e acompanhar

- **Revogar:** em **Configurações › IA conectada**, clique em **Revogar** no cliente. O acesso cai na hora e o token deixa de funcionar. Para voltar a usar, crie outro cliente.
- **Pedidos:** em `/ia/pedidos`, ou pelo sino (**Ver pedido**). A aba **Esperando** mostra o que falta decidir, e a aba **Histórico** mostra o que já foi decidido.
- **Atividade:** em `/ia/atividade`, por cliente e por tipo (escrita, leitura ou pedido). As escritas têm **Desfazer**.

### Quando o app está fechado ou bloqueado

A IA não consegue usar a Cúpula sem o app aberto e desbloqueado. Cada caso responde de um jeito:

- **App fechado:** a conexão falha. A ponte responde "A Cúpula não está rodando. Abra o app e tente de novo."
- **Cofre fechado** (app aberto, mas sem a senha mestra): erro `-32001`, "A Cúpula está fechada. Abra o app e entre com a senha."
- **Sessão bloqueada** (cofre aberto, mas com todas as suas sessões bloqueadas ou vencidas): erro `-32002`, "A Cúpula está bloqueada. Desbloqueie o app para a IA continuar." A chamada da IA não renova a sessão: só o uso no navegador faz isso.
- **IA desligada** no interruptor geral: erro `-32003`, "A IA conectada está desligada nas Configurações."

Limites de uso, para a IA não gastar o app em laço: 120 chamadas por minuto por cliente, 50 itens por resposta, notas cortadas em 8.000 caracteres por item e 64 KiB de texto escrito por chamada. Se um mesmo token falhar na autenticação mais de 20 vezes em um minuto, ele fica bloqueado por um minuto. Os outros clientes continuam funcionando.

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
| `packages/editor`    | Editor de blocos das anotações.                                                    |
| `packages/i18n`      | Textos em pt-BR.                                                                   |
| `e2e`                | Testes de ponta a ponta com Playwright.                                            |
| `scripts`            | `dev`, `restore`, `import`, a varredura de segredos e as medições (`bench-*`).     |

## Segurança

- O servidor escuta só em `127.0.0.1` e só atende pelo nome `cupula.localhost`. Não há opção para abrir na rede.
- O banco inteiro é cifrado (SQLCipher) e cada anexo é cifrado com AES-256-GCM. A chave é derivada da senha mestra com Argon2id e vive só na memória do processo.
- A sessão usa cookie `HttpOnly`, `Secure` e `SameSite=Strict`; há proteção de CSRF, CSP restritiva e limite de tentativas de senha.
- Backups são sempre cifrados. A exportação em claro só sai a pedido e com a senha mestra. Logs e mensagens de erro não levam conteúdo sensível.

O resumo completo, as ameaças e os riscos aceitos estão em [SECURITY.md](SECURITY.md).

## Documentação

- [Guia de backup e restauração](docs/guia-backup.md): backup diário, manual, restaurar, exportar, importar e o que fazer quando algo dá errado.
- [Como a Cúpula é construída com IA](docs/processo.md): o estudo de caso do contrato, das pistas, do PR, da revisão e do CI, com os números e os limites.
- [Lições](docs/licoes.md): o que deu errado em cada fase, a causa e a barreira que ficou, com o placar de retrabalho.
- [Arquitetura](docs/arquitetura.md): banco, API, estados e segurança HTTP, com uma seção por fase.
- [Decisões (ADRs)](docs/adr/): por que cada escolha de arquitetura foi feita.
- [Contratos das fases](docs/contratos/): o que cada fase prometeu entregar e o que mudou na construção.
- Relatórios de cada fase: [segurança](docs/seguranca/), [revisão de código](docs/revisao/), [QA no navegador](docs/qa/) e [medições de desempenho](docs/medicoes/).
- [Progresso](PROGRESSO.md): o que está feito, o que está em andamento e as próximas fases.
- [Segurança](SECURITY.md): o que protegemos, de quem e como.
