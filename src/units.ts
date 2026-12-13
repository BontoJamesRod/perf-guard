/** Small helpers that turn raw numbers into the text shown in the report. */

/** The real minus sign (−). It lines up with "+" better than a hyphen. */
const MINUS = '−';

/** 20 → "20 ms", 1830 → "1.8 s" */
export function formatMs(ms: number): string {
  return Math.round(ms) < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** 500 → "500 B", 419840 → "410 KB", 4823449 → "4.6 MB" (1 KB = 1024 bytes, like Lighthouse) */
export function formatBytes(bytes: number): string {
  if (Math.round(bytes) < 1024) return `${Math.round(bytes)} B`;
  const kb = Math.round(bytes / 1024);
  return kb < 1024 ? `${kb} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 0.0512 → "0.05" */
export function formatCls(cls: number): string {
  return cls.toFixed(2);
}

/** 82.4 → "82" */
export function formatScore(score: number): string {
  return String(Math.round(score));
}

/** Format a change with a sign in front: (+1800, formatMs) → "+1.8 s", (-18, formatScore) → "−18" */
export function formatSigned(delta: number, format: (value: number) => string): string {
  const text = format(Math.abs(delta));
  if (!/[1-9]/.test(text)) return text; // rounds to zero: no sign
  return `${delta > 0 ? '+' : MINUS}${text}`;
}
