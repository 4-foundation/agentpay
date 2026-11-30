# Releasing this package

Nothing has been released yet. Measured **2026-11-30**: this repository has no
`v*` tag at all, and `npm view @flashylabs/agentpay` answers **404**.

`test/release-tag.test.mjs` holds the rules below. Where this document and that
test disagree, the test is right — it runs.

---

## Before the first tag: the name is a decision, not a default

The manifest says `@flashylabs/agentpay`. That name has never been published,
and **a published scope cannot be taken back, only deprecated** — this estate
has already paid for one scope move (`@flashylabs/rails` →
`@flashyfinancial/rails`, which needed its own deprecation workflow for a
package that turned out never to have been published at all).

Measured on the registry the same day:

| Scope | Live packages |
|---|---|
| `@flashyfinancial` | `wdk@0.1.0`, `wallet-wdk@0.1.0`, `signer@0.1.0`, `wdk-policy-guard@0.3.0`, `wdk-staking-kit@0.3.0`, `wdk-capability-audit@0.2.0` |
| `@flashynetwork` | `ledger@2.0.0` |
| `@flashylabs` | none, ever |

So the scope the manifest names is the one scope in the estate with no
demonstrated publishing credential, and `wdk-policy-guard` — the package a
consumer composes this one with — is under `@flashyfinancial`. That is an
argument, not a decision; the decision is the owner's.

**Whatever is chosen, the change is eight occurrences across six files in two
repositories**, measured rather than estimated: `package.json` and
`test/pay-policy.test.mjs` here; `src/lib/tools.ts` and
`scripts/measure-versions.mjs` in flashy-tools, plus two generated outputs
there (`src/data/versions.json`, `public/.well-known/tools.json`) which are
regenerated, never edited.

---

## The trap: a tag can be correct and publish nothing

`publish.yml` is gated on `refs/tags/v*`, so the tag starts it. A tag push is a
`push` event, and **a CI-suppressing marker in the head commit's message
suppresses the run for a push**.

No commit here carries one today, which is exactly why the rule is pinned
before the first release rather than after. This repository serves
`directory.fragment.json`, so it is one emitter away from the shape its
siblings already have: in flashy-rails the newest commit on the default branch
is usually a `[skip ci]` record refresh, so tagging the tip there starts
nothing.

And a failed publish does not undo a tag. `flashy-ledger`'s `RELEASES.md`
records a `v1.0.0` tag pointing at a commit titled "Allow test failures for
now", left behind by a publish that died at `ENEEDAUTH`. From outside, a tag
that never ran and a release that happened look identical.

**The rule: tag the newest commit on the shipping ref whose whole message —
body included — carries none of** `[skip ci]`, `[ci skip]`, `[no ci]`,
`[skip actions]`, `[actions skip]`, `[vercel skip]`, `[skip vercel]`, matched
case-insensitively. The list is pinned twice in the test, deliberately, because
every other assertion iterates it and deleting a row could not fail them.

Do not reach for an empty commit to sidestep it. An empty commit to kick CI is
refused estate-wide.

### Finding the commit to tag

```bash
node --test test/release-tag.test.mjs 2>&1 | grep 'release target'
```

On 2026-11-30: `release target for 0.1.0: 56b47e1 — Make the package
publishable, and pin where it goes and what travels`.

---

## Preconditions

**An npm token with publish rights on the scope chosen above**, as the
repository secret `NPM_TOKEN_FLASHYOS_CI` or `NPM_TOKEN`. The workflow checks
it with `npm whoami` before anything else and fails with a sentence naming the
scope — the alternative is `ENEEDAUTH` at the publish step with the tag already
pushed.

**Green gates**, run before the tag rather than after:

```bash
npm run lint && npm test
```

Both install nothing; this repository is dependency-free and a test asserts it.
On 2026-11-30: lint clean over 15 modules, **146 pass, 0 fail, 1 skipped** (the
tag sweep, which reads UNKNOWN rather than passing where no `v*` tag is
visible).

**Know what travels.** `files` is `vendor-pay-policy.mjs`, `schema`, `vectors`,
`SPEC.md`; `README.md`, `LICENSE` and `package.json` are included by npm:

```bash
npm pack --dry-run
```

→ 49 files, 24.1 kB packed, 88.9 kB unpacked. Without that `files` list npm
packed the repository — 119 files, 150.7 kB, the generated site and the whole
vendored brand kit included.

**Provenance needs `--access public` and `id-token: write`, and nothing else.**
Read on 2026-11-30 from npm 10.9.9's own
`libnpmpublish/lib/publish.js` (`ensureProvenanceGeneration`): GitHub Actions
with `ACTIONS_ID_TOKEN_REQUEST_URL` present, plus either `--access public` or a
package the registry already reports as public. The attested source repository
comes from `GITHUB_SERVER_URL`/`GITHUB_REPOSITORY`, not from the manifest — so
the absent `repository` field is not a blocker.

---

## The release

```bash
TARGET=$(git log --format='%H %s' origin/main \
  | grep -viE '\[(skip ci|ci skip|no ci|skip actions|actions skip|vercel skip|skip vercel)\]' \
  | head -1 | cut -d' ' -f1)
V=$(git show "$TARGET:package.json" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).version')
git log -1 --format='%h %s' "$TARGET"; echo "version: $V"

git tag -a "v$V" "$TARGET" -m "Release v$V"
git push origin "refs/tags/v$V"
```

An annotated tag carries a tagger and a message; a lightweight one carries
nothing, and this is a release record. Push it by its full ref, not by bare
name.

---

## Confirming it, which is a separate question

A green workflow is not a published package. Only a fetch settles it, and the
fetch that matters is a stranger's:

```bash
mkdir /tmp/probe && cd /tmp/probe && npm init -y >/dev/null
npm i <the-chosen-name>
# the evaluator, imported
node -e "import('<the-chosen-name>').then(m => console.log(Object.keys(m).sort().join(' ')))"
# the checker, as a binary, over a vector the package itself ships
npx --yes --package=<the-chosen-name> pay-policy check \
  "$(node -p "require.resolve('<the-chosen-name>/vectors/monthly-cap-valid.json')")"
```

That last line is the one worth running. It proves three things at once: the
`bin` resolves, the `exports` entry resolves from outside this repository, and
the vectors really travelled. `exports` here is a bare string
(`"./vendor-pay-policy.mjs"`), which permits the root import but **no
subpath** — so `require.resolve('<name>/vectors/…')` is reaching past the
exports map and will fail under a modern resolver even though the file is in
the tarball. If it does, that is the finding: either add an `exports` map
naming `./vectors/*` and `./schema/*`, or document that the corpus is read
from `node_modules` by path. flashy-rails' own notes record the same class of
failure from two resolvers, each depending on which directory you were
standing in.

---

## Afterwards — three records that become false on publish

- **The README.** It carries no install line on purpose: nothing claims this is
  installable until the registry answers. It gets one then, not before. Its
  final line must stay exactly the licence line (`scripts/lint.mjs` checks).
- **`SPEC.md` and the README both say `Status: draft`**, and a test pins that.
  Publishing a package is not adopting a standard, so draft stays — the
  standard's gate is a named independent adopter, and that has not happened.
- **flashy-tools' catalog**, which says of this package *"dependency-free; the
  spec, not on npm"*. That entry is the estate's answer to "what can I
  install", and its coverage gate fails a published package the catalog lacks.
  Run `npm run measure-versions` there, then `npm run shelf:accept` —
  measured, never typed.
