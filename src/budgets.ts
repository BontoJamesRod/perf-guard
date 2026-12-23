import type { RunMetrics } from './types';

/** The budget names users can write in the `budgets` input. */
export const BUDGET_KEYS = ['lcp', 'tbt', 'cls', 'total-kb'] as const;
export type BudgetKey = (typeof BUDGET_KEYS)[number];

/** Upper limits for the pull request build. lcp/tbt in ms, cls unitless, total-kb in KB. */
export type Budgets = Partial<Record<BudgetKey, number>>;

/** A budget that the pull request broke. `actual` and `limit` use the budget's unit. */
export interface BudgetFailure {
  kind: 'budget';
  key: BudgetKey;
  actual: number;
  limit: number;
}

function isBudgetKey(key: string): key is BudgetKey {
  return (BUDGET_KEYS as readonly string[]).includes(key);
}

/**
 * Read the `budgets` input. Accepts one budget per line (or comma-separated):
 *   lcp: 2500
 *   cls: 0.1
 *   total-kb: 1500   # comments are allowed
 */
export function parseBudgets(text: string): Budgets {
  const budgets: Budgets = {};
  // Remove comments first: a comment may contain a comma.
  for (const raw of text.replace(/#.*/g, '').split(/[\n,]/)) {
    const line = raw.trim();
    if (!line) continue;
    const match = /^([a-z-]+)\s*[:=]\s*(\d*\.?\d+)$/i.exec(line);
    if (!match) {
      throw new Error(`Can't read budget "${line}". Write it as "name: number", for example "lcp: 2500".`);
    }
    const key = match[1]!.toLowerCase();
    if (!isBudgetKey(key)) {
      throw new Error(`Unknown budget "${key}". Use one of: ${BUDGET_KEYS.join(', ')}.`);
    }
    budgets[key] = Number(match[2]);
  }
  return budgets;
}

/** Return every budget the page breaks (empty list = all good). */
export function checkBudgets(summary: RunMetrics, budgets: Budgets): BudgetFailure[] {
  const actual: Record<BudgetKey, number> = {
    lcp: summary.lcp,
    tbt: summary.tbt,
    cls: summary.cls,
    'total-kb': summary.bytes / 1024,
  };
  const failures: BudgetFailure[] = [];
  for (const key of BUDGET_KEYS) {
    const limit = budgets[key];
    if (limit !== undefined && actual[key] > limit) {
      failures.push({ kind: 'budget', key, actual: actual[key], limit });
    }
  }
  return failures;
}
