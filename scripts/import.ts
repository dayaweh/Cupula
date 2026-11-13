// Importa uma exportação em uma pasta de dados vazia. Uso: npm run import -- <pasta-da-exportacao>
import { existsSync } from 'node:fs';
import path from 'node:path';
import { importExport } from '@cupula/domain';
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
  const [exportArg, ...rest] = process.argv.slice(2);
  if (exportArg === undefined || rest.length > 0) {
    // A senha não entra aqui de propósito: argumento fica no histórico do shell.
    fail('Uso: npm run import -- <pasta-da-exportacao>');
    return 2;
  }
  // Relativo a onde o comando foi chamado (o npm troca a pasta atual para a raiz).
  const exportDir = path.resolve(process.env.INIT_CWD ?? process.cwd(), exportArg);
  if (!existsSync(path.join(exportDir, 'data.json'))) {
    fail('Essa pasta não tem data.json. Aponte para a pasta de uma exportação da Cúpula.');
    return 2;
  }
  const dataDir = resolveDataDir(process.env);
  if (existsSync(path.join(dataDir, 'keystore.json'))) {
    fail(
      `A pasta de dados já tem um cofre: ${dataDir}\n` +
        'A importação só funciona em uma pasta vazia. Use outra pasta em CUPULA_DATA_DIR.',
    );
    return 1;
  }
  if (await isPortInUse(resolvePort(process.env), LOOPBACK_HOST)) {
    fail('O servidor da Cúpula parece estar rodando. Pare o servidor antes de importar.');
    return 1;
  }

  say(`Exportação:     ${exportDir}`);
  say(`Pasta de dados: ${dataDir}`);
  const confirmed = await confirmTyped(
    'IMPORTAR',
    'Um cofre novo será criado nessa pasta de dados, com a senha mestra que você escolher agora.',
  );
  if (!confirmed) {
    fail('Importação cancelada. Nada foi alterado.');
    return 1;
  }

  const password = await askHidden('Senha mestra do cofre novo (não aparece na tela): ');
  const repeated = await askHidden('Repita a senha mestra: ');
  if (password !== repeated) {
    fail('As senhas não são iguais. Nada foi alterado.');
    return 1;
  }

  say('Importando. A derivação da chave leva alguns instantes.');
  const result = await importExport({ dataDir, exportDir, password });
  say(
    `Importação concluída: ${result.tables} tabelas, ${result.rows} linhas, ${result.files} arquivos.`,
  );
  say('A exportação continua em claro na pasta de origem. Guarde em lugar seguro ou apague.');
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  fail(describeFailure(error, 'Falha na importação.'));
  process.exitCode = 1;
}
