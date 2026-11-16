# Fase 3 — spike P0 na conta real do Google

Data: 16/11/2026. Executado pelo orquestrador no Chrome do dono, com autorização explícita, na
conta real e **só** no calendário de teste `Cupula teste` (decisão 12 do `PROGRESSO.md`). O app
estava em **Testando** no Google Auth Platform (ver "Publicação" abaixo). Os eventos de teste
foram apagados no fim, nos dois lados; o calendário de teste ficou.

## Como foi feito

A conexão foi feita pelo dono, pela tela (Configurações › Integrações › Conectar Google), com os
dois escopos do contrato. O token fica cifrado no cofre, atrás da senha mestra; por isso o spike
não usou script próprio contra o Google: cada passo chamou a API da Cúpula (`/api/v1/...`) na aba
já desbloqueada, e o **motor real** fez as requisições. O lado do Google foi conferido na tela do
Google Agenda, e uma edição remota foi feita lá, para provocar o `412`.

Série usada: semanal, 4 ocorrências, terça às 10h (`America/Sao_Paulo`), criada na Cúpula no
calendário espelho e enviada ao Google.

## Resultados

| Verificação do contrato (2.8, 2.5, 2.6)                               | Resultado          | Evidência                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PATCH` direto no id de instância `<masterId>_<originalStart em UTC>` | **Passou**         | "Só este" na 2ª ocorrência: `pushed:1`, `errors:0`; no Google a ocorrência abre com "Este evento / Todos os eventos" (continua instância da série), e a volta trouxe a instância casada com a exceção local.                                                            |
| Apagar uma ocorrência (`EXDATE` em UTC na série)                      | **Passou**         | 3ª ocorrência apagada com "só este": sumiu no Google, as outras ficaram.                                                                                                                                                                                                |
| "Este e os próximos" (divide a série)                                 | **Passou**         | A partir da 4ª: série antiga com `UNTIL` (o Google mostra "até 8 dez."), série nova "Spike próximos" em 8/12; sem erro.                                                                                                                                                 |
| `If-Match` → `412` e conflito pelo mais recente                       | **Passou**         | Título mudado no Google ("Google terceira") e, depois, na Cúpula ("Cúpula terceira"); a rodada deu `conflicts:1`, registro `reason: precondition_failed`, `fields: [title]`, `winner: local` (a edição local era a mais recente), e o reenvio com o `etag` novo passou. |
| `409 duplicate` do `iCalUID`                                          | **Não exercitado** | Só acontece quando a resposta de um `insert` se perde e o envio repete. Não há como provocar pela tela sem simular falha de rede; segue coberto pelo servidor falso (S31, REV-3-13).                                                                                    |

## Achado: "só este" sem mudar horário movia a ocorrência no Google

**Corrigido.** Editar só o título de uma ocorrência (a 2ª, em 24/11) fez o Google mover essa
instância para 17/11, a data da **primeira** ocorrência; a puxada seguinte gravou o horário
errado na Cúpula.

- Causa: `exceptionContent` (e `instanceContent`) em
  `packages/domain/src/services/google-sync-push.ts` herdavam `startAt`/`endAt` da **linha da
  série**, que guarda só a primeira ocorrência. A expansão local herda da ocorrência gerada pela
  regra, por isso a tela da Cúpula não mostrava o erro antes do envio.
- Correção: `occurrenceBase(series, recurrenceAt)` — início no `recurrenceAt` da ocorrência, fim
  com a duração da série; em dia inteiro, a data da ocorrência e o mesmo número de dias.
- Teste: `"só este" sem horário mantém a data da ocorrência no Google (achado do spike P0)` em
  `google-sync-push.test.ts` — falha no código antigo, passa no novo.
- Reteste na conta real, depois de reiniciar o servidor: série nova "Spike B2" (quartas, 3
  ocorrências), "só este" no título da 2ª — ficou em 25/11 no Google e na Cúpula, também depois da
  ida e volta.

O servidor falso não pegava o caso porque os testes de instância sempre gravavam `startAt`/`endAt`
na exceção.

## Publicação: o app fica em "Testando"

O botão "Publicar app" fica desabilitado até a página de Branding estar completa, e o Google pede
logotipo, página inicial, política de privacidade e domínio autorizado — um app local em
`127.0.0.1`, de uso pessoal, não tem nada disso. O dono decidiu ficar em **Testando**, com o
próprio e-mail como usuário de teste. Consequência: o Google expira a autorização em 7 dias; a
Cúpula marca a conta como "reconectar", avisa no sino, e "Reconectar" nas Configurações resolve
sem perder dados. A tela de consentimento mostra "O Google não verificou este app", o que é
esperado.

## O que muda nas limitações

- "Só este", apagar ocorrência e "este e os próximos" em série do Google deixam de depender do
  spike: os três passaram na conta real. O modo autônomo continua como fallback para `404`/`410`.
- O `409 duplicate` continua verificado só no servidor falso.
