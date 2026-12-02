#!/usr/bin/env node
'use strict';
/* Regenerates (or verifies) the transfer checksum manifests.

   Why this exists: SHA256SUMS / SHA256SUMS-PACKAGE are documented in
   README-STAGING.md and the Arabic quick-read as "sha256sum -c SHA256SUMS"
   transfer checks, but nothing in the repo ever regenerated them - they had
   drifted until 188 of 263 entries were wrong and 17 pointed at files that
   no longer existed, which makes `sha256sum -c` useless exactly when someone
   needs it.

   Scope (matches what the READMEs promise):
     - every git-tracked file (that is what a git archive / transfer carries),
       excluding the manifests themselves (a file cannot contain its own hash)
     - SHA256SUMS-PACKAGE  -> the light package ONLY, i.e. WITHOUT the four
       colour assets that scripts/restore-colour-assets.js fetches from the
       public repo (they are restored separately and verified there)
     - SHA256SUMS          -> everything, i.e. PACKAGE plus those four

   Usage:
     node scripts/gen-sha256sums.js          regenerate both manifests
     node scripts/gen-sha256sums.js --check  fail if either is stale

   Output is UTF-8 without BOM and LF-only, per .gitattributes
   (* text=auto eol=lf), so `sha256sum -c` works on Linux, macOS and Windows. */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const MANIFESTS = ['SHA256SUMS', 'SHA256SUMS-PACKAGE'];
/* Keep in sync with scripts/restore-colour-assets.js (pinned public assets). */
const RESTORED_ASSETS = [
  'public/store/colour/model.part0',
  'public/store/colour/model.part1',
  'public/store/colour/model.part2',
  'public/store/colour/ort-wasm-simd-threaded.wasm',
];

function trackedFiles() {
  // -z prints paths verbatim (no C-style quoting of non-ASCII names)
  return execFileSync('git', ['-c', 'core.quotepath=false', 'ls-files', '-z'], { cwd: root, maxBuffer: 64 * 1024 * 1024 })
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .filter((f) => !MANIFESTS.includes(f))
    .sort();
}

function sha256(abs) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(abs, 'r');
  try {
    const buf = Buffer.allocUnsafe(1 << 20);
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (!n) break;
      h.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex');
}

function render(files) {
  return files.map((f) => `${sha256(path.join(root, f))}  ${f}`).join('\n') + '\n';
}

function expected() {
  const all = trackedFiles();
  return {
    'SHA256SUMS': render(all),
    'SHA256SUMS-PACKAGE': render(all.filter((f) => !RESTORED_ASSETS.includes(f))),
  };
}

function main() {
  const want = expected();
  const check = process.argv.includes('--check');
  let stale = 0;
  for (const name of MANIFESTS) {
    const p = path.join(root, name);
    const have = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
    if (have === want[name]) {
      console.log(`${name}: OK (${want[name].trimEnd().split('\n').length} entries)`);
      continue;
    }
    stale++;
    if (check) {
      const haveLines = new Set(have.split('\n'));
      const wrong = want[name].split('\n').filter((l) => l && !haveLines.has(l)).length;
      console.error(`${name}: STALE (${wrong} entry/entries differ or are missing)`);
    } else {
      fs.writeFileSync(p, want[name], 'utf8');
      console.log(`${name}: regenerated (${want[name].trimEnd().split('\n').length} entries)`);
    }
  }
  if (check && stale) process.exitCode = 1;
}

main();
