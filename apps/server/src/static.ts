import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Handler } from 'hono';
import { isApiPath } from './env.ts';
import type { AppEnv } from './env.ts';

const INDEX_FILE = 'index.html';

const MIME_TYPES: Readonly<Record<string, string>> = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
});

const MISSING_BUILD_MESSAGE =
  'Cúpula: o front ainda não foi compilado. Rode "npm run build" e recarregue a página.\n';

function isInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function text(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/**
 * Caminho do arquivo pedido dentro de `root`, ou nulo. O caminho é decodificado, resolvido
 * e conferido duas vezes (antes e depois de seguir ligações simbólicas): nada fora da pasta
 * do front compilado é lido, venha o `..` cru, codificado ou com barra invertida.
 */
async function resolveAsset(root: string, pathname: string): Promise<string | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) {
    return null;
  }
  const segments = decoded.split('/').filter((segment) => segment !== '');
  // Arquivo ou pasta oculta, `.` e `..` não fazem parte de um front compilado.
  if (segments.length === 0 || segments.some((segment) => segment.startsWith('.'))) {
    return null;
  }
  const candidate = path.resolve(root, ...segments);
  if (!isInside(candidate, root)) {
    return null;
  }
  try {
    const real = await realpath(candidate);
    if (!isInside(real, root) || !(await stat(real)).isFile()) {
      return null;
    }
    return real;
  } catch {
    return null;
  }
}

/**
 * Serve o front compilado. Caminho que não é da API nem arquivo recebe o `index.html`
 * (aplicativo de página única); pedido de arquivo que não existe recebe `404`.
 */
export function staticFiles(webDist: string): Handler<AppEnv> {
  const configuredRoot = path.resolve(webDist);
  // O front compilado não muda com o servidor em execução: resolve a raiz e lê o
  // `index.html` uma vez só, em vez de tocar o disco a cada navegação.
  let cached: { root: string; index: Buffer } | null = null;

  const load = async (): Promise<{ root: string; index: Buffer }> => {
    if (cached !== null) return cached;
    const root = await realpath(configuredRoot);
    const index = await readFile(path.join(root, INDEX_FILE));
    cached = { root, index };
    return cached;
  };

  // Já começa a leitura na subida do servidor. Se o front ainda não foi compilado, a
  // primeira navegação tenta de novo e mostra o aviso (útil em desenvolvimento).
  void load().catch(() => undefined);

  return async (c) => {
    const pathname = c.req.path;
    if (isApiPath(pathname)) {
      return c.notFound();
    }

    let root: string;
    let index: Buffer;
    try {
      ({ root, index } = await load());
    } catch {
      return pathname === '/' ? text(MISSING_BUILD_MESSAGE, 200) : text('Não encontrado.\n', 404);
    }

    const asset = await resolveAsset(root, pathname);
    if (asset !== null) {
      const type = MIME_TYPES[path.extname(asset).toLowerCase()] ?? 'application/octet-stream';
      // Só os arquivos com hash no nome (pasta `assets` do Vite) podem ficar em cache.
      const immutable = isInside(asset, path.join(root, 'assets'));
      return new Response(new Uint8Array(await readFile(asset)), {
        status: 200,
        headers: {
          'Content-Type': type,
          'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
        },
      });
    }

    // Com extensão é pedido de arquivo: devolver HTML no lugar de um script só confunde.
    if (/\.[A-Za-z0-9]{1,8}$/.test(pathname)) {
      return text('Não encontrado.\n', 404);
    }
    return new Response(new Uint8Array(index), {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
    });
  };
}
