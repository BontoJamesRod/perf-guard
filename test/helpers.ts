import type { RunMetrics } from '../src/types';

/** A run with sensible defaults; override only what a test cares about. */
export function run(overrides: Partial<RunMetrics> = {}): RunMetrics {
  return { score: 100, lcp: 1000, cls: 0, tbt: 0, bytes: 100 * 1024, resources: [], ...overrides };
}

export const KB = 1024;
export const MB = 1024 * 1024;
