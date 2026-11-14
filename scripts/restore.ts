// Restaura um backup na pasta de dados. Uso: npm run restore -- <pasta-do-backup>
import { existsSync } from 'node:fs';
import path from 'node:path';
import { restoreBackup } from '@cupula/domain';
import { LOOPBACK_HOST, resolveDataDir, resolvePort } from '../apps/server/src/config.ts';
import {
  askHidden,
  confirmTyped,
  describeFailure,
  fail,
  isPortInUse,
  say,
} from './lib/terminal.ts';

async function main(): Promise<number> {
  const [backupArg, ...rest] = process.argv.slice(2);
  if (backupArg === undefined || rest.length > 0) {
    fail('Uso: npm run restore -- <pasta-do-backup>');
    return 2;
  }
  // Relativo a onde o comando foi chamado (o npm troca a pasta atual para a raiz).
  const backupDir = path.resolve(process.env.INIT_CWD ?? process.cwd(), backupArg);
  if (!existsSync(path.join(backupDir, 'manifest.json'))) {
    fail('Essa pasta não tem manifest.json. Aponte para a pasta de um backup da Cúpula.');
    return 2;
  }
  const dataDir = resolveDataDir(process.env);
  if (await isPortInUse(resolvePort(process.env), LOOPBACK_HOST)) {
    fail('O servidor da Cúpula parece estar rodando. Pare o servidor antes de restaurar.');
    return 1;
  }

  say(`Backup:         ${backupDir}`);
  say(`Pasta de dados: ${dataDir}`);
  const confirmed = await confirmTyped(
    'RESTAURAR',
    'Os dados atuais saem do lugar e o backup entra. Nada é apagado: o que estava na pasta\n' +
      'de dados fica em uma subpasta "_antes-da-restauracao-<carimbo>".',
  );
  if (!confirmed) {
    fail('Restauração cancelada. Nada foi alterado.');
    return 1;
  }

  // A senha não entra como argumento: ficaria no histórico do shell. Ela abre o
  // `keystore.json` do backup e só serve para conferir a integridade da cópia.
  const password = await askHidden('Senha mestra que valia quando o backup foi feito: ');
  say('Conferindo o banco do backup. A derivação da chave leva alguns instantes.');

  const result = await restoreBackup({ dataDir, backupDir, password });
  say(`Backup restaurado e verificado: ${result.items} itens.`);
  if (result.preservedDir !== null) {
    say(`Os dados anteriores estão em: ${result.preservedDir}`);
  }
  say('Suba o servidor e entre com a senha mestra que valia quando o backup foi feito.');
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  fail(describeFailure(error, 'Falha na restauração.'));
  process.exitCode = 1;
}
