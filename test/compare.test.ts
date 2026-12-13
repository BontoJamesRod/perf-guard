import { describe, expect, it } from 'vitest';
import { comparePage, findGrownFiles, judge, METRICS } from '../src/compare';
import { KB, MB, run } from './helpers';

const def = (key: string) => METRICS.find((m) => m.key === key)!;

describe('judge', () => {
  it('says "same" when the values look identical once rounded', () => {
    expect(judge(def('cls'), 0, 0.004)).toBe('same');
    expect(judge(def('lcp'), 1110, 1140)).toBe('same'); // both "1.1 s"
    expect(judge(def('score'), 100, 100)).toBe('same');
  });

  it('says "noise" for small changes that happen between identical runs', () => {
    expect(judge(def('tbt'), 20, 40)).toBe('noise'); // +20 ms is under 50 ms
    expect(judge(def('score'), 100, 98)).toBe('noise'); // 2 points
    expect(judge(def('lcp'), 1000, 1090)).toBe('noise');
  });

  it('says "worse" for real regressions, respecting which direction is good', () => {
    expect(judge(def('lcp'), 1100, 2900)).toBe('worse');
    expect(judge(def('score'), 100, 82)).toBe('worse');
    expect(judge(def('bytes'), 410 * KB, 4.6 * MB)).toBe('worse');
    expect(judge(def('cls'), 0, 0.12)).toBe('worse');
  });

  it('says "better" for real improvements', () => {
    expect(judge(def('lcp'), 2900, 1100)).toBe('better');
    expect(judge(def('score'), 80, 95)).toBe('better');
  });

  it('uses a relative threshold for big values: 10% of a 5 s LCP is 500 ms', () => {
    expect(judge(def('lcp'), 5000, 5400)).toBe('noise');
    expect(judge(def('lcp'), 5000, 5600)).toBe('worse');
  });
});

describe('findGrownFiles', () => {
  it('lists new and grown files, biggest growth first', () => {
    const before = [
      { path: '/', bytes: 3 * KB },
      { path: '/app.js', bytes: 50 * KB },
    ];
    const after = [
      { path: '/', bytes: 3 * KB },
      { path: '/app.js', bytes: 170 * KB },
      { path: '/img/hero.png', bytes: 4.2 * MB },
    ];
    expect(findGrownFiles(before, after)).toEqual([
      { path: '/img/hero.png', before: 0, after: 4.2 * MB, delta: 4.2 * MB, isNew: true },
      { path: '/app.js', before: 50 * KB, after: 170 * KB, delta: 120 * KB, isNew: false },
    ]);
  });

  it('skips tiny changes (a text edit in the HTML) and shrinking files', () => {
    const before = [{ path: '/', bytes: 3 * KB }, { path: '/big.js', bytes: 500 * KB }];
    const after = [{ path: '/', bytes: 3.2 * KB }, { path: '/big.js', bytes: 100 * KB }];
    expect(findGrownFiles(before, after)).toEqual([]);
  });

  it('adds up a file loaded twice, and keeps only the top N', () => {
    const after = [
      { path: '/a', bytes: 20 * KB },
      { path: '/a', bytes: 20 * KB },
      { path: '/b', bytes: 30 * KB },
      { path: '/c', bytes: 15 * KB },
    ];
    expect(findGrownFiles([], after, { limit: 2 }).map((f) => [f.path, f.after])).toEqual([
      ['/a', 40 * KB],
      ['/b', 30 * KB],
    ]);
  });
});

describe('comparePage', () => {
  const options = { maxScoreDrop: 5, budgets: {} };

  it('passes when nothing changed', () => {
    const result = comparePage('/', run(), run(), options);
    expect(result.failures).toEqual([]);
    expect(result.metrics.map((m) => m.verdict)).toEqual(['same', 'same', 'same', 'same', 'same']);
  });

  it('fails when the score drops by more than the limit', () => {
    const result = comparePage('/', run({ score: 100 }), run({ score: 94 }), options);
    expect(result.failures).toEqual([{ kind: 'score-drop', drop: 6, limit: 5 }]);
  });

  it('passes when the score drops by exactly the limit', () => {
    expect(comparePage('/', run({ score: 100 }), run({ score: 95 }), options).failures).toEqual([]);
  });

  it('marks the score as worse whenever it fails, even if the limit is below the noise level', () => {
    const result = comparePage('/', run({ score: 100 }), run({ score: 99 }), { maxScoreDrop: 0, budgets: {} });
    expect(result.metrics[0]).toMatchObject({ key: 'score', delta: -1, verdict: 'worse' });
  });

  it('checks budgets against the PR build only', () => {
    const before = run({ lcp: 3000 }); // already over budget before: doesn't matter
    const after = run({ lcp: 2000 });
    expect(comparePage('/', before, after, { maxScoreDrop: 5, budgets: { lcp: 2500 } }).failures).toEqual([]);
    expect(comparePage('/', after, before, { maxScoreDrop: 5, budgets: { lcp: 2500 } }).failures).toEqual([
      { kind: 'budget', key: 'lcp', actual: 3000, limit: 2500 },
    ]);
  });
});
