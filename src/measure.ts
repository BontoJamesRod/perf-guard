import { startStaticServer } from './server';
import { summarizeRuns } from './stats';
import type { PageSummary, RunMetrics } from './types';
import { formatBytes, formatMs } from './units';

export interface PageResult {
  page: string;
  before: PageSummary;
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
      const runs: Record<'before' | 'after', RunMetrics[]> = { before: [], after: [] };
      for (let i = 1; i <= options.runs; i++) {
        for (const side of ['before', 'after'] as const) {
          const metrics = await options.runLighthouse(servers[side].url + page);
          runs[side].push(metrics);
          log(
            `${page} ${side.padEnd(6)} run ${i}/${options.runs}: score ${metrics.score}, ` +
              `LCP ${formatMs(metrics.lcp)}, CLS ${metrics.cls.toFixed(3)}, TBT ${formatMs(metrics.tbt)}, ${formatBytes(metrics.bytes)}`,
          );
        }
      }
      results.push({ page, before: summarizeRuns(runs.before), after: summarizeRuns(runs.after) });
    }
    return results;
  } finally {
    await Promise.all([servers.before.close(), servers.after.close()]);
  }
}
