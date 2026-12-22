/**
 * Try Perf Guard on your machine without GitHub:
 *   npm run compare-local -- <before-folder> <after-folder> [--pages /,/about.html] [--runs 3] [--budgets "lcp: 2500"] [--device desktop]
 * It uses the Lighthouse from node_modules and Chrome from your system (or CHROME_PATH),
 * and prints the same markdown report the action would post.
 */
import { parseArgs } from 'node:util';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import { comparePage } from '../src/compare';
import { formatReport } from '../src/format';
import { parseOptions } from '../src/inputs';
import { LIGHTHOUSE_VERSION, runLighthouse, type LighthouseModules } from '../src/lighthouse';
import { measurePages } from '../src/measure';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    pages: { type: 'string', default: '/' },
    runs: { type: 'string', default: '3' },
    'max-score-drop': { type: 'string', default: '5' },
    budgets: { type: 'string', default: '' },
    device: { type: 'string', default: 'mobile' },
  },
});
const [beforeDir, afterDir] = positionals;
if (!beforeDir || !afterDir) {
  console.error('Usage: npm run compare-local -- <before-folder> <after-folder> [--pages /] [--runs 3] [--budgets "lcp: 2500"]');
  process.exit(2);
}

const options = parseOptions((name) => (values as Record<string, string | undefined>)[name] ?? '');
const modules: LighthouseModules = {
  lighthouse: lighthouse as unknown as LighthouseModules['lighthouse'],
  launch: chromeLauncher.launch,
  desktopConfig,
};

const results = await measurePages({
  beforeDir,
  afterDir,
  pages: options.pages,
  runs: options.runs,
  runLighthouse: (url) => runLighthouse(modules, url, options.device),
  log: (message) => console.error(message),
});
const comparisons = results.map((r) => comparePage(r.page, r.before, r.after, options));
console.log(
  formatReport(comparisons, {
    runs: options.runs,
    maxScoreDrop: options.maxScoreDrop,
    hasBudgets: Object.keys(options.budgets).length > 0,
    beforeLabel: `\`${beforeDir}\``,
    afterLabel: `\`${afterDir}\``,
    lighthouseVersion: LIGHTHOUSE_VERSION,
    device: options.device,
  }),
);
process.exitCode = comparisons.some((c) => c.failures.length > 0) ? 1 : 0;
