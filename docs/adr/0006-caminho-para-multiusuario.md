# ADR 0006: O que falta para virar produto multiusuário

Data: 11/11/2026. Estado: registro, sem implementação.

## Já preparado

`user_id` em todas as tabelas; domínio separado de API e interface; `FileStore` e acesso ao banco atrás de interfaces; configuração por ambiente; i18n; contexto por chamada nos serviços.

## O que seria necessário

1. Contas: cadastro, verificação de e-mail, recuperação de acesso, passkey e 2FA, sessões por dispositivo.
2. Isolamento: trocar SQLite por Postgres com segurança por linha, ou um banco por usuário. Testes automáticos que tentam ler dados de outro usuário em cada serviço.
3. Chaves: a criptografia hoje depende de uma senha que abre o banco inteiro. Em servidor, cada usuário precisa de chave própria (envelope por usuário, KMS).
4. Armazenamento: implementação S3 do `FileStore`.
5. Permissões por item para compartilhamento (dono, pode ver, pode editar).
6. Cotas e limites por usuário na camada de serviços; cobrança.
7. LGPD: base legal, política de privacidade, exportação e exclusão a pedido, registro de operações, encarregado, contrato com operadores (incluindo o provedor de IA).
8. Operação: HTTPS, observabilidade, backups gerenciados, resposta a incidentes.
9. Sincronização do Google por webhooks em vez de polling.
