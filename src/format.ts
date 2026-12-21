import { markerFor } from './comment';
import { METRICS, type Failure, type FileChange, type MetricChange, type PageComparison } from './compare';
import type { Device } from './types';
import { formatBytes, formatCls, formatMs, formatScore, formatSigned } from './units';

/** Extra facts shown in the report that don't come from the comparison itself. */
export interface ReportContext {
  /** Lighthouse runs per page and build. */
  runs: number;
  maxScoreDrop: number;
  hasBudgets: boolean;
  /** Describes the "before" build, e.g. "`main` (1a2b3c4)". */
  beforeLabel: string;
  /** Describes the "after" build, e.g. "this PR (5d6e7f8)". */
  afterLabel: string;
  lighthouseVersion: string;
  /** True when "fail-on-problems" is false: problems are reported but don't fail the check. */
  reportOnly?: boolean;
  /** Which device Lighthouse emulated. Default "mobile". */
  device?: Device;
}

const DEVICE_WORDS: Record<Device, string> = { mobile: 'phone', desktop: 'computer' };

/** The "Change" cell: ✅ for no/positive change, ⚠️ for a real regression, plain text for noise. */
export function formatChange(change: MetricChange): string {
  if (change.verdict === 'same') return '✅';
  const def = METRICS.find((m) => m.key === change.key)!;
  const text = formatSigned(change.delta, def.format);
  if (change.verdict === 'worse') return `⚠️ ${text}`;
  if (change.verdict === 'better') return `✅ ${text}`;
  return text;
}

/** One sentence explaining why the check failed. */
export function formatFailure(failure: Failure): string {
  if (failure.kind === 'score-drop') {
    return `Performance score dropped ${formatScore(failure.drop)} points (limit: ${failure.limit}).`;
  }
  const { key, actual, limit } = failure;
  switch (key) {
    case 'lcp':
      return `LCP is ${formatMs(actual)}, over the budget of ${formatMs(limit)}.`;
    case 'tbt':
      return `TBT is ${formatMs(actual)}, over the budget of ${formatMs(limit)}.`;
    case 'cls':
      return `CLS is ${formatCls(actual)}, over the budget of ${limit}.`;
    case 'total-kb':
      return `Page weight is ${Math.round(actual)} KB, over the budget of ${limit} KB.`;
  }
}

/** How each metric reads in everyday words, when it got worse or better. */
const PLAIN_WORDS: Record<MetricChange['key'], { worse: string; better: string }> = {
  score: { worse: "Lighthouse's overall speed score drops {d} points", better: "Lighthouse's overall speed score goes up {d} points" },
  lcp: { worse: 'the main content shows up {d} later', better: 'the main content shows up {d} sooner' },
  cls: { worse: 'things on the page jump around more while it loads', better: 'things on the page jump around less while it loads' },
  tbt: { worse: 'the page is frozen to taps for {d} longer', better: 'the page is frozen to taps for {d} less' },
  bytes: { worse: 'visitors download {d} more', better: 'visitors download {d} less' },
};

function joinWithAnd(parts: string[]): string {
  return parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/**
 * One sentence for people who don't know what LCP means, e.g.
 * "On a typical phone, the main content shows up 22.7 s later (752 ms → 23.5 s) and visitors download 4.4 MB more,
 * mostly because of `/img/hero.png`."
 */
export function plainSummary(page: PageComparison, device: Device = 'mobile'): string {
  const typical = `typical ${DEVICE_WORDS[device]}`;
  const describe = (direction: 'worse' | 'better') => {
    const changes = page.metrics.filter((m) => m.verdict === direction);
    // The score is a summary of the others, so only mention it when nothing else changed.
    const shown = changes.length > 1 ? changes.filter((m) => m.key !== 'score') : changes;
    return shown.map((m) => {
      const def = METRICS.find((d) => d.key === m.key)!;
      const text = PLAIN_WORDS[m.key][direction].replace('{d}', def.format(Math.abs(m.delta)));
      return m.key === 'lcp' ? `${text} (${def.format(m.before)} → ${def.format(m.after)})` : text;
    });
  };

  const worse = describe('worse');
  if (worse.length > 0) {
    const culprit = page.grownFiles[0] ? `, mostly because of \`${page.grownFiles[0].path}\`` : '';
    return `On a ${typical}, ${joinWithAnd(worse)}${culprit}.`;
  }
  const better = describe('better');
  if (better.length > 0) return `Good news: on a ${typical}, ${joinWithAnd(better)}.`;
  return "This change doesn't make the page noticeably slower for visitors.";
}

function formatFile(file: FileChange): string {
  const size = file.isNew ? `${formatBytes(file.after)}, new` : formatSigned(file.delta, formatBytes);
  return `\`${file.path}\` (${size})`;
}

function formatPage(page: PageComparison, ctx: ReportContext): string[] {
  const lines = [
    `**\`${page.page}\`** · ${ctx.device ?? 'mobile'} · median of ${ctx.runs} run${ctx.runs === 1 ? '' : 's'}`,
    '',
    `**In plain words:** ${plainSummary(page, ctx.device)}`,
    '',
    '| Metric | Before | After | Change |',
    '|---|---:|---:|---|',
  ];
  for (const change of page.metrics) {
    const def = METRICS.find((m) => m.key === change.key)!;
    lines.push(`| ${change.label} | ${def.format(change.before)} | ${def.format(change.after)} | ${formatChange(change)} |`);
  }
  lines.push('');

  if (page.grownFiles.length > 0) {
    lines.push(`**Biggest new or grown files:** ${page.grownFiles.map(formatFile).join(', ')}`, '');
  }

  if (page.failures.length > 0) {
    for (const failure of page.failures) lines.push(`- ❌ ${formatFailure(failure)}`);
  } else {
    const budgets = ctx.hasBudgets ? ' and all budgets were met' : '';
    lines.push(`- ✅ Score didn't drop more than ${ctx.maxScoreDrop} points${budgets}.`);
  }
  lines.push('');
  return lines;
}

/** The whole report: used for the PR comment and the job summary. */
export function formatReport(pages: readonly PageComparison[], ctx: ReportContext): string {
  const failed = pages.some((page) => page.failures.length > 0);
  const lines = [
    markerFor(ctx.device),
    failed
      ? ctx.reportOnly
        ? '### ⚠️ Perf Guard: performance got worse (report-only mode, the check still passes)'
        : '### ❌ Perf Guard: performance got worse'
      : '### ✅ Perf Guard: no performance regressions',
    '',
  ];
  for (const page of pages) lines.push(...formatPage(page, ctx));
  lines.push(
    `<sub>Before: ${ctx.beforeLabel} · After: ${ctx.afterLabel} · ` +
      `Lighthouse ${ctx.lighthouseVersion} lab test with simulated ${ctx.device ?? 'mobile'} throttling · ` +
      `⚠️ = worse beyond run-to-run noise; plain numbers are within noise</sub>`,
  );
  return lines.join('\n') + '\n';
}
