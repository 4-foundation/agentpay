// A release tag has to point at a commit CI will actually run on.
//
// publish.yml is gated on `refs/tags/v*`, so the tag is what starts it. A tag
// push is a `push` event, and a CI-suppressing marker in the head commit's
// message suppresses the run for a push. So a tag can be correct in every
// other respect and start nothing: no run, no release, and a tag sitting there
// looking like one.
//
// This repository has no emitter committing with a marker today, which is
// exactly why the rule is worth pinning BEFORE the first release rather than
// after. Its siblings do — flashy-rails' record refreshes carry `[skip ci]` on
// purpose, so the newest commit on its default branch is usually untaggable —
// and this repository serves `directory.fragment.json`, so it is one emitter
// away from the same shape. A rule added after the first marker lands is a
// rule added after the first silent release.
//
// The estate has paid for this twice in different clothes: the easter-egg
// rollout carried a marker by mistake and eight properties never rebuilt; and
// flashy-ledger's RELEASES.md records a `v1.0.0` tag pointing at a commit
// titled "Allow test failures for now", left behind by a publish that died at
// ENEEDAUTH. A failed publish does not undo a tag, and from the outside a tag
// that never ran is indistinguishable from a release that happened.
//
// The marker vocabulary lives here once; the rule is asserted against the real
// history; and each check is additionally driven against a scratch repository
// so that it fails when the rule is removed rather than passing on this
// repository's happy state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

/**
 * The markers that suppress a CI run, as the hosts spell them. GitHub Actions
 * reads the first five; Vercel reads the last two. Wider than anything this
 * repository writes, because the failure is identical whichever is present and
 * a narrower list would wave through a spelling nobody here happens to use.
 */
export const SKIP_MARKERS = [
  '[skip ci]',
  '[ci skip]',
  '[no ci]',
  '[skip actions]',
  '[actions skip]',
  '[vercel skip]',
  '[skip vercel]',
];

/** Does this message suppress a CI run? Case-insensitive, because the hosts
 *  match case-insensitively and a case-sensitive check would pass `[Skip CI]`. */
export function suppressesCi(message) {
  const lower = String(message).toLowerCase();
  return SKIP_MARKERS.some((m) => lower.includes(m));
}

const gitIn = (dir, ...args) =>
  execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const git = (...args) => gitIn(ROOT, ...args);

/** The WHOLE message, never only the subject: a host reads the body too, and a
 *  marker there is the case a subject-only read lets through. */
const messageIn = (dir, ref) => gitIn(dir, 'log', '-1', '--format=%B', ref);
const messageOf = (ref) => messageIn(ROOT, ref);
const subjectOf = (ref) => git('log', '-1', '--format=%s', ref).trim();

/** A scratch repository with a controlled history, so a rule can be driven
 *  against a case this repository does not contain. */
function scratch(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'agentpay-release-'));
  try {
    gitIn(dir, 'init', '-q', '-b', 'main');
    gitIn(dir, 'config', 'user.email', 't@example.invalid');
    gitIn(dir, 'config', 'user.name', 'T');
    return fn(dir, (...a) => gitIn(dir, ...a));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The tag sweep, as a function of a repository so it can be given a bad tag. */
function badTagsIn(dir) {
  let tags;
  try {
    tags = gitIn(dir, 'tag', '--list').split('\n').map((t) => t.trim()).filter(Boolean);
  } catch {
    return null;
  }
  const bad = [];
  for (const t of tags.filter((t) => /^v\d/.test(t))) {
    let m;
    try {
      m = messageIn(dir, t);
    } catch {
      continue;
    }
    if (suppressesCi(m)) bad.push(`${t} -> ${gitIn(dir, 'log', '-1', '--format=%s', t).trim()}`);
  }
  return bad;
}

/**
 * Is the `npm publish` step in this workflow text gated to a tag ref?
 * Null when there is no publish step. A function so it can be driven against a
 * workflow that is NOT gated — this one is correct, so without a negative case
 * the check would be unfalsifiable.
 */
export function publishIsTagGated(text) {
  const lines = String(text).split('\n');
  const at = lines.findIndex((l) => /^\s*run:\s*npm publish\b/.test(l));
  if (at === -1) return null;
  for (let i = at; i >= 0; i--) {
    if (/^\s*if:/.test(lines[i]) && /refs\/tags\/v/.test(lines[i])) return true;
    if (/^\s*-\s+(name|uses):/.test(lines[i])) break;
  }
  return false;
}

test('the marker vocabulary is the one the hosts read, pinned against a second literal', () => {
  // Deliberately a restatement. Every other assertion iterates SKIP_MARKERS,
  // so deleting a row cannot fail them — the loop simply runs one case fewer.
  assert.deepEqual(
    [...SKIP_MARKERS].sort(),
    ['[actions skip]', '[ci skip]', '[no ci]', '[skip actions]', '[skip ci]', '[skip vercel]', '[vercel skip]'],
    'SKIP_MARKERS no longer matches the markers GitHub Actions and Vercel read',
  );
});

test('the predicate refuses every marker in any case, and refuses nothing else', () => {
  for (const m of SKIP_MARKERS) {
    assert.equal(suppressesCi(`record: refresh ${m}`), true, `${m} must be refused`);
    assert.equal(suppressesCi(`record: refresh ${m.toUpperCase()}`), true, `${m} must be refused in upper case`);
  }
  for (const ok of [
    'Map the other seven pieces of the commerce layer',
    'Make the package publishable, and pin where it goes',
    'Mention skipping CI in prose without the bracketed marker',
    'ci: skip an already-published version rather than failing',
  ]) {
    assert.equal(suppressesCi(ok), false, `must not refuse: ${ok}`);
  }
});

test('the git read is the whole message, driven against a real body-only marker', () => {
  scratch((dir, run) => {
    run('commit', '-q', '--allow-empty', '-m', 'A real change', '-m', 'the body says [skip ci] and the subject does not');
    const body = messageIn(dir, 'HEAD');
    assert.match(body, /\[skip ci\]/, 'the read must include the body');
    assert.equal(suppressesCi(body), true, 'a body-only marker must be refused through the real read');
    run('commit', '-q', '--allow-empty', '-m', 'An ordinary change', '-m', 'with an ordinary body');
    assert.equal(suppressesCi(messageIn(dir, 'HEAD')), false, 'an unmarked commit must pass through the real read');
  });
});

test('the tag sweep finds a bad tag when there is one, and leaves a non-v* tag alone', () => {
  scratch((dir, run) => {
    run('commit', '-q', '--allow-empty', '-m', 'A real change');
    run('tag', 'v9.0.0');
    assert.deepEqual(badTagsIn(dir), [], 'a tag on an unmarked commit must be clean');
    run('commit', '-q', '--allow-empty', '-m', 'record: refresh the fragment [skip ci]');
    run('tag', 'v9.1.0');
    const bad = badTagsIn(dir);
    assert.equal(bad.length, 1, 'a tag on a marked commit must be reported');
    assert.match(bad[0], /^v9\.1\.0 -> /);
    run('tag', 'record-2026-11-30');
    assert.equal(badTagsIn(dir).length, 1, 'a non-v* tag must not be swept into a release rule');
  });
});

test('no existing v* tag here points at a commit CI would refuse to run', (t) => {
  const bad = badTagsIn(ROOT);
  if (bad === null) {
    t.diagnostic('tag sweep: UNKNOWN — no readable git history in this checkout');
    t.skip('UNKNOWN: no readable git history');
    return;
  }
  if (bad.length === 0) {
    let count = 0;
    try {
      count = git('tag', '--list').split('\n').filter((s) => /^v\d/.test(s.trim())).length;
    } catch {
      count = 0;
    }
    if (count === 0) {
      // Not a pass. A checkout with no tags fetched has looked at nothing, and
      // `actions/checkout` with fetch-depth: 0 does fetch them — so this reads
      // UNKNOWN here and as a real assertion in CI. On 2026-11-30 this
      // repository had no v* tag at all: nothing has been released yet.
      t.diagnostic('tag sweep: UNKNOWN — this checkout can see no v* tags');
      t.skip('UNKNOWN: no v* tags visible; nothing to settle');
      return;
    }
  }
  assert.deepEqual(bad, [], `these release tags point at commits no CI run would start from:\n  ${bad.join('\n  ')}`);
});

/**
 * The newest commit reachable from HEAD that declares `version` AND carries no
 * marker, searched over at most `bound` commits.
 *
 * A function of a repository so it can be driven against a history that HAS a
 * marked commit. This repository's own history has none — measured 2026-11-30,
 * nothing here has ever carried a skip marker — so stubbing the filter changed
 * nothing and the rule read as held when it was not tested. That is a vacuous
 * population rather than a weak assertion, and the fixture below is the fix.
 *
 * Returns { target, sawVersion, scanned }. `target` null with `sawVersion` true
 * means every commit declaring that version is unreleasable.
 */
export function releaseTargetIn(dir, version, bound = 200) {
  let log;
  try {
    log = gitIn(dir, 'log', `-${bound}`, '--format=%H').split('\n').map((x) => x.trim()).filter(Boolean);
  } catch {
    return null;
  }
  let target = null;
  let sawVersion = false;
  for (const sha of log) {
    let declared;
    try {
      declared = JSON.parse(gitIn(dir, 'show', `${sha}:package.json`)).version;
    } catch {
      continue;
    }
    if (declared !== version) continue;
    sawVersion = true;
    if (!suppressesCi(messageIn(dir, sha))) {
      target = sha;
      break;
    }
  }
  return { target, sawVersion, scanned: log.length };
}

test('the walk skips a marked commit and takes the one behind it', () => {
  scratch((dir, run) => {
    const write = (v) => {
      // The real walk reads package.json out of each commit, so the fixture has
      // to carry one — a history of empty commits would exercise nothing.
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fixture', version: v }) + '\n');
      run('add', 'package.json');
    };
    write('0.9.0');
    run('commit', '-q', '-m', 'Release-worthy work at 0.9.0');
    const good = run('rev-parse', 'HEAD').trim();
    write('0.9.0');
    run('commit', '-q', '--allow-empty', '-m', 'record: refresh the fragment [skip ci]');
    const marked = run('rev-parse', 'HEAD').trim();

    const r = releaseTargetIn(dir, '0.9.0');
    assert.equal(r.sawVersion, true);
    assert.equal(r.target, good, 'the walk must step over the marked tip and take the commit behind it');
    assert.notEqual(r.target, marked);

    // And the all-marked case: a version every one of whose commits is marked
    // has no releasable commit, and the walk must say so rather than pick one.
    write('0.9.1');
    run('commit', '-q', '-m', 'bump to 0.9.1 [skip ci]');
    const r2 = releaseTargetIn(dir, '0.9.1');
    assert.equal(r2.sawVersion, true, 'the version must be seen');
    assert.equal(r2.target, null, 'no releasable commit must read as null, never as the marked one');

    // A version nobody declares is a different answer again.
    const r3 = releaseTargetIn(dir, '7.7.7');
    assert.equal(r3.sawVersion, false);
    assert.equal(r3.target, null);
  });
});

test('a release of the declared version has a commit CI would run on, and it is named', (t) => {
  const BOUND = 200;
  const found = releaseTargetIn(ROOT, PKG.version, BOUND);
  if (found === null) {
    t.diagnostic('release target: UNKNOWN — no readable git history');
    t.skip('UNKNOWN: no readable git history');
    return;
  }
  const { target, sawVersion, scanned } = found;
  assert.ok(scanned > 0, 'git history read as empty — the walk would be vacuous');

  if (!sawVersion) {
    // A shallow clone is the usual cause: `git clone --depth 1` discards the
    // past, so a version this repository really does declare can be invisible.
    t.diagnostic(`release target: UNKNOWN — no commit in the last ${BOUND} declares ${PKG.version}`);
    t.skip(`UNKNOWN: no commit in the last ${BOUND} declares ${PKG.version}`);
    return;
  }
  assert.ok(
    target,
    `every commit declaring ${PKG.version} within the last ${BOUND} carries a CI-suppressing marker, so a tag on any of them would publish nothing`,
  );
  // The property OF THE CHOSEN COMMIT, not merely that the search returned
  // something: an existence-only assertion passes with the filter stubbed out.
  assert.equal(
    suppressesCi(messageOf(target)),
    false,
    `the release target ${target.slice(0, 7)} carries a CI-suppressing marker; a tag there starts no run`,
  );
  t.diagnostic(`release target for ${PKG.version}: ${target.slice(0, 7)} — ${subjectOf(target)}`);
});

test('publish.yml publishes only from a tag, never from a branch push', () => {
  // The workflow runs lint and the suite on a push to the default branch too,
  // which is wanted. What must never happen is a publish from that path: it
  // would publish whatever version the manifest happens to carry, with no tag
  // naming it.
  const text = readFileSync(join(ROOT, '.github', 'workflows', 'publish.yml'), 'utf8');
  assert.equal(publishIsTagGated(text), true, 'the `npm publish` step must carry an `if:` gating it to refs/tags/v*');
});

test('the gate detector reports an ungated publish, a branch-gated one, and a comment', () => {
  const step = (...mid) => ['      - name: Publish to npm', ...mid, '        run: npm publish --access public --provenance'].join('\n');
  assert.equal(publishIsTagGated(step("        if: startsWith(github.ref, 'refs/tags/v')")), true);
  assert.equal(publishIsTagGated(step()), false, 'a publish step with no `if:` must read as ungated');
  assert.equal(publishIsTagGated(step("        if: github.ref == 'refs/heads/main'")), false, 'a publish gated to a BRANCH must read as ungated');
  // A COMMENT naming the tag ref is not a gate. Without this case, dropping the
  // `if:` half of the match leaves the file green — a step whose only mention
  // of the ref is prose would read as guarded, which is this estate's rule
  // about tests that read prose, broken inside one.
  assert.equal(publishIsTagGated(step('        # only ever reached from refs/tags/v*')), false, 'a comment naming the tag ref is not a gate');
  assert.equal(publishIsTagGated('      - name: Run tests\n        run: npm test\n'), null, 'no publish step must read as null, never as gated');
});

test('publish.yml checks the token before it does anything, and skips a published version', () => {
  // Both behaviours are borrowed from flashy-rails' workflow for recorded
  // reasons, so they are pinned rather than left to survive the next edit.
  const text = readFileSync(join(ROOT, '.github', 'workflows', 'publish.yml'), 'utf8');
  const at = (re) => text.search(re);
  const tokenCheck = at(/npm whoami/);
  const publish = at(/^\s*run:\s*npm publish\b/m);
  assert.notEqual(tokenCheck, -1, 'publish.yml must verify the token with `npm whoami`');
  assert.notEqual(publish, -1, 'publish.yml must publish');
  assert.ok(tokenCheck < publish, 'the token check must come before the publish');
  assert.match(text, /npm view .*@\$\{?V\}?|npm view "\$\{NAME\}@\$\{V\}"/, 'publish.yml must ask the registry whether this version exists');
  assert.match(text, /npm publish --access public/, 'a scoped package must publish with --access public');
  assert.match(text, /id-token: write/, 'provenance needs id-token: write; npm refuses to generate one without it');
  assert.match(text, /NPM_TOKEN_FLASHYOS_CI \|\| secrets\.NPM_TOKEN/, 'publish.yml must read the shared npm secret, with the fallback');
});
