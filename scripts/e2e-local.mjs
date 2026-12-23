// End-to-end test of the BUNDLED action (dist/index.js), run the way GitHub runs it, but on this machine:
//  - a local git "remote" with a `main` branch (demo/ site) and a pull request branch,
//  - a shallow clone of the PR's test merge as the workspace (like actions/checkout),
//  - a fake GitHub API that stores PR comments in memory,
//  - real `npm install` of Lighthouse, real Chrome, real Lighthouse runs.
//
//   npm run build && node scripts/e2e-local.mjs slow   # expects: comment posted, check fails
//   node scripts/e2e-local.mjs text                    # expects: comment posted, check passes
//   node scripts/e2e-local.mjs slow --twice            # also checks the 2nd run edits the same comment
//   node scripts/e2e-local.mjs text --build            # also tests the build-command input
//   node scripts/e2e-local.mjs slow --report-only      # fail-on-problems: false, so the check passes with a warning
//   node scripts/e2e-local.mjs text --desktop          # device: desktop (Lighthouse desktop preset)
//   node scripts/e2e-local.mjs slow --fork             # PR from a fork: read-only token, so no comment, but still fails
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scenario = process.argv[2];
const twice = process.argv.includes('--twice');
// --build: copy the site to public/ with a build command, to test the build-command input too.
const build = process.argv.includes('--build');
// --report-only: set fail-on-problems to false; a slow PR then still reports problems but exits 0.
const reportOnly = process.argv.includes('--report-only');
// --fork: the PR comes from someone else's copy of the repo, and the fake API refuses every write, like GitHub does.
const fork = process.argv.includes('--fork');
const desktop = process.argv.includes('--desktop');
if (scenario !== 'slow' && scenario !== 'text') {
  console.error('Usage: node scripts/e2e-local.mjs slow|text [--twice] [--build] [--report-only] [--desktop] [--fork]');
  process.exit(2);
}

const tmp = mkdtempSync(path.join(tmpdir(), 'perf-guard-e2e-'));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const edit = (file, from, to) => {
  const text = readFileSync(file, 'utf8');
  if (!text.includes(from)) throw new Error(`Can't find "${from}" in ${file}`);
  writeFileSync(file, text.replace(from, to));
};

// 1. A "remote" repo with main + a PR branch.
const remote = path.join(tmp, 'remote.git');
const seed = path.join(tmp, 'seed');
git(tmp, 'init', '-q', '--bare', remote);
git(remote, 'config', 'uploadpack.allowReachableSHA1InWant', 'true'); // GitHub allows fetching commits by SHA
git(tmp, 'init', '-q', '-b', 'main', seed);
git(seed, 'config', 'user.email', 'e2e@example.com');
git(seed, 'config', 'user.name', 'e2e');
cpSync(path.join(repoRoot, 'demo'), path.join(seed, 'demo'), { recursive: true });
git(seed, 'add', '-A');
git(seed, 'commit', '-q', '-m', 'demo site');
git(seed, 'checkout', '-q', '-b', 'pr');
if (scenario === 'slow') {
  execFileSync('node', [path.join(repoRoot, 'scripts/make-heavy-image.mjs'), path.join(seed, 'demo/img/hero.png')]);
  edit(
    path.join(seed, 'demo/index.html'),
    '    <section class="hero">\n',
    '    <section class="hero">\n      <img class="hero-img" src="img/hero.png" alt="Coffee cherries drying in the sun" width="1600" height="1000">\n',
  );
  writeFileSync(
    path.join(seed, 'demo/style.css'),
    readFileSync(path.join(seed, 'demo/style.css'), 'utf8') +
      '\n.hero-img { width: 100%; height: auto; border-radius: 1rem; margin-bottom: 1.5rem; }\n',
  );
} else {
  edit(
    path.join(seed, 'demo/index.html'),
    'Beans grown in Albay, roasted on Fridays, delivered across Legazpi by Monday.',
    'Beans grown on the slopes of Albay, roasted every Friday, and delivered anywhere in Legazpi by Monday morning.',
  );
}
git(seed, 'add', '-A');
git(seed, 'commit', '-q', '-m', `${scenario} change`);
const baseSha = git(seed, 'rev-parse', 'main'); // what the event says; stale after the next commit
const headSha = git(seed, 'rev-parse', 'pr');
// Someone else's commit lands on main, then GitHub makes its test merge of the PR into the new main.
git(seed, 'checkout', '-q', 'main');
writeFileSync(path.join(seed, 'NOTES.md'), 'merged by someone else\n');
git(seed, 'add', '-A');
git(seed, 'commit', '-q', '-m', 'unrelated change on main');
const realBaseSha = git(seed, 'rev-parse', 'main');
git(seed, 'checkout', '-q', '-b', 'merge');
git(seed, 'merge', '-q', '--no-ff', '-m', 'test merge', 'pr');
git(seed, '-c', 'push.negotiate=false', 'push', '-q', remote, 'main', 'pr', 'merge');

// 2. The workspace: a shallow clone of the test merge, like actions/checkout.
const workspace = path.join(tmp, 'workspace');
git(tmp, 'clone', '-q', '--depth=1', '--branch', 'merge', `file://${remote}`, workspace);

// 3. A fake GitHub API that keeps comments in memory.
const comments = [];
const requests = [];
const api = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    requests.push(`${req.method} ${req.url.split('?')[0]}`);
    const json = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (req.method === 'GET' && /\/issues\/7\/comments/.test(req.url)) return json(200, comments);
    if (fork && req.method !== 'GET') return json(403, { message: 'Resource not accessible by integration' });
    if (req.method === 'POST' && /\/issues\/7\/comments/.test(req.url)) {
      const comment = { id: 1000 + comments.length, body: JSON.parse(body).body, user: { login: 'github-actions[bot]', type: 'Bot' } };
      comments.push(comment);
      return json(201, comment);
    }
    const update = /\/issues\/comments\/(\d+)$/.exec(req.url);
    if (req.method === 'PATCH' && update) {
      const comment = comments.find((c) => c.id === Number(update[1]));
      comment.body = JSON.parse(body).body;
      return json(200, comment);
    }
    json(404, { message: 'Not Found' });
  });
});
await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));

// 4. The pull_request event GitHub would send.
const eventPath = path.join(tmp, 'event.json');
const repo = { full_name: 'BontoJamesRod/perf-guard' };
writeFileSync(
  eventPath,
  JSON.stringify({
    action: 'synchronize',
    number: 7,
    pull_request: { number: 7, base: { sha: baseSha, ref: 'main', repo }, head: { sha: headSha, ref: 'pr', repo: fork ? { full_name: 'someone-else/perf-guard' } : repo } },
  }),
);

async function runAction(attempt) {
  const summary = path.join(tmp, `summary-${attempt}.md`);
  writeFileSync(summary, '');
  const outputFile = path.join(tmp, `outputs-${attempt}.txt`);
  writeFileSync(outputFile, '');
  const env = {
    ...process.env,
    GITHUB_ACTIONS: 'true',
    GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_REPOSITORY: 'BontoJamesRod/perf-guard',
    GITHUB_API_URL: `http://127.0.0.1:${api.address().port}`,
    GITHUB_WORKSPACE: workspace,
    GITHUB_STEP_SUMMARY: summary,
    GITHUB_OUTPUT: outputFile,
    RUNNER_TEMP: path.join(tmp, 'runner-temp'),
    // Inputs arrive as INPUT_<NAME> environment variables, exactly like on GitHub.
    INPUT_PATH: build ? 'public' : 'demo',
    INPUT_PAGES: '/',
    INPUT_RUNS: '3',
    'INPUT_MAX-SCORE-DROP': '5',
    INPUT_BUDGETS: 'lcp: 2500\ntotal-kb: 1500',
    'INPUT_BUILD-COMMAND': build ? 'test -z "$(env | grep GITHUB-TOKEN)" && mkdir -p public && cp -r demo/. public/' : '',
    INPUT_DEVICE: desktop ? 'desktop' : 'mobile',
    'INPUT_FAIL-ON-PROBLEMS': reportOnly ? 'false' : 'true',
    'INPUT_GITHUB-TOKEN': 'fake-token-for-local-test',
  };
  const code = await new Promise((resolve) => {
    spawn('node', [path.join(repoRoot, 'dist/index.js')], { cwd: workspace, env, stdio: 'inherit' }).on('close', resolve);
  });
  return { code, summary: readFileSync(summary, 'utf8'), outputs: readFileSync(outputFile, 'utf8') };
}

const first = await runAction(1);
const second = twice ? await runAction(2) : undefined;
api.close();

const last = second ?? first;
const expectedCode = scenario === 'slow' && !reportOnly ? 1 : 0;
const checks = [
  [`exit code is ${expectedCode}`, last.code === expectedCode && first.code === expectedCode],
  ...(fork
    ? [['no comment was attempted', requests.length === 0 && comments.length === 0]]
    : [
        ['exactly one PR comment exists', comments.length === 1],
        ['comment starts with the hidden marker', comments[0]?.body.startsWith(desktop ? '<!-- perf-guard:desktop -->' : '<!-- perf-guard -->')],
        [twice ? 'second run updated the comment (PATCH), no new POST' : 'first run created the comment (POST)',
          twice ? requests.filter((r) => r.startsWith('PATCH')).length === 1 && requests.filter((r) => r.startsWith('POST')).length === 1
                : requests.some((r) => r.startsWith('POST'))],
      ]),
  ['compared with the base commit that was really merged', last.summary.includes(realBaseSha.slice(0, 7))],
  ['job summary has the report', last.summary.includes('Perf Guard')],
  [`"passed" output is ${scenario === 'text'}`, new RegExp(`^passed<<.+\\n${scenario === 'text'}\\n`, 'm').test(last.outputs)],
  ...(desktop ? [['report says desktop', comments[0]?.body.includes('· desktop ·')]] : []),
  ...(reportOnly ? [['comment says report-only mode', comments[0]?.body.includes('report-only mode')]] : []),
  ['"results" output is set', /^results<</m.test(last.outputs)],
];
console.log('\n================ E2E RESULT ================');
console.log(`Scenario: ${scenario}${twice ? ' (run twice)' : ''}${build ? ' (with build-command)' : ''}${reportOnly ? ' (report-only)' : ''}${desktop ? ' (desktop)' : ''}${fork ? ' (from a fork)' : ''}   Temp folder: ${tmp}`);
console.log('API calls:', requests.join(', '));
for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
writeFileSync(path.join(tmp, 'comment.md'), comments[0]?.body ?? '');
console.log(`Comment saved to ${path.join(tmp, 'comment.md')}`);
process.exitCode = checks.every(([, ok]) => ok) ? 0 : 1;
