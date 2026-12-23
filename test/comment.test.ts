import { describe, expect, it } from 'vitest';
import { findPerfGuardComment, fitComment, MARKER, markerFor, MAX_COMMENT_LENGTH } from '../src/comment';

describe('findPerfGuardComment', () => {
  it('finds the comment that starts with the hidden marker', () => {
    const comments = [
      { id: 1, body: 'Looks good to me!' },
      { id: 2, body: `${MARKER}\n### ✅ Perf Guard: no performance regressions` },
      { id: 3, body: null },
    ];
    expect(findPerfGuardComment(comments)?.id).toBe(2);
  });

  it('returns undefined when Perf Guard has not commented yet', () => {
    expect(findPerfGuardComment([{ id: 1, body: 'hi' }, { id: 2 }])).toBeUndefined();
    expect(findPerfGuardComment([])).toBeUndefined();
  });

  it('ignores comments that only mention the marker later on', () => {
    expect(findPerfGuardComment([{ id: 5, body: `Why does the bot write ${MARKER}?` }])).toBeUndefined();
  });

  it("prefers the bot's comment over a person who pasted the marker", () => {
    const person = { id: 1, body: `${MARKER} quoted`, user: { type: 'User' } };
    const bot = { id: 2, body: MARKER, user: { type: 'Bot' } };
    expect(findPerfGuardComment([person, bot])?.id).toBe(2);
    expect(findPerfGuardComment([person])?.id).toBe(1); // a custom token posts as its owner
  });

  it('picks the oldest one if there are several, so it keeps editing the same comment', () => {
    expect(findPerfGuardComment([{ id: 7, body: MARKER }, { id: 9, body: MARKER }])?.id).toBe(7);
  });
});

describe('markerFor', () => {
  it('keeps the original marker for mobile and gives desktop its own, so both comments can live side by side', () => {
    expect(markerFor('mobile')).toBe(MARKER);
    expect(markerFor()).toBe(MARKER);
    const desktop = markerFor('desktop');
    expect(desktop).toBe('<!-- perf-guard:desktop -->');
    const comments = [
      { id: 1, body: `${MARKER}\nmobile report` },
      { id: 2, body: `${desktop}\ndesktop report` },
    ];
    expect(findPerfGuardComment(comments)?.id).toBe(1);
    expect(findPerfGuardComment(comments, desktop)?.id).toBe(2);
    expect(findPerfGuardComment([comments[1]!])).toBeUndefined();
  });
});

describe('fitComment', () => {
  it('leaves normal reports alone', () => {
    expect(fitComment('short')).toBe('short');
  });

  it("cuts a huge report between lines, under GitHub's limit, and says so", () => {
    const line = '| Page weight | 3 KB | 4.4 MB | bigger |';
    const body = `${MARKER}\n${`${line}\n`.repeat(5000)}`;
    const result = fitComment(body);
    expect(result.length).toBeLessThanOrEqual(MAX_COMMENT_LENGTH);
    expect(result.startsWith(MARKER)).toBe(true);
    const [table, note] = result.split('\n\n');
    expect(table!.endsWith(line)).toBe(true);
    expect(note).toContain('full report is in the job summary');
  });
});
