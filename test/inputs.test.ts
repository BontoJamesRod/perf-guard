import { describe, expect, it } from 'vitest';
import { parseBoolean, parseDevice, parseOptions, parsePages, parseSitePath } from '../src/inputs';

/** Simulates @actions/core getInput: unset inputs are empty strings. */
const inputs = (values: Record<string, string>) => (name: string) => values[name] ?? '';

describe('parseOptions', () => {
  it('uses the defaults when inputs are empty', () => {
    expect(parseOptions(inputs({}))).toEqual({
      path: '.',
      buildCommand: '',
      pages: ['/'],
      runs: 3,
      maxScoreDrop: 5,
      budgets: {},
      device: 'mobile',
      comment: true,
      failOnProblems: true,
    });
  });

  it('reads every input', () => {
    const options = parseOptions(
      inputs({
        path: 'dist',
        'build-command': ' npm ci && npm run build ',
        pages: '/\n/about.html',
        runs: '5',
        'max-score-drop': '2.5',
        budgets: 'lcp: 2500',
        device: 'Desktop',
        comment: 'false',
        'fail-on-problems': ' FALSE ',
      }),
    );
    expect(options).toEqual({
      path: 'dist',
      buildCommand: 'npm ci && npm run build',
      pages: ['/', '/about.html'],
      runs: 5,
      maxScoreDrop: 2.5,
      budgets: { lcp: 2500 },
      device: 'desktop',
      comment: false,
      failOnProblems: false,
    });
  });

  it('rejects bad numbers with a helpful message', () => {
    expect(() => parseOptions(inputs({ runs: '0' }))).toThrow('"runs" must be a whole number of at least 1. Got "0".');
    expect(() => parseOptions(inputs({ runs: '2.5' }))).toThrow(/whole number/);
    expect(() => parseOptions(inputs({ 'max-score-drop': 'five' }))).toThrow(/"max-score-drop" must be a number/);
  });
});

describe('parsePages', () => {
  it('splits on commas and newlines, trims, and removes duplicates', () => {
    expect(parsePages(' /, /blog/ \n/\n')).toEqual(['/', '/blog/']);
  });

  it('requires a leading slash', () => {
    expect(() => parsePages('about.html')).toThrow(/must start with "\/"/);
  });
});

describe('parseSitePath', () => {
  it('accepts folders inside the repo', () => {
    expect(parseSitePath('demo')).toBe('demo');
    expect(parseSitePath('')).toBe('.');
  });

  it('rejects paths that leave the repo', () => {
    expect(() => parseSitePath('/etc')).toThrow();
    expect(() => parseSitePath('../other-repo')).toThrow();
    expect(() => parseSitePath('site/../../x')).toThrow();
  });
});

describe('parseBoolean', () => {
  it('reads true/false in any case and falls back when empty', () => {
    expect(parseBoolean('comment', 'True', false)).toBe(true);
    expect(parseBoolean('comment', 'false', true)).toBe(false);
    expect(parseBoolean('comment', '  ', true)).toBe(true);
  });

  it('rejects anything else so a typo is not silently ignored', () => {
    expect(() => parseBoolean('fail-on-problems', 'no', true)).toThrow('"fail-on-problems" must be "true" or "false". Got "no".');
  });
});

describe('parseDevice', () => {
  it('defaults to mobile and accepts desktop', () => {
    expect(parseDevice('')).toBe('mobile');
    expect(parseDevice(' desktop ')).toBe('desktop');
  });

  it('rejects unknown devices', () => {
    expect(() => parseDevice('tablet')).toThrow('"device" must be "mobile" or "desktop". Got "tablet".');
  });
});
