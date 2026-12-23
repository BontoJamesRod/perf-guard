import { checkBudgets, type BudgetFailure, type Budgets } from './budgets';
import type { MetricKey, PageSummary, Resource, RunMetrics } from './types';
import { formatBytes, formatCls, formatMs, formatScore, formatSigned } from './units';

/**
 * How a metric changed:
 *  - same:   looks identical once rounded for display (e.g. 0.00 → 0.00)
 *  - noise:  changed, but by less than normal run-to-run variation
 *  - better / worse: changed by more than the noise threshold
 *  - new:    the page doesn't exist on the base branch, so there is nothing to compare
 */
export type Verdict = 'same' | 'noise' | 'better' | 'worse' | 'new';

export interface MetricDefinition {
  key: MetricKey;
  label: string;
  higherIsBetter: boolean;
  /** A change counts as real only if it is bigger than BOTH `abs` and `rel` × the before value. */
  noise: { abs: number; rel: number };
  format: (value: number) => string;
}

/** The rows of the report table, in order. */
export const METRICS: readonly MetricDefinition[] = [
  { key: 'score', label: 'Performance score', higherIsBetter: true, noise: { abs: 2, rel: 0 }, format: formatScore },
  { key: 'lcp', label: 'LCP (Largest Contentful Paint)', higherIsBetter: false, noise: { abs: 100, rel: 0.1 }, format: formatMs },
  { key: 'cls', label: 'CLS (Cumulative Layout Shift)', higherIsBetter: false, noise: { abs: 0.01, rel: 0.1 }, format: formatCls },
  { key: 'tbt', label: 'TBT (Total Blocking Time)', higherIsBetter: false, noise: { abs: 50, rel: 0.1 }, format: formatMs },
  { key: 'bytes', label: 'Page weight', higherIsBetter: false, noise: { abs: 10 * 1024, rel: 0.05 }, format: formatBytes },
];

/** Files must grow by at least this much to be listed under "Biggest new or grown files". */
export const MIN_FILE_GROWTH = 10 * 1024;

export interface MetricChange {
  key: MetricKey;
  label: string;
  /** Undefined for a new page. */
  before: number | undefined;
  after: number;
  delta: number;
  verdict: Verdict;
}

export interface FileChange {
  path: string;
  before: number;
  after: number;
  delta: number;
  /** True if the file didn't exist before. */
  isNew: boolean;
}

export interface ScoreDropFailure {
  kind: 'score-drop';
  drop: number;
  limit: number;
}

/** A reason the check fails. */
export type Failure = ScoreDropFailure | BudgetFailure;

export interface PageComparison {
  page: string;
  /** True if the PR adds this page. Only budgets can fail then. */
  isNew: boolean;
  metrics: MetricChange[];
  grownFiles: FileChange[];
  failures: Failure[];
}

export interface CompareOptions {
  maxScoreDrop: number;
  budgets: Budgets;
}

export interface Range {
  min: number;
  max: number;
}

/** True if two ranges share at least one value, e.g. 1.2–2.0 s and 1.1–1.3 s. */
export function rangesOverlap(a: Range, b: Range): boolean {
  return a.min <= b.max && b.min <= a.max;
}

/**
 * Decide whether a change is real or just noise, and whether it is good or bad.
 * A change is real only if it is bigger than the metric's fixed noise threshold AND, when the
 * run ranges are known, the before and after runs don't overlap. On a jumpy page (say LCP
 * 1.2–2.0 s on identical code), overlapping runs mean we can't tell the two builds apart.
 */
export function judge(
  def: MetricDefinition,
  before: number,
  after: number,
  ranges?: { before: Range; after: Range },
): Verdict {
  const delta = after - before;
  if (def.format(before) === def.format(after) || !/[1-9]/.test(formatSigned(delta, def.format))) {
    return 'same';
  }
  const threshold = Math.max(def.noise.abs, def.noise.rel * Math.abs(before));
  if (Math.abs(delta) <= threshold) return 'noise';
  if (ranges && rangesOverlap(ranges.before, ranges.after)) return 'noise';
  const improved = def.higherIsBetter ? delta > 0 : delta < 0;
  return improved ? 'better' : 'worse';
}

/** Add up bytes per path (a page can load the same file twice). */
function bytesByPath(resources: readonly Resource[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const { path, bytes } of resources) map.set(path, (map.get(path) ?? 0) + bytes);
  return map;
}

/** The files that are new or grew the most, biggest first. */
export function findGrownFiles(
  before: readonly Resource[],
  after: readonly Resource[],
  { minGrowth = MIN_FILE_GROWTH, limit = 3 } = {},
): FileChange[] {
  const beforeBytes = bytesByPath(before);
  const changes: FileChange[] = [];
  for (const [path, afterSize] of bytesByPath(after)) {
    const beforeSize = beforeBytes.get(path) ?? 0;
    const delta = afterSize - beforeSize;
    if (delta >= minGrowth) {
      changes.push({ path, before: beforeSize, after: afterSize, delta, isNew: !beforeBytes.has(path) });
    }
  }
  return changes.sort((a, b) => b.delta - a.delta).slice(0, limit);
}

/**
 * Compare the before and after summaries of one page.
 * Pass/fail uses only the medians and the configured limits, so it stays predictable.
 * The run ranges (when given) only decide which changes get ⚠️ or ✅.
 * `before` is undefined when the PR adds the page.
 */
export function comparePage(
  page: string,
  before: RunMetrics | PageSummary | undefined,
  after: RunMetrics | PageSummary,
  options: CompareOptions,
): PageComparison {
  if (!before) {
    const metrics = METRICS.map(({ key, label }): MetricChange => {
      return { key, label, before: undefined, after: after[key], delta: 0, verdict: 'new' };
    });
    return { page, isNew: true, metrics, grownFiles: [], failures: checkBudgets(after, options.budgets) };
  }

  const failures: Failure[] = [];
  const drop = before.score - after.score;
  if (drop > options.maxScoreDrop) {
    failures.push({ kind: 'score-drop', drop, limit: options.maxScoreDrop });
  }
  failures.push(...checkBudgets(after, options.budgets));

  const metrics = METRICS.map((def): MetricChange => {
    const ranges =
      'range' in before && 'range' in after
        ? { before: before.range[def.key], after: after.range[def.key] }
        : undefined;
    let verdict = judge(def, before[def.key], after[def.key], ranges);
    // A score drop that fails the check is always shown as a warning, even with a tiny limit.
    if (def.key === 'score' && failures.some((f) => f.kind === 'score-drop')) verdict = 'worse';
    return {
      key: def.key,
      label: def.label,
      before: before[def.key],
      after: after[def.key],
      delta: after[def.key] - before[def.key],
      verdict,
    };
  });

  return { page, isNew: false, metrics, grownFiles: findGrownFiles(before.resources, after.resources), failures };
}
