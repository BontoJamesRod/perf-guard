import { describe, expect, it } from 'vitest';
import { MARKER } from '../src/comment';
import { commentFailureMessage, isFromFork, upsertComment, type CommentsApi, type PullRequestInfo } from '../src/github';

/** An in-memory stand-in for the GitHub comments API. */
function fakeApi(initial: { id: number; body: string }[]) {
  const comments = [...initial];
  const api: CommentsApi = {
    list: async () => comments,
    create: async (body) => {
      comments.push({ id: comments.length + 100, body });
    },
    update: async (id, body) => {
      comments.find((c) => c.id === id)!.body = body;
    },
  };
  return { api, comments };
}

describe('upsertComment', () => {
  it('creates a comment the first time', async () => {
    const { api, comments } = fakeApi([{ id: 1, body: 'Nice PR!' }]);
    expect(await upsertComment(api, `${MARKER}\nreport v1`)).toBe('created');
    expect(comments).toHaveLength(2);
  });

  it('updates the same comment on later pushes instead of adding more', async () => {
    const { api, comments } = fakeApi([{ id: 1, body: 'Nice PR!' }]);
    await upsertComment(api, `${MARKER}\nreport v1`);
    expect(await upsertComment(api, `${MARKER}\nreport v2`)).toBe('updated');
    expect(await upsertComment(api, `${MARKER}\nreport v3`)).toBe('updated');
    expect(comments.map((c) => c.body)).toEqual(['Nice PR!', `${MARKER}\nreport v3`]);
  });
});

describe('isFromFork', () => {
  const pr = (head: string | null): PullRequestInfo => ({
    number: 1,
    base: { sha: 'a', ref: 'main', repo: { full_name: 'BontoJamesRod/perf-guard' } },
    head: { sha: 'b', ref: 'feature', repo: head === null ? null : { full_name: head } },
  });

  it('is false for a branch in the same repo', () => {
    expect(isFromFork(pr('BontoJamesRod/perf-guard'))).toBe(false);
  });

  it('is true for a fork, or a fork that was deleted', () => {
    expect(isFromFork(pr('someone-else/perf-guard'))).toBe(true);
    expect(isFromFork(pr(null))).toBe(true);
  });
});

describe('commentFailureMessage', () => {
  const failure = (status: number, message: string) => commentFailureMessage(Object.assign(new Error(message), { status }));

  it('blames permissions only when GitHub refused access', () => {
    expect(failure(403, 'Resource not accessible by integration')).toContain('pull-requests: write');
    expect(failure(502, 'Bad gateway')).not.toContain('permissions');
    expect(failure(502, 'Bad gateway')).toContain('re-run the job');
    expect(commentFailureMessage('offline')).toContain('(offline)');
  });
});
