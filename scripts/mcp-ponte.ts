import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TOKEN_PATTERN = /^cmcp_[A-Za-z0-9_-]{43}$/;
const DEFAULT_URL = 'http://127.0.0.1:4317/mcp';
const ALLOWED_HOSTS = new Set(['127.0.0.1', 'cupula.localhost']);
const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 600_000;
const MAX_BYTES = 8 * 1024 * 1024;
const DOWN_MESSAGE = 'A Cúpula não está rodando. Abra o app e tente de novo.';
const TIMEOUT_MESSAGE = 'A Cúpula não respondeu a tempo. Tente de novo.';
const INVALID_URL_MESSAGE =
  'O endereço da Cúpula é inválido. Use http://127.0.0.1 ou http://cupula.localhost, com o caminho /mcp.';
const INVALID_TOKEN_MESSAGE =
  'Token inválido ou revogado. Crie outro em Configurações › IA conectada.';
const REDIRECT_MESSAGE = 'A Cúpula respondeu com um redirecionamento inesperado.';
const TOO_LARGE_MESSAGE = 'A resposta da Cúpula passou do limite de 8 MiB.';
const INPUT_TOO_LARGE_MESSAGE = 'A mensagem da entrada passou do limite de 8 MiB.';
const EMPTY_RESPONSE_MESSAGE = 'A Cúpula fechou a resposta sem devolver o pedido.';

class BridgeConfigError extends Error {}

class RespostaGrandeDemais extends Error {}

export interface BridgeIo {
  readonly stdin: AsyncIterable<Uint8Array | string>;
  readonly stdout: { write(chunk: string): unknown };
  readonly stderr: { write(chunk: string): unknown };
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly fetch: typeof fetch;
}

interface RelayContext {
  readonly io: BridgeIo;
  readonly token: string;
  readonly url: string;
  readonly timeoutMs: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function resolveToken(env: Readonly<Record<string, string | undefined>>): string {
  const filePath = env.CUPULA_MCP_TOKEN_FILE?.trim() ?? '';
  let value: string | undefined;
  if (filePath !== '') {
    try {
      value = readFileSync(filePath, 'utf8');
    } catch {
      throw new BridgeConfigError(
        'Não foi possível ler o arquivo do token. Confira CUPULA_MCP_TOKEN_FILE.',
      );
    }
  } else {
    value = env.CUPULA_MCP_TOKEN;
  }
  const token = value?.trim() ?? '';
  if (token === '') {
    throw new BridgeConfigError(
      'Defina CUPULA_MCP_TOKEN ou CUPULA_MCP_TOKEN_FILE com o token da Cúpula.',
    );
  }
  if (!TOKEN_PATTERN.test(token)) {
    throw new BridgeConfigError(
      'O token da Cúpula está em formato inválido. Crie outro em Configurações › IA conectada.',
    );
  }
  return token;
}

function resolveUrl(env: Readonly<Record<string, string | undefined>>): string {
  const raw = env.CUPULA_MCP_URL?.trim() ?? '';
  const value = raw === '' ? DEFAULT_URL : raw;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new BridgeConfigError(INVALID_URL_MESSAGE);
  }
  if (url.protocol !== 'http:' || !ALLOWED_HOSTS.has(url.hostname) || url.pathname !== '/mcp') {
    throw new BridgeConfigError(INVALID_URL_MESSAGE);
  }
  return url.href;
}

export function resolveTimeout(env: Readonly<Record<string, string | undefined>>): number {
  const raw = env.CUPULA_MCP_TIMEOUT_MS?.trim() ?? '';
  if (raw === '') return DEFAULT_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > MAX_TIMEOUT_MS) {
    return DEFAULT_TIMEOUT_MS;
  }
  return Math.trunc(parsed);
}

function escrever(io: BridgeIo, value: unknown): void {
  io.stdout.write(`${JSON.stringify(value)}\n`);
}

function escreverErro(io: BridgeIo, id: unknown, code: number, message: string): void {
  escrever(io, { jsonrpc: '2.0', id: id ?? null, error: { code, message } });
}

function temErroRpc(value: unknown): boolean {
  return isRecord(value) && isRecord(value['error']);
}

async function repassarSse(
  response: Response,
  io: BridgeIo,
  comResposta: boolean,
  id: unknown,
): Promise<void> {
  if (response.body === null) {
    if (comResposta) escreverErro(io, id, -32000, EMPTY_RESPONSE_MESSAGE);
    return;
  }
  const decoder = new TextDecoder();
  let buffer = '';
  let dados: string[] = [];
  let total = 0;
  const despachados: unknown[] = [];

  const despachar = (): void => {
    if (dados.length === 0) return;
    const payload = dados.join('\n');
    dados = [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload) as unknown;
    } catch {
      return;
    }
    if (comResposta) {
      escrever(io, parsed);
      if (isRecord(parsed) && Object.hasOwn(parsed, 'id')) {
        despachados.push(parsed);
      }
    }
  };

  const processarLinha = (linha: string): void => {
    if (linha === '') {
      despachar();
      return;
    }
    if (linha.startsWith('data:')) {
      const valor = linha.slice(5);
      dados.push(valor.startsWith(' ') ? valor.slice(1) : valor);
    }
  };

  for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
    total += chunk.byteLength;
    if (total > MAX_BYTES) {
      throw new RespostaGrandeDemais();
    }
    buffer += decoder.decode(chunk, { stream: true });
    let fim = buffer.indexOf('\n');
    while (fim >= 0) {
      const linha = buffer.slice(0, fim).replace(/\r$/, '');
      buffer = buffer.slice(fim + 1);
      processarLinha(linha);
      fim = buffer.indexOf('\n');
    }
  }
  buffer += decoder.decode();
  if (buffer !== '') processarLinha(buffer.replace(/\r$/, ''));
  despachar();
  if (comResposta && despachados.length === 0) {
    escreverErro(io, id, -32000, EMPTY_RESPONSE_MESSAGE);
  }
}

async function lerTextoLimitado(response: Response): Promise<string | null> {
  if (response.body === null) return '';
  const decoder = new TextDecoder();
  let total = 0;
  let texto = '';
  for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
    total += chunk.byteLength;
    if (total > MAX_BYTES) {
      return null;
    }
    texto += decoder.decode(chunk, { stream: true });
  }
  return texto + decoder.decode();
}

function erroDeRedirecionamento(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (/redirect/i.test(error.message)) return true;
  const cause = (error as { cause?: unknown }).cause;
  return cause instanceof Error && /redirect/i.test(cause.message);
}

async function repassarMensagem(
  message: Record<string, unknown>,
  contexto: RelayContext,
): Promise<void> {
  const { io, token, url, timeoutMs } = contexto;
  const comResposta = Object.hasOwn(message, 'id');
  const id = message['id'];
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const response = await contexto.io.fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(message),
      signal: controller.signal,
      redirect: 'error',
    });

    if (response.status === 401) {
      if (comResposta) escreverErro(io, id, -32000, INVALID_TOKEN_MESSAGE);
      return;
    }

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    if (contentType.includes('text/event-stream')) {
      await repassarSse(response, io, comResposta, id);
      return;
    }

    const texto = await lerTextoLimitado(response);
    if (texto === null) {
      if (comResposta) escreverErro(io, id, -32000, TOO_LARGE_MESSAGE);
      return;
    }
    if (texto.trim() === '') {
      if (!response.ok && comResposta) {
        escreverErro(
          io,
          id,
          -32000,
          `A Cúpula respondeu com erro (HTTP ${String(response.status)}).`,
        );
      }
      return;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(texto) as unknown;
    } catch {
      if (comResposta) {
        escreverErro(
          io,
          id,
          -32000,
          response.ok
            ? 'A Cúpula devolveu uma resposta inválida. Tente de novo.'
            : `A Cúpula respondeu com erro (HTTP ${String(response.status)}).`,
        );
      }
      return;
    }

    if (comResposta && !response.ok && !temErroRpc(payload)) {
      escreverErro(
        io,
        id,
        -32000,
        `A Cúpula respondeu com erro (HTTP ${String(response.status)}).`,
      );
      return;
    }

    if (comResposta) escrever(io, payload);
  } catch (error) {
    if (comResposta) {
      if (error instanceof RespostaGrandeDemais) {
        escreverErro(io, id, -32000, TOO_LARGE_MESSAGE);
      } else if (controller.signal.aborted) {
        escreverErro(io, id, -32000, TIMEOUT_MESSAGE);
      } else if (erroDeRedirecionamento(error)) {
        escreverErro(io, id, -32000, REDIRECT_MESSAGE);
      } else {
        escreverErro(io, id, -32000, DOWN_MESSAGE);
      }
    }
  } finally {
    clearTimeout(timer);
  }
}

async function repassarLinha(line: string, contexto: RelayContext): Promise<void> {
  let message: unknown;
  try {
    message = JSON.parse(line) as unknown;
  } catch {
    escreverErro(contexto.io, null, -32700, 'Mensagem JSON-RPC inválida.');
    return;
  }
  if (!isRecord(message)) {
    escreverErro(contexto.io, null, -32600, 'Mensagem JSON-RPC inválida.');
    return;
  }
  await repassarMensagem(message, contexto);
}

export async function runBridge(io: BridgeIo): Promise<number> {
  let token: string;
  let url: string;
  let timeoutMs: number;
  try {
    url = resolveUrl(io.env);
    token = resolveToken(io.env);
    timeoutMs = resolveTimeout(io.env);
  } catch (error) {
    const mensagem =
      error instanceof BridgeConfigError
        ? error.message
        : 'Não foi possível configurar a ponte da Cúpula.';
    io.stderr.write(`${mensagem}\n`);
    return 1;
  }

  const contexto: RelayContext = { io, token, url, timeoutMs };
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of io.stdin) {
    buffer += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
    let fim = buffer.indexOf('\n');
    while (fim >= 0) {
      const linha = buffer.slice(0, fim).replace(/\r$/, '');
      buffer = buffer.slice(fim + 1);
      if (linha.length > MAX_BYTES) {
        escreverErro(io, null, -32000, INPUT_TOO_LARGE_MESSAGE);
      } else if (linha.trim() !== '') {
        await repassarLinha(linha, contexto);
      }
      fim = buffer.indexOf('\n');
    }
    if (buffer.length > MAX_BYTES) {
      buffer = '';
      escreverErro(io, null, -32000, INPUT_TOO_LARGE_MESSAGE);
    }
  }
  buffer += decoder.decode();
  const resto = buffer.trim();
  if (resto !== '') await repassarLinha(resto, contexto);
  return 0;
}

async function main(): Promise<number> {
  return runBridge({
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    env: process.env,
    fetch: globalThis.fetch,
  });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
