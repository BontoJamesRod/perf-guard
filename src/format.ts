import { MARKER } from './comment';
import { METRICS, type Failure, type FileChange, type MetricChange, type PageComparison } from './compare';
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
}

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

function formatFile(file: FileChange): string {
  const size = file.isNew ? `${formatBytes(file.after)}, new` : formatSigned(file.delta, formatBytes);
  return `\`${file.path}\` (${size})`;
}

function formatPage(page: PageComparison, ctx: ReportContext): string[] {
  const lines = [
    `**\`${page.page}\`** · mobile · median of ${ctx.runs} run${ctx.runs === 1 ? '' : 's'}`,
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
    MARKER,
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
      `Lighthouse ${ctx.lighthouseVersion} lab test with simulated mobile throttling · ` +
      `⚠️ = worse beyond run-to-run noise; plain numbers are within noise</sub>`,
  );
  return lines.join('\n') + '\n';
}
