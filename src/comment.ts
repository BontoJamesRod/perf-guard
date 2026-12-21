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

export interface CommentLike {
  id: number;
  body?: string | null;
}

/** Find the comment Perf Guard posted earlier on this PR, if any. */
export function findPerfGuardComment<T extends CommentLike>(comments: readonly T[], marker = MARKER): T | undefined {
  return comments.find((comment) => (comment.body ?? '').trimStart().startsWith(marker));
}
