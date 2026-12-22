import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { measurePages } from '../src/measure';
import { run } from './helpers';

let beforeDir: string;
let afterDir: string;

beforeAll(async () => {
  beforeDir = await mkdtemp(path.join(tmpdir(), 'perf-guard-before-'));
  afterDir = await mkdtemp(path.join(tmpdir(), 'perf-guard-after-'));
  await writeFile(path.join(beforeDir, 'index.html'), 'small');
  await writeFile(path.join(afterDir, 'index.html'), 'much bigger page');
});

afterAll(async () => {
  await rm(beforeDir, { recursive: true, force: true });
  await rm(afterDir, { recursive: true, force: true });
});

describe('measurePages', () => {
  it('serves both builds, alternates before/after runs, and returns medians', async () => {
    const calls: string[] = [];
    // A fake "Lighthouse" that downloads the page and reports its size as page weight.
    const fakeLighthouse = async (url: string) => {
      const body = await (await fetch(url)).text();
      calls.push(body);
      return run({ bytes: body.length, score: body === 'small' ? 100 : 90 });
    };

    const results = await measurePages({ beforeDir, afterDir, pages: ['/'], runs: 3, runLighthouse: fakeLighthouse });

    expect(calls).toEqual(['small', 'much bigger page', 'small', 'much bigger page', 'small', 'much bigger page']);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ page: '/', before: { score: 100, bytes: 5 }, after: { score: 90, bytes: 16 } });
  });

  it('tests only the PR side of a page the PR adds', async () => {
    await writeFile(path.join(afterDir, 'new.html'), 'new page');
    const urls: string[] = [];
    const fake = async (url: string) => {
      urls.push(url);
      return run();
    };
    const [result] = await measurePages({ beforeDir, afterDir, pages: ['/new.html'], runs: 2, runLighthouse: fake });
    expect(result!.before).toBeUndefined();
    expect(result!.after.score).toBe(100);
    expect(new Set(urls).size).toBe(1);
    expect(urls).toHaveLength(2);
  });

  it('stops the servers even when Lighthouse fails', async () => {
    let url = '';
    const failing = async (u: string) => {
      url = u;
      throw new Error('Chrome crashed');
    };
    await expect(measurePages({ beforeDir, afterDir, pages: ['/'], runs: 1, runLighthouse: failing })).rejects.toThrow(
      'Chrome crashed',
    );
    await expect(fetch(url)).rejects.toThrow();
  });
});
