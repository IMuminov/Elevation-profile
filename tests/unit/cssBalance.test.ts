import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// An unclosed `{` in one stylesheet swallows every rule bundled after it (2026-12-12: an open
// `@media (min-width: 760px)` left phones with no app CSS at all). Comments and strings are skipped.
function depthProblems(css: string): string | null {
  let depth = 0;
  let i = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end < 0) return 'unclosed comment';
      i = end + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      const end = css.indexOf(c, i + 1);
      if (end < 0) return 'unclosed string';
      i = end + 1;
      continue;
    }
    if (c === '{') depth++;
    if (c === '}' && --depth < 0) return `extra } at ${i}`;
    i++;
  }
  return depth === 0 ? null : `${depth} unclosed {`;
}

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return cssFiles(p);
    return name.endsWith('.css') ? [p] : [];
  });
}

describe('stylesheets', () => {
  const files = cssFiles('src');
  it('finds the stylesheets', () => expect(files.length).toBeGreaterThan(0));
  it.each(files)('%s has balanced braces', (f) => {
    expect(depthProblems(readFileSync(f, 'utf8'))).toBeNull();
  });
});
