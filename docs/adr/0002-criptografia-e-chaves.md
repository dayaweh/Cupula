# ADR 0002: Criptografia em repouso e hierarquia de chaves

Data: 11/11/2026. Estado: aceito.

## Decisão

- Banco inteiro criptografado com SQLCipher (`better-sqlite3-multiple-ciphers`).
- Anexos criptografados um a um com AES-256-GCM.
- Chave mestra aleatória, embrulhada por uma chave derivada da senha mestra com Argon2id. Subchaves por HKDF.
- A chave fica só na memória do processo. Depois de reiniciar, o banco permanece fechado até o login. Guardar a chave no cofre do sistema operacional fica como opção futura nas configurações.

## Motivo

Criptografia por campo quebraria a busca FTS5 e os filtros em Finanças e Pessoas, e deixaria fácil esquecer um campo. Criptografar tudo cobre Finanças, CRM, Cofre de Documentos, tokens de integrações e chave de API de uma vez.

## Verificado

No Node 26 em Windows: o cabeçalho do arquivo não fica em claro, FTS5 funciona dentro do banco criptografado, abrir sem chave ou com chave errada falha.

## Consequências

- Tarefas de fundo (backup, lembretes, sincronização) só rodam depois do primeiro login após cada inicialização.
- Esquecer a senha mestra significa perder o acesso. Não existe recuperação; a documentação precisa dizer isso com clareza.
- A pasta de arquivos não é legível fora do app. A exportação completa entrega tudo em claro.
- Anexos são cifrados inteiros na memória, com limite de 50 MiB. Arquivos maiores vão exigir cifra em blocos (novo ADR).
