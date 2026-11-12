# ADR 0003: Autenticação e sessões

Data: 11/11/2026. Estado: aceito.

## Decisão

- A senha mestra é verificada pelo sucesso em desembrulhar a chave mestra. Não há hash de senha separado.
- Sessão por token opaco em cookie `HttpOnly` e `SameSite=Strict`; o banco guarda só o SHA-256 do token.
- Bloqueio por inatividade trava a sessão do navegador (`423`), sem fechar o banco.
- Limite de tentativas com recuo exponencial, persistido fora do banco para valer também com o banco selado.

## Preparado, não implementado

Passkey e 2FA: uma tabela `auth_credentials` (tipo, dados públicos, contador) entra quando o recurso for ativado. A segunda etapa acontece depois da senha, porque a senha é o que abre o banco.

## Consequências

Reiniciar o servidor encerra o acesso até novo login, mesmo com cookie válido.
