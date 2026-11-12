# ADR 0005: Backup e exportação

Data: 11/11/2026. Estado: aceito.

## Decisão

- Backup automático diário em pasta com cópia consistente do banco com `VACUUM INTO`, `keystore.json`, anexos e manifesto com SHA-256. Mantém os 14 mais recentes. Backup antes de cada migração.
- Motivo do `VACUUM INTO`: a API de backup online do SQLite não funciona com banco cifrado no `better-sqlite3-multiple-ciphers`; o `VACUUM INTO` lê em uma única transação e já grava a cópia cifrada.
- O backup é sempre criptografado, porque banco e anexos já são. O pedido original era criptografia opcional; aqui ela é permanente.
- Exportação completa é em claro (JSON de todas as tabelas e arquivos decifrados), feita só a pedido e com aviso.
- Restauração e importação rodam por linha de comando, com o servidor parado.

## Consequências

- Restaurar um backup exige a senha mestra da época do backup (o `keystore.json` vai junto).
- Anexos entram por ligação física quando o destino está no mesmo disco. Isso economiza espaço, mas não protege contra falha do disco: a documentação recomenda apontar a pasta de backups para outro disco.
