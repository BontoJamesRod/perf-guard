/**
 * An HTML comment at the top of our PR comment. GitHub hides it when rendering,
 * but it stays in the comment's text, so on the next push we can find our old comment and edit it.
 */
export const MARKER = '<!-- perf-guard -->';

export interface CommentLike {
  id: number;
  body?: string | null;
}

/** Find the comment Perf Guard posted earlier on this PR, if any. */
export function findPerfGuardComment<T extends CommentLike>(comments: readonly T[]): T | undefined {
  return comments.find((comment) => (comment.body ?? '').trimStart().startsWith(MARKER));
}
