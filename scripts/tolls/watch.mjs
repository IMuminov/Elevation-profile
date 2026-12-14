// Monthly source watch (plan §2): downloads every adapter's sources and compares their SHA-256 with the hashes the
// last build stored in scripts/tolls/data/source-hashes.json. Nothing is parsed or changed. Writes a Markdown list of
// changed sources to .cache/tolls/watch.md and prints `changed=<n>` (for the workflow).
//   node scripts/tolls/watch.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createContext, sha256 } from './lib.mjs';
import { ADAPTERS } from './ops/index.mjs';

const ctx = createContext({ refresh: true, cache: '.cache/tolls/watch' });
const stored = existsSync('scripts/tolls/data/source-hashes.json') ? JSON.parse(readFileSync('scripts/tolls/data/source-hashes.json', 'utf8')) : {};
const lines = [];
for (const a of ADAPTERS) {
  // `volatile` sources (pages rebuilt on every request) are left to the twice-yearly refresh
  for (const url of a.sources.filter((u) => !(a.volatile ?? []).includes(u))) {
    const before = stored[a.id]?.[url];
    let now;
    try {
      now = sha256(ctx.download(url));
    } catch (e) {
      lines.push(`- **${a.id}**: could not download ${url} (${String(e?.message ?? e).split('\n')[0]})`);
      continue;
    }
    if (before !== now) lines.push(`- **${a.id}**: ${before ? 'changed' : 'new source'}: ${url}`);
  }
}
mkdirSync('.cache/tolls', { recursive: true });
const md = lines.length
  ? `These official toll sources differ from the ones the last refresh used. Run the refresh (workflow "Tolls refresh", manual dispatch) and review its PR.\n\n${lines.join('\n')}\n`
  : 'No source changed.\n';
writeFileSync('.cache/tolls/watch.md', md);
process.stdout.write(`${md}changed=${lines.length}\n`);
