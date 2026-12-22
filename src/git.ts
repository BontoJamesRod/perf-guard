import { execFile } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import { run } from './exec';

const execGit = (cwd: string, ...args: string[]) => promisify(execFile)('git', args, { cwd });

/**
 * Pick the commit the PR code is really built on.
 * On pull requests, actions/checkout checks out a test merge of the PR into the base branch. Its first parent is the
 * base commit that was used. The event's own base SHA can be older, and comparing with that one would blame this PR
 * for changes other people merged in the meantime. Anything else (say, a custom `ref`) falls back to the event's SHA.
 */
export function pickBaseSha(commitText: string, headSha: string, eventBaseSha: string): string {
  const header = commitText.split('\n\n', 1)[0]!;
  const parents = [...header.matchAll(/^parent ([0-9a-f]+)$/gm)].map((match) => match[1]!);
  return parents.length === 2 && parents[1] === headSha ? parents[0]! : eventBaseSha;
}

/** Read the checked-out commit and pick its base. `cat-file` lists the parents even in a one-commit shallow clone. */
export async function findBaseSha(repoDir: string, headSha: string, eventBaseSha: string): Promise<string> {
  const { stdout } = await execGit(repoDir, 'cat-file', '-p', 'HEAD');
  return pickBaseSha(stdout, headSha, eventBaseSha);
}

/**
 * Put the base branch's code in `targetDir`, next to the PR code that actions/checkout already gave us.
 * A git worktree is a second working folder for the same repo, so we don't need to clone again.
 * actions/checkout fetches only one commit by default, so fetch the base commit first if it's missing.
 * (Fetching with --depth=1 when we already have it would cut off the history of a full clone.)
 */
export async function checkoutBase(repoDir: string, baseSha: string, targetDir: string): Promise<void> {
  await rm(targetDir, { recursive: true, force: true });
  await run('git', ['worktree', 'prune'], { cwd: repoDir });
  const hasBase = await execGit(repoDir, 'cat-file', '-e', `${baseSha}^{commit}`).then(() => true, () => false);
  if (!hasBase) await run('git', ['fetch', '--no-tags', '--depth=1', 'origin', baseSha], { cwd: repoDir });
  await run('git', ['worktree', 'add', '--detach', '--force', targetDir, baseSha], { cwd: repoDir });
}

/** Remove the base worktree (matters on self-hosted runners, which are reused). */
export async function removeBase(repoDir: string, targetDir: string): Promise<void> {
  await run('git', ['worktree', 'remove', '--force', targetDir], { cwd: repoDir }).catch(() => undefined);
  await rm(targetDir, { recursive: true, force: true });
}
