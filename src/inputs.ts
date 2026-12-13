import { parseBudgets, type Budgets } from './budgets';

/** Everything the user can configure, validated. */
export interface Options {
  path: string;
  buildCommand: string;
  pages: string[];
  runs: number;
  maxScoreDrop: number;
  budgets: Budgets;
}

/** "/, /about.html" or one per line → ["/", "/about.html"]. Defaults to ["/"]. */
export function parsePages(text: string): string[] {
  const pages = text
    .split(/[\n,]/)
    .map((page) => page.trim())
    .filter(Boolean);
  for (const page of pages) {
    if (!page.startsWith('/')) throw new Error(`Page "${page}" must start with "/", for example "/about.html".`);
  }
  return pages.length > 0 ? [...new Set(pages)] : ['/'];
}

/** The site folder must stay inside the repo: no absolute paths, no "..". */
export function parseSitePath(text: string): string {
  const path = text.trim() || '.';
  if (path.startsWith('/') || path.split(/[\\/]/).includes('..')) {
    throw new Error(`"path" must be a folder inside the repo, like "." or "dist". Got "${path}".`);
  }
  return path;
}

function parseNumber(name: string, text: string, fallback: number, { integer = false, min = 0 } = {}): number {
  if (text.trim() === '') return fallback;
  const value = Number(text.trim());
  if (!Number.isFinite(value) || value < min || (integer && !Number.isInteger(value))) {
    throw new Error(`"${name}" must be ${integer ? 'a whole number' : 'a number'} of at least ${min}. Got "${text}".`);
  }
  return value;
}

/**
 * Read and check all inputs. `getInput` is passed in (instead of calling @actions/core directly)
 * so this function can be tested with a plain object.
 */
export function parseOptions(getInput: (name: string) => string): Options {
  return {
    path: parseSitePath(getInput('path')),
    buildCommand: getInput('build-command').trim(),
    pages: parsePages(getInput('pages')),
    runs: parseNumber('runs', getInput('runs'), 3, { integer: true, min: 1 }),
    maxScoreDrop: parseNumber('max-score-drop', getInput('max-score-drop'), 5),
    budgets: parseBudgets(getInput('budgets')),
  };
}
