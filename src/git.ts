import { rm } from 'node:fs/promises';
import { run } from './exec';

/**
 * Put the base branch's code in `targetDir`, next to the PR code that actions/checkout already gave us.
 * A git worktree is a second working folder for the same repo, so we don't need to clone again.
 * actions/checkout fetches only one commit by default, so fetch the base commit first.
 */
export async function checkoutBase(repoDir: string, baseSha: string, targetDir: string): Promise<void> {
  await rm(targetDir, { recursive: true, force: true });
  await run('git', ['worktree', 'prune'], { cwd: repoDir });
  await run('git', ['fetch', '--no-tags', '--depth=1', 'origin', baseSha], { cwd: repoDir });
  await run('git', ['worktree', 'add', '--detach', '--force', targetDir, baseSha], { cwd: repoDir });
}

/** Remove the base worktree (matters on self-hosted runners, which are reused). */
export async function removeBase(repoDir: string, targetDir: string): Promise<void> {
  await run('git', ['worktree', 'remove', '--force', targetDir], { cwd: repoDir }).catch(() => undefined);
  await rm(targetDir, { recursive: true, force: true });
}
