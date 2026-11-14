# ADR 0005: Backup e exportação

Data: 11/11/2026. Estado: aceito.

## Decisão

- Backup automático diário em pasta com cópia consistente do banco com `VACUUM INTO`, `keystore.json`, anexos e manifesto com SHA-256. Mantém os 14 mais recentes. Backup antes de cada migração.
- Motivo do `VACUUM INTO`: a API de backup online do SQLite não funciona com banco cifrado no `better-sqlite3-multiple-ciphers`; o `VACUUM INTO` lê em uma única transação e já grava a cópia cifrada.
- O backup é sempre criptografado, porque banco e anexos já são. O pedido original era criptografia opcional; aqui ela é permanente.
- Exportação completa é em claro (JSON de todas as tabelas e arquivos decifrados), feita só a pedido e com aviso.
- Restauração e importação rodam por linha de comando, com o servidor parado.

## Revisão de 13/11/2026 (auditoria da fase 0, SEG-0-02, 03 e 10)

- A pasta de backup aceita só caminho absoluto local: com letra de unidade no Windows (`X:\...`), começando em `/` nos outros sistemas. Caminho de rede (UNC), `\\?\`, `\\.\`, relativo, sem unidade, com `.`/`..`, com caractere de controle, com nome de dispositivo (`CON`, `NUL`, `COM1`...) ou dentro da pasta dos anexos é recusado (`validateBackupDir`, no domínio). Valor gravado que não passe na regra volta à pasta padrão na leitura. Backup em rede, se um dia for desejado, entra por opção explícita em ADR próprio.
- Trocar a pasta de backup e exportar em claro exigem a senha mestra na mesma requisição.
- A limpeza (`prune`) só apaga uma pasta se o nome for um carimbo do servidor (`AAAAMMDD-HHMMSS`, com `-N`), se ela não for ligação simbólica nem junção e se o caminho real for filho direto do caminho real da raiz de backups atual ou da padrão (`data/backups`, onde ficam os feitos antes de uma troca de pasta). Fora disso, a linha sai da lista, a pasta fica e o log recebe um aviso sem o caminho.
- A importação ignora as tabelas `backups`, `jobs` e `sessions`: são estado operacional da máquina de origem, não dados da pessoa. O cofre novo cria as tarefas padrão.

## Consequências

- Restaurar um backup exige a senha mestra da época do backup (o `keystore.json` vai junto).
- Anexos entram por ligação física quando o destino está no mesmo disco. Isso economiza espaço, mas não protege contra falha do disco: a documentação recomenda apontar a pasta de backups para outro disco.
