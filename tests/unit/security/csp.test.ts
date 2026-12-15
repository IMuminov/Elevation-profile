import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCsp, connectOrigins, originOf } from '../../../src/security/csp';

const directive = (csp: string, name: string): string[] =>
  (csp.split('; ').find((d) => d.startsWith(`${name} `)) ?? '').split(' ').slice(1);

describe('Content-Security-Policy', () => {
  it('lets the page reach only the servers in config.ts, the bot included', () => {
    const c = connectOrigins();
    expect(c).toContain('https://load-board-bot.imuminov1-618.workers.dev');
    expect(c).toContain('https://tiles.openfreemap.org');
    expect(c).toContain('https://s3.amazonaws.com');
    expect(c.every((o) => o.startsWith('https://') && originOf(o) === o)).toBe(true);
    expect(new Set(c).size).toBe(c.length);
  });

  it('allows no inline script except the given hashes, no plugins, no other base', () => {
    const csp = buildCsp(['sha256-abc=']);
    expect(directive(csp, 'script-src')).toEqual(["'self'", "'sha256-abc='", "'unsafe-eval'", 'https://telegram.org']);
    expect(directive(csp, 'script-src')).not.toContain("'unsafe-inline'");
    expect(directive(csp, 'object-src')).toEqual(["'none'"]);
    expect(directive(csp, 'base-uri')).toEqual(["'self'"]);
    expect(directive(csp, 'frame-src')).toEqual(['https://oauth.telegram.org']);
    expect(directive(csp, 'default-src')).toEqual(["'self'"]);
  });

  it('every inline script in index.html can be hashed (the build adds their hashes)', () => {
    const html = readFileSync('index.html', 'utf8');
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
    expect(inline.length).toBeGreaterThan(0);
    for (const m of inline) expect(createHash('sha256').update(m[1] ?? '').digest('base64')).toMatch(/=$/);
    expect(html).toContain('<meta charset="UTF-8" />');
  });
});
