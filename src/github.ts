import { findPerfGuardComment, fitComment, MARKER, type CommentLike } from './comment';

/** The three comment operations we need. An interface, so tests can pass a fake instead of the GitHub API. */
export interface CommentsApi {
  list(): Promise<CommentLike[]>;
  create(body: string): Promise<void>;
  update(commentId: number, body: string): Promise<void>;
}

/** Edit Perf Guard's earlier comment if there is one; otherwise post a new one. One comment per PR, no spam. */
export async function upsertComment(api: CommentsApi, body: string, marker = MARKER): Promise<'created' | 'updated'> {
  body = fitComment(body);
  const existing = findPerfGuardComment(await api.list(), marker);
  if (existing) {
    await api.update(existing.id, body);
    return 'updated';
  }
  await api.create(body);
  return 'created';
}

/** Explain why the comment failed. Only blame permissions when GitHub said so (HTTP 401 or 403). */
export function commentFailureMessage(error: unknown): string {
  const status = (error as { status?: unknown } | null)?.status;
  const advice =
    status === 401 || status === 403
      ? 'Check that the workflow has "permissions: pull-requests: write".'
      : 'This is usually temporary: re-run the job to try again.';
  return `Could not post the PR comment (${error instanceof Error ? error.message : String(error)}). ${advice} The report is in the job summary.`;
}

/** The parts of the pull_request event payload we read. */
export interface PullRequestInfo {
  number: number;
  base: { sha: string; ref: string; repo: { full_name: string } };
  head: { sha: string; ref: string; repo: { full_name: string } | null };
}

/**
 * PRs from forks get a read-only GITHUB_TOKEN (so strangers can't use your token), which means we can't comment.
 * `head.repo` is null when the fork was deleted.
 */
export function isFromFork(pr: PullRequestInfo): boolean {
  return pr.head.repo?.full_name !== pr.base.repo.full_name;
}
