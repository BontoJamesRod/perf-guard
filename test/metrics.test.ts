import { describe, expect, it } from 'vitest';
import { extractMetrics, toResourcePath, type LighthouseResult } from '../src/metrics';

const PAGE = 'http://127.0.0.1:4000/';

/** A trimmed-down Lighthouse result with just the fields Perf Guard reads. */
function lhr(overrides: Partial<LighthouseResult> = {}): LighthouseResult {
  return {
    categories: { performance: { score: 0.824 } },
    audits: {
      'largest-contentful-paint': { numericValue: 2912.4 },
      'cumulative-layout-shift': { numericValue: 0.0012 },
      'total-blocking-time': { numericValue: 41 },
      'total-byte-weight': { numericValue: 4823449 },
      'network-requests': {
        details: {
          items: [
            { url: 'http://127.0.0.1:4000/', transferSize: 2100 },
            { url: 'http://127.0.0.1:4000/img/hero.png?v=2', transferSize: 4404019 },
            { url: 'https://fonts.gstatic.com/s/inter.woff2', transferSize: 31000 },
            { url: 'data:image/png;base64,AAAA', transferSize: 0 },
            { url: 'http://127.0.0.1:4000/no-size.js' },
          ],
        },
      },
    },
    ...overrides,
  };
}

describe('extractMetrics', () => {
  it('reads score (0-100), metrics and files from a Lighthouse result', () => {
    expect(extractMetrics(lhr(), PAGE)).toEqual({
      score: 82,
      lcp: 2912.4,
      cls: 0.0012,
      tbt: 41,
      bytes: 4823449,
      resources: [
        { path: '/', bytes: 2100 },
        { path: '/img/hero.png', bytes: 4404019 },
        { path: 'fonts.gstatic.com/s/inter.woff2', bytes: 31000 },
      ],
    });
  });

  it('throws a clear error when Lighthouse could not load the page', () => {
    const failed = lhr({
      runtimeError: { code: 'ERRORED_DOCUMENT_REQUEST', message: 'Lighthouse was unable to reliably load the page (Status code: 404)' },
      categories: { performance: { score: null } },
    });
    expect(() => extractMetrics(failed, PAGE)).toThrow(/could not test .*Status code: 404/);
  });

  it('throws when a metric is missing', () => {
    const result = lhr();
    delete result.audits['total-blocking-time'];
    expect(() => extractMetrics(result, PAGE)).toThrow(/total-blocking-time/);
  });
});

describe('toResourcePath', () => {
  it('uses the path for files on the same server, ignoring port and query', () => {
    expect(toResourcePath('http://127.0.0.1:4001/css/site.css?v=1', 'http://127.0.0.1:4001/')).toBe('/css/site.css');
  });

  it('keeps the host for third-party files', () => {
    expect(toResourcePath('https://cdn.example.com/lib.js', 'http://127.0.0.1:4001/')).toBe('cdn.example.com/lib.js');
  });

  it('ignores data: URLs and garbage', () => {
    expect(toResourcePath('data:text/plain,hi', 'http://127.0.0.1:4001/')).toBeUndefined();
    expect(toResourcePath('not a url', 'http://127.0.0.1:4001/')).toBeUndefined();
  });
});
