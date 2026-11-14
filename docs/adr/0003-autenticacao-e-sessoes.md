# ADR 0003: Autenticação e sessões

Data: 11/11/2026. Estado: aceito.

## Decisão

- A senha mestra é verificada pelo sucesso em desembrulhar a chave mestra. Não há hash de senha separado.
- Sessão por token opaco em cookie `HttpOnly` e `SameSite=Strict`; o banco guarda só o SHA-256 do token.
- Bloqueio por inatividade trava a sessão do navegador (`423`), sem fechar o banco.
- Limite de tentativas com recuo exponencial, persistido fora do banco para valer também com o banco selado.

## Revisão de 13/11/2026 (auditoria da fase 0, SEG-0-01, 05, 09 e 10)

- **Nome canônico.** O navegador chega à Cúpula por `http://cupula.localhost:<porta>`. Os navegadores resolvem `*.localhost` para o loopback sem consultar DNS; o servidor continua escutando só em `127.0.0.1`. Motivo: cookies não se separam por porta (RFC 6265 §8.5), e com o host `127.0.0.1` o token ia para qualquer serviço local que a pessoa abrisse. Com um nome próprio, o cookie só volta para `cupula.localhost`.
- **Host e Origin.** A API só atende `Host: cupula.localhost:<porta>` e `Origin: http://cupula.localhost:<porta>`. GET ou HEAD fora de `/api` em `127.0.0.1:<porta>` ou `localhost:<porta>` recebe `308` para o mesmo caminho no nome canônico, montado com valores do servidor (o `Host` recebido nunca entra na URL). O resto é `403`.
- **Sec-Fetch-Site.** Na `/api`, só `same-origin`, `none` ou ausente (cliente fora do navegador). Fora da `/api`, o mesmo, com uma exceção: navegação de documento (`GET`/`HEAD`, `Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document`) passa com qualquer valor. Ela chega como `cross-site` quando vem de um link ou de um redirecionamento a partir de outro site, só recebe o front (sem dado), não leva o cookie `SameSite=Strict` e não pode ser embutida em moldura (`frame-ancestors 'none'`).
- **Cookie.** `__Host-cupula_session`, com `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/` e sem `Domain`. `cupula.localhost` é contexto seguro para o navegador mesmo em http: conferido no Chrome que o cookie `Secure` com prefixo `__Host-` é aceito e devolvido ali, e que páginas em `127.0.0.1:<outra porta>` e `localhost:<outra porta>` não o recebem.
- **Inatividade decidida pelo servidor.** Requisições automáticas do cliente levam `X-Cupula-Background: 1` e validam a sessão sem renovar o prazo; `GET /status` também não renova. Só ação da pessoa conta como atividade.
- **Reautenticação.** Trocar a pasta de backup e exportar em claro exigem a senha mestra no corpo da mesma requisição. O cofre confere com o mesmo limite de tentativas do login; senha errada é o erro genérico e não muda nada.
- **Registro.** Cada falha de senha (login, unlock, troca, reautenticação) e cada espera do limite viram uma linha `warn` no log do servidor, com `requestId`, ação e contagem; nunca senha ou token.

## Preparado, não implementado

Passkey e 2FA: uma tabela `auth_credentials` (tipo, dados públicos, contador) entra quando o recurso for ativado. A segunda etapa acontece depois da senha, porque a senha é o que abre o banco.

## Consequências

Reiniciar o servidor encerra o acesso até novo login, mesmo com cookie válido.

Endereços salvos como `http://127.0.0.1:4317` continuam funcionando pelo redirecionamento, mas a sessão antiga (cookie em `127.0.0.1`) não vale mais: entra-se de novo uma vez. O proxy de desenvolvimento do Vite reescreve `Host` para o nome canônico e só troca o `Origin` que for o do próprio front (`http://cupula.localhost:5173`).
