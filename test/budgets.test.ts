import { describe, expect, it } from 'vitest';
import { checkBudgets, parseBudgets } from '../src/budgets';
import { KB, run } from './helpers';

describe('parseBudgets', () => {
  it('reads one budget per line', () => {
    expect(parseBudgets('lcp: 2500\ncls: 0.1\ntotal-kb: 1500\n')).toEqual({ lcp: 2500, cls: 0.1, 'total-kb': 1500 });
  });

  it('accepts commas, "=", extra spaces, comments and upper case', () => {
    expect(parseBudgets(' LCP = 2500 ,  tbt:300  # main thread\n\n')).toEqual({ lcp: 2500, tbt: 300 });
  });

  it('returns no budgets for an empty input', () => {
    expect(parseBudgets('')).toEqual({});
  });

  it('rejects unknown budget names, listing the valid ones', () => {
    expect(() => parseBudgets('fcp: 1000')).toThrow('Unknown budget "fcp". Use one of: lcp, tbt, cls, total-kb.');
  });

  it('rejects lines that are not "name: number"', () => {
    expect(() => parseBudgets('lcp: fast')).toThrow(/Can't read budget "lcp: fast"/);
    expect(() => parseBudgets('lcp: -5')).toThrow(/Can't read budget/);
  });
});

describe('checkBudgets', () => {
  const page = run({ lcp: 2900, cls: 0.05, tbt: 40, bytes: 4600 * KB });

  it('returns nothing when every budget is met', () => {
    expect(checkBudgets(page, { lcp: 3000, cls: 0.1, tbt: 200, 'total-kb': 5000 })).toEqual([]);
  });

  it('returns each broken budget with the actual value in the budget unit', () => {
    expect(checkBudgets(page, { lcp: 2500, cls: 0.1, 'total-kb': 1500 })).toEqual([
      { kind: 'budget', key: 'lcp', actual: 2900, limit: 2500 },
      { kind: 'budget', key: 'total-kb', actual: 4600, limit: 1500 },
    ]);
  });

  it('treats exactly-at-the-limit as passing', () => {
    expect(checkBudgets(page, { lcp: 2900 })).toEqual([]);
  });

  it('ignores budgets that were not set', () => {
    expect(checkBudgets(page, {})).toEqual([]);
  });
});

it('allows commas inside comments', () => {
  expect(parseBudgets('lcp: 2500 # Google says 2.5 s, or less\ncls: 0.1')).toEqual({ lcp: 2500, cls: 0.1 });
});
