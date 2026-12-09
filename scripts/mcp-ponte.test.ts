import { spawn } from 'node:child_process';
import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { runBridge, resolveTimeout } from './mcp-ponte.ts';

const TOKEN = `cmcp_${'A'.repeat(43)}`;
const OUTRO_TOKEN = `cmcp_${'B'.repeat(43)}`;
const BRIDGE = fileURLToPath(new URL('./mcp-ponte.ts', import.meta.url));

interface RecordedRequest {
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

interface FakeServer {
  readonly url: string;
  readonly requests: RecordedRequest[];
  close(): Promise<void>;
}

function escutar(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });
}

function fechar(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
    server.closeAllConnections();
  });
}

function portaDe(server: ReturnType<typeof createServer>): number {
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('Servidor falso sem porta.');
  }
  return address.port;
}

async function servidorFalso(
  responder: (request: RecordedRequest, response: ServerResponse) => void,
): Promise<FakeServer> {
  const requests: RecordedRequest[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    req.on('end', () => {
      const request: RecordedRequest = {
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      requests.push(request);
      responder(request, res);
    });
  });
  await escutar(server);
  return {
    url: `http://127.0.0.1:${portaDe(server)}/mcp`,
    requests,
    close: () => fechar(server),
  };
}

function enviarJson(response: ServerResponse, body: unknown, status = 200): void {
  response.statusCode = status;
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify(body));
}

interface MetodoRpc {
  readonly id?: number | string | null;
  readonly method: string;
  readonly params?: unknown;
}

function lerRpc(body: string): MetodoRpc {
  return JSON.parse(body) as MetodoRpc;
}

function conferirCabecalhos(request: RecordedRequest): boolean {
  return (
    request.headers.authorization === `Bearer ${TOKEN}` &&
    request.headers['content-type'] === 'application/json' &&
    (request.headers.accept ?? '').includes('application/json') &&
    (request.headers.accept ?? '').includes('text/event-stream')
  );
}

function responderPadrao(token: string) {
  return (request: RecordedRequest, response: ServerResponse): void => {
    if (
      request.headers.authorization !== `Bearer ${token}` ||
      request.headers['content-type'] !== 'application/json'
    ) {
      response.statusCode = 401;
      response.end();
      return;
    }
    const message = lerRpc(request.body);
    if (message.method === 'initialize') {
      enviarJson(response, {
        jsonrpc: '2.0',
        id: message.id ?? null,
        result: {
          protocolVersion: '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'cupula', version: '0.0.0' },
        },
      });
      return;
    }
    if (message.method === 'tools/list') {
      enviarJson(response, {
        jsonrpc: '2.0',
        id: message.id ?? null,
        result: { tools: [{ name: 'buscar' }] },
      });
      return;
    }
    if (message.method === 'tools/call') {
      enviarJson(response, {
        jsonrpc: '2.0',
        id: message.id ?? null,
        result: { content: [{ type: 'text', text: 'feito' }] },
      });
      return;
    }
    enviarJson(response, {
      jsonrpc: '2.0',
      id: message.id ?? null,
      error: { code: -32601, message: 'Método não encontrado.' },
    });
  };
}

function memoria(): { destino: { write(chunk: string): boolean }; texto(): string } {
  let conteudo = '';
  return {
    destino: {
      write(chunk: string): boolean {
        conteudo += chunk;
        return true;
      },
    },
    texto: () => conteudo,
  };
}

interface Execucao {
  readonly codigo: number;
  readonly stdout: string;
  readonly stderr: string;
}

async function executarPonte(
  mensagens: readonly unknown[],
  env: Readonly<Record<string, string | undefined>>,
  buscar: typeof fetch = globalThis.fetch,
): Promise<Execucao> {
  const saida = memoria();
  const erro = memoria();
  const linhas = mensagens.map((mensagem) => JSON.stringify(mensagem)).join('\n');
  const codigo = await runBridge({
    stdin: Readable.from([`${linhas}\n`]),
    stdout: saida.destino,
    stderr: erro.destino,
    env,
    fetch: buscar,
  });
  return { codigo, stdout: saida.texto(), stderr: erro.texto() };
}

function linhasJson(texto: string): unknown[] {
  return texto
    .split('\n')
    .filter((linha) => linha.trim() !== '')
    .map((linha) => JSON.parse(linha) as unknown);
}

const pastasTemporarias: string[] = [];

function arquivoDeToken(conteudo: string): string {
  const pasta = mkdtempSync(path.join(os.tmpdir(), 'cupula-mcp-ponte-'));
  pastasTemporarias.push(pasta);
  const arquivo = path.join(pasta, 'token');
  writeFileSync(arquivo, conteudo, 'utf8');
  return arquivo;
}

afterEach(() => {
  while (pastasTemporarias.length > 0) {
    const pasta = pastasTemporarias.pop();
    if (pasta !== undefined) rmSync(pasta, { recursive: true, force: true });
  }
});

describe('ponte stdio do MCP', () => {
  it('repassa initialize, tools/list e tools/call de ida e volta', async () => {
    const server = await servidorFalso(responderPadrao(TOKEN));
    try {
      const mensagens = [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
        { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
        { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'buscar' } },
      ];
      const execucao = await executarPonte(mensagens, {
        CUPULA_MCP_URL: server.url,
        CUPULA_MCP_TOKEN: TOKEN,
      });

      expect(execucao.codigo).toBe(0);
      expect(execucao.stderr).toBe('');
      const respostas = linhasJson(execucao.stdout) as {
        id: number;
        result: { serverInfo?: { name: string }; tools?: unknown[]; content?: unknown[] };
      }[];
      expect(respostas).toHaveLength(3);
      expect(respostas[0]?.id).toBe(1);
      expect(respostas[0]?.result.serverInfo?.name).toBe('cupula');
      expect(respostas[1]?.id).toBe(2);
      expect(respostas[1]?.result.tools).toHaveLength(1);
      expect(respostas[2]?.id).toBe(3);
      expect(respostas[2]?.result.content).toHaveLength(1);
      expect(server.requests).toHaveLength(3);
      for (const request of server.requests) {
        expect(conferirCabecalhos(request)).toBe(true);
        expect(lerRpc(request.body).method).toBeTruthy();
      }
      expect(execucao.stdout).not.toContain(TOKEN);
      expect(execucao.stderr).not.toContain(TOKEN);
    } finally {
      await server.close();
    }
  });

  it('lê o token de CUPULA_MCP_TOKEN_FILE', async () => {
    const server = await servidorFalso(responderPadrao(TOKEN));
    const arquivo = arquivoDeToken(TOKEN);
    try {
      const execucao = await executarPonte([{ jsonrpc: '2.0', id: 1, method: 'tools/list' }], {
        CUPULA_MCP_URL: server.url,
        CUPULA_MCP_TOKEN_FILE: arquivo,
      });
      expect(execucao.codigo).toBe(0);
      expect(execucao.stderr).toBe('');
      expect(linhasJson(execucao.stdout)).toHaveLength(1);
      expect(server.requests[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
      expect(execucao.stdout).not.toContain(TOKEN);
      expect(execucao.stderr).not.toContain(TOKEN);
    } finally {
      await server.close();
    }
  });

  it('dá prioridade ao arquivo quando as duas variáveis existem', async () => {
    const server = await servidorFalso(responderPadrao(OUTRO_TOKEN));
    const arquivo = arquivoDeToken(OUTRO_TOKEN);
    try {
      const execucao = await executarPonte([{ jsonrpc: '2.0', id: 1, method: 'tools/list' }], {
        CUPULA_MCP_URL: server.url,
        CUPULA_MCP_TOKEN: TOKEN,
        CUPULA_MCP_TOKEN_FILE: arquivo,
      });
      expect(execucao.codigo).toBe(0);
      expect(server.requests[0]?.headers.authorization).toBe(`Bearer ${OUTRO_TOKEN}`);
      expect(execucao.stdout).not.toContain(TOKEN);
      expect(execucao.stderr).not.toContain(TOKEN);
    } finally {
      await server.close();
    }
  });

  const urlsInvalidas = [
    'https://127.0.0.1:5123/mcp',
    'http://localhost:5123/mcp',
    'http://[::1]:5123/mcp',
    'http://192.0.2.7:5123/mcp',
    'http://127.0.0.1:5123/outro',
    'http://127.0.0.1:5123/mcp/extra',
    'http://127.0.0.1:5123',
  ];

  for (const url of urlsInvalidas) {
    it(`recusa CUPULA_MCP_URL fora da própria máquina: ${url}`, async () => {
      const execucao = await executarPonte([{ jsonrpc: '2.0', id: 1, method: 'tools/list' }], {
        CUPULA_MCP_URL: url,
        CUPULA_MCP_TOKEN_FILE: path.join(os.tmpdir(), 'cupula-mcp-nao-existe', 'token'),
      });
      expect(execucao.codigo).toBe(1);
      expect(execucao.stdout).toBe('');
      expect(execucao.stderr).toContain('endereço');
      expect(execucao.stderr).not.toContain('CUPULA_MCP_TOKEN');
    });
  }

  it('aceita cupula.localhost com qualquer porta antes de ler o token', async () => {
    const pedidos: string[] = [];
    const buscar: typeof fetch = (input) => {
      pedidos.push(
        input instanceof URL ? input.href : typeof input === 'string' ? input : input.url,
      );
      return Promise.resolve(
        new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { tools: [] } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    };
    const execucao = await executarPonte(
      [{ jsonrpc: '2.0', id: 1, method: 'tools/list' }],
      {
        CUPULA_MCP_URL: 'http://cupula.localhost:5123/mcp',
        CUPULA_MCP_TOKEN: TOKEN,
      },
      buscar,
    );
    expect(execucao.codigo).toBe(0);
    expect(pedidos).toEqual(['http://cupula.localhost:5123/mcp']);
    expect(linhasJson(execucao.stdout)).toHaveLength(1);
  });

  it('sai com código 1 e nada no stdout quando o token falta', async () => {
    const execucao = await executarPonte([{ jsonrpc: '2.0', id: 1, method: 'tools/list' }], {
      CUPULA_MCP_URL: 'http://127.0.0.1:1/mcp',
    });
    expect(execucao.codigo).toBe(1);
    expect(execucao.stdout).toBe('');
    expect(execucao.stderr).toContain('CUPULA_MCP_TOKEN');
  });

  it('sai com código 1 e nada no stdout quando o token tem formato errado', async () => {
    const invalido = 'cmcp_curto';
    const execucao = await executarPonte([{ jsonrpc: '2.0', id: 1, method: 'tools/list' }], {
      CUPULA_MCP_URL: 'http://127.0.0.1:1/mcp',
      CUPULA_MCP_TOKEN: invalido,
    });
    expect(execucao.codigo).toBe(1);
    expect(execucao.stdout).toBe('');
    expect(execucao.stderr).toContain('formato');
    expect(execucao.stderr).not.toContain(invalido);
  });

  it('devolve erro amigável com o servidor fora do ar e continua viva', async () => {
    const server = createServer();
    await escutar(server);
    const portaLivre = portaDe(server);
    await fechar(server);

    const execucao = await executarPonte(
      [
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      ],
      {
        CUPULA_MCP_URL: `http://127.0.0.1:${portaLivre}/mcp`,
        CUPULA_MCP_TOKEN: TOKEN,
      },
    );

    expect(execucao.codigo).toBe(0);
    const respostas = linhasJson(execucao.stdout) as {
      id: number;
      error: { code: number; message: string };
    }[];
    expect(respostas).toHaveLength(2);
    expect(respostas[0]?.id).toBe(1);
    expect(respostas[1]?.id).toBe(2);
    for (const resposta of respostas) {
      expect(resposta.error.message).toBe('A Cúpula não está rodando. Abra o app e tente de novo.');
    }
    expect(execucao.stdout).not.toContain(TOKEN);
    expect(execucao.stderr).not.toContain(TOKEN);
  });

  it('devolve erro de tempo esgotado e continua viva', async () => {
    const server = await servidorFalso(() => {
      return;
    });
    try {
      const execucao = await executarPonte(
        [
          { jsonrpc: '2.0', id: 1, method: 'tools/list' },
          { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        ],
        {
          CUPULA_MCP_URL: server.url,
          CUPULA_MCP_TOKEN: TOKEN,
          CUPULA_MCP_TIMEOUT_MS: '20',
        },
      );

      expect(execucao.codigo).toBe(0);
      const respostas = linhasJson(execucao.stdout) as {
        id: number;
        error: { code: number; message: string };
      }[];
      expect(respostas).toHaveLength(2);
      expect(respostas[0]?.id).toBe(1);
      expect(respostas[1]?.id).toBe(2);
      for (const resposta of respostas) {
        expect(resposta.error.message).toBe('A Cúpula não respondeu a tempo. Tente de novo.');
      }
      expect(execucao.stdout).not.toContain(TOKEN);
      expect(execucao.stderr).not.toContain(TOKEN);
    } finally {
      await server.close();
    }
  });

  it('devolve erro amigável quando a Cúpula responde 401', async () => {
    const server = await servidorFalso((_request, response) => {
      response.statusCode = 401;
      response.setHeader('www-authenticate', 'Bearer');
      response.end();
    });
    try {
      const execucao = await executarPonte([{ jsonrpc: '2.0', id: 7, method: 'tools/list' }], {
        CUPULA_MCP_URL: server.url,
        CUPULA_MCP_TOKEN: TOKEN,
      });
      const respostas = linhasJson(execucao.stdout) as {
        id: number;
        error: { code: number; message: string };
      }[];
      expect(execucao.codigo).toBe(0);
      expect(respostas[0]?.id).toBe(7);
      expect(respostas[0]?.error.message).toBe(
        'Token inválido ou revogado. Crie outro em Configurações › IA conectada.',
      );
      expect(execucao.stdout).not.toContain(TOKEN);
      expect(execucao.stderr).not.toContain(TOKEN);
    } finally {
      await server.close();
    }
  });

  it('repassa o erro JSON-RPC -32002 da Cúpula como veio', async () => {
    const erro = {
      code: -32002,
      message: 'A Cúpula está bloqueada. Desbloqueie o app para a IA continuar.',
    };
    const server = await servidorFalso((request, response) => {
      const message = lerRpc(request.body);
      enviarJson(response, { jsonrpc: '2.0', id: message.id ?? null, error: erro });
    });
    try {
      const execucao = await executarPonte([{ jsonrpc: '2.0', id: 9, method: 'tools/call' }], {
        CUPULA_MCP_URL: server.url,
        CUPULA_MCP_TOKEN: TOKEN,
      });
      const respostas = linhasJson(execucao.stdout) as {
        id: number;
        error: { code: number; message: string };
      }[];
      expect(respostas[0]?.id).toBe(9);
      expect(respostas[0]?.error).toEqual(erro);
      expect(execucao.stdout).not.toContain(TOKEN);
      expect(execucao.stderr).not.toContain(TOKEN);
    } finally {
      await server.close();
    }
  });

  it('transforma o 429 de limite de falhas, sem JSON-RPC, em erro -32000 com o id do pedido', async () => {
    const server = await servidorFalso((_request, response) => {
      enviarJson(response, { error: { code: 'rate_limited', message: 'Muitas falhas.' } }, 429);
    });
    try {
      const execucao = await executarPonte([{ jsonrpc: '2.0', id: 11, method: 'tools/list' }], {
        CUPULA_MCP_URL: server.url,
        CUPULA_MCP_TOKEN: TOKEN,
      });
      const respostas = linhasJson(execucao.stdout) as {
        jsonrpc: string;
        id: number;
        error: { code: number; message: string };
      }[];
      expect(respostas).toHaveLength(1);
      expect(respostas[0]?.jsonrpc).toBe('2.0');
      expect(respostas[0]?.id).toBe(11);
      expect(respostas[0]?.error.code).toBe(-32000);
      expect(respostas[0]?.error.message).toBe(
        'Muitas falhas de autenticação. Tente de novo em um minuto.',
      );
      expect(execucao.stdout).not.toContain(TOKEN);
    } finally {
      await server.close();
    }
  });

  it('transforma o 413 dos middlewares, sem JSON-RPC, em erro -32000 com o id do pedido', async () => {
    const server = await servidorFalso((_request, response) => {
      enviarJson(response, { error: { code: 'payload_too_large', message: 'Grande.' } }, 413);
    });
    try {
      const execucao = await executarPonte([{ jsonrpc: '2.0', id: 12, method: 'tools/call' }], {
        CUPULA_MCP_URL: server.url,
        CUPULA_MCP_TOKEN: TOKEN,
      });
      const respostas = linhasJson(execucao.stdout) as {
        jsonrpc: string;
        id: number;
        error: { code: number; message: string };
      }[];
      expect(respostas).toHaveLength(1);
      expect(respostas[0]?.jsonrpc).toBe('2.0');
      expect(respostas[0]?.id).toBe(12);
      expect(respostas[0]?.error.code).toBe(-32000);
      expect(respostas[0]?.error.message).toBe('A Cúpula respondeu com erro (HTTP 413).');
    } finally {
      await server.close();
    }
  });

  it('não responde a notificação quando a Cúpula devolve 429', async () => {
    const server = await servidorFalso((_request, response) => {
      enviarJson(response, { error: { code: 'rate_limited' } }, 429);
    });
    try {
      const execucao = await executarPonte(
        [{ jsonrpc: '2.0', method: 'notifications/initialized' }],
        {
          CUPULA_MCP_URL: server.url,
          CUPULA_MCP_TOKEN: TOKEN,
        },
      );
      expect(execucao.stdout).toBe('');
    } finally {
      await server.close();
    }
  });

  it('repassa resposta em text/event-stream', async () => {
    const server = await servidorFalso((request, response) => {
      const message = lerRpc(request.body);
      response.statusCode = 200;
      response.setHeader('content-type', 'text/event-stream');
      response.end(
        `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: message.id ?? null, result: { tools: [] } })}\n\n`,
      );
    });
    try {
      const execucao = await executarPonte([{ jsonrpc: '2.0', id: 5, method: 'tools/list' }], {
        CUPULA_MCP_URL: server.url,
        CUPULA_MCP_TOKEN: TOKEN,
      });
      const respostas = linhasJson(execucao.stdout) as {
        id: number;
        result: { tools: unknown[] };
      }[];
      expect(respostas).toHaveLength(1);
      expect(respostas[0]?.id).toBe(5);
      expect(respostas[0]?.result.tools).toEqual([]);
      expect(execucao.stdout).not.toContain(TOKEN);
      expect(execucao.stderr).not.toContain(TOKEN);
    } finally {
      await server.close();
    }
  });

  it('encerra limpo quando o stdin fecha, como processo filho', async () => {
    const server = await servidorFalso(responderPadrao(TOKEN));
    try {
      const filho = spawn(process.execPath, [BRIDGE], {
        cwd: path.dirname(path.dirname(BRIDGE)),
        env: {
          ...process.env,
          CUPULA_MCP_URL: server.url,
          CUPULA_MCP_TOKEN: TOKEN,
          CUPULA_MCP_TOKEN_FILE: '',
        },
      });
      const saida: string[] = [];
      const erro: string[] = [];
      filho.stdout.on('data', (chunk: Buffer) => {
        saida.push(chunk.toString('utf8'));
      });
      filho.stderr.on('data', (chunk: Buffer) => {
        erro.push(chunk.toString('utf8'));
      });
      filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' })}\n`);
      filho.stdin.end();
      const codigo = await new Promise<number | null>((resolve) => {
        filho.once('close', resolve);
      });

      const stdout = saida.join('');
      const stderr = erro.join('');
      expect(codigo).toBe(0);
      expect(stderr).toBe('');
      const respostas = linhasJson(stdout) as {
        id: number;
        result: { serverInfo: { name: string } };
      }[];
      expect(respostas[0]?.id).toBe(1);
      expect(respostas[0]?.result.serverInfo.name).toBe('cupula');
      expect(stdout).not.toContain(TOKEN);
      expect(stderr).not.toContain(TOKEN);
    } finally {
      await server.close();
    }
  });

  it('recusa redirecionamento sem reenviar o corpo', async () => {
    const server = await servidorFalso((_request, response) => {
      response.statusCode = 307;
      response.setHeader('location', '/mcp');
      response.end();
    });
    try {
      const execucao = await executarPonte([{ jsonrpc: '2.0', id: 11, method: 'tools/list' }], {
        CUPULA_MCP_URL: server.url,
        CUPULA_MCP_TOKEN: TOKEN,
      });
      expect(execucao.codigo).toBe(0);
      const respostas = linhasJson(execucao.stdout) as {
        id: number;
        error: { code: number; message: string };
      }[];
      expect(respostas).toHaveLength(1);
      expect(respostas[0]?.id).toBe(11);
      expect(respostas[0]?.error.code).toBe(-32000);
      expect(respostas[0]?.error.message).toMatch(/redirecion/i);
      expect(server.requests).toHaveLength(1);
    } finally {
      await server.close();
    }
  });

  it('limita CUPULA_MCP_TIMEOUT_MS a um valor válido', () => {
    expect(resolveTimeout({})).toBe(60_000);
    expect(resolveTimeout({ CUPULA_MCP_TIMEOUT_MS: '20000' })).toBe(20_000);
    expect(resolveTimeout({ CUPULA_MCP_TIMEOUT_MS: '0' })).toBe(60_000);
    expect(resolveTimeout({ CUPULA_MCP_TIMEOUT_MS: '-5' })).toBe(60_000);
    expect(resolveTimeout({ CUPULA_MCP_TIMEOUT_MS: 'abc' })).toBe(60_000);
    expect(resolveTimeout({ CUPULA_MCP_TIMEOUT_MS: '999999999' })).toBe(60_000);
  });

  it('resposta acima de 8 MiB vira erro e a ponte continua viva', async () => {
    const grande = 'a'.repeat(8 * 1024 * 1024 + 1);
    const server = await servidorFalso((request, response) => {
      const mensagem = lerRpc(request.body);
      if (mensagem.id === 1) {
        enviarJson(response, { jsonrpc: '2.0', id: 1, result: { texto: grande } });
        return;
      }
      enviarJson(response, { jsonrpc: '2.0', id: mensagem.id ?? null, result: { tools: [] } });
    });
    try {
      const execucao = await executarPonte(
        [
          { jsonrpc: '2.0', id: 1, method: 'tools/call' },
          { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        ],
        { CUPULA_MCP_URL: server.url, CUPULA_MCP_TOKEN: TOKEN },
      );
      expect(execucao.codigo).toBe(0);
      const respostas = linhasJson(execucao.stdout) as {
        id: number;
        result?: { tools: unknown[] };
        error?: { code: number; message: string };
      }[];
      expect(respostas).toHaveLength(2);
      expect(respostas[0]?.error?.code).toBe(-32000);
      expect(respostas[0]?.error?.message).toMatch(/8 MiB|limite/i);
      expect(respostas[1]?.result?.tools).toEqual([]);
    } finally {
      await server.close();
    }
  });

  it('SSE acima de 8 MiB vira erro e a ponte continua viva', async () => {
    const grande = 'a'.repeat(8 * 1024 * 1024 + 1);
    const server = await servidorFalso((request, response) => {
      const mensagem = lerRpc(request.body);
      if (mensagem.id === 1) {
        response.statusCode = 200;
        response.setHeader('content-type', 'text/event-stream');
        response.end(
          `data: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { texto: grande } })}\n\n`,
        );
        return;
      }
      enviarJson(response, { jsonrpc: '2.0', id: mensagem.id ?? null, result: { tools: [] } });
    });
    try {
      const execucao = await executarPonte(
        [
          { jsonrpc: '2.0', id: 1, method: 'tools/call' },
          { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        ],
        { CUPULA_MCP_URL: server.url, CUPULA_MCP_TOKEN: TOKEN },
      );
      expect(execucao.codigo).toBe(0);
      const respostas = linhasJson(execucao.stdout) as {
        id: number;
        result?: { tools: unknown[] };
        error?: { code: number; message: string };
      }[];
      expect(respostas).toHaveLength(2);
      expect(respostas[0]?.error?.code).toBe(-32000);
      expect(respostas[0]?.error?.message).toMatch(/8 MiB|limite/i);
      expect(respostas[1]?.result?.tools).toEqual([]);
    } finally {
      await server.close();
    }
  });

  it('pedido com id sem resposta no SSE ganha erro em vez de silêncio', async () => {
    const server = await servidorFalso((_request, response) => {
      response.statusCode = 200;
      response.setHeader('content-type', 'text/event-stream');
      response.end(': ping\n\n');
    });
    try {
      const execucao = await executarPonte([{ jsonrpc: '2.0', id: 13, method: 'tools/list' }], {
        CUPULA_MCP_URL: server.url,
        CUPULA_MCP_TOKEN: TOKEN,
      });
      expect(execucao.codigo).toBe(0);
      const respostas = linhasJson(execucao.stdout) as {
        id: number;
        error: { code: number; message: string };
      }[];
      expect(respostas).toHaveLength(1);
      expect(respostas[0]?.id).toBe(13);
      expect(respostas[0]?.error.code).toBe(-32000);
      expect(respostas[0]?.error.message.length).toBeGreaterThan(0);
    } finally {
      await server.close();
    }
  });

  it('buffer do stdin acima de 8 MiB vira erro e a ponte continua viva', async () => {
    const server = await servidorFalso(responderPadrao(TOKEN));
    try {
      const saida = memoria();
      const erro = memoria();
      const grande = 'x'.repeat(8 * 1024 * 1024 + 1);
      const valida = JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
      const codigo = await runBridge({
        stdin: Readable.from([grande, `\n${valida}\n`]),
        stdout: saida.destino,
        stderr: erro.destino,
        env: { CUPULA_MCP_URL: server.url, CUPULA_MCP_TOKEN: TOKEN },
        fetch: globalThis.fetch,
      });
      expect(codigo).toBe(0);
      const respostas = linhasJson(saida.texto()) as {
        id: number | null;
        result?: { tools: unknown[] };
        error?: { code: number; message: string };
      }[];
      expect(respostas[0]?.error?.code).toBe(-32000);
      expect(respostas[0]?.error?.message).toMatch(/8 MiB|limite/i);
      expect(respostas.some((resposta) => resposta.id === 3)).toBe(true);
    } finally {
      await server.close();
    }
  });
});
