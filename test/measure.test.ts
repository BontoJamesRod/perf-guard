import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { measurePages, withRetries } from '../src/measure';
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

  it('retries a run that crashes once, and logs it', async () => {
    let calls = 0;
    const flaky = async () => {
      calls++;
      if (calls === 1) throw new Error('Chrome crashed');
      return run();
    };
    const log: string[] = [];
    const results = await measurePages({ beforeDir, afterDir, pages: ['/'], runs: 1, runLighthouse: flaky, log: (m) => log.push(m) });
    expect(calls).toBe(3);
    expect(results).toHaveLength(1);
    expect(log[0]).toBe('/ before run 1/1 failed (Chrome crashed), trying again.');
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
    await expect(measurePages({ beforeDir, afterDir, pages: ['/'], runs: 1, runLighthouse: failing, retries: 0 })).rejects.toThrow(
      'Chrome crashed',
    );
    await expect(fetch(url)).rejects.toThrow();
  });
});

describe('withRetries', () => {
  it('gives up after the allowed retries and throws the last error', async () => {
    let tries = 0;
    const retried: number[] = [];
    await expect(
      withRetries(async () => {
        tries++;
        throw new Error(`fail ${tries}`);
      }, 2, (_, attempt) => retried.push(attempt)),
    ).rejects.toThrow('fail 3');
    expect(retried).toEqual([1, 2]);
  });
});
