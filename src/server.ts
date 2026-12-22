import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
};

/** Text formats get gzipped, like on GitHub Pages, Netlify or Vercel. Images and fonts are already compressed. */
const COMPRESSIBLE = /^(text\/|application\/(json|xml|manifest\+json|wasm)|image\/svg\+xml)/;

export interface StaticServer {
  /** e.g. "http://127.0.0.1:41234" (no trailing slash) */
  url: string;
  close(): Promise<void>;
}

type Lookup = { kind: 'file'; file: string } | { kind: 'redirect'; location: string } | { kind: 'missing' };

async function isFile(file: string): Promise<boolean> {
  return (await stat(file).catch(() => undefined))?.isFile() ?? false;
}

/**
 * Map a URL path to a file inside `root`, the way static hosts do:
 * "/" → index.html, "/about" → about.html, "/blog" → redirect to "/blog/" → blog/index.html.
 * Paths that try to leave `root` (e.g. "/../secret") are treated as missing.
 */
export async function resolvePath(root: string, urlPath: string): Promise<Lookup> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return { kind: 'missing' };
  }
  const target = path.join(root, decoded);
  if (target !== root && !target.startsWith(root + path.sep)) return { kind: 'missing' };

  if (await isFile(target)) return { kind: 'file', file: target };
  const info = await stat(target).catch(() => undefined);
  if (info?.isDirectory()) {
    if (!urlPath.endsWith('/')) return { kind: 'redirect', location: `${urlPath}/` };
    const index = path.join(target, 'index.html');
    if (await isFile(index)) return { kind: 'file', file: index };
  }
  if (await isFile(`${target}.html`)) return { kind: 'file', file: `${target}.html` };
  return { kind: 'missing' };
}

async function handle(root: string, req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  // Join the strings: new URL('//img/a.png', base) would read "img" as a host name.
  const { pathname, search } = new URL(`http://localhost${req.url ?? '/'}`);
  let lookup = await resolvePath(root, pathname);

  if (lookup.kind === 'redirect') {
    res.writeHead(301, { Location: lookup.location + search }).end();
    return;
  }
  let status = 200;
  if (lookup.kind === 'missing') {
    status = 404;
    lookup = await resolvePath(root, '/404.html');
    if (lookup.kind !== 'file') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }
  }

  const type = MIME_TYPES[path.extname(lookup.file).toLowerCase()] ?? 'application/octet-stream';
  const gzip = COMPRESSIBLE.test(type) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
  const headers: http.OutgoingHttpHeaders = { 'Content-Type': type, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' };
  if (gzip) headers['Content-Encoding'] = 'gzip';
  else headers['Content-Length'] = (await stat(lookup.file)).size;

  res.writeHead(status, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(lookup.file);
  // pipeline() also closes the file when the browser hangs up early, and reports read errors.
  await (gzip ? pipeline(stream, createGzip(), res) : pipeline(stream, res));
}

/** Serve a folder on a random free port on 127.0.0.1. */
export async function startStaticServer(root: string): Promise<StaticServer> {
  const rootDir = path.resolve(root);
  const server = http.createServer((req, res) => {
    handle(rootDir, req, res).catch((error: unknown) => {
      if (res.headersSent) res.destroy();
      else res.writeHead(500).end(String(error));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
