# Guia de backup e restauração

Backup é a cópia que salva você de um disco queimado, de um arquivo corrompido ou de um erro seu. A Cúpula faz um backup por dia e deixa você fazer outros na hora. Este guia mostra como conferir, restaurar, exportar e importar.

**A regra de ouro:** um backup só serve se você conseguir abri-lo. Teste uma restauração de vez em quando, como explica o passo 6. E lembre: o backup é cifrado e abre com a senha mestra que valia na época em que foi feito.

## 1. Backup automático diário

O backup automático já vem ligado.

- **Quando roda:** todo dia às **03:00**, pelo fuso gravado no seu usuário (o padrão é `America/Sao_Paulo`). A hora muda em Configurações, em "Backup automático".
- **Se a Cúpula estiver fechada na hora marcada:** o backup sai quando você abrir e entrar. As tarefas de fundo só rodam com o cofre aberto.
- **Quantos guarda:** os **14 mais recentes** por padrão. O campo "Quantos manter" aceita de 1 a 365. A limpeza automática apaga só os backups **automáticos** mais antigos; manuais e os feitos antes de uma atualização não entram nessa conta.
- **Onde fica:** em `data/backups/<carimbo>/`, ou na pasta que você escolher em Configurações. O carimbo é a data e a hora em UTC. Cada backup é uma pasta própria.
- **O que tem dentro:** uma cópia consistente do banco (`cupula.db`), o cofre de chaves (`keystore.json`), os anexos e um `manifest.json` com o tamanho e o SHA-256 de cada item.
- **Criptografia:** o banco e os anexos já são cifrados, então o backup inteiro também é. Ele abre com a senha mestra que valia quando foi feito.
- **Conferência:** cada backup automático é verificado logo depois de ser criado. A verificação confere o manifesto e abre a cópia do banco com `PRAGMA integrity_check`. Se falhar, a tarefa registra o erro e tenta de novo mais tarde.

## 2. Backup manual e troca da pasta

**Backup manual:** em Configurações, seção de backup, clique em **"Fazer backup agora"**. Ele é gravado na mesma pasta do automático, marcado como "Manual", e **não pede senha**. Depois de criado, clique em **"Verificar"** se quiser conferir na hora (o manual não é verificado sozinho).

**Trocar a pasta de backup:** preencha "Pasta dos backups" e salve. Essa troca **pede a senha mestra**, porque o backup leva uma cópia de tudo. Regras da pasta:

- Só caminho absoluto deste computador. No Windows, com letra de unidade: `D:\Backups\Cupula`.
- Caminho de rede, relativo, com `..` ou com nome de dispositivo é recusado.
- A pasta não pode ficar dentro de `data/files/`.

Os backups que já existem **não são movidos**. A partir da troca, os novos vão para a pasta nova. A limpeza automática considera a pasta atual e a pasta padrão (`data/backups`).

## 3. Restaurar um backup

Restaurar troca o banco inteiro. Por isso o servidor precisa estar parado.

1. **Pare a Cúpula:** `Ctrl+C` no terminal onde o `npm start` está rodando.
2. Se você usa uma pasta de dados diferente da padrão, aponte a variável para ela **na mesma janela do terminal**:

   ```powershell
   $env:CUPULA_DATA_DIR = "D:\Cupula\dados"
   ```

3. Rode o comando com a pasta do backup (a que tem `manifest.json`). Use aspas se o caminho tiver espaço:

   ```powershell
   npm run restore -- "D:\Backups\Cupula\20261113-030000"
   ```

   Pode ser também um backup dentro de `data\backups`.

4. O comando confere, antes de mexer em qualquer coisa:
   - se a pasta tem `manifest.json`;
   - se o servidor está parado (porta livre);
   - se o manifesto está no formato certo e tem `cupula.db` e `keystore.json`;
   - se o tamanho e o SHA-256 de cada item conferem;
   - se a pasta do backup não está dentro de `data/files/`.

5. O comando mostra o backup e a pasta de dados e pede para você digitar **`RESTAURAR`**. Sem isso, nada muda. Depois pede a **senha mestra que valia quando o backup foi feito** — ela não aparece na tela nem vai para o histórico do terminal.

   Com a senha, o comando abre o `keystore.json` do backup, copia os itens para uma pasta temporária e roda `PRAGMA integrity_check` no `cupula.db` copiado. Se a senha não abrir o backup, ou se o banco estiver corrompido mesmo com o manifesto coerente, a restauração é recusada e **nada é alterado**. Não existe conferência de integridade sem a senha: o banco é cifrado e só abre com a chave guardada no `keystore.json`.

6. **O que acontece com os dados atuais:** eles não são apagados. `keystore.json`, `cupula.db` e `files/` saem para `data/_antes-da-restauracao-<carimbo>/`. O `auth-state.json`, a pasta `backups/` e a pasta `exports/` ficam onde estão. Os itens do backup já foram copiados para a pasta temporária e conferidos de novo pelo SHA-256; só então entram no lugar. Se algo falhar no meio, o comando desfaz a troca e a pasta volta a ser o que era.

7. Suba de novo com `npm start` e entre com a **senha mestra que valia quando o backup foi feito**. Se você trocou a senha depois, a senha antiga é a que abre esse backup — e ela volta a ser a senha atual. Se quiser, troque de novo depois de entrar.

8. Confirme que está tudo lá. Só então apague a pasta `_antes-da-restauracao-<carimbo>`. Ela guarda uma cópia cifrada do estado anterior, mas não é um backup completo: o comando `restore` não a aceita.

## 4. Exportar tudo

A exportação é uma cópia **em claro**, legível fora da Cúpula. Serve para levar os dados para outro lugar ou para inspecionar o conteúdo.

1. Em Configurações, abra **Exportar dados**.
2. Clique em **"Exportar dados"**. A tela avisa que o resultado sai sem criptografia e pede a **senha mestra**.
3. A pasta é criada em `data/exports/<carimbo>/` (ou dentro do seu `CUPULA_DATA_DIR`). O caminho aparece na tela. Não dá para escolher outra pasta.
4. Dentro dela ficam `data.json` (todas as tabelas, menos as sessões e o índice interno de busca) e `files/<id>` (os anexos já decifrados). Registros excluídos logicamente também entram.

**Risco:** qualquer pessoa com acesso à pasta consegue ler tudo. Guarde em lugar seguro ou apague depois de usar. A exportação não substitui o backup diário, que é cifrado.

## 5. Importar uma exportação

A importação cria um **cofre novo** a partir de uma exportação. Ela não substitui um cofre que já existe.

1. Pare a Cúpula (`Ctrl+C`) e aponte a pasta de dados para uma pasta **vazia** (sem cofre e sem anexos). O exemplo usa uma pasta temporária:

   ```powershell
   $env:CUPULA_DATA_DIR = "C:\Temp\cupula-importada"
   ```

2. Rode o comando com a pasta da exportação (a que tem `data.json`):

   ```powershell
   npm run import -- "D:\Cupula\exports\20261113-120000"
   ```

3. O comando confere se a pasta tem `data.json`, se a pasta de dados está vazia e se o servidor está parado. Pede para digitar **`IMPORTAR`** e depois a **nova senha mestra**, duas vezes (mínimo de 10 caracteres).
4. **O que é ignorado:** `sessions`, `backups`, `jobs` e `search_docs`. São estado da máquina de origem, não dados seus. O cofre novo cria as tarefas padrão de novo e refaz o índice de busca.
5. Os anexos são decifrados e cifrados de novo no cofre novo. Cada arquivo é conferido pelo SHA-256 do `data.json`. Se um anexo listado faltar na pasta, a importação continua, mas aquele arquivo fica sem conteúdo.
6. A exportação de origem **continua em claro**. Guarde ou apague.

Para usar os dados importados, rode `npm start` com a mesma variável `CUPULA_DATA_DIR` apontando para a pasta nova.

## 6. Boas práticas

- **Copie os backups para um disco externo.** O backup automático na mesma pasta de dados não protege contra o disco falhar. Copie a pasta do carimbo inteira, com o `manifest.json` dentro.
- **Melhor ainda: aponte a pasta de backup para outro disco** em Configurações. Se o disco não estiver conectado na hora marcada, o backup daquele dia falha; o agendador tenta de novo com espera crescente.
- **Teste uma restauração de vez em quando**, em uma pasta separada e sem tocar nos seus dados:

  ```powershell
  # com a Cúpula parada
  $env:CUPULA_DATA_DIR = "C:\Temp\cupula-teste"
  $env:CUPULA_PORT = "4318"
  npm run restore -- "D:\Backups\Cupula\20261113-030000"
  npm start
  ```

  Abra `http://cupula.localhost:4318`, entre com a senha daquele backup (o comando `restore` pede a mesma senha para conferir a integridade) e confira alguns dados. Depois pare com `Ctrl+C`, apague `C:\Temp\cupula-teste` e limpe as variáveis com `Remove-Item Env:CUPULA_DATA_DIR` e `Remove-Item Env:CUPULA_PORT`. O cookie de sessão é do nome `cupula.localhost`, não da porta, então a Cúpula de verdade vai pedir login de novo depois do teste.

- **Não edite nem renomeie arquivos dentro de um backup.** O manifesto guarda o SHA-256 de cada item; qualquer mudança faz a verificação e a restauração recusarem o backup.
- **Anote qual senha valia em cada época.** Depois de uma troca de senha, os backups antigos só abrem com a senha antiga.

## 7. O que fazer se...

### Esqueci a senha mestra

Não há recuperação. A senha é o que desembrulha a chave mestra; sem ela, o banco e os backups não abrem, nem com suporte. Também não adianta trocar arquivos de lugar.

A única saída é ter uma **exportação em claro** feita antes: importe-a em uma pasta vazia (passo 5) e crie uma senha nova. Por isso, exportar de vez em quando também é uma forma de seguro.

### Um backup está com problemas

Na lista de backups, clique em **"Verificar"**. A tela mostra "Íntegro" ou "Com problemas", com a lista do que não confere. O manifesto detecta item faltando, item alterado e conteúdo com SHA-256 diferente.

Se um backup falhar, tente um mais antigo. O comando de restauração recusa um backup que não passe na conferência do manifesto, que não abra com a senha informada ou cujo banco falhe na verificação de integridade — e termina com "Nada foi alterado." Nesse caso, não tente "consertar" o manifesto: copie para outro disco os backups que ainda passam.

### Troquei a senha mestra

Cada backup leva o `keystore.json` da época. Então:

- backups feitos **antes** da troca abrem com a **senha antiga**;
- backups feitos **depois** abrem com a **senha nova**;
- se você restaurar um backup antigo, a senha mestra **volta a ser a antiga**. Entre com ela e, se quiser, troque de novo.

Guarde a senha antiga até os backups antigos saírem de circulação. A limpeza automática remove os automáticos com o tempo, conforme "Quantos manter"; backups manuais e os feitos antes de atualização não são removidos sozinhos.
