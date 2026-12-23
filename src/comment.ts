import type { Device } from './types';

/**
 * An HTML comment at the top of our PR comment. GitHub hides it when rendering,
 * but it stays in the comment's text, so on the next push we can find our old comment and edit it.
 */
export const MARKER = '<!-- perf-guard -->';

/**
 * Mobile keeps the original marker (so existing comments are still found). Desktop gets its own, so a workflow
 * that tests both devices (e.g. with a matrix) keeps two comments instead of overwriting one.
 */
export function markerFor(device: Device = 'mobile'): string {
  return device === 'mobile' ? MARKER : `<!-- perf-guard:${device} -->`;
}

/** GitHub refuses comments longer than this. */
export const MAX_COMMENT_LENGTH = 65_536;

/** Shorten a report that is too long for a comment (dozens of pages), cutting between lines. The job summary has it all. */
export function fitComment(body: string, max = MAX_COMMENT_LENGTH): string {
  if (body.length <= max) return body;
  const note = '\n\n**This report is too long for a comment. The full report is in the job summary.**\n';
  const cut = body.slice(0, max - note.length);
  return cut.slice(0, cut.lastIndexOf('\n')) + note;
}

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
export function findPerfGuardComment<T extends CommentLike>(comments: readonly T[], marker = MARKER): T | undefined {
  const marked = comments.filter((comment) => (comment.body ?? '').trimStart().startsWith(marker));
  return marked.find((comment) => comment.user?.type === 'Bot') ?? marked[0];
}
