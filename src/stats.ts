import type { MetricKey, PageSummary, RunMetrics } from './types';

/** The middle value of a list (or the average of the two middle values when the count is even). */
export function median(values: readonly number[]): number {
  if (values.length === 0) throw new Error('median() needs at least one value');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Squash several Lighthouse runs of the same page into one result.
 * Each number is the median across runs, so one unlucky slow run can't move the result.
 * The file list comes from the run whose score is closest to the median score.
 * `range` keeps the lowest and highest value of each metric, to tell real changes from noise later.
 */
export function summarizeRuns(runs: readonly RunMetrics[]): PageSummary {
  if (runs.length === 0) throw new Error('summarizeRuns() needs at least one run');
  const pick = (get: (run: RunMetrics) => number) => median(runs.map(get));

  const score = pick((r) => r.score);
  const medianRun = runs.reduce((best, run) =>
    Math.abs(run.score - score) < Math.abs(best.score - score) ? run : best,
  );

  const range = {} as PageSummary['range'];
  for (const key of ['score', 'lcp', 'cls', 'tbt', 'bytes'] satisfies MetricKey[]) {
    const values = runs.map((r) => r[key]);
    range[key] = { min: Math.min(...values), max: Math.max(...values) };
  }

  return {
    score,
    lcp: pick((r) => r.lcp),
    cls: pick((r) => r.cls),
    tbt: pick((r) => r.tbt),
    bytes: pick((r) => r.bytes),
    resources: medianRun.resources,
    range,
  };
}
