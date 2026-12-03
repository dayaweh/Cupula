# Revisão de código da fase 10.5 — qualidade, vitrine e processo

Revisão de fim de fase (decisão 5 do contrato da 10.5), feita em 03/12/2026 em duas sessões separadas, sem acesso ao autor e sem editar código:

- **Opus 5.5**, com `/code-review high`, sobre o diff da fase desde `64eea60` e uma auditoria completa da fase 0.
- **GPT-6 Luna**, com o mesmo escopo, como segunda opinião.

O diff revisado vai de `64eea60` (30/11/2026, README do fechamento da fase 10) até o último commit da fase antes das correções, e cobre os PRs #3 a #24. As correções viraram o PR #25 (`cfdb294`) e o texto de Pessoas virou o PR #26, ainda aberto. O escopo foi leitura de código, contrato e afirmações dos PRs; o relatório não traz prova de execução de suíte, build ou e2e.

## Resumo

| Revisor | Achados | Médias | Baixas | Sem gravidade declarada | Corrigidos por ele    |
| ------- | ------- | ------ | ------ | ----------------------- | --------------------- |
| Opus    | 13      | 2      | 10     | 1                       | 6 de código + 1 texto |
| Luna    | 6       | 3      | 2      | 1                       | 0                     |

Os dois pegaram **2** achados iguais: a restauração e a importação que conferem o servidor parado só pela porta (B) e a falta de `docs/contratos/fase-0.md` (H). São **17 achados distintos** (13 + 6 − 2). Desses, **7 foram corrigidos** (6 de código no #25 e o texto no #26), **7 ficaram registrados como risco**, **1 foi avaliado sem mudança** e **2 não eram defeito**.

## Tabela de achados e destino

| #   | Achado                                                                    | Opus        | Luna  | Real?                                                     | Destino                  | Resultado                     |
| --- | ------------------------------------------------------------------------- | ----------- | ----- | --------------------------------------------------------- | ------------------------ | ----------------------------- |
| 1   | Semana pelo dia e mês pela fatura na revisão semanal                      | média       | —     | não é defeito: regra decidida pelo dono em 02/12 (PR #14) | nenhum                   | sem mudança                   |
| 2   | Barra de rolagem do quadro de projetos com referência nula                | baixa       | —     | provável                                                  | pista R                  | corrigido no #25              |
| 3   | `contactAlt` "Falei com ela, {nome}" com gênero                           | baixa       | —     | real (texto vem do contrato da fase 7)                    | decisão do dono          | corrigido no #26 ("Já falei") |
| 4   | `afterEach` volta ao relógio real                                         | baixa       | —     | real                                                      | pista R                  | corrigido no #25              |
| 5   | Relógio do servidor do e2e não cobre `new Date()`                         | baixa       | —     | a avaliar                                                 | pista R                  | avaliado, sem mudança         |
| 6   | Spec 93 empilha falhas do Google falso                                    | baixa       | —     | provável                                                  | pista R                  | corrigido no #25              |
| 7   | Pages não publicado                                                       | —           | média | não é defeito: decisão do dono pendente                   | dono                     | pendente                      |
| 8   | Verificação de layout ignora filho cortado por pai com `overflow: hidden` | —           | baixa | real, limite da verificação                               | registrar                | registrado                    |
| 9   | Defender excluído no runner do CI                                         | —           | baixa | real; runner efêmero                                      | registrar, área sensível | registrado                    |
| A   | Exportação em claro sem modo `0600`                                       | média       | —     | real (POSIX)                                              | pista R                  | corrigido no #25              |
| B   | Restauração e importação conferem o servidor só pela porta                | baixa-média | média | real; no Windows falha seguro                             | risco registrado         | registrado                    |
| C   | Backup pode correr com a limpeza de anexos                                | baixa       | —     | a confirmar                                               | registrar                | registrado                    |
| D   | Prefixo `files/xx` do manifesto não confere com o id                      | baixa       | —     | real                                                      | pista R                  | corrigido no #25              |
| E   | `auth-state.json` corrompido zera a espera de tentativas                  | baixa       | —     | real, risco pequeno                                       | registrar                | registrado                    |
| F   | Pasta `.restauracao-*` órfã                                               | baixa       | —     | real                                                      | pista R                  | corrigido no #25              |
| G   | Manifesto pode omitir anexo; blobs não são conferidos contra o banco      | —           | média | real, exige manifesto editado                             | risco registrado         | registrado                    |
| H   | `docs/contratos/fase-0.md` não existe                                     | sim         | sim   | real (regras nos ADRs 0003 e 0005)                        | registrar                | registrado                    |

## Quem pegou o quê

| Grupo                                 | Achados                                                                           | Números |
| ------------------------------------- | --------------------------------------------------------------------------------- | ------- |
| Só o Opus, corrigidos no #25          | 2 (rolagem), 4 (relógio), 6 (Google falso), A (0600), D (prefixo), F (pasta órfã) | 6       |
| Só o Opus, decisão do dono            | 3 (texto "Falei com ela")                                                         | 1       |
| Só o Opus, registrados                | C (backup), E (auth-state)                                                        | 2       |
| Só o Opus, sem defeito ou sem mudança | 1 (semana), 5 (relógio do servidor)                                               | 2       |
| Os dois                               | B (restauração só pela porta), H (contrato da fase 0)                             | 2       |
| Só a Luna, registrados                | 8 (layout), 9 (Defender), G (manifesto)                                           | 3       |
| Só a Luna, sem defeito                | 7 (Pages)                                                                         | 1       |

A conclusão que os números permitem, **para esta fase**: todos os defeitos de código corrigidos saíram do Opus (6), mais a decisão de texto que virou o #26; a Luna não trouxe defeito corrigível que o Opus não tivesse visto, mas trouxe 3 riscos reais que só ela viu e confirmou 2 dos 2 em comum. Na revisão de fim de fase, a segunda opinião não mudou o código; mudou o registro de risco. Como revisora dos PRs de correção, porém, a Luna pegou **2 defeitos que as próprias correções criaram** (#25: restauração respondendo sucesso sem instalar o backup; #26: desfazer de contato antigo), ambos corrigidos com teste. O limite é que isso é **uma fase só**, com revisores de modelos diferentes, sem medição de tempo ou custo por revisão e sem uma terceira opinião para desempatar. Não dá para generalizar a taxa de acerto.

## O que foi corrigido

Os seis defeitos de código viraram o PR #25, cada um com teste visto falhando antes (o texto de Pessoas virou o PR #26):

1. **Relógio dos testes** (`test-support/fixed-clock.setup.ts`): o `afterEach` voltava ao relógio real e um `beforeAll`/`afterAll` entre testes lia a data do computador; agora volta ao instante fixo.
2. **Exportação em claro** (`services/exporter.ts`): `data.json` e anexos decifrados passam a ser gravados com `0o600` e as pastas com `0o700`, como o keystore. Vale em Linux e macOS; no Windows o modo não se aplica e não foi medido em POSIX (a máquina e o runner do CI são Windows).
3. **Pasta de restauração órfã** (`partials.ts`, `cli.ts`, `vault.ts`): `.restauracao-*` que sobra de uma restauração interrompida é removida no login, com as mesmas proteções das outras limpezas.
4. **Verificação do backup** (`backup-folder.ts`): `files/xx/<id>` só passa se `xx` for o começo do id; antes, o manifesto era aceito e o anexo era restaurado num lugar onde o app não o acharia.
5. **Barra de rolagem do quadro** (`board.tsx`): a referência era ligada antes de a área existir quando o quadro carregava antes das cúpulas, e não voltava; passou a usar referência por callback.
6. **Spec 93 e Google falso**: as falhas simuladas eram empilhadas a cada teste sem limpeza; agora são armadas uma vez e limpas no fim (`clearFailures`).
7. **Texto de Pessoas**: "Falei com ela" virou "Já falei", e o nome acessível, "Já falei com {nome}" (PR #26, decisão do dono em 03/12/2026).

O achado 5 (relógio do servidor) foi **avaliado sem mudança**: nenhuma tela usa `new Date()` sem argumento no servidor; os três usos restantes (criação do cofre, validação do ano e reserva do Frankfurter, que o e2e substitui por um falso) não mudam as telas medidas (PR #25).

## A correção que criou defeito novo

A revisão do próprio PR #25 (GPT-6 Luna, rodada 1 em `0ee97dc`) achou que a limpeza nova da pasta de restauração podia apagar o preparo se um login rodasse no meio — cenário possível com o servidor em outra porta — e a restauração responder **sucesso sem instalar o backup**. Corrigido em `437697d`: a restauração confere que a cópia está lá antes de mexer nos dados atuais e, se ela sumir depois, a troca falha e tudo volta. O teste novo (`cli-stage.test.ts`) simula a pasta sumindo no meio: falhava com "promise resolved instead of rejecting" e passou com a correção. Na rodada 2, em `437697d`, a correção foi confirmada e o teste ganhou a conferência de que um dado gravado depois do backup continua lá quando a troca falha (`be55824`).

A lição: uma limpeza nova é uma escrita nova. Ela precisa provar que o que vai apagar não é o que a operação ainda usa, e o teste precisa simular a corrida, não só o caminho feliz.

O mesmo aconteceu no PR #26. A revisão (GPT-6 Luna, rodada 1 em `663c152`) achou que, ao trocar o texto gravado para "Já falei", o desfazer pelo histórico de um contato registrado antes da troca falharia como "item alterado depois", porque o app procurava a interação só pelo texto novo. Corrigido em `5b78595`: o desfazer reconhece os dois textos. O teste novo grava uma interação com o texto antigo: falhava com esse erro e passou com a correção.

A lição: trocar um texto que o app grava é uma migração de dado, mesmo sem mudar o banco. O que já está gravado continua com o texto antigo, e todo lugar que compara por esse texto precisa aceitar os dois.

## O que ficou registrado como risco

Sem correção nesta fase, por decisão de escopo ou por exigirem condição específica:

- **B — restauração e importação conferem o servidor parado só pela porta.** Com outra porta, em Linux e macOS, o servidor continuaria gravando no banco movido; no Windows o rename falha e a restauração volta atrás. Achado dos dois revisores.
- **C — backup automático pode correr com a limpeza de anexos** (Opus; a confirmar).
- **E — `auth-state.json` corrompido zera a espera de tentativas** (Opus); quem escreve na pasta já tem o cofre.
- **G — o manifesto pode omitir um anexo e os blobs não são conferidos contra o banco antes de restaurar** (Luna); exige manifesto editado.
- **8 — a verificação de layout ignora filho cortado por pai com `overflow: hidden`** (Luna); é limite da verificação, não da tela.
- **9 — o CI exclui a pasta do repositório do Defender do runner** (Luna); o runner é efêmero e a decisão é do PR #4.
- **H — não existe `docs/contratos/fase-0.md`**; as regras da fase 0 estão nos ADRs 0003 e 0005 (os dois revisores).

## O que não era defeito

- **1 — semana pelo dia e mês pela fatura na revisão semanal:** a regra foi decidida pelo dono em 02/12/2026 e está no PR #14; o revisor leu como inconsistência.
- **7 — Pages não publicado:** é decisão do dono, pendente, e não uma falha do código. A demonstração é local e o `README.md` não promete publicação.

## Verificação depois das correções

- PR #25: pacotes do servidor e domínio com 5.020 testes em 308 arquivos; web com 3.216 em 289; `tsc` da raiz, da web e do e2e, ESLint e Prettier nos 15 arquivos.
- Verificação final da fase, na árvore do PR #26: **8.237 testes de unidade verdes em 598 arquivos** e **e2e completo dos 17 projetos com 629 verdes e nenhuma falha** (`mobile` em duas metades por memória), registrada no corpo do PR #26.
- O modo `0o600`/`0o700` não foi medido em POSIX: o teste confere o modo fora do Windows, e o runner do CI também é Windows.

## O que não foi verificado

- A revisão não traz saída de teste, build ou e2e, nem captura de tela; o que ela prova é a leitura do diff e das afirmações dos PRs.
- Não houve medição de tempo, custo ou tokens por revisão.
- A auditoria da fase 0 foi de código; o comportamento em runtime da fase 0 não foi reexecutado.
- As larguras de 768–1024 px, leitor de tela real e Firefox/Edge/Safari continuam fora de todas as medições.
