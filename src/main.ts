import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as core from '@actions/core';
import * as github from '@actions/github';
import { comparePage } from './compare';
import { runShell } from './exec';
import { markerFor } from './comment';
import { formatReport } from './format';
import { checkoutBase, findBaseSha, removeBase } from './git';
import { isFromFork, upsertComment, type CommentsApi, type PullRequestInfo } from './github';
import { parseOptions } from './inputs';
import { installLighthouse, LIGHTHOUSE_VERSION, runLighthouse } from './lighthouse';
import { measurePages } from './measure';
import { buildResults } from './outputs';

const shortSha = (sha: string) => sha.slice(0, 7);

function commentsApi(token: string, pr: PullRequestInfo): CommentsApi {
  const octokit = github.getOctokit(token);
  const { owner, repo } = github.context.repo;
  return {
    list: () => octokit.paginate(octokit.rest.issues.listComments, { owner, repo, issue_number: pr.number, per_page: 100 }),
    create: async (body) => {
      await octokit.rest.issues.createComment({ owner, repo, issue_number: pr.number, body });
    },
    update: async (commentId, body) => {
      await octokit.rest.issues.updateComment({ owner, repo, comment_id: commentId, body });
    },
  };
}

async function main(): Promise<void> {
  const options = parseOptions((name) => core.getInput(name));
  const pr = github.context.payload.pull_request as PullRequestInfo | undefined;
  if (github.context.eventName !== 'pull_request' || !pr) {
    throw new Error(`Perf Guard compares a pull request with its base branch, so it must run "on: pull_request" (this run was "${github.context.eventName}").`);
  }

  const workspace = process.env.GITHUB_WORKSPACE ?? process.cwd();
  const temp = process.env.RUNNER_TEMP ?? tmpdir();
  const baseRoot = path.join(temp, 'perf-guard-base');

  const baseSha = await findBaseSha(workspace, pr.head.sha, pr.base.sha);

  // 1. Get Lighthouse (pinned version, installed with npm).
  const modules = await core.group(`Install Lighthouse ${LIGHTHOUSE_VERSION}`, () =>
    installLighthouse(path.join(temp, 'perf-guard-lighthouse')),
  );

  try {
    // 2. "Before" = the base branch, checked out next to the PR code.
    await core.group(`Check out base branch ${pr.base.ref} (${shortSha(baseSha)})`, () =>
      checkoutBase(workspace, baseSha, baseRoot),
    );

    // 3. Build both, if there's a build step.
    if (options.buildCommand) {
      await core.group('Build base branch', () => runShell(options.buildCommand, baseRoot));
      await core.group('Build pull request', () => runShell(options.buildCommand, workspace));
    }
    const beforeDir = path.join(baseRoot, options.path);
    const afterDir = path.join(workspace, options.path);
    if (!existsSync(afterDir)) {
      throw new Error(`The pull request has no "${options.path}" folder (looked in ${afterDir}). Check the "path" input.`);
    }
    if (!existsSync(beforeDir)) {
      core.notice(`The base branch has no "${options.path}" folder, so every page counts as new and only budgets are checked.`);
    }

    // 4. Run Lighthouse on both.
    const measured = await core.group(`Run Lighthouse (${options.device}) ${options.runs}× per page on each build`, () =>
      measurePages({
        beforeDir,
        afterDir,
        pages: options.pages,
        runs: options.runs,
        runLighthouse: (url) => runLighthouse(modules, url, options.device),
        log: (message) => core.info(message),
      }),
    );

    // 5. Compare and report.
    const comparisons = measured.map((r) => comparePage(r.page, r.before, r.after, options));
    const report = formatReport(comparisons, {
      runs: options.runs,
      maxScoreDrop: options.maxScoreDrop,
      hasBudgets: Object.keys(options.budgets).length > 0,
      beforeLabel: `\`${pr.base.ref}\` (${shortSha(baseSha)})`,
      afterLabel: `this PR (${shortSha(pr.head.sha)})`,
      lighthouseVersion: LIGHTHOUSE_VERSION,
      reportOnly: !options.failOnProblems,
      device: options.device,
    });
    await core.summary.addRaw(report).write();
    core.info(report);

    const results = buildResults(comparisons);
    core.setOutput('passed', String(results.passed));
    core.setOutput('problems', results.problems.join('\n'));
    core.setOutput('report', report);
    core.setOutput('results', JSON.stringify(results));

    if (!options.comment) {
      core.info('PR comment turned off ("comment: false"). The report is in the job summary.');
    } else if (isFromFork(pr)) {
      core.notice('This PR comes from a fork, so GitHub gives it a read-only token and Perf Guard cannot comment. The report is in the job summary.');
    } else {
      try {
        const action = await upsertComment(commentsApi(core.getInput('github-token'), pr), report, markerFor(options.device));
        core.info(`PR comment ${action}.`);
      } catch (error) {
        core.warning(
          `Could not post the PR comment (${error instanceof Error ? error.message : String(error)}). ` +
            'Add "permissions: pull-requests: write" to the workflow. The report is in the job summary.',
        );
      }
    }

    // 6. Fail the check if anything got too slow (or only warn, in report-only mode).
    const { problems } = results;
    if (problems.length > 0) {
      const message = `Perf Guard found ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n${problems.join('\n')}`;
      if (options.failOnProblems) core.setFailed(message);
      else core.warning(`${message}\n("fail-on-problems" is false, so the check passes.)`);
    }
  } finally {
    await removeBase(workspace, baseRoot);
  }
}

main().catch((error: unknown) => {
  core.setFailed(error instanceof Error ? error.message : String(error));
});
