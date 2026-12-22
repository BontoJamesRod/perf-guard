import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startStaticServer, type StaticServer } from '../src/server';

let root: string;
let server: StaticServer;

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'perf-guard-server-'));
  await writeFile(path.join(root, 'index.html'), '<h1>Home</h1>');
  await writeFile(path.join(root, 'about.html'), '<h1>About</h1>');
  await writeFile(path.join(root, '404.html'), '<h1>Lost</h1>');
  await mkdir(path.join(root, 'blog'));
  await writeFile(path.join(root, 'blog', 'index.html'), '<h1>Blog</h1>');
  await writeFile(path.join(root, 'site.css'), 'body { color: red; }'.repeat(50));
  await writeFile(path.join(root, 'pixel.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  await writeFile(path.join(root, 'my file.txt'), 'spaces work');
  server = await startStaticServer(root);
});

afterAll(async () => {
  await server.close();
  await rm(root, { recursive: true, force: true });
});

const get = (urlPath: string, headers: Record<string, string> = {}) =>
  fetch(server.url + urlPath, { headers, redirect: 'manual' });

describe('startStaticServer', () => {
  it('serves index.html for "/" with the right content type', async () => {
    const res = await get('/');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await res.text()).toBe('<h1>Home</h1>');
  });

  it('supports clean URLs and folders like static hosts do', async () => {
    expect(await (await get('/about')).text()).toBe('<h1>About</h1>');
    const redirect = await get('/blog');
    expect(redirect.status).toBe(301);
    expect(redirect.headers.get('location')).toBe('/blog/');
    expect(await (await get('/blog/')).text()).toBe('<h1>Blog</h1>');
  });

  it('decodes URL-encoded names', async () => {
    expect(await (await get('/my%20file.txt')).text()).toBe('spaces work');
  });

  it('gzips text files when the browser accepts gzip', async () => {
    const res = await fetch(server.url + '/site.css', { headers: { 'accept-encoding': 'gzip' } });
    expect(res.headers.get('content-encoding')).toBe('gzip');
    // fetch() unzips automatically; the body must still be the original file.
    expect(await res.text()).toBe('body { color: red; }'.repeat(50));
  });

  it('sends a really smaller body over the wire with gzip', async () => {
    const http = await import('node:http');
    const raw = await new Promise<Buffer>((resolve) => {
      http.get(server.url + '/site.css', { headers: { 'accept-encoding': 'gzip' } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks)));
      });
    });
    expect(raw.length).toBeLessThan(200);
    expect(gunzipSync(raw).toString()).toBe('body { color: red; }'.repeat(50));
  });

  it('does not gzip images', async () => {
    const res = await get('/pixel.png', { 'accept-encoding': 'gzip' });
    expect(res.headers.get('content-encoding')).toBeNull();
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-length')).toBe('4');
  });

  it('returns 404.html with status 404 for missing files', async () => {
    const res = await get('/nope.js');
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('<h1>Lost</h1>');
  });

  it('treats a double slash as part of the path, not as a host name', async () => {
    const http = await import('node:http');
    const status = (urlPath: string) =>
      new Promise((resolve) => {
        http.get({ host: '127.0.0.1', port: new URL(server.url).port, path: urlPath }, (res) => resolve(res.resume().statusCode));
      });
    expect(await status('//pixel.png')).toBe(200);
    expect(await status('//nope.png')).toBe(404);
    expect(await status('//')).toBe(200);
  });

  it('never serves files outside the folder', async () => {
    const res = await get('/..%2F..%2Fetc%2Fpasswd');
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('<h1>Lost</h1>');
  });
});
