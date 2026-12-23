/** Which kind of device Lighthouse pretends to be. */
export type Device = 'mobile' | 'desktop';

/** One file the page downloaded. */
export interface Resource {
  /**
   * The file's path, e.g. "/img/hero.png" (same-origin) or "fonts.gstatic.com/s/x.woff2" (third-party).
   * The before and after sites run on different ports, so we compare paths, not full URLs.
   */
  path: string;
  /** Bytes sent over the network (after gzip). */
  bytes: number;
}

/** The numbers we keep from one Lighthouse run of one page. */
export interface RunMetrics {
  /** Lighthouse performance score, 0-100. */
  score: number;
  /** Largest Contentful Paint, in milliseconds. */
  lcp: number;
  /** Cumulative Layout Shift (no unit). */
  cls: number;
  /** Total Blocking Time, in milliseconds. */
  tbt: number;
  /** Page weight: total bytes sent over the network. */
  bytes: number;
  /** Every file the page loaded. */
  resources: Resource[];
}

/** The metrics we show in the table (everything in RunMetrics except the file list). */
export type MetricKey = 'score' | 'lcp' | 'cls' | 'tbt' | 'bytes';

/** Several runs of one page squashed into one result: the median of each metric, plus the range seen. */
export interface PageSummary extends RunMetrics {
  /** Lowest and highest value of each metric across the runs. Shows how noisy the page is. */
  range: Record<MetricKey, { min: number; max: number }>;
}
