import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHROME_LAUNCHER_VERSION, LIGHTHOUSE_VERSION } from '../src/lighthouse';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  devDependencies: Record<string, string>;
};

describe('pinned versions', () => {
  it('installs the same Lighthouse at runtime that the tests and local script use', () => {
    expect(pkg.devDependencies.lighthouse).toBe(LIGHTHOUSE_VERSION);
    expect(pkg.devDependencies['chrome-launcher']).toBe(CHROME_LAUNCHER_VERSION);
  });
});
