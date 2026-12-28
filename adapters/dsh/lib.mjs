import { readFile, readdir, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const sha = (value) => crypto.createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : String(value)).digest('hex');
const nowIso = () => new Date().toISOString();
// One source of truth for the version: the package that ships this adapter.
const PACKAGE_VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

// A BOM is invisible in most editors but fatal to JSON.parse; treat it as noise.
const stripBom = (text) => (text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text);

async function readJson(file) {
  try { return JSON.parse(stripBom(await readFile(file, 'utf8'))); } catch { return null; }
}

async function listDirs(dir) {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name).sort();
  } catch { return []; }
}

async function fileExists(file) {
  try { await stat(file); return true; } catch { return false; }
}

// Same optional host-level source as the kernel doctor: the desktop runtime
// manifest. Profiles remain the primary source; this is only a fallback.
function cleanVersion(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function runtimeVersionFrom(manifest) {
  if (!manifest || typeof manifest !== 'object') return null;
  for (const key of ['desktopVersion', 'version']) {
    const value = manifest[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

async function readRuntimeVersion(home) {
  const found = new Set();
  for (const name of await listDirs(path.join(home, 'dsh-runtimes'))) {
    const version = runtimeVersionFrom(await readJson(path.join(home, 'dsh-runtimes', name, 'runtime.json')));
    if (version) found.add(version);
  }
  if (found.size !== 1) return null;
  return { version: [...found][0], source: 'dsh-runtimes/runtime.json' };
}

async function isDirectory(dir) {
  try { return (await stat(dir)).isDirectory(); } catch { return false; }
}

// The session tree is user data with no size contract. Stop after a fixed
// number of files, in a deterministic order, and report that the count is a
// lower bound; an unbounded walk can keep a probe busy for minutes or longer.
export const SESSION_FILE_LIMIT = 20000;
async function walkFiles(dir, limit = SESSION_FILE_LIMIT) {
  const files = [];
  let truncated = false;
  async function walk(current) {
    if (truncated) return;
    let entries;
    try { entries = await readdir(current, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (truncated) return;
      const next = path.join(current, entry.name);
      if (entry.isDirectory()) { await walk(next); continue; }
      if (files.length >= limit) { truncated = true; return; }
      files.push(next);
    }
  }
  await walk(dir);
  return { files, truncated };
}

// kind 'file-hash' must hash the bytes on disk, not a re-serialisation of the
// parsed JSON: a verifier recomputes sha256(file) and must get the same value.
function evidenceFor(id, ref, content, sampledAt, kind = 'doc') {
  return { id, kind, ref, sha256: sha(content), capturedAt: sampledAt };
}

function base(command, sampledAt, seed) {
  return {
    detection: { command, exit: 0, stdoutSha256: sha(seed), sampledAt, repeatable: true },
    reversible: { action: 'none', backupRef: null, rollbackCmd: null, blastRadius: 'read-only' },
  };
}

function conflict(id, domain, summary, owner, severity, capability, advantage, notClaimed, unknowns, decision, command, sampledAt, seed, target = null) {
  const out = {
    ...base(command, sampledAt, seed),
    id, domain, summary, owner, severity,
    mugendaiCapability: capability,
    advantage,
    notClaimed,
    unknowns,
    decision,
  };
  // The host-relative file of a persistent patch layer. owner.ref alone is
  // ambiguous: a profile may be called "home". Overlays have no file: no target.
  if (target !== null) out.target = target;
  return out;
}

// The id of a top-level patch row: a plain YAML scalar, or a quoted one with '
// or ". A quoted id with spaces is ONE id; truncating it at whitespace made
// "dup one" and dup look like a duplicate. Unparseable shapes return null.
function patchRowId(line) {
  const match = /^-\s+id:\s*(.*)$/.exec(line);
  if (!match) return null;
  const rest = match[1];
  if (rest.startsWith("'")) {
    let value = '';
    for (let index = 1; index < rest.length; index += 1) {
      if (rest[index] === "'") {
        if (rest[index + 1] === "'") { value += "'"; index += 1; continue; }
        return value === '' ? null : value;
      }
      value += rest[index];
    }
    return null;
  }
  if (rest.startsWith('"')) {
    let index = 1;
    let escaped = false;
    for (; index < rest.length; index += 1) {
      const char = rest[index];
      if (escaped) { escaped = false; continue; }
      if (char === '\\') { escaped = true; continue; }
      if (char === '"') break;
    }
    if (index >= rest.length) return null;
    try {
      const value = JSON.parse(rest.slice(0, index + 1));
      return typeof value === 'string' && value !== '' ? value : null;
    } catch { return null; }
  }
  // A plain scalar ends at whitespace; # starts a comment only after whitespace.
  const plain = /^(\S+)/.exec(rest);
  if (!plain || plain[1].startsWith('#')) return null;
  return plain[1];
}

// Only column-0 rows belong to a patch's top-level array; nested lists under a
// row's config legitimately reuse ids across different parents.
function topLevelPatchRows(text) {
  // A leading byte-order mark is encoding noise, not part of the first row's id.
  // Without stripping it here the first row after a BOM never matches ^- and a
  // duplicate of that id is silently missed.
  const body = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  const counts = new Map();
  for (const rawLine of body.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    const id = patchRowId(line);
    if (id === null) continue;
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return counts;
}

// Attach the per-item detail that aggregation would otherwise hide.
function withAffected(report, affected) {
  if (affected.length) report.affected = affected;
  return report;
}

export async function detectDshConflicts(home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), opts = {}) {
  const sampledAt = opts.sampledAt || nowIso();
  const version = opts.version || PACKAGE_VERSION;
  const command = opts.command || ('node adapters/dsh/probe.mjs --home ' + path.relative(process.cwd(), home));
  // --redact replaces an absolute file:/link: spec with a stable placeholder; the
  // kernel doctor redaction already did this, the adapter used to leak it in affected[].detail.
  const detailSpec = (spec) => (opts.redact ? '<path:' + sha(spec).slice(0, 6) + '>' : spec);
  const evidence = [];
  const conflicts = [];
  // Patch layers, grouped per profile: DSH applies a profile's own patch, then the
  // home patch, then each --patch overlay. Row ids are the only part we can compare
  // without a YAML parser. Rows from different profiles are never one stack.
  const profileLayers = new Map();
  let homeLayer = null;
  const overlayLayers = [];
  const hostEvidence = evidenceFor('E-host', 'host', JSON.stringify({ home }), sampledAt);
  evidence.push(hostEvidence);
  // The env override is the same in the kernel, including when the home is missing.
  let hostVersion = cleanVersion(process.env.MUGENDAI_DSH_VERSION);
  let hostVersionSource = hostVersion ? 'env:MUGENDAI_DSH_VERSION' : null;

  if (!(await isDirectory(home))) {
    conflicts.push(conflict(
      'host-home-missing', 'state', 'DSH home does not exist', { kind: 'host', ref: 'DSH_HOME' }, 'blocker',
      { claim: 'Reports a missing host home without creating it', status: 'verified', evidenceRef: hostEvidence.id },
      { text: 'A missing home is visible before any install attempt', scope: 'read-only probe', evidenceRef: hostEvidence.id, comparable: false },
      ['Does not create or repair the home'],
      ['Whether DSH_HOME is configured correctly'],
      { forModel: 'Report the missing home and the env var; do not create it.', forUser: 'Check DSH_HOME or install DSH first.' },
      command, sampledAt, 'host-home-missing'
    ));
    return {
      schema: 'mugendai.conflict-report/1',
      generatedAt: sampledAt,
      subject: { name: 'mugendai', version, contract: 'mugendai.contract/1' },
      host: { version: hostVersion || 'unknown', source: hostVersionSource || 'profiles/*/node_modules/@deepseek-ai/dsh{,-app-boot}/package.json; dsh-runtimes/*/runtime.json' },
      conflicts,
      evidence,
    };
  }

  const profilesDir = path.join(home, 'profiles');
  const profiles = await listDirs(profilesDir);

  for (const profile of profiles) {
    const profileDir = path.join(profilesDir, profile);
    const rel = 'profiles/' + profile + '/package.json';
    const pkgPath = path.join(profileDir, 'package.json');
    // Hash the bytes on disk; decode a copy only for parsing. A utf8 round-trip
    // would replace invalid bytes and make a file-hash evidence entry disagree
    // with sha256(file).
    let pkgRaw = null;
    try { pkgRaw = await readFile(pkgPath); } catch { pkgRaw = null; }
    const pkgText = pkgRaw === null ? null : pkgRaw.toString('utf8');
    let pkg = null;
    try { pkg = pkgText === null ? null : JSON.parse(stripBom(pkgText)); } catch { pkg = null; }
    // Valid JSON that is not a plain object (null, an array, a string) is an
    // unreadable manifest, not an empty profile.
    if (pkg && (typeof pkg !== 'object' || Array.isArray(pkg))) pkg = null;
    if (!pkg) {
      if (await fileExists(path.join(profileDir, 'package.json'))) {
        const badEv = evidenceFor('E-' + profile, rel, pkgRaw ?? 'unreadable', sampledAt, pkgRaw ? 'file-hash' : 'doc');
        evidence.push(badEv);
        conflicts.push(conflict(
          'profile-manifest-unreadable', 'config', 'A profile package.json exists but cannot be parsed',
          { kind: 'host', ref: profile }, 'warn',
          { claim: 'Reports an unreadable profile instead of hiding it', status: 'verified', evidenceRef: badEv.id },
          { text: 'A broken manifest is visible before any install', scope: 'read-only probe', evidenceRef: badEv.id, comparable: false },
          ['Does not repair or rewrite the manifest'],
          ['Whether the file is truncated, encoded differently, or a directory'],
          { forModel: 'Report the profile and the unreadable manifest; do not guess its contents.', forUser: 'Open the file and restore valid JSON.' },
          command, sampledAt, 'profile-manifest-unreadable:' + profile
        ));
      }
      continue;
    }
    const ev = evidenceFor('E-' + profile, rel, pkgRaw, sampledAt, 'file-hash');
    evidence.push(ev);

    if (!hostVersion) {
      // Match the kernel: the host may be packaged as dsh or as dsh-app-boot.
      for (const name of ['dsh', 'dsh-app-boot']) {
        const hostPkg = await readJson(path.join(profileDir, 'node_modules', '@deepseek-ai', name, 'package.json'));
        const hv = hostPkg && cleanVersion(hostPkg.version);
        if (hv) {
          hostVersion = hv;
          hostVersionSource = 'profile:@deepseek-ai/' + name;
          break;
        }
      }
    }

    // Patch layer: a profile keeps its own cordis.patch.yml. We do not interpret the
    // patch, but a row id declared twice makes the later row win silently, which is
    // worth reporting as the methodology's "patch" class.
    const patchPath = path.join(profileDir, 'cordis.patch.yml');
    let patchRaw = null;
    try { patchRaw = await readFile(patchPath); } catch { patchRaw = null; }
    const patchText = patchRaw === null ? null : patchRaw.toString('utf8');
    if (patchText !== null) {
      const patchEv = evidenceFor('E-patch-profile-' + profile, 'profiles/' + profile + '/cordis.patch.yml', patchRaw, sampledAt, 'file-hash');
      evidence.push(patchEv);
      const rowCounts = topLevelPatchRows(patchText);
      if (rowCounts.size) profileLayers.set(profile, { label: 'profile/' + profile, rows: rowCounts, evidenceId: patchEv.id });
      const duplicatedRows = [...rowCounts.entries()].filter(([, count]) => count > 1).map(([id]) => id).sort();
      if (duplicatedRows.length) {
        conflicts.push(withAffected(conflict(
          'patch-duplicate-row', 'patch', 'A patch row id is declared more than once in one profile patch',
          { kind: 'host', ref: profile }, 'warn',
          { claim: 'Counts patch row ids without interpreting the patch', status: 'verified', evidenceRef: patchEv.id },
          { text: 'A silently shadowed row is visible before it changes behaviour', scope: 'read-only probe', evidenceRef: patchEv.id, comparable: false },
          ['Does not decide which declaration wins', 'Does not parse the patch body'],
          ['Whether the later declaration is intentional'],
          { forModel: 'Report the duplicated row ids and the profile; do not pick a winner.', forUser: 'Merge the declarations or remove the shadowed one.' },
          command, sampledAt, 'patch-duplicate-row:' + profile + ':' + duplicatedRows.join(','),
          'profiles/' + profile + '/cordis.patch.yml'
        ), duplicatedRows.map((id) => ({ ref: id, detail: 'declared ' + rowCounts.get(id) + ' times' }))));
      }
    }

    // One conflict per (id, profile) with an \`affected\` list: a host with hundreds of
    // broken dependencies should not produce a megabyte report, but each item must
    // stay traceable.
    const bundleValue = pkg.dsh && pkg.dsh.profile ? pkg.dsh.profile.bundles : null;
    const bundles = Array.isArray(bundleValue) ? bundleValue : [];
    const bundleCounts = new Map();
    for (const bundle of bundles) {
      const key = String(bundle);
      bundleCounts.set(key, (bundleCounts.get(key) || 0) + 1);
    }
    const duplicated = [...bundleCounts.entries()].filter(([, count]) => count > 1).map(([name]) => name).sort();
    if (duplicated.length) {
      conflicts.push(withAffected(conflict(
        'bundle-duplicate', 'namespace', 'A bundle name appears more than once in one profile',
        { kind: 'host', ref: profile }, 'warn',
        { claim: 'Lists bundle names per profile and reports duplicates within it', status: 'verified', evidenceRef: ev.id },
        { text: 'A duplicate entry is visible before install', scope: 'read-only probe', evidenceRef: ev.id, comparable: false },
        ['Does not decide which entry should win'],
        ['Whether the duplicate is intentional'],
        { forModel: 'Report the duplicate and the profile; do not pick a winner.', forUser: 'Remove the duplicate entry or confirm it.' },
        command, sampledAt, 'bundle-duplicate:' + profile + ':' + duplicated.join(',')
      ), duplicated.map((name) => ({ ref: name, detail: 'listed ' + bundleCounts.get(name) + ' times' }))));
    }

    // A bundle's own patch declaration, checked only for bundles actually installed
    // in this profile. Installation-provided bundles (dsh-base, dsh-web-app) are not
    // in the profile's node_modules; they are skipped rather than reported.
    const missingBundlePatches = [];
    for (const name of [...new Set(bundles.map((bundle) => String(bundle)))].sort()) {
      const bundleDir = path.join(profileDir, 'node_modules', ...name.split('/'));
      let bundleText = null;
      try { bundleText = await readFile(path.join(bundleDir, 'package.json'), 'utf8'); } catch { bundleText = null; }
      if (bundleText === null) continue;
      let bundlePkg = null;
      try { bundlePkg = JSON.parse(stripBom(bundleText)); } catch { continue; }
      const declared = bundlePkg?.dsh?.bundle?.patch;
      if (declared === undefined) continue;
      const patchFiles = (Array.isArray(declared) ? declared : [declared]).filter((file) => typeof file === 'string');
      const missing = [];
      for (const file of patchFiles) {
        if (!(await fileExists(path.join(bundleDir, file)))) missing.push(file);
      }
      if (missing.length) missingBundlePatches.push({ ref: name, detail: missing.join(', ') });
    }
    if (missingBundlePatches.length) {
      conflicts.push(withAffected(conflict(
        'bundle-patch-missing', 'patch', 'A bundle declares a patch file that does not exist',
        { kind: 'user', ref: profile }, 'warn',
        { claim: 'Resolves dsh.bundle.patch only for bundles installed in the profile', status: 'verified', evidenceRef: ev.id },
        { text: 'A broken bundle layer is visible before the host boots', scope: 'read-only probe', evidenceRef: ev.id, comparable: false },
        ['Does not load or apply the patch', 'Skips bundles the installation provides'],
        ['Whether the bundle is still meant to be installed'],
        { forModel: 'Report the bundle and the missing patch files.', forUser: 'Reinstall the bundle or restore the patch file.' },
        command, sampledAt, 'bundle-patch-missing:' + profile + ':' + missingBundlePatches.map((entry) => entry.ref).join(',')
      ), missingBundlePatches));
    }

    const missingDeps = [];
    const archivedDeps = [];
    const depTable = pkg.dependencies && typeof pkg.dependencies === 'object' && !Array.isArray(pkg.dependencies) ? pkg.dependencies : {};
    for (const [dep, spec] of Object.entries(depTable)) {
      if (typeof spec !== 'string' || !/^(file|link):/.test(spec)) continue;
      const raw = spec.replace(/^(file|link):/, '');
      const resolved = path.isAbsolute(raw) ? raw : path.resolve(profileDir, raw);
      if (!(await fileExists(resolved))) missingDeps.push({ ref: dep, detail: detailSpec(spec) });
      const parts = path.dirname(path.normalize(raw)).split(path.sep);
      if (parts.includes('archive') || parts.includes('Gravestone')) archivedDeps.push({ ref: dep, detail: detailSpec(spec) });
    }
    missingDeps.sort((a, b) => a.ref.localeCompare(b.ref));
    archivedDeps.sort((a, b) => a.ref.localeCompare(b.ref));
    if (missingDeps.length) {
      conflicts.push(withAffected(conflict(
        'file-dep-missing', 'dependency', 'A file: dependency does not resolve',
        { kind: 'user', ref: profile }, 'warn',
        { claim: 'Resolves file: and link: specs without writing the host', status: 'verified', evidenceRef: ev.id },
        { text: 'The missing target is visible before install', scope: 'read-only probe', evidenceRef: ev.id, comparable: false },
        ['Does not repair the dependency'],
        ['Whether the dependency is still needed'],
        { forModel: 'Report the unresolved specs and the profile.', forUser: 'Fix the paths or remove the dependencies.' },
        command, sampledAt, 'file-dep-missing:' + profile + ':' + missingDeps.map((d) => d.ref).join(',')
      ), missingDeps));
    }
    if (archivedDeps.length) {
      conflicts.push(withAffected(conflict(
        'file-dep-archive', 'dependency', 'A file: dependency points into an archive directory',
        { kind: 'user', ref: profile }, 'warn',
        { claim: 'Detects archive references in file: specs', status: 'verified', evidenceRef: ev.id },
        { text: 'An active dependency on an archived object is visible', scope: 'read-only probe', evidenceRef: ev.id, comparable: false },
        ['Does not decide whether the archive may be deleted'],
        ['Whether the archive is still in use'],
        { forModel: 'Report the archive references and the profile.', forUser: 'Decide whether to keep or migrate the dependencies.' },
        command, sampledAt, 'file-dep-archive:' + profile + ':' + archivedDeps.map((d) => d.ref).join(',')
      ), archivedDeps));
    }

    let entries = [];
    try { entries = await readdir(profileDir, { withFileTypes: true }); } catch { entries = []; }
    const backups = entries.filter((e) => e.isFile() && e.name.includes('.bak')).map((e) => e.name);
    if (backups.length) {
      const backupEvidence = evidenceFor('E-backup-' + profile, rel, backups.join('\n'), sampledAt);
      evidence.push(backupEvidence);
      conflicts.push(conflict(
        'profile-backup', 'state', 'Profile contains .bak files',
        { kind: 'host', ref: profile }, 'info',
        { claim: 'Reports profile backups without deleting them', status: 'verified', evidenceRef: backupEvidence.id },
        { text: 'Backups are visible before any cleanup', scope: 'read-only probe', evidenceRef: backupEvidence.id, comparable: false },
        ['Does not delete or rotate backups'],
        ['Whether a backup is still needed'],
        { forModel: 'Report the backup count; do not delete.', forUser: 'Keep the newest backup and archive the rest.' },
        command, sampledAt, 'profile-backup:' + profile
      ));
    }
  }


  const homePatchPath = path.join(home, 'cordis.patch.yml');
  let homePatchRaw = null;
  try { homePatchRaw = await readFile(homePatchPath); } catch { homePatchRaw = null; }
  const homePatchText = homePatchRaw === null ? null : homePatchRaw.toString('utf8');
  if (homePatchText !== null) {
    const homePatchEv = evidenceFor('E-patch-home', 'cordis.patch.yml', homePatchRaw, sampledAt, 'file-hash');
    evidence.push(homePatchEv);
    const homeRows = topLevelPatchRows(homePatchText);
    if (homeRows.size) homeLayer = { label: 'home', rows: homeRows, evidenceId: homePatchEv.id };
    const homeDupes = [...homeRows.entries()].filter(([, count]) => count > 1).map(([id]) => id).sort();
    if (homeDupes.length) {
      conflicts.push(withAffected(conflict(
        'patch-duplicate-row', 'patch', 'A patch row id is declared more than once in the home patch',
        { kind: 'host', ref: 'home' }, 'warn',
        { claim: 'Counts patch row ids without interpreting the patch', status: 'verified', evidenceRef: homePatchEv.id },
        { text: 'A silently shadowed row is visible before it changes behaviour', scope: 'read-only probe', evidenceRef: homePatchEv.id, comparable: false },
        ['Does not decide which declaration wins', 'Does not parse the patch body'],
        ['Whether the later declaration is intentional'],
        { forModel: 'Report the duplicated row ids in the home patch; do not pick a winner.', forUser: 'Merge the declarations or remove the shadowed one.' },
        command, sampledAt, 'patch-duplicate-row:home:' + homeDupes.join(','),
        'cordis.patch.yml'
      ), homeDupes.map((id) => ({ ref: id, detail: 'declared ' + homeRows.get(id) + ' times' }))));
    }
  }

  // A --patch overlay applies after the profile and home layers, so a row it declares
  // replaces that row silently. The probe can only see overlays the caller names.
  (opts.patches || []).forEach((patch, index) => {
    const label = 'overlay/' + (patch.file ? path.basename(patch.file) : index + 1);
    const overlayEv = evidenceFor('E-patch-overlay-' + index, label, patch.raw ?? patch.text, sampledAt, 'file-hash');
    evidence.push(overlayEv);
    const rows = topLevelPatchRows(patch.text);
    const dupes = [...rows.entries()].filter(([, count]) => count > 1).map(([id]) => id).sort();
    if (dupes.length) {
      conflicts.push(withAffected(conflict(
        'patch-duplicate-row', 'patch', 'A patch row id is declared more than once in one --patch overlay',
        { kind: 'user', ref: label }, 'warn',
        { claim: 'Counts patch row ids without interpreting the patch', status: 'verified', evidenceRef: overlayEv.id },
        { text: 'A silently shadowed row is visible before it changes behaviour', scope: 'read-only probe', evidenceRef: overlayEv.id, comparable: false },
        ['Does not decide which declaration wins', 'Does not parse the patch body'],
        ['Whether the later declaration is intentional'],
        { forModel: 'Report the duplicated row ids in the overlay; do not pick a winner.', forUser: 'Merge the declarations or remove the shadowed one.' },
        command, sampledAt, 'patch-duplicate-row:' + label + ':' + dupes.join(',')
      ), dupes.map((id) => ({ ref: id, detail: 'declared ' + rows.get(id) + ' times' }))));
    }
    if (rows.size) overlayLayers.push({ label, rows, evidenceId: overlayEv.id });
  });

  // One stack per profile: its own patch -> home patch -> overlays. Two profiles
  // declaring the same row id are independent, not a replacement (M2 of the
  // 0.7.2 independent review). Identical shared stacks are reported once.
  const stacks = [];
  const seenStacks = new Set();
  const addStack = (stack) => {
    if (!stack.length) return;
    const key = stack.map((layer) => layer.label).join('\u0000');
    if (seenStacks.has(key)) return;
    seenStacks.add(key);
    stacks.push(stack);
  };
  for (const profile of profiles) {
    addStack([profileLayers.get(profile), homeLayer, ...overlayLayers].filter(Boolean));
  }
  if (!profiles.length) addStack([homeLayer, ...overlayLayers].filter(Boolean));

  for (const stack of stacks) {
    const rowLayers = new Map();
    for (const layer of stack) {
      for (const id of layer.rows.keys()) {
        if (!rowLayers.has(id)) rowLayers.set(id, []);
        rowLayers.get(id).push(layer.label);
      }
    }
    const replaced = [...rowLayers.entries()].filter(([, refs]) => refs.length > 1).sort((a, b) => a[0].localeCompare(b[0]));
    if (!replaced.length) continue;
    const lastLayer = stack[stack.length - 1];
    conflicts.push(withAffected(conflict(
      'patch-row-replaced', 'patch', 'A later patch layer declares a row id that an earlier layer already defines',
      { kind: 'user', ref: 'patch-layers' }, 'info',
      { claim: 'Lists row ids per layer in application order without parsing values', status: 'verified', evidenceRef: lastLayer.evidenceId },
      { text: 'A silent cross-layer replacement is visible before the host boots', scope: 'read-only probe', evidenceRef: lastLayer.evidenceId, comparable: false },
      ['Does not parse row values', 'Does not see bundle patch rows'],
      ['Whether the replacement is intentional'],
      { forModel: 'Report the row id and its layers in order; do not judge intent.', forUser: 'Confirm the later layer should replace the earlier declaration.' },
      command, sampledAt, 'patch-row-replaced:' + stack.map((layer) => layer.label).join('|') + ':' + replaced.map(([id]) => id).join(',')
    ), replaced.map(([id, refs]) => ({ ref: id, detail: 'declared in ' + refs.join(' -> ') }))));
  }


  const sessionLimit = Number.isInteger(opts.sessionFileLimit) && opts.sessionFileLimit > 0 ? opts.sessionFileLimit : SESSION_FILE_LIMIT;
  const sessionScan = await walkFiles(path.join(home, 'sessions'), sessionLimit);
  const compressed = sessionScan.files.filter((file) => file.endsWith('.jsonl.zstd'));
  if (compressed.length || sessionScan.truncated) {
    const scanSeed = 'compressed=' + compressed.length + ';truncated=' + sessionScan.truncated + ';limit=' + sessionLimit;
    const sessionEvidence = evidenceFor('E-sessions', 'sessions', scanSeed, sampledAt);
    evidence.push(sessionEvidence);
    if (compressed.length) {
      conflicts.push(conflict(
        'session-compressed', 'session',
        sessionScan.truncated
          ? 'Session scan reached its file cap; ' + compressed.length + ' zstd-compressed sessions observed (a lower bound)'
          : 'Session files are zstd-compressed: ' + compressed.length + ' observed',
        { kind: 'host', ref: 'sessions' }, 'info',
        { claim: 'Counts compressed sessions without reading them, and marks a capped scan', status: 'verified', evidenceRef: sessionEvidence.id },
        { text: 'Compressed sessions are reported, not parsed', scope: 'read-only probe', evidenceRef: sessionEvidence.id, comparable: false },
        ['Does not decompress or search session bodies', 'Does not count files beyond the scan cap'],
        ['Whether any session is needed for this task', 'Whether more compressed sessions exist beyond the cap'],
        { forModel: 'Report the count and whether the scan was capped; do not read session bodies or call a capped count total.', forUser: 'Use a decompressor if session search is required.' },
        command, sampledAt, 'session-compressed:' + scanSeed
      ));
    }
    if (sessionScan.truncated) {
      conflicts.push(conflict(
        'session-scan-truncated', 'session',
        'Session tree scan stopped at its ' + sessionLimit + '-file cap; session counts are lower bounds',
        { kind: 'host', ref: 'sessions' }, 'info',
        { claim: 'Stops the session walk at a fixed file cap and reports that it was shortened', status: 'verified', evidenceRef: sessionEvidence.id },
        { text: 'A very large session tree cannot make the probe walk without bound', scope: 'read-only probe', evidenceRef: sessionEvidence.id, comparable: false },
        ['Does not count files beyond the cap', 'Does not inspect session bodies'],
        ['How many session files exist beyond the cap'],
        { forModel: 'Report that the scan was truncated; do not present the observed count as total.', forUser: 'Use a dedicated filesystem inventory if an exact total is needed.' },
        command, sampledAt, 'session-scan-truncated:' + sessionLimit
      ));
    }
  }

  if (!hostVersion) {
    const runtime = await readRuntimeVersion(home);
    if (runtime) { hostVersion = runtime.version; hostVersionSource = runtime.source; }
  }

  if (!hostVersion) {
    conflicts.push(conflict(
      'host-version-unknown', 'version', 'Host version is not declared in a profile or runtime manifest',
      { kind: 'host', ref: 'profiles/*/node_modules/@deepseek-ai/dsh{,-app-boot}/package.json; dsh-runtimes/*/runtime.json' }, 'warn',
      { claim: 'Reports unknown instead of guessing a version', status: 'verified', evidenceRef: hostEvidence.id },
      { text: 'Unknown is reported as unknown', scope: 'read-only probe', evidenceRef: hostEvidence.id, comparable: false },
      ['Does not verify API compatibility'],
      ['The actual host version'],
      { forModel: 'Report unknown; do not infer compatibility.', forUser: 'Set MUGENDAI_DSH_VERSION, install the host package in a profile, or provide dsh-runtimes/*/runtime.json.' },
      command, sampledAt, 'host-version-unknown'
    ));
  }

  return {
    schema: 'mugendai.conflict-report/1',
    generatedAt: sampledAt,
    subject: { name: 'mugendai', version, contract: 'mugendai.contract/1' },
    host: { version: hostVersion || 'unknown', source: hostVersionSource || 'profiles/*/node_modules/@deepseek-ai/dsh{,-app-boot}/package.json; dsh-runtimes/*/runtime.json' },
    conflicts,
    evidence,
  };
}
