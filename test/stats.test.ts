import { describe, expect, it } from 'vitest';
import { median, summarizeRuns } from '../src/stats';
import { run } from './helpers';

describe('median', () => {
  it('returns the middle value of an odd-length list, regardless of order', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([90, 40, 100, 95, 98])).toBe(95);
  });

  it('averages the two middle values of an even-length list', () => {
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });

  it('works with a single value', () => {
    expect(median([7])).toBe(7);
  });

  it('does not change the input array', () => {
    const values = [3, 1, 2];
    median(values);
    expect(values).toEqual([3, 1, 2]);
  });

  it('throws on an empty list', () => {
    expect(() => median([])).toThrow();
  });
});

describe('summarizeRuns', () => {
  it('takes the median of each metric separately, so one slow run does not count', () => {
    const summary = summarizeRuns([
      run({ score: 99, lcp: 1100, tbt: 10, cls: 0.01, bytes: 500 }),
      run({ score: 70, lcp: 4000, tbt: 400, cls: 0.2, bytes: 500 }), // unlucky outlier
      run({ score: 98, lcp: 1200, tbt: 20, cls: 0.0, bytes: 500 }),
    ]);
    expect(summary).toMatchObject({ score: 98, lcp: 1200, tbt: 20, cls: 0.01, bytes: 500 });
  });

  it('takes the file list from the run closest to the median score', () => {
    const summary = summarizeRuns([
      run({ score: 60, resources: [{ path: '/slow', bytes: 1 }] }),
      run({ score: 90, resources: [{ path: '/median', bytes: 1 }] }),
      run({ score: 99, resources: [{ path: '/fast', bytes: 1 }] }),
    ]);
    expect(summary.resources).toEqual([{ path: '/median', bytes: 1 }]);
  });

  it('keeps the lowest and highest value of each metric, to measure noise', () => {
    const summary = summarizeRuns([run({ lcp: 1400 }), run({ lcp: 2000 }), run({ lcp: 1200 })]);
    expect(summary.range.lcp).toEqual({ min: 1200, max: 2000 });
    expect(summary.range.score).toEqual({ min: 100, max: 100 });
  });
});
