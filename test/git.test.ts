import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkoutBase, pickBaseSha } from '../src/git';

const commit = (parents: string[], message = 'Merge') =>
  ['tree 111', ...parents.map((p) => `parent ${p}`), 'author A <a@example.com> 1 +0000', '', message].join('\n');

describe('pickBaseSha', () => {
  it("uses the test merge's first parent, which is newer than the event's base", () => {
    expect(pickBaseSha(commit(['bbb', 'fff']), 'fff', 'aaa')).toBe('bbb');
  });

  it("falls back to the event's base when the checkout is not this PR's test merge", () => {
    expect(pickBaseSha(commit(['ccc']), 'fff', 'aaa')).toBe('aaa');
    expect(pickBaseSha(commit(['bbb', 'ddd']), 'fff', 'aaa')).toBe('aaa');
  });

  it('ignores "parent" lines inside the commit message', () => {
    expect(pickBaseSha(commit(['ccc'], 'parent bbb\nparent fff'), 'fff', 'aaa')).toBe('aaa');
  });
});

describe('checkoutBase', () => {
  let dir: string;
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' }).trim();

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'perf-guard-git-'));
    git(dir, 'init', '-q', 'origin');
    const origin = path.join(dir, 'origin');
    for (const name of ['one', 'two', 'three']) {
      await writeFile(path.join(origin, name), name);
      git(origin, 'add', '-A');
      git(origin, 'commit', '-q', '-m', name);
    }
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it.each([
    ['full', [], '3'],
    ['shallow', ['--depth=1'], '1'],
  ])('checks out the base in a %s clone and leaves its history alone', async (_name, flags, commits) => {
    const clone = path.join(dir, 'clone');
    const base = path.join(dir, 'base');
    git(dir, 'clone', '-q', ...flags, `file://${path.join(dir, 'origin')}`, clone);
    await checkoutBase(clone, git(path.join(dir, 'origin'), 'rev-parse', 'HEAD~1'), base);
    expect(existsSync(path.join(base, 'two'))).toBe(true);
    expect(existsSync(path.join(base, 'three'))).toBe(false);
    expect(git(clone, 'rev-list', '--count', 'HEAD')).toBe(commits);
  });
});
