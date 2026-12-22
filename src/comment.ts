/**
 * An HTML comment at the top of our PR comment. GitHub hides it when rendering,
 * but it stays in the comment's text, so on the next push we can find our old comment and edit it.
 */
export const MARKER = '<!-- perf-guard -->';

export interface CommentLike {
  id: number;
  body?: string | null;
  user?: { type?: string } | null;
}

/**
 * Find the comment Perf Guard posted earlier on this PR, if any.
 * Bot comments win, so a person who pastes our marker doesn't get their comment overwritten. Comments by people
 * still count when there is no bot one, because a custom `github-token` posts as its owner.
 */
export function findPerfGuardComment<T extends CommentLike>(comments: readonly T[]): T | undefined {
  const marked = comments.filter((comment) => (comment.body ?? '').trimStart().startsWith(MARKER));
  return marked.find((comment) => comment.user?.type === 'Bot') ?? marked[0];
}
