import { describe, expect, it } from 'vitest';
import { comparePage } from '../src/compare';
import { buildResults, listProblems } from '../src/outputs';
import { KB, MB, run } from './helpers';

const before = run({ score: 100, lcp: 1000, bytes: 100 * KB, resources: [{ path: '/', bytes: 5 * KB }] });
const after = run({
  score: 80,
  lcp: 3000,
  bytes: 2 * MB,
  resources: [
    { path: '/', bytes: 5 * KB },
    { path: '/img/hero.png', bytes: 2 * MB },
  ],
});

describe('buildResults', () => {
  it('summarizes passing and failing pages for the workflow outputs', () => {
    const ok = comparePage('/', before, before, { maxScoreDrop: 5, budgets: {} });
    const bad = comparePage('/about/', before, after, { maxScoreDrop: 5, budgets: { lcp: 2500 } });
    const results = buildResults([ok, bad]);

    expect(results.passed).toBe(false);
    expect(results.problems).toEqual([
      '/about/: Performance score dropped 20 points (limit: 5).',
      '/about/: LCP is 3.0 s, over the budget of 2.5 s.',
    ]);
    expect(results.pages[0]).toMatchObject({ page: '/', isNew: false, passed: true, problems: [] });
    expect(results.pages[1]!.metrics.lcp).toEqual({ before: 1000, after: 3000, delta: 2000, verdict: 'worse' });
    expect(results.pages[1]!.grownFiles).toEqual([{ path: '/img/hero.png', before: 0, after: 2 * MB, isNew: true }]);
    expect(Object.keys(results.pages[1]!.metrics)).toEqual(['score', 'lcp', 'cls', 'tbt', 'bytes']);
  });

  it('passes with no problems and survives a JSON round trip', () => {
    const results = buildResults([comparePage('/', before, before, { maxScoreDrop: 5, budgets: {} })]);
    expect(results.passed).toBe(true);
    expect(listProblems([])).toEqual([]);
    expect(JSON.parse(JSON.stringify(results))).toEqual(results);
  });

  it('gives a new page null "before" values, which survive JSON', () => {
    const results = buildResults([comparePage('/new/', undefined, after, { maxScoreDrop: 5, budgets: {} })]);
    expect(results.pages[0]!.isNew).toBe(true);
    expect(results.pages[0]!.metrics.lcp.before).toBeNull();
    expect(JSON.parse(JSON.stringify(results)).pages[0].metrics.lcp.before).toBeNull();
  });
});
