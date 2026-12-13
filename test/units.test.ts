import { describe, expect, it } from 'vitest';
import { formatBytes, formatCls, formatMs, formatScore, formatSigned } from '../src/units';

describe('number formatting', () => {
  it('formats milliseconds, switching to seconds at 1000', () => {
    expect(formatMs(20)).toBe('20 ms');
    expect(formatMs(999.4)).toBe('999 ms');
    expect(formatMs(999.6)).toBe('1.0 s');
    expect(formatMs(2912)).toBe('2.9 s');
  });

  it('formats bytes as B, KB or MB (1024-based)', () => {
    expect(formatBytes(500)).toBe('500 B');
    expect(formatBytes(410 * 1024)).toBe('410 KB');
    expect(formatBytes(1023.7 * 1024)).toBe('1.0 MB');
    expect(formatBytes(4.6 * 1024 * 1024)).toBe('4.6 MB');
  });

  it('formats CLS with two decimals and the score as a whole number', () => {
    expect(formatCls(0.0512)).toBe('0.05');
    expect(formatScore(82.4)).toBe('82');
  });

  it('adds + or − to changes, and no sign when the change rounds to zero', () => {
    expect(formatSigned(1800, formatMs)).toBe('+1.8 s');
    expect(formatSigned(-18, formatScore)).toBe('−18');
    expect(formatSigned(0.2, formatMs)).toBe('0 ms');
  });
});
