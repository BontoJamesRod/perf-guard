# Perf Guard

**In short: it catches changes that would make your website slow, before they go live.**

A GitHub Action that runs Lighthouse on your site before and after every pull request, comments the Core Web Vitals difference on the PR, and fails the check when a change makes the page slower.

![Perf Guard comment on a pull request that adds a 4.4 MB image: score 100 → 75, LCP 753 ms → 23.5 s, check failed](docs/comment-slow-pr.png)

<sub>The real comment Perf Guard posted on [demo PR #1](https://github.com/BontoJamesRod/perf-guard/pull/1), which adds an unoptimized 4.4 MB hero image. The text-only [demo PR #2](https://github.com/BontoJamesRod/perf-guard/pull/2) got [an all-green comment](docs/comment-text-pr.png) and passed.</sub>

## What is this, in plain English?

When people build a website together, every change goes through a **pull request**: a proposal that someone reviews before it goes live. It's easy to make a site slower by accident. For example, someone adds a photo straight from their phone camera that's 20 times bigger than it needs to be. Nobody notices on fast office Wi-Fi, but visitors on a phone with a weak signal wait and wait.

**Perf Guard is a robot reviewer for speed.** Every time someone proposes a change, it:

1. **Opens the website twice**, once as it is now and once with the change, on a simulated budget phone with a slow mobile connection.
2. **Times each one 3 times** and keeps the middle result, because timings wobble a little every run, like a stopwatch.
3. **Posts one comment** on the proposal saying what got slower or faster, in plain words first and then the numbers.
4. **Fails the check** with a red ❌ if the change makes the site clearly slower. With [one GitHub setting](#make-a-failed-check-block-merging), that also blocks merging, so it can't go live by accident.

Think of it as a smoke detector for website speed: quiet when nothing is wrong, loud when something is.

**In the demo:** adding one oversized 4.4 MB photo made the main content take **23.5 seconds** to appear on a phone instead of **0.75 seconds**. Perf Guard caught it and failed the check. A change that only reworded a sentence passed with all green checks.

### What the numbers in the comment mean

| In the comment | In everyday words | Good is |
|---|---|---|
| Performance score | Lighthouse's overall speed grade, from 0 to 100 | 90 or more |
| LCP (Largest Contentful Paint) | How long until the main thing on the page (the big picture or headline) shows up | under 2.5 s |
| CLS (Cumulative Layout Shift) | How much things jump around while the page loads, like a button moving just as you tap it | under 0.1 |
| TBT (Total Blocking Time) | How long the page is "frozen" and ignores your taps while it starts up | under 200 ms |
| Page weight | How much the visitor has to download, which also uses up their mobile data | as small as possible |

In the **Change** column, ⚠️ means "clearly worse", ✅ means "same or better", and a plain number means "a tiny wobble, not a real change".

## Use it in 8 lines

Add `.github/workflows/perf-guard.yml` to a repo with a static site at its root (like a GitHub Pages portfolio):

```yaml
on: pull_request
permissions: { contents: read, pull-requests: write }
jobs:
  perf-guard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: BontoJamesRod/perf-guard@v1
```

Same file with more options, for a site that needs a build step, has several pages, or needs hard limits:

```yaml
# Optional: a new push cancels the previous run, so two runs never race to create the comment.
concurrency:
  group: perf-guard-${{ github.event.pull_request.number }}
  cancel-in-progress: true
jobs:
  perf-guard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: BontoJamesRod/perf-guard@v1
        with:
          build-command: npm ci && npm run build
          path: dist
          pages: |
            /
            /about/
          budgets: |
            lcp: 2500
            cls: 0.1
            total-kb: 1500
```

## Inputs

| Input | Default | What it does |
|---|---|---|
| `path` | `.` | Folder with the built static site, relative to the repo root. |
| `build-command` | *(none)* | Shell command that builds the site. It runs twice: once for the base branch, once for the PR. |
| `pages` | `/` | Pages to test, one per line or comma-separated. Each page gets its own table. |
| `runs` | `3` | Lighthouse runs per page and per build. The report shows the median. A run that crashes is retried once. |
| `device` | `mobile` | `mobile` tests a budget phone on slow 4G (Lighthouse's default). `desktop` uses Lighthouse's desktop preset (fast connection, full-speed CPU, desktop screen). To test both, use a [matrix](https://docs.github.com/en/actions/using-jobs/using-a-matrix-for-your-jobs) with `device: ${{ matrix.device }}`: each device keeps its own PR comment. |
| `max-score-drop` | `5` | Fail if the performance score drops by more than this many points. |
| `budgets` | *(none)* | Hard limits for the PR build, one per line: `lcp` (ms), `tbt` (ms), `cls`, `total-kb` (KB). |
| `comment` | `true` | Post the report as a PR comment. `false` writes it only to the job summary. |
| `fail-on-problems` | `true` | `false` turns on **report-only mode**: problems show as warnings, the comment says so, and the check passes. Handy while you tune budgets. |
| `github-token` | `${{ github.token }}` | Token used to post the comment. Needs `pull-requests: write`. |

The check **fails** if the score drops by more than `max-score-drop` on any page, or if any budget is broken (unless `fail-on-problems` is `false`).

### Make a failed check block merging

By default GitHub shows the red ❌ but still lets you merge. To block it, open the repo's **Settings → Rules → Rulesets → New branch ruleset**, target the default branch, turn on **Require status checks to pass**, and add the check by its job name (`perf-guard` in the examples above). It has to have run at least once to show up in the list.

## Outputs

| Output | What it holds |
|---|---|
| `passed` | `"true"` if every page stayed within the score limit and budgets, else `"false"`. Set in report-only mode too. |
| `problems` | One line per problem, like `/: LCP is 3.1 s, over the budget of 2.5 s.` Empty when passed. |
| `report` | The Markdown report (same as the comment and job summary). |
| `results` | JSON with each page's before/after medians, change and verdict (`same`, `noise`, `better`, `worse`, or `new`) per metric. For a page the PR adds, `before` is `null` and the verdict is `new`. |

For example, report-only on every PR, but block PRs labelled `release`:

```yaml
      - uses: BontoJamesRod/perf-guard@v1
        id: perf
        with:
          fail-on-problems: false
      - if: steps.perf.outputs.passed == 'false' && contains(github.event.pull_request.labels.*.name, 'release')
        run: |
          echo "LCP after: ${{ fromJSON(steps.perf.outputs.results).pages[0].metrics.lcp.after }} ms"
          exit 1
```

## How it works

```mermaid
flowchart LR
  base["Before: base branch build"] --> lb["Lighthouse ×3"]
  pr["After: PR build"] --> la["Lighthouse ×3"]
  lb --> cmp["Compare medians<br/>+ check budgets"]
  la --> cmp
  cmp --> comment["One PR comment<br/>(updated on each push)"]
  cmp --> verdict{"Too slow?"}
  verdict -- yes --> fail["❌ Fail the check"]
  verdict -- no --> pass["✅ Pass"]
```

`actions/checkout` gives the action the PR's code. Perf Guard fetches the base branch commit into a second folder (a `git worktree`), runs the build command in both, and serves each folder with a small local static server that gzips text like real hosts do. It then runs Lighthouse (by default mobile, simulated slow 4G and a slower CPU; or the desktop preset) on every page, alternating before, after, before, after… so that if the shared CI machine slows down halfway, both sides are affected equally. It takes the median of each metric, compares, posts or updates a single PR comment, writes the same report to the job summary, and fails the check if the PR is too slow.

In the **Change** column, ⚠️ means "worse beyond run-to-run noise", ✅ means unchanged or better, and a plain number means the change is within noise. A change counts as real only if it passes two tests: it is bigger than a fixed threshold (for example LCP worse by more than 100 ms *and* more than 10%), and the before runs and after runs don't overlap. If the before runs range from 1.2 to 2.0 s and the after runs from 1.1 to 1.3 s, the two builds can't be told apart. Pass/fail ignores this and uses only the medians and your limits, so it stays predictable.

**Design decisions**

- **Noise check that adapts to the page.** Fixed thresholds alone weren't enough: on my animation-heavy portfolio, LCP for *identical code* landed at either ~1.5 s or ~2.0 s, so a fixed rule would have put "⚠️ +447 ms" on a PR that changed nothing. Requiring the before and after runs to not overlap fixed that, and the 4.4 MB image is still caught.
- **Pure logic, tested without Chrome.** Median, comparison, budgets, report text and comment lookup are plain functions in `src/` with Vitest tests. Chrome, git and the GitHub API are passed in or kept at the edges.
- **One comment per PR.** The comment starts with a hidden `<!-- perf-guard -->` marker. On the next push Perf Guard finds that comment and edits it instead of adding a new one. With `device: desktop` the marker is `<!-- perf-guard:desktop -->`, so mobile and desktop runs keep separate comments.
- **Fair comparison.** "Before" is the exact base commit GitHub merged the PR onto, not the one from when the PR was opened, so a PR isn't blamed for changes other people merged in the meantime.
- **The token stays private.** Build commands and npm packages run without the action's inputs, so they can't read the token that posts comments.
- **Fork PRs.** GitHub gives PRs from forks a read-only token, so Perf Guard skips the comment there and writes the report only to the job summary (`$GITHUB_STEP_SUMMARY`), which always works.
- **Lighthouse is installed at runtime, not bundled.** Lighthouse loads its audits and translations from disk, so it breaks inside an `ncc` bundle, and shipping its `node_modules` would add ~98 MB to the repo. The action installs one pinned version (13.9.1) into the runner's temp folder, which takes about 5 seconds. A unit test keeps that version in sync with `package.json`.

## Demo

This repo tests itself: [`demo/`](demo/) is a small static site, and [`.github/workflows/demo.yml`](.github/workflows/demo.yml) runs this repo's own action on it for every PR, with budgets `lcp: 2500` and `total-kb: 1500`.

| Demo PR | What it changes | Result (Lighthouse 13.9.1, median of 3) |
|---|---|---|
| [Slow PR](https://github.com/BontoJamesRod/perf-guard/pull/1) | Adds a 4.4 MB PNG hero image | Score 100 → 75, LCP 753 ms → 23.5 s, page weight 3 KB → 4.4 MB. **Check fails** (score drop + 2 budgets). |
| [Text-only PR](https://github.com/BontoJamesRod/perf-guard/pull/2) | Rewords one sentence | Every metric unchanged. **Check passes.** |

These are the numbers from GitHub's own runners. A local end-to-end run (`npm run e2e`) gives nearly identical results.

**False-alarm check on a real site:** comparing my [portfolio](https://bontojamesrod.github.io/porti/) with itself (home page plus a case study, 3 runs each) passes with no ⚠️, even though the home page's LCP median moved by 447 ms between the two sides from noise alone.

## Honest limits

- **Lab data, not real users.** Lighthouse tests one simulated device (a phone by default) on one simulated network. Real-user data (Chrome UX Report, RUM) can differ. Use Perf Guard to catch *changes*, not to measure real-world speed.
- **Scores vary from run to run**, which is why it runs 3 times, takes the median, and labels overlapping results as noise. The trade-off: on a jumpy page, a real but moderate slowdown can also be labelled noise, and a regression of 1–2 points can slip through. The score limit and budgets still apply. Raise `runs` for more certainty, at the cost of time.
- **No INP.** Interaction to Next Paint needs real user input. TBT is the usual lab stand-in.
- **Static sites only.** It serves a folder. Sites that need a running server (SSR, APIs, logins) aren't supported.
- **New pages have no "before".** If a PR adds a page, Perf Guard tests only the new version and checks it against your budgets.
- **Budgets are absolute.** If `main` is already over a budget, every PR fails until someone fixes it. That's on purpose.
- Needs `npm`, `git` and Chrome on the runner. GitHub's Ubuntu runners have all three. Only `pull_request` events are supported.

## Development

```bash
npm ci
npm run check          # lint + typecheck + unit tests
npm run compare-local -- path/to/before path/to/after   # real Lighthouse on two local folders (add --device desktop)
npm run e2e            # builds dist/ and runs it end to end with a fake GitHub API and real Chrome (set CHROME_PATH if Chrome isn't found)
npm run build          # bundle src/ into dist/ (commit dist/: GitHub runs it directly)
```

| File | Job |
|---|---|
| `src/main.ts` | The action: read inputs → check out base → build → Lighthouse → report → pass/fail |
| `src/measure.ts` | Serves both builds and alternates before/after Lighthouse runs |
| `src/lighthouse.ts` | Installs the pinned Lighthouse and runs it in a fresh headless Chrome |
| `src/server.ts` | Tiny static file server with gzip, clean URLs and a path-traversal guard |
| `src/stats.ts` · `src/metrics.ts` | Median, and the numbers taken from Lighthouse's JSON result |
| `src/compare.ts` · `src/budgets.ts` | Before/after comparison, noise thresholds, failures |
| `src/format.ts` · `src/units.ts` | The markdown report |
| `src/outputs.ts` | The `passed`, `problems` and `results` outputs |
| `src/comment.ts` · `src/github.ts` | Hidden marker, create-or-update comment, fork detection |
| `src/git.ts` · `src/inputs.ts` · `src/exec.ts` | Base checkout, input validation, running commands |

## Releasing

`dist/` must be committed and up to date (CI checks this). To ship a version:

1. Publish a GitHub release with a tag like `v1.2.0` on `main`.
2. [`.github/workflows/release.yml`](.github/workflows/release.yml) runs the tests and checks that `dist/` matches the source at that tag, then moves the major tag (`v1`) to it, so everyone on `@v1` gets the update. It never moves `v1` back to an older version, and it skips releases marked "pre-release".

Breaking input changes go in a new major (`v2`).

## License

MIT
