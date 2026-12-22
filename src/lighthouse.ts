import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { run } from './exec';
import { extractMetrics, type LighthouseResult } from './metrics';
import type { Device, RunMetrics } from './types';

/**
 * Exact versions installed at runtime. Lighthouse can't be bundled into dist/ (it loads its audits and
 * translations from disk), so the action installs these pinned versions into a temp folder instead.
 * A unit test checks they match package.json, so local tests and the action always use the same Lighthouse.
 */
export const LIGHTHOUSE_VERSION = '13.9.1';
export const CHROME_LAUNCHER_VERSION = '1.2.3';

/** The two functions we need from the `lighthouse` and `chrome-launcher` packages. */
export interface LighthouseModules {
  lighthouse: (url: string, flags: Record<string, unknown>, config?: unknown) => Promise<{ lhr: unknown } | undefined>;
  launch: (options: { chromeFlags: string[] }) => Promise<{ port: number; kill: () => unknown }>;
  /** Lighthouse's own desktop preset (fast connection, no CPU slowdown, desktop screen). */
  desktopConfig: unknown;
}

/**
 * --headless=new: no window. --no-sandbox: Chrome's sandbox doesn't start in containers or on Ubuntu 24.04
 * runners (it's safe here: we only open our own local site). --disable-dev-shm-usage: avoids crashes when /dev/shm is small.
 */
export const CHROME_FLAGS = ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'];

/** Load a package installed in `dir`, reading its entry file from its package.json. */
async function importInstalled(dir: string, name: string, file?: string): Promise<Record<string, unknown>> {
  const packageDir = path.join(dir, 'node_modules', name);
  const { main } = JSON.parse(await readFile(path.join(packageDir, 'package.json'), 'utf8')) as { main?: string };
  const entry = pathToFileURL(path.join(packageDir, file ?? main ?? 'index.js')).href;
  return (await import(/* webpackIgnore: true */ entry)) as Record<string, unknown>;
}

/** Install the pinned Lighthouse + chrome-launcher into `dir` with npm and load them. */
export async function installLighthouse(dir: string): Promise<LighthouseModules> {
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'package.json'), '{ "private": true }\n');
  await run(
    'npm',
    [
      'install',
      '--prefix', dir,
      '--no-save', '--no-package-lock', '--no-audit', '--no-fund', '--omit=dev', '--ignore-scripts', '--loglevel=error',
      `lighthouse@${LIGHTHOUSE_VERSION}`,
      `chrome-launcher@${CHROME_LAUNCHER_VERSION}`,
    ],
    { cwd: dir },
  );
  const lighthouse = await importInstalled(dir, 'lighthouse');
  const chromeLauncher = await importInstalled(dir, 'chrome-launcher');
  const desktop = await importInstalled(dir, 'lighthouse', 'core/config/desktop-config.js');
  return {
    lighthouse: lighthouse.default as LighthouseModules['lighthouse'],
    launch: chromeLauncher.launch as LighthouseModules['launch'],
    desktopConfig: desktop.default,
  };
}

/**
 * One Lighthouse run in a fresh Chrome. Lighthouse's default settings are a mobile phone on a
 * slow 4G network with a slower CPU, simulated from the real page load ("simulated throttling").
 * "desktop" uses Lighthouse's desktop preset instead.
 */
export async function runLighthouse(modules: LighthouseModules, url: string, device: Device = 'mobile'): Promise<RunMetrics> {
  const chrome = await modules.launch({ chromeFlags: CHROME_FLAGS });
  try {
    const result = await modules.lighthouse(url, {
      port: chrome.port,
      output: 'json',
      logLevel: 'error',
      onlyCategories: ['performance'],
    }, device === 'desktop' ? modules.desktopConfig : undefined);
    if (!result) throw new Error(`Lighthouse returned no result for ${url}`);
    return extractMetrics(result.lhr as LighthouseResult, url);
  } finally {
    await chrome.kill();
  }
}
