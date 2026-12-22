import { describe, expect, it } from 'vitest';
import { comparePage } from '../src/compare';
import { formatChange, formatFailure, formatReport, plainSummary, type ReportContext } from '../src/format';
import { KB, MB, run } from './helpers';

const ctx: ReportContext = {
  runs: 3,
  maxScoreDrop: 5,
  hasBudgets: false,
  beforeLabel: '`main` (1a2b3c4)',
  afterLabel: 'this PR (5d6e7f8)',
  lighthouseVersion: '13.8.0',
};

// The example from the project brief: a PR that adds a 4.2 MB hero image.
const before = run({
  score: 100,
  lcp: 1100,
  cls: 0,
  tbt: 20,
  bytes: 410 * KB,
  resources: [{ path: '/', bytes: 5 * KB }],
});
const after = run({
  score: 82,
  lcp: 2900,
  cls: 0,
  tbt: 40,
  bytes: 4.6 * MB,
  resources: [
    { path: '/', bytes: 5 * KB },
    { path: '/img/hero.png', bytes: 4.2 * MB },
  ],
});

describe('formatReport', () => {
  it('renders the slow-PR example from the brief', () => {
    const page = comparePage('/', before, after, { maxScoreDrop: 5, budgets: {} });
    expect(formatReport([page], ctx)).toBe(
      [
        '<!-- perf-guard -->',
        '### ❌ Perf Guard: performance got worse',
        '',
        '**`/`** · mobile · median of 3 runs',
        '',
        '**In plain words:** On a typical phone, the main content shows up 1.8 s later (1.1 s → 2.9 s) and visitors download 4.2 MB more, mostly because of `/img/hero.png`.',
        '',
        '| Metric | Before | After | Change |',
        '|---|---:|---:|---|',
        '| Performance score | 100 | 82 | ⚠️ −18 |',
        '| LCP (Largest Contentful Paint) | 1.1 s | 2.9 s | ⚠️ +1.8 s |',
        '| CLS (Cumulative Layout Shift) | 0.00 | 0.00 | ✅ |',
        '| TBT (Total Blocking Time) | 20 ms | 40 ms | +20 ms |',
        '| Page weight | 410 KB | 4.6 MB | ⚠️ +4.2 MB |',
        '',
        '**Biggest new or grown files:** `/img/hero.png` (4.2 MB, new)',
        '',
        '- ❌ Performance score dropped 18 points (limit: 5).',
        '',
        '<sub>Before: `main` (1a2b3c4) · After: this PR (5d6e7f8) · Lighthouse 13.8.0 lab test with simulated mobile throttling · ⚠️ = worse beyond run-to-run noise; plain numbers are within noise</sub>',
        '',
      ].join('\n'),
    );
  });

  it('renders a passing report, mentioning budgets when there are some', () => {
    const page = comparePage('/', before, run({ ...before, tbt: 30 }), { maxScoreDrop: 5, budgets: { lcp: 2500 } });
    const report = formatReport([page], { ...ctx, hasBudgets: true });
    expect(report).toContain('### ✅ Perf Guard: no performance regressions');
    expect(report).toContain("- ✅ Score didn't drop more than 5 points and all budgets were met.");
    expect(report).not.toContain('Biggest new or grown files');
  });

  it('says the check still passes in report-only mode', () => {
    const page = comparePage('/', before, after, { maxScoreDrop: 5, budgets: {} });
    const report = formatReport([page], { ...ctx, reportOnly: true });
    expect(report).toContain('### ⚠️ Perf Guard: performance got worse (report-only mode, the check still passes)');
    expect(report).toContain('- ❌ Performance score dropped 18 points (limit: 5).');
    const passing = formatReport([comparePage('/', before, before, { maxScoreDrop: 5, budgets: {} })], { ...ctx, reportOnly: true });
    expect(passing).toContain('### ✅ Perf Guard: no performance regressions');
  });

  it('starts with the hidden marker so the comment can be found again', () => {
    expect(formatReport([], ctx).startsWith('<!-- perf-guard -->\n')).toBe(true);
  });

  it('has one section per page and fails if any page fails', () => {
    const ok = comparePage('/', before, before, { maxScoreDrop: 5, budgets: {} });
    const bad = comparePage('/about.html', before, after, { maxScoreDrop: 5, budgets: {} });
    const report = formatReport([ok, bad], { ...ctx, runs: 1 });
    expect(report).toContain('**`/`** · mobile · median of 1 run\n');
    expect(report).toContain('**`/about.html`**');
    expect(report).toContain('### ❌');
  });
});

describe('formatChange', () => {
  it('shows a green check for improvements', () => {
    const [score] = comparePage('/', run({ score: 70 }), run({ score: 95 }), { maxScoreDrop: 5, budgets: {} }).metrics;
    expect(formatChange(score!)).toBe('✅ +25');
  });
});

describe('formatFailure', () => {
  it('explains each kind of failure in the budget unit', () => {
    expect(formatFailure({ kind: 'budget', key: 'lcp', actual: 2912, limit: 2500 })).toBe('LCP is 2.9 s, over the budget of 2.5 s.');
    expect(formatFailure({ kind: 'budget', key: 'tbt', actual: 450, limit: 300 })).toBe('TBT is 450 ms, over the budget of 300 ms.');
    expect(formatFailure({ kind: 'budget', key: 'cls', actual: 0.153, limit: 0.1 })).toBe('CLS is 0.15, over the budget of 0.1.');
    expect(formatFailure({ kind: 'budget', key: 'total-kb', actual: 4710.4, limit: 1500 })).toBe(
      'Page weight is 4710 KB, over the budget of 1500 KB.',
    );
  });
});

describe('desktop reports', () => {
  it('names the device in the header, the footer and the plain-words line', () => {
    const page = comparePage('/', before, after, { maxScoreDrop: 5, budgets: {} });
    const report = formatReport([page], { ...ctx, device: 'desktop' });
    expect(report).toContain('**`/`** · desktop · median of 3 runs');
    expect(report).toContain('simulated desktop throttling');
    expect(report).toContain('**In plain words:** On a typical computer, ');
    expect(report).not.toContain('phone');
    expect(report.startsWith('<!-- perf-guard:desktop -->\n')).toBe(true);
  });
});

describe('plainSummary', () => {
  const options = { maxScoreDrop: 5, budgets: {} };

  it('explains a slowdown in everyday words, naming the file that caused it', () => {
    expect(plainSummary(comparePage('/', before, after, options))).toBe(
      'On a typical phone, the main content shows up 1.8 s later (1.1 s → 2.9 s) and visitors download 4.2 MB more, mostly because of `/img/hero.png`.',
    );
  });

  it('says so plainly when nothing meaningful changed', () => {
    expect(plainSummary(comparePage('/', before, before, options))).toBe(
      "This change doesn't make the page noticeably slower for visitors.",
    );
  });

  it('celebrates improvements', () => {
    expect(plainSummary(comparePage('/', after, before, options))).toBe(
      'Good news: on a typical phone, the main content shows up 1.8 s sooner (2.9 s → 1.1 s) and visitors download 4.2 MB less.',
    );
  });

  it('describes layout shifts and frozen taps without jargon', () => {
    const shaky = run({ ...before, cls: 0.25, tbt: 600 });
    expect(plainSummary(comparePage('/', before, shaky, options))).toBe(
      'On a typical phone, things on the page jump around more while it loads and the page is frozen to taps for 580 ms longer.',
    );
  });

  it('mentions the score only when nothing else changed', () => {
    expect(plainSummary(comparePage('/', run({ score: 100 }), run({ score: 90 }), options))).toBe(
      "On a typical phone, Lighthouse's overall speed score drops 10 points.",
    );
  });
});

describe('reports that used to mislead', () => {
  it('says "over budget", not "got worse", when the page was already too slow', () => {
    const slow = run({ lcp: 3000 });
    const page = comparePage('/', slow, slow, { maxScoreDrop: 5, budgets: { lcp: 2500 } });
    expect(formatReport([page], ctx)).toContain('### ❌ Perf Guard: over budget');
    expect(plainSummary(page)).toBe(
      "This change doesn't make the page noticeably slower for visitors. The page is still over a limit set for this project, though.",
    );
  });

  it('shows more digits when rounding would hide why a budget broke', () => {
    expect(formatFailure({ kind: 'budget', key: 'lcp', actual: 2520, limit: 2500 })).toBe('LCP is 2520 ms, over the budget of 2.5 s.');
    expect(formatFailure({ kind: 'budget', key: 'cls', actual: 0.104, limit: 0.1 })).toBe('CLS is 0.104, over the budget of 0.1.');
    expect(formatFailure({ kind: 'budget', key: 'total-kb', actual: 1500.3, limit: 1500 })).toBe('Page weight is 1500.3 KB, over the budget of 1500 KB.');
    expect(formatFailure({ kind: 'score-drop', drop: 5.5, limit: 5 })).toBe('Performance score dropped 5.5 points (limit: 5).');
  });

  it("doesn't blame a file for a problem it didn't cause", () => {
    const jumpy = run({ bytes: 5.02 * MB, cls: 0.3, resources: [{ path: '/small.png', bytes: 20 * KB }] });
    const page = comparePage('/', run({ bytes: 5 * MB }), jumpy, { maxScoreDrop: 5, budgets: {} });
    expect(plainSummary(page)).toBe('On a typical phone, things on the page jump around more while it loads.');
  });

  it('reports a new page without a comparison, and still checks its budgets', () => {
    const ok = comparePage('/new', undefined, before, { maxScoreDrop: 5, budgets: { lcp: 2500 } });
    const report = formatReport([ok], ctx);
    expect(report).toContain('| Performance score | – | 100 | new |');
    expect(report).toContain('- ✅ New page.');
    const slow = comparePage('/new', undefined, after, { maxScoreDrop: 5, budgets: { lcp: 2500 } });
    expect(slow.failures).toHaveLength(1);
    expect(formatReport([slow], ctx)).toContain('### ❌ Perf Guard: over budget');
  });
});
