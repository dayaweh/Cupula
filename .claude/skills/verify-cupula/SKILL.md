---
name: verify-cupula
description: "Sobe a Cúpula (app web local-first de vida pessoal, em pt-BR, servido em http://cupula.localhost) numa instância isolada, dirige o app como uma pessoa no Chrome via Playwright e captura evidência de tela e de API. Use quando precisar provar comportamento real depois de uma mudança, conferir um fluxo de usuário, reproduzir um bug na interface, validar contrato de tela ou API, ou quando pedirem 'verificar a Cúpula', 'testar no navegador', 'capturar evidência' ou 'provar que funciona'."
---

# Verificar a Cúpula

A Cúpula é um app web local-first (React + Hono + SQLite cifrado) cuja superfície principal é a
interface no navegador, em português. Esta skill sobe uma instância **isolada**, confere que ela é
mesmo da skill, dirige o app com Playwright no Chrome e grava a prova em disco. Ela existe para o
próximo agente, que nunca viu o app: cada comando abaixo é literal.

O harness é o `drive.mjs` (Playwright que o repositório já tem, sem `npm install`) e os fluxos em
`scripts/flows/`. O mapa de funcionalidades em [`features/`](./features/README.md) diz o que já tem
receita pronta e o que ainda não tem.

## Isolamento (obrigatório, antes de tudo)

**Nunca** use a pasta `data/` do repositório nem a porta `4317`: ali pode estar o app de verdade do
dono. **Nunca** use as portas do e2e (`4450`–`4455`). Esta skill sempre:

- cria uma pasta de dados nova em `os.tmpdir()` (`cupula-verify-<run>-*`) e passa em
  `CUPULA_DATA_DIR`;
- escolhe uma porta livre entre `4460` e `4479` e passa em `CUPULA_PORT`;
- sobe processo próprio, guarda o PID e encerra **só** esse PID (nunca por nome);
- neutraliza `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` para nenhuma prova falar com conta real.

`npm start` **não** serve para verificação: ele roda build, usa `data/` e a porta 4317. Não use.
Esta skill também **não roda build**: ela serve o `apps/web/dist` que já existe. Se o `dist` não
existir, peça um `npm run build` a quem cuida do repositório (outro agente pode estar usando o
build; não dispare um por conta própria). O doctor confere se o build mudou durante a execução.

## Subir (launch)

Da raiz do repositório:

```sh
node .claude/skills/verify-cupula/scripts/launch.mjs
```

Saída esperada (os valores variam): `Cúpula de verificação no ar em … ms.` e as linhas `run`,
`URL`, `PID`, `dados`, `estado do cofre`, `evidências`, `log`. Guarde o `run` impresso; os outros
comandos aceitam `--run <id>` (omitido, usam a execução mais recente).

O que o launch faz e espera:

- escolhe porta livre em 4460–4479 e recusa 4317/4450–4455;
- cria a pasta de dados temporária e sobe `node apps/server/src/main.ts` com `cwd` na raiz;
- espera `GET /api/v1/status` devolver `200` com um `state` (`uninitialized`, `locked` ou `open`);
- confere que `/` devolve o HTML do app (`<title>Cúpula</title>` e `<div id="root">`);
- grava `run.json` e `server.log` em `evidence/<run>/` e o estado em `.state/<run>.json`.

Pronto é **usável**, não só processo de pé: com a pasta vazia o app abre no primeiro acesso
(`Boas-vindas à Cúpula`); com cofre criado, na tela de entrar.

Se o launch falhar, ele mesmo mata o processo que subiu e remove a pasta temporária; as últimas
linhas do servidor aparecem no erro. Corrija (build ausente, porta ocupada) e suba de novo.

## Doctor

Antes de dirigir, sempre:

```sh
node .claude/skills/verify-cupula/scripts/doctor.mjs --run <id>
```

Ele é somente-leitura e responde “esta instância merece ser dirigida?”. Exige `[ok]` em todas as
conferências:

- URL canônica `http://cupula.localhost:<porta>` igual ao estado;
- porta na faixa da skill e fora de 4317/4450–4455;
- PID guardado vivo **e** dono da porta (via `netstat` no Windows, `lsof` no resto);
- `GET /api/v1/status` 200, `state` legível e versão igual a `apps/server/package.json`;
- `CUPULA_DATA_DIR` existente, dentro de `os.tmpdir()`, com prefixo `cupula-verify-` e fora de
  `data/`;
- `apps/web/dist/index.html` com o mesmo `mtime`/tamanho da subida (se outro processo regravou o
  build, a prova não vale: encerre e suba outra instância);
- `/` servindo o app.

Se der `NÃO PRONTO`, não dirija: `cleanup.mjs --run <id>` e `launch.mjs` de novo. Se a falha for
“build mudou”, espere o outro processo terminar o build e suba outra instância.

## Dirigir (drive)

Um fluxo por vez, com o mesmo `--run`:

```sh
node .claude/skills/verify-cupula/scripts/drive.mjs --run <id> --flow <nome>
node .claude/skills/verify-cupula/scripts/drive.mjs --list
```

Fluxos prontos (detalhe e seletores em `features/`):

| fluxo        | prova                                                                   |
| ------------ | ----------------------------------------------------------------------- |
| `acesso`     | primeiro acesso pela tela (senha fraca recusada), sair e entrar de novo |
| `notas`      | criar nota, digitar, autosave, recarregar e achar em Recentes           |
| `calendario` | criar evento pela agenda, achar no feed (tela e API) e recarregar       |
| `metas`      | criar hábito, marcar na Início, conferir sequência de 1 dia             |
| `financas`   | criar conta, lançar despesa, conferir lista, API e saldo da conta       |

`--headed` abre o Chrome visível para inspeção humana; a evidência é a mesma. Sem `--flow`, o
script lista os fluxos e falha.

O drive abre o Chrome (`channel: 'chrome'`, locale `pt-BR`, fuso `America/Sao_Paulo`, 1280×800),
cria o cofre pela API quando a instância está virgem (mesmos `/api/v1/auth/setup` e
`/api/v1/auth/login` do e2e, com os cabeçalhos `Origin` e `X-Cupula-Request: 1`), executa o fluxo
pelo caminho da pessoa e só passa se:

- as asserções de tela do fluxo passarem;
- a leitura de API confirma o efeito (cada fluxo salva a resposta em JSON);
- não houver erro de JavaScript, violação de CSP nem erro de console. A única exceção declarada é
  o `401` deliberado do login errado no fluxo `acesso`, registrado no `summary.json`.

Falhou: o script grava `falha.png`, `falha.aria.txt` e `summary.json` com a mensagem e os erros de
console, e sai com código 1. **Não enfraqueça a asserção para passar**; conserte a skill/fluxo ou
relate o bug do app. Depois de qualquer tentativa quebrada, rode o `cleanup` mesmo assim.

Para uma funcionalidade ainda sem fluxo, use os seletores do mapa e escreva um fluxo novo em
`scripts/flows/` seguindo os existentes; não dirija “no olho” sem gravar evidência.

## Evidência

Tudo vai para `.claude/skills/verify-cupula/evidence/<run>/` (no repositório, **gitignored**):

```text
evidence/<run>/
  run.json                 # URL, PID, porta, pasta de dados, commit, build da subida
  server.log               # saída do servidor daquela instância
  doctor.json              # última conferência do doctor
  cleanup.json             # como a instância foi encerrada (depois do cleanup)
  <fluxo>/
    01-....png             # capturas de tela em ordem
    01-....aria.txt        # árvore de acessibilidade do mesmo instante
    02-api-....json        # pedido + resposta da API que confirma o efeito
    summary.json           # passou/falhou, resultado, artefatos, erros de console
    falha.png/falha.aria.txt # só quando falha
```

Fica no repositório de propósito: sobrevive à limpeza da pasta temporária, é fácil de abrir
agora e de citar no relatório; o `.gitignore` impede que prova com dado pessoal vá para o commit.

Padrões da prova:

- exercite o caminho real da pessoa (diálogos, menus, teclado), nunca um setter interno nem rota
  só de teste;
- capture a **ação e o estado resultante**, não só a tela final;
- mutação precisa de segunda leitura: recarregue a tela e/ou leia a API (`GET`) para confirmar que
  ficou gravado; abra a segunda visão (Recentes, saldo da conta, sequência do hábito);
- a evidência nomeia o fluxo e o `run`; um `summary.json` verde sem as capturas e o JSON de API
  não é prova completa;
- não apague evidência no cleanup, nem “conserte” o dado por fora e recapture.

## Encerrar (cleanup)

```sh
node .claude/skills/verify-cupula/scripts/cleanup.mjs --run <id>
```

- mata **só** o PID guardado, com `SIGTERM` e, se preciso, `taskkill /PID` (Windows) ou `SIGKILL`;
- confere que a porta foi liberada;
- apaga a pasta `cupula-verify-*` em `os.tmpdir()` (com guarda: recusa qualquer caminho que não
  seja essa pasta; nunca `data/`);
- grava `cleanup.json` e **preserva** `evidence/<run>/`.

Depois do encerramento, confirme que a prova continua no lugar:

```sh
ls .claude/skills/verify-cupula/evidence/<run>/
```

Se a limpeza não fechar tudo, o estado fica para uma nova tentativa; resolva antes de subir outra
instância. Nunca mate por nome (`node`, `chrome`) nem a força um `data/` alheio.

## Helpers

| script                      | para quê                                                       |
| --------------------------- | -------------------------------------------------------------- |
| `scripts/launch.mjs`        | sobe a instância isolada, espera ficar usável e imprime o run  |
| `scripts/doctor.mjs`        | confere instância, porta, dados, build e `status` (só leitura) |
| `scripts/drive.mjs`         | executa um fluxo mapeado e grava a evidência                   |
| `scripts/drive.mjs --list`  | lista fluxos e descrições                                      |
| `scripts/cleanup.mjs`       | mata o PID guardado, remove dados temporários, guarda a prova  |
| `scripts/lib.mjs`           | utilidades (estado, portas, HTTP, datas no fuso, dinheiro)     |
| `scripts/flows/common.mjs`  | API de dentro da página, `ensureVault`, captura e `summary`    |
| `scripts/flows/<fluxo>.mjs` | um fluxo por funcionalidade                                    |

Todos são Node ESM (`.mjs`), rodam na raiz do repositório e não instalam nada.

## Roteiro de uma prova

```sh
node .claude/skills/verify-cupula/scripts/launch.mjs
node .claude/skills/verify-cupula/scripts/doctor.mjs --run <run>
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow financas
# confira summary.json e as capturas; então:
node .claude/skills/verify-cupula/scripts/cleanup.mjs --run <run>
ls .claude/skills/verify-cupula/evidence/<run>/financas/
```

Uma execução serve para mais de um fluxo (o cofre fica criado no primeiro), mas cada fluxo deve ser
lido com o próprio `summary.json`. Para provas independentes, suba instância nova por prova; é
barato (≈2–3 s) e evita que um fluxo veja dado do outro.

## Armadilhas

- `cupula.localhost` é obrigatório: a API recusa outro `Host` e o cookie `__Host-` só vale nesse
  nome. Não troque por `127.0.0.1`.
- Chrome é exigido (`channel: 'chrome'`), como no e2e. Sem Chrome, o drive falha no launch do
  navegador; instale/use a máquina do dono.
- O app inteiro fala só loopback. Se algo tentar rede externa, é bug; a skill não deve ter rede.
- O `401` do login errado é esperado e só é aceito no fluxo `acesso`; qualquer outro erro de
  console/CSP reprova.
- O relógio e o fuso importam: o contexto usa `America/Sao_Paulo` e os helpers calculam o dia
  local. Não compare data com `new Date().toISOString()`.
- Depois de cada `drive`, o formulário de Finanças continua aberto de propósito (é o comportamento
  do app); o fluxo fecha em `Cancelar`.
- Windows pode segurar arquivos por alguns instantes: o cleanup tenta de novo e informa se a pasta
  ficou. Não apague na mão sem conferir o caminho.
- Duas instâncias podem coexistir em portas diferentes, mas não compartilhe pasta de dados.

## Manter o mapa

O mapa em [`features/`](./features/README.md) é a fonte mantida: cada arquivo segue os quatro H2
(`Sub-features`, `How to get to it (user POV)`, `Driving it with verify-cupula`, `Gotchas`). Ao
mudar tela, rota ou rótulo, atualize o arquivo da funcionalidade e o fluxo correspondente; fluxo
que não existe ainda fica explícito nos `Gotchas`, nunca marcado como verificado por outro
caminho. Para uma passada de manutenção, use `/maintain-verification-skill` quando disponível.
