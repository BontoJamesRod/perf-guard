import type { PageComparison, Verdict } from './compare';
import { formatFailure } from './format';
import type { MetricKey } from './types';

/** The machine-readable result, exposed as the "results" output (JSON) for later workflow steps. */
export interface Results {
  passed: boolean;
  problems: string[];
  pages: {
    page: string;
    /** True when the PR adds this page, so there is no "before". */
    isNew: boolean;
    passed: boolean;
    problems: string[];
    metrics: Record<MetricKey, { before: number | null; after: number; delta: number; verdict: Verdict }>;
    grownFiles: { path: string; before: number; after: number; isNew: boolean }[];
  }[];
}

/** One line per problem, prefixed with its page, e.g. "/: LCP is 3.1 s, over the budget of 2.5 s." */
export function listProblems(pages: readonly PageComparison[]): string[] {
  return pages.flatMap((p) => p.failures.map((f) => `${p.page}: ${formatFailure(f)}`));
}

export function buildResults(pages: readonly PageComparison[]): Results {
  const problems = listProblems(pages);
  return {
    passed: problems.length === 0,
    problems,
    pages: pages.map((p) => ({
      page: p.page,
      isNew: p.isNew,
      passed: p.failures.length === 0,
      problems: p.failures.map(formatFailure),
      metrics: Object.fromEntries(
        p.metrics.map((m) => [m.key, { before: m.before ?? null, after: m.after, delta: m.delta, verdict: m.verdict }]),
      ) as Results['pages'][number]['metrics'],
      grownFiles: p.grownFiles.map(({ path, before, after, isNew }) => ({ path, before, after, isNew })),
    })),
  };
}
