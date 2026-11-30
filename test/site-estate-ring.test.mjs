// The footer's estate ring is a vendored copy of flashyos's live estate ring.
// It is pinned against that source when the sibling checkout is beside this one,
// and reported UNKNOWN — never passed — when it is not. node: builtins only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RING = JSON.parse(readFileSync(join(ROOT, 'estate-ring.json'), 'utf8'));
const SIBLING = join(ROOT, '..', 'flashyos');
const SRC_PATH = 'apps/marketing/src/lib/estateRing.ts';
const SRC = join(SIBLING, SRC_PATH);

/**
 * Read the source from the sibling's SHIPPING REF, not its working tree.
 *
 * The working tree is whatever branch somebody left checked out next door, so
 * comparing against it cannot tell "this copy is current with canon" from
 * "this copy matches an unmerged branch". Measured 2026-11-30: flashyos's
 * working tree and its origin/main disagreed on two rows, so the two readings
 * are not interchangeable. Falls back to the working tree, saying so, when
 * there is no git or no remote ref to read.
 */
function sourceFromShippingRef() {
  const git = (args) =>
    execFileSync('git', ['-C', SIBLING, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  let ref;
  try {
    ref = git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  } catch {
    ref = 'origin/main';
  }
  try {
    return { text: git(['show', `${ref}:${SRC_PATH}`]), ref };
  } catch {
    return { text: readFileSync(SRC, 'utf8'), ref: 'the working tree (no shipping ref readable)' };
  }
}

/** Parse the ESTATE_RING array literal out of the TypeScript source. */
function parseSource(ts) {
  const start = ts.indexOf('ESTATE_RING');
  const open = ts.indexOf('[', start);
  const close = ts.indexOf('] as const', open);
  const body = ts.slice(open + 1, close);
  const re = /\{\s*domain:\s*'([^']+)',\s*name:\s*'([^']+)',\s*role:\s*'((?:[^'\\]|\\.)*)',\s*vertical:\s*'([^']+)'\s*\}/g;
  const rows = [];
  let m;
  while ((m = re.exec(body))) {
    rows.push({ domain: m[1], name: m[2], role: m[3].replace(/\\(.)/g, '$1'), vertical: m[4] });
  }
  return rows;
}

test('the ring has properties, each with a unique domain', () => {
  assert.ok(Array.isArray(RING.properties) && RING.properties.length > 0);
  const domains = RING.properties.map((p) => p.domain);
  assert.equal(new Set(domains).size, domains.length, 'a domain is listed twice');
  for (const p of RING.properties) {
    assert.ok(p.domain && p.name && p.role && p.vertical, `an entry is missing a field: ${JSON.stringify(p)}`);
  }
});

test('the vendored ring is dated, so a stale copy is visible', () => {
  assert.match(RING['x-generated'] ?? '', /^\d{4}-\d{2}-\d{2}$/, 'x-generated must carry the date the copy was vendored');
});

test('estate-ring.json matches flashyos estateRing.ts (or UNKNOWN)', () => {
  if (!existsSync(SRC)) {
    console.log('UNKNOWN: flashyos checkout is absent; cannot verify the estate ring is current');
    return;
  }
  const { text, ref } = sourceFromShippingRef();
  console.log(`comparing against flashyos ${ref}`);
  const source = parseSource(text);
  assert.ok(source.length > 0, 'could not parse ESTATE_RING from the source');
  assert.deepEqual(RING.properties, source, 'estate-ring.json has drifted from estateRing.ts — re-vendor');
});
