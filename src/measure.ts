import { startStaticServer } from './server';
import { summarizeRuns } from './stats';
import type { PageSummary, RunMetrics } from './types';
import { formatBytes, formatMs } from './units';

export interface PageResult {
  page: string;
  /** Undefined when the page doesn't exist on the base branch (the PR adds it). */
  before: PageSummary | undefined;
  after: PageSummary;
}

export interface MeasureOptions {
  beforeDir: string;
  afterDir: string;
  pages: readonly string[];
  runs: number;
  /** Runs Lighthouse on one URL. Passed in so tests can use a fake instead of Chrome. */
  runLighthouse: (url: string) => Promise<RunMetrics>;
  log?: (message: string) => void;
  /** Extra tries for a run that throws (Chrome sometimes crashes on busy CI machines). Default 1. */
  retries?: number;
}

/** Run `fn`, trying again up to `retries` more times if it throws. */
export async function withRetries<T>(fn: () => Promise<T>, retries: number, onRetry: (error: unknown, attempt: number) => void): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt > retries) throw error;
      onRetry(error, attempt);
    }
  }
}

async function exists(url: string): Promise<boolean> {
  return (await fetch(url, { method: 'HEAD' })).ok;
}

/**
 * Serve both builds at once and test every page `runs` times on each.
 * Runs alternate before, after, before, after... so if the machine gets slower halfway through
 * (it's a shared CI runner), both sides are affected the same way.
 */
export async function measurePages(options: MeasureOptions): Promise<PageResult[]> {
  const log = options.log ?? (() => {});
  const servers = {
    before: await startStaticServer(options.beforeDir),
    after: await startStaticServer(options.afterDir),
  };
  try {
    const results: PageResult[] = [];
    for (const page of options.pages) {
      const isNew = !(await exists(servers.before.url + page)) && (await exists(servers.after.url + page));
      if (isNew) log(`${page} is new in this PR, so there is no "before" to test.`);
      const sides = isNew ? (['after'] as const) : (['before', 'after'] as const);
      const runs: Record<'before' | 'after', RunMetrics[]> = { before: [], after: [] };
      for (let i = 1; i <= options.runs; i++) {
        for (const side of sides) {
          const url = servers[side].url + page;
          const metrics = await withRetries(() => options.runLighthouse(url), options.retries ?? 1, (error) =>
            log(`${page} ${side} run ${i}/${options.runs} failed (${error instanceof Error ? error.message : String(error)}), trying again.`),
          );
          runs[side].push(metrics);
          log(
            `${page} ${side.padEnd(6)} run ${i}/${options.runs}: score ${metrics.score}, ` +
              `LCP ${formatMs(metrics.lcp)}, CLS ${metrics.cls.toFixed(3)}, TBT ${formatMs(metrics.tbt)}, ${formatBytes(metrics.bytes)}`,
          );
        }
      }
      results.push({ page, before: isNew ? undefined : summarizeRuns(runs.before), after: summarizeRuns(runs.after) });
    }
    return results;
  } finally {
    await Promise.all([servers.before.close(), servers.after.close()]);
  }
}
