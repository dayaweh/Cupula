# Primeiro acesso e entrar

O primeiro acesso cria a senha mestra e o cofre cifrado pela tela de boas-vindas, recusa uma senha
fraca antes de criar qualquer coisa e leva à Tela Inicial. Depois o usuário sai pelo menu da sessão,
vê uma recusa genérica ao errar a senha e entra de novo com a senha certa.

## Sub-features

- `acesso-criar` cria o cofre pela tela com senha mestra, confirmação e ciência da falta de
  recuperação.
- `acesso-fraca` recusa senha com menos de 10 caracteres e mostra a regra; nada é criado.
- `acesso-sair` encerra a sessão pelo menu “Sessão” e volta para “Que bom ver você”.
- `acesso-entrar` recusa senha errada com mensagem única e entra com a senha certa.
- `acesso-estado` confirma pela API que a sessão existe depois de criar o cofre e depois de entrar
  de novo.

## How to get to it (user POV)

- Abra `http://cupula.localhost:<porta>` numa instância nova: a tela “Boas-vindas à Cúpula” pede a
  senha mestra, a confirmação e a ciência de que não há recuperação.
- Escolha “Criar senha e entrar” para criar o cofre e chegar à Tela Inicial.
- No cabeçalho, escolha o botão “Sessão” e o item “Sair” para voltar à tela de entrada.
- Na tela “Que bom ver você”, informe a senha mestra e escolha “Entrar”.

## Driving it with verify-cupula

Preconditions:

- Uma execução recém-subida, com `state=uninitialized` (o launch imprime “estado do cofre:
  uninitialized”). O primeiro acesso não existe depois que o cofre foi criado.
- `node .claude/skills/verify-cupula/scripts/doctor.mjs --run <run>` terminou em `PRONTO`.
- Use o mesmo `--run` em todos os comandos.

Rode o fluxo inteiro uma vez:

```sh
node .claude/skills/verify-cupula/scripts/drive.mjs --run <run> --flow acesso
```

- **Abrir a porta de entrada.** O comando abre `/`; a tela mostra o título `Boas-vindas à Cúpula`, a
  frase `Não existe recuperação de senha`, os campos `Senha mestra` e `Repita a senha` e a caixa
  `Entendi que não há como recuperar a senha.`. Artefato `01-boas-vindas.png`/`.aria.txt`.
- **Recusar senha fraca.** O comando preenche `curta` nos dois campos, marca a ciência e escolhe
  `Criar senha e entrar`; aparece `A senha precisa ter no mínimo 10 caracteres.` e a tela continua
  no primeiro acesso. Artefato `02-senha-fraca-recusada.*`.
- **Criar o cofre.** O comando troca para a senha descartável da skill nos dois campos e escolhe
  `Criar senha e entrar`; chega à Tela Inicial com o título `Bom dia.`/`Boa tarde.`/`Boa noite.`,
  `Hoje é …`, a região `Lembretes` e `Nenhum lembrete pendente`. Artefato
  `03-inicio-depois-do-primeiro-acesso.*` e a leitura `03-status-autenticado.json` com
  `authenticated: true`.
- **Sair.** O comando escolhe `Sessão` e `Sair`; a tela volta para o título `Que bom ver você`.
  Artefato `04-depois-de-sair.*`.
- **Senha errada.** O comando preenche uma senha qualquer e escolhe `Entrar`; aparece um `alert`
  com `Não foi possível autenticar. Confira a senha e tente de novo.`, sem dizer se a senha existe.
  Artefato `05-senha-errada.*`; o `401` deliberado de `/api/v1/auth/login` fica registrado como erro
  de console permitido no `summary.json`.
- **Entrar de novo.** O comando preenche a senha descartável e escolhe `Entrar`; volta à Tela
  Inicial. Artefato `06-entrou-de-novo.*` e `06-status-final.json` com `authenticated: true`.
- **Prova.** Confira `<run>/acesso/summary.json` com `"passed": true` e os artefatos acima em
  `.claude/skills/verify-cupula/evidence/<run>/acesso/`.

## Gotchas

- O fluxo falha de propósito se o cofre já existir (`state` diferente de `uninitialized`): rode
  `launch.mjs` de novo e use o novo `run`. Não contorne criando o cofre pela API para “provar” o
  primeiro acesso — isso pularia justamente a tela.
- A senha mínima é de 10 caracteres; a confirmação precisa ser igual. A tela valida antes de chamar
  o servidor; uma mensagem de erro visível não basta, confira que o cofre não foi criado.
- O erro de console `401 (Unauthorized)` do login errado é esperado e permitido **somente** neste
  fluxo. Qualquer outro erro de console ou CSP reprova.
- Depois de cinco tentativas erradas o servidor responde `429` e bloqueia por 30 s. Esse caminho
  (contagem e botão `Aguarde m:ss`) ainda não tem fluxo próprio; se for exercitá-lo, use uma
  instância nova e não misture com outro fluxo.
- A tela de bloqueio automático e o desbloqueio também não têm fluxo aqui; o e2e cobre o bloqueio.
- O botão do cabeçalho se chama exatamente `Sessão`; o item de menu é `Sair`.
