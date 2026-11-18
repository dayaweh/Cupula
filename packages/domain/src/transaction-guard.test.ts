import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * ADR 0008 (risco R6 do contrato da fase 1): gravar dado do usuário fora de `Core.mutate` é
 * exceção. Só os arquivos abaixo podem chamar `transaction(...)` direto, cada um por um motivo
 * registrado: conteúdo de página e linhas de banco do bloco (ADR 0008), versões, purga,
 * manutenção do cofre (sessões, agendador, índice de busca, exportação) e o próprio desfazer.
 *
 * Um arquivo novo nesta lista precisa de justificativa no ADR 0008 ou em ADR próprio.
 */
const ALLOWED = [
  'core.ts',
  'scheduler.ts',
  'vault.ts',
  'services/activity.ts',
  // Fase 5 (contrato 2.5, 3.4, 4.4 e 4.7): a materialização das recorrências cria em lote pelo
  // caminho interno `createMany` daqui, não por uma transação da própria rodada. A transação é
  // necessária porque a escrita toca mais de uma tabela: a linha do lançamento, a atividade e o
  // índice de busca que o 3.4 pede para cada entidade `undoable` com `searchDoc`, com o teto da
  // soma conferido uma vez no fim do lote. O par `recurrence_id`/`occurrence_day` entra no
  // próprio `INSERT`, então o único parcial continua sendo a idempotência (R4) e a rodada não
  // precisa de transação própria.
  'services/finance-transactions.ts',
  // Fase 5 (contrato 2.9, 4.5 e 6.3): a importação de extrato grava o lote e os lançamentos
  // importados na **mesma** transação da prévia confirmada, sem uma entrada de atividade por
  // linha: a entrada é do lote, com o retrato de todas as linhas (I8), e nenhum conteúdo do
  // extrato entra no histórico além da descrição, que é dado do lançamento.
  'services/finance-import.ts',
  'services/exporter.ts',
  // Fase 5 (contrato 2.3 e 4.2): a semeadura preguiçosa das categorias padrão roda numa
  // transação curta na primeira leitura de um usuário sem nenhuma categoria. É estado de
  // partida do cofre, como `seedLifeAreas` na criação; não é dado do usuário nem entra no
  // histórico.
  'services/finance-categories.ts',
  'services/files.ts',
  // Fase 3 (contrato 3.4): `calendar_oauth_states` e `calendar_outbox` são estado interno do
  // motor, como `jobs` e `sessions`, e escrevem por `Core.transaction`, não por `mutate`.
  'services/google-accounts.ts',
  // Fase 3 (contrato 3.4): a fila de saída (`calendar_outbox`) é estado interno do motor;
  // `google-sync-push.ts` (B4) e `google-sync-pull.ts` (B3) escrevem por `Core.transaction`.
  'services/google-sync-pull.ts',
  'services/google-sync-push.ts',
  // Fase 3 (contrato 3.4 e 4.5): o motor grava o estado da conta que não é linha de tabela do
  // usuário (`last_sync_*`, `scan_watermark`, recuo) e a poda da fila/`state` por transação,
  // como já fazem a puxada e o envio.
  'services/google-jobs.ts',
  'services/index.ts',
  'services/note-databases.ts',
  'services/page-versions.ts',
  'services/pages-content.ts',
  'services/search.ts',
  'services/tags.ts',
];

const ROOT = import.meta.dirname;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(full);
    }
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [full] : [];
  });
}

describe('transações fora do mutate (ADR 0008)', () => {
  it('só os arquivos autorizados chamam transaction() direto', () => {
    const callers = sourceFiles(ROOT)
      .filter((file) => /\.transaction\(/u.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(ROOT, file).split(path.sep).join('/'))
      .sort();
    expect(callers).toEqual([...ALLOWED].sort());
  });
});
