import type { Resource, RunMetrics } from './types';

/**
 * The small part of a Lighthouse result (the "LHR") that we read.
 * Declaring it ourselves keeps this file free of Lighthouse imports, so tests can use tiny fixtures.
 */
export interface LighthouseResult {
  runtimeError?: { code?: string; message?: string };
  categories: { performance?: { score: number | null } };
  audits: Record<string, { numericValue?: number; details?: { items?: unknown[] } } | undefined>;
}

/** Turn one Lighthouse result into the numbers we compare. Throws if the run failed. */
export function extractMetrics(lhr: LighthouseResult, pageUrl: string): RunMetrics {
  if (lhr.runtimeError) {
    throw new Error(`Lighthouse could not test ${pageUrl}: ${lhr.runtimeError.message ?? lhr.runtimeError.code}`);
  }
  const score = lhr.categories.performance?.score;
  if (typeof score !== 'number') {
    throw new Error(`Lighthouse returned no performance score for ${pageUrl}`);
  }

  const numeric = (auditId: string): number => {
    const value = lhr.audits[auditId]?.numericValue;
    if (typeof value !== 'number') throw new Error(`Lighthouse result for ${pageUrl} is missing "${auditId}"`);
    return value;
  };

  const items = lhr.audits['network-requests']?.details?.items ?? [];
  const resources: Resource[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue;
    const { url, transferSize } = item as { url?: unknown; transferSize?: unknown };
    if (typeof url !== 'string' || typeof transferSize !== 'number') continue;
    const path = toResourcePath(url, pageUrl);
    if (path) resources.push({ path, bytes: transferSize });
  }

  return {
    score: Math.round(score * 100),
    lcp: numeric('largest-contentful-paint'),
    cls: numeric('cumulative-layout-shift'),
    tbt: numeric('total-blocking-time'),
    bytes: numeric('total-byte-weight'),
    resources,
  };
}

/**
 * A name for a file that is the same for the before and after servers (which use different ports).
 * Same-origin files become "/img/hero.png"; third-party files keep their host: "cdn.example.com/lib.js".
 * Query strings are dropped. Non-HTTP URLs (data:, blob:) return undefined.
 */
export function toResourcePath(resourceUrl: string, pageUrl: string): string | undefined {
  let url: URL;
  try {
    url = new URL(resourceUrl);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
  return url.origin === new URL(pageUrl).origin ? url.pathname : `${url.host}${url.pathname}`;
}
