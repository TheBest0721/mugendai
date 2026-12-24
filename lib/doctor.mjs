// Mugendai doctor — zero-dependency environment probe.
// Reads only: ~/.dsh (profiles/sessions/skills/storages), ~/.mugendai, os.tmpdir().
// Never reads credentials. Never writes into a DSH profile.

import { readFile, readdir, mkdtemp, writeFile, rm, mkdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const SCHEMA = 'mugendai.doctor/1';
const sha = (s, n = 12) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, n);

// A BOM is invisible in most editors but fatal to JSON.parse; treat it as noise.
const stripBom = (text) => (text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text);

export async function readJson(file) {
  try { return JSON.parse(stripBom(await readFile(file, 'utf8'))); } catch { return null; }
}

async function isDirectory(dir) {
  try { return (await stat(dir)).isDirectory(); } catch { return false; }
}

async function listDirs(dir) {
  try {
    const es = await readdir(dir, { withFileTypes: true });
    return es.filter((e) => e.isDirectory()).map((e) => e.name).sort();
  } catch { return []; }
}

// The desktop host records its installed runtime in dsh-runtimes/<name>/runtime.json.
// That is the only host-level version source this kernel may read; it is optional.
// Every version source (env, profile package, runtime manifest) accepts the same
// shape: a non-blank string, trimmed. A blank value never shadows a real one.
function cleanVersion(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function runtimeVersionFrom(manifest) {
  if (!manifest || typeof manifest !== 'object') return null;
  // Validate each field before accepting it: a blank desktopVersion must not
  // shadow a valid fallback version field.
  for (const key of ['desktopVersion', 'version']) {
    const value = cleanVersion(manifest[key]);
    if (value) return value;
  }
  return null;
}

async function readRuntimeVersion(dshHome) {
  const found = new Set();
  for (const name of await listDirs(path.join(dshHome, 'dsh-runtimes'))) {
    const version = runtimeVersionFrom(await readJson(path.join(dshHome, 'dsh-runtimes', name, 'runtime.json')));
    if (version) found.add(version);
  }
  // Two different runtime manifests are ambiguous: report unknown, not a guess.
  if (found.size !== 1) return null;
  // Deliberately no directory name: the source shape, not the machine's
  // private directory names, is what a redacted report may carry.
  return { version: [...found][0], source: 'dsh-runtimes/runtime.json' };
}

// The session tree is user data with no size contract: a host with 200k files
// must still answer in bounded time, and the answer must say it was cut short.
async function countFiles(dir, depth = 3, limit = Infinity) {
  const acc = { total: 0, byExt: {}, truncated: false };
  async function walk(d, left) {
    if (acc.total >= limit) { acc.truncated = true; return; }
    let es;
    try { es = await readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (left > 0) await walk(p, left - 1); continue; }
      if (acc.total >= limit) { acc.truncated = true; return; }
      acc.total += 1;
      const ext = e.name.endsWith('.jsonl.zstd') ? '.jsonl.zstd' : path.extname(e.name) || '(none)';
      acc.byExt[ext] = (acc.byExt[ext] || 0) + 1;
    }
  }
  await walk(dir, depth);
  return acc;
}

// dshHome is injectable so a caller can probe a throwaway host without
// rewriting the process environment (and without racing another caller).
export async function probeDsh(home, { dshHome: override, sessionFileLimit = 20000 } = {}) {
  const dshHome = path.resolve(override || process.env.DSH_HOME || path.join(home, '.dsh'));
  const profilesDir = path.join(dshHome, 'profiles');
  const runtimeVersion = await readRuntimeVersion(dshHome);
  const envVersion = cleanVersion(process.env.MUGENDAI_DSH_VERSION);
  const fallbackVersion = envVersion ? { version: envVersion, source: 'env:MUGENDAI_DSH_VERSION' } : runtimeVersion;
  const profiles = [];

  for (const name of await listDirs(profilesDir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const pjRaw = await readJson(path.join(profilesDir, name, 'package.json'));
    // JSON can be valid without being a manifest (null, an array, a string):
    // those shapes are unreadable profiles, not empty ones.
    const pj = pjRaw && typeof pjRaw === 'object' && !Array.isArray(pjRaw) ? pjRaw : null;
    if (!pj) {
      // Keep the profile visible: a corrupt manifest must not look like "no profile".
      profiles.push({ name, dshVersion: fallbackVersion ? fallbackVersion.version : null, dshVersionSource: fallbackVersion ? fallbackVersion.source : null, depCount: 0, installed: 0, bundleCount: 0, bundles: [], localSpecs: [], unreadable: true });
      continue;
    }
    const deps = pj.dependencies && typeof pj.dependencies === 'object' && !Array.isArray(pj.dependencies) ? pj.dependencies : {};
    // A malformed bundles value must not be iterated as a string of characters.
    const bundleValue = pj?.dsh?.profile?.bundles;
    const bundles = Array.isArray(bundleValue) ? bundleValue : [];
    const localSpecs = [];
    for (const [dep, spec] of Object.entries(deps)) {
      if (typeof spec === 'string' && (spec.startsWith('file:') || spec.startsWith('link:'))) {
        const raw = spec.replace(/^(file|link):/, '');
        const abs = path.isAbsolute(raw) ? raw : path.resolve(profilesDir, name, raw);
        localSpecs.push({ dep, spec, exists: existsSync(abs) });
      }
    }
    let dshVersion = envVersion;
    let dshVersionSource = envVersion ? 'env:MUGENDAI_DSH_VERSION' : null;
    if (!dshVersion) {
      for (const pkg of ['@deepseek-ai/dsh', '@deepseek-ai/dsh-app-boot']) {
        const v = await readJson(path.join(profilesDir, name, 'node_modules', ...pkg.split('/'), 'package.json'));
        const pv = v && cleanVersion(v.version);
        if (pv) { dshVersion = pv; dshVersionSource = 'profile:' + pkg; break; }
      }
    }
    if (!dshVersion && runtimeVersion) { dshVersion = runtimeVersion.version; dshVersionSource = runtimeVersion.source; }
    const nodeModules = path.join(profilesDir, name, 'node_modules');
    let installed = 0;
    try { installed = (await readdir(nodeModules)).filter((n) => !n.startsWith('.')).length; } catch {}
    profiles.push({
      name,
      dshVersion,
      dshVersionSource,
      depCount: Object.keys(deps).length,
      installed,
      bundleCount: bundles.length,
      bundles,
      localSpecs,
    });
  }

  const sessionsDir = path.join(dshHome, 'sessions');
  const sessionCap = Number.isInteger(sessionFileLimit) && sessionFileLimit > 0 ? sessionFileLimit : 20000;
  const sessions = await countFiles(sessionsDir, Infinity, sessionCap);
  const skills = await listDirs(path.join(dshHome, 'skills'));
  const workspace = await readJson(path.join(dshHome, 'storages', 'workspace.json'));
  const profileBaks = [];
  for (const p of profiles) {
    try {
      const es = await readdir(path.join(profilesDir, p.name));
      for (const n of es) if (n.includes('.bak')) profileBaks.push(p.name + '/' + n);
    } catch {}
  }

  return {
    home: dshHome,
    found: await isDirectory(dshHome),
    profiles,
    sessions: { ...sessions, dirs: (await listDirs(sessionsDir)).length },
    skills,
    workspaceCount: Array.isArray(workspace?.workspaces) ? workspace.workspaces.length : (workspace ? Object.keys(workspace).length : 0),
    profileBaks,
  };
}

export async function probeWritable({ mugendaiHome: override } = {}) {
  const out = { tmp: false, home: false, encoding: null };
  let dir;
  try {
    dir = await mkdtemp(path.join(os.tmpdir(), 'mugendai-'));
    const probe = '中文测试 ∞ Mugendai\n';
    await writeFile(path.join(dir, 'probe.txt'), probe, 'utf8');
    const back = await readFile(path.join(dir, 'probe.txt'), 'utf8');
    out.encoding = back === probe ? 'utf-8' : 'mismatch';
    out.tmp = back === probe;
  } catch (e) {
    out.tmp = false;
    out.encoding = 'unavailable';
  } finally {
    if (dir) { try { await rm(dir, { recursive: true, force: true }); } catch {} }
  }
  try {
    const m = override || path.join(os.homedir(), '.mugendai');
    // Record the tested path before touching it so a failure can name it too.
    out.mugendaiHome = m;
    await mkdir(m, { recursive: true });
    await writeFile(path.join(m, '.probe'), 'ok', 'utf8');
    out.home = (await readFile(path.join(m, '.probe'), 'utf8')) === 'ok';
    await rm(path.join(m, '.probe'), { force: true });
  } catch { out.home = false; }
  return out;
}

export async function doctor({ cwd = process.cwd(), dshHome, mugendaiHome } = {}) {
  const home = os.homedir();
  const dsh = await probeDsh(home, { dshHome });
  const io = await probeWritable({ mugendaiHome });
  const checks = [];

  const add = (id, level, ok, detail) => checks.push({ id, level, ok, detail });

  add('dsh-home', 'P0', dsh.found, dsh.found ? dsh.home : 'DSH home not found (env DSH_HOME or ~/.dsh)');
  add('dsh-profile', 'P1', dsh.profiles.length > 0, dsh.profiles.map((p) => p.name + '@' + (p.dshVersion || '?')).join(', ') || 'no profile');
  add('tmp-writable', 'P0', io.tmp, io.encoding === 'utf-8' ? 'tmp writable, utf-8 round-trip ok' : 'tmp write/encoding failed: ' + io.encoding);
  add('state-dir', 'P1', io.home, io.mugendaiHome ? (io.home ? 'writable: ' : 'not writable: ') + io.mugendaiHome : '~/.mugendai not writable');

  for (const p of dsh.profiles) {
    if (p.unreadable) {
      add('profile-manifest:' + p.name, 'P1', false, 'package.json is missing or not valid JSON; the profile cannot be inspected');
      continue;
    }
    const missing = p.localSpecs.filter((s) => !s.exists);
    add('local-dep:' + p.name, missing.length ? 'P0' : 'P2', missing.length === 0,
      missing.length ? missing.map((s) => s.dep + ' -> ' + s.spec).join('; ') : (p.localSpecs.length ? 'all file: deps resolvable' : 'no file: deps'));
  }
  add('session-format', 'P2', !(dsh.sessions.byExt['.jsonl.zstd'] > 0),
    dsh.sessions.byExt['.jsonl.zstd'] ? 'zstd-compressed sessions (not grep-able): ' + dsh.sessions.byExt['.jsonl.zstd'] : 'plain session files or none');
  add('profile-baks', 'P2', dsh.profileBaks.length === 0, dsh.profileBaks.length ? dsh.profileBaks.slice(0, 5).join(', ') : 'none');
  const knownVersions = dsh.profiles.filter((p) => p.dshVersion).length;
  const detected = [...new Set(dsh.profiles.filter((p) => p.dshVersion).map((p) => p.dshVersion + ' via ' + (p.dshVersionSource || 'unknown source')))];
  const envVersion = cleanVersion(process.env.MUGENDAI_DSH_VERSION);
  const hostFallback = knownVersions > 0 ? null
    : (envVersion ? { version: envVersion, source: 'env:MUGENDAI_DSH_VERSION' } : await readRuntimeVersion(dsh.home));
  add('dsh-version', 'P3', knownVersions > 0 || !!hostFallback,
    knownVersions > 0
      ? 'detected: ' + detected.join(', ')
      : hostFallback
        ? 'detected: ' + hostFallback.version + ' via ' + hostFallback.source
        : 'unknown — checked profiles/*/node_modules/@deepseek-ai/dsh{,-app-boot}/package.json and DSH_HOME/dsh-runtimes/*/runtime.json; set MUGENDAI_DSH_VERSION to override');

  const bundles = dsh.profiles.flatMap((p) => p.bundles);
  // A deterministic fingerprint is useful for comparing hosts, but it is also a
  // stable identifier; a salt makes it comparable only with the same salt.
  const fpSalt = process.env.MUGENDAI_FINGERPRINT_SALT || '';
  const fp = sha(fpSalt + JSON.stringify({
    platform: process.platform, arch: process.arch,
    node: process.version.split('.')[0],
    dshVersions: [...dsh.profiles.map((p) => p.dshVersion || '?'), ...(hostFallback ? [hostFallback.version] : [])].sort(),
    bundles: [...new Set(bundles)].sort(),
  }), 16);

  const p0 = checks.filter((c) => !c.ok && c.level === 'P0');
  const soft = checks.filter((c) => !c.ok && c.level !== 'P0');
  return {
    schema: SCHEMA,
    generatedAt: new Date().toISOString(),
    host: {
      platform: process.platform, release: os.release(), arch: process.arch,
      node: process.version, cpus: os.cpus().length,
      memGB: Math.round(os.totalmem() / 1073741824),
    },
    cwd,
    dsh,
    io,
    checks,
    fingerprint: fp,
    exit: p0.length ? 1 : (soft.length ? 2 : 0),
  };
}

export function redact(report) {
  const home = os.homedir();
  const dshHome = report.dsh?.home || path.join(home, '.dsh');
  // Dependency specs are known verbatim, so scrub them whole before the generic
  // drive-letter pattern: that pattern stops at the first space and would leave
  // the tail of a spaced path in the output.
  const specs = [];
  for (const profile of report.dsh?.profiles || []) {
    for (const spec of profile.localSpecs || []) {
      if (typeof spec.spec !== 'string' || !spec.spec) continue;
      specs.push(spec.spec);
      specs.push(spec.spec.replace(/^(file|link):/, ''));
    }
  }
  // Known paths are replaced whole, longest first, only at a path-component
  // boundary: a home directory matches itself and its children (home/x) but
  // not a sibling directory whose name merely starts with the same letters.
  const replacePath = (text, value, token) => {
    if (!value) return text;
    let out = '';
    let at = 0;
    for (;;) {
      const found = text.indexOf(value, at);
      if (found < 0) { out += text.slice(at); break; }
      const after = text[found + value.length];
      const whole = after === undefined || !/[A-Za-z0-9_.-]/.test(after);
      out += text.slice(at, found) + (whole ? token : value);
      at = found + value.length;
    }
    return out;
  };
  const known = [{ value: dshHome, token: '\x00D\x00' }, { value: home, token: '\x00H\x00' }].filter((k) => typeof k.value === 'string' && k.value);
  for (const spec of specs) known.push({ value: spec, token: '\x00P' + sha(spec, 6) + '\x00' });
  known.sort((a, b) => b.value.length - a.value.length);
  const repl = (s) => {
    if (typeof s !== 'string') return s;

    // A path may contain spaces or characters like ~ < >. Once a drive, UNC,
    // file URL or POSIX path starts, scrub through to a quote, newline or a
    // protected token instead of stopping at the first space. The lookbehind
    // boundaries exclude word chars (relative fragments), dot (./ ../), slash
    // (URL scheme), ~, NUL and (for // paths) are applied after URL masking.
    const scrubPaths = (text) => {
      let v = text;
      v = v.replace(/\bfile:\/\/[^\n\r"'\x00]*/gi, (m) => '<path:' + sha(m, 6) + '>');
      v = v.replace(/(?<![A-Za-z0-9_~\x00])\\\\[^\n\r"'\x00]*/g, (m) => '<path:' + sha(m, 6) + '>');
      v = v.replace(/[A-Za-z]:\\[^\n\r"'\x00]*/g, (m) => '<path:' + sha(m, 6) + '>');
      v = v.replace(/\/(?:home|Users)\/[^\n\r"'\x00]*/g, (m) => '<path:' + sha(m, 6) + '>');
      // //server is a UNC spelling; after http(s) URLs are masked, any
      // remaining // (including smb://) is treated as one too.
      v = v.replace(/(?<![A-Za-z0-9_~/\x00])\/\/[^\s"'\n\r\x00][^\n\r"'\x00]*/g, (m) => '<path:' + sha(m, 6) + '>');
      // A lone backslash root (\Windows\...) is absolute too, after the drive form.
      v = v.replace(/(?<![A-Za-z0-9_~\x00])\\(?!\\)[^\n\r"'\x00]*/g, (m) => '<path:' + sha(m, 6) + '>');
      // Any other absolute POSIX path: punctuation boundary, but not a word
      // character, dot, slash, ~ or NUL.
      v = v.replace(/(?<![A-Za-z0-9_.~/\x00])\/(?![/"'])[^\n\r"'\x00]*/g, (m) => '<path:' + sha(m, 6) + '>');
      return v;
    };

    // Plain URLs must survive the scrubbers, but a path inside a URL still
    // has to be scrubbed. Mask http(s) URLs BEFORE the remaining known paths
    // are replaced: a home token inserted inside a URL would stop the URL
    // match at its NUL. A URL path can contain spaces, so after the host take
    // everything from the first slash up to a quote/newline or the next URL.
    const saved = [];
    const protect = (m) => { saved.push(m); return '\x00' + saved.length + '\x00'; };
    // Placeholders and the scheme guard must not collide with input text, a
    // known value, or the NUL tokens: grow the mark until it is absent from both.
    let mark = '\uE000MGD';
    while (s.includes(mark) || known.some((k) => k.value.includes(mark))) mark += 'x';
    const guardMark = mark + 'G';
    // A known path can itself contain a URL terminator (a quote or a newline).
    // The URL match would end there and leak the rest of the value, so swap such
    // values for a safe placeholder first: the URL match still spans the whole
    // path, the first scrub still sees a non-word boundary for its suffix, and
    // the known loop turns the restored value into its token later.
    const broken = [];
    for (const { value, token } of known) {
      if (/[\n\r"']/.test(value)) broken.push({ value, token, ph: mark + broken.length + '\uE001' });
    }
    // Replace known values only outside the current placeholders: a short known
    // spec (e.g. "0") must not match inside mark + index + \uE001.
    const mapOutsideBroken = (text, fn) => {
      if (!broken.length) return fn(text);
      let out = '', at = 0;
      for (;;) {
        let hit = -1, ph = '';
        for (const b of broken) {
          const i = text.indexOf(b.ph, at);
          if (i >= 0 && (hit < 0 || i < hit)) { hit = i; ph = b.ph; }
        }
        if (hit < 0) return out + fn(text.slice(at));
        out += fn(text.slice(at, hit)) + ph;
        at = hit + ph.length;
      }
    };
    const tokenizeKnown = (text, list = known) => mapOutsideBroken(text, (seg) => {
      for (const { value, token } of list) seg = replacePath(seg, value, token);
      return seg;
    });
    const specKnown = known.filter((k) => k.token.startsWith('\x00P'));
    const allTokenRe = /\x00(?:D|H|P[0-9a-f]{6})\x00/g;
    const specTokenRe = /\x00P[0-9a-f]{6}\x00/g;
    const scrubAroundTokens = (text, tokenRe = allTokenRe, continuation = false) => {
      // A token ends in NUL, which the path-start lookbehinds deliberately
      // exclude. Split at tokens and scrub each other segment, so a path suffix
      // right after a token is still scrubbed. In the URL callback the text
      // after a token is the rest of the same URL path: scrub it as a path even
      // when it does not start with a path character (e.g. a space).
      let out = '', at = 0, m, after = false;
      tokenRe.lastIndex = 0;
      while ((m = tokenRe.exec(text))) {
        let seg = text.slice(at, m.index);
        const cleaned = scrubPaths(seg);
        seg = (after && continuation && seg && cleaned === seg) ? '<path:' + sha(seg, 6) + '>' : cleaned;
        out += seg + m[0];
        at = m.index + m[0].length;
        after = true;
      }
      let seg = text.slice(at);
      const cleaned = scrubPaths(seg);
      seg = (after && continuation && seg && cleaned === seg) ? '<path:' + sha(seg, 6) + '>' : cleaned;
      return out + seg;
    };
    let t = s;
    for (const { value, ph } of broken) t = replacePath(t, value, ph);
    t = t.replace(/https?:\/\/[^\s"'\x00\/]+(?:\/(?:(?!\s+https?:\/\/)[^\n\r"'\x00])*)?/gi, (url) => {
      // Known local specs go in BEFORE the scrubbers: a spec such as
      // file:../X/home/pkg would have its /home/ suffix masked first and could
      // never match whole. Home and dshHome stay after scrubPaths so a home
      // path in a URL query is still scrubbed as one path.
      let u = tokenizeKnown(url, specKnown);
      const guarded = u.replace(/:\/\//, guardMark);
      u = scrubAroundTokens(guarded, allTokenRe, true);
      for (const { value, ph } of broken) u = u.replaceAll(ph, value);
      u = tokenizeKnown(u);
      u = scrubAroundTokens(u, specTokenRe);
      return protect(u.replaceAll(guardMark, '://'));
    });
    // When a placeholder replaced the scheme's own // the URL is no longer
    // matched above. If this string does contain a placeholder, protect the
    // ordinary known values first, then scrub while the placeholder still ends
    // in a non-word character; finally restore and tokenize the broken values.
    // Without a placeholder the normal known loop below keeps home children
    // in their ~-relative form and leaves every known spec whole.
    if (broken.some(({ ph }) => t.includes(ph))) {
      t = tokenizeKnown(t);
      t = scrubAroundTokens(t, specTokenRe);
    }
    for (const { value, ph } of broken) t = t.replaceAll(ph, value);

    t = tokenizeKnown(t);
    t = scrubAroundTokens(t, specTokenRe);

    t = t.replace(/\x00(\d+)\x00/g, (_, i) => saved[Number(i) - 1]);
    return t.replace(/\x00D\x00/g, '<dsh>').replace(/\x00H\x00/g, '~').replace(/\x00P([0-9a-f]{6})\x00/g, '<path:$1>');
  };

  return {
    schema: report.schema,
    generatedAt: report.generatedAt,
    host: report.host,
    fingerprint: report.fingerprint,
    dsh: {
      found: report.dsh?.found,
      profiles: (report.dsh?.profiles || []).map((p) => ({
        name: repl(p.name), dshVersion: repl(p.dshVersion), dshVersionSource: repl(p.dshVersionSource || null), depCount: p.depCount,
        installed: p.installed, bundleCount: p.bundleCount,
        // Bundle names are the first thing a conflict report needs; dropping
        // them made the export useless for the case it exists for. Each name is
        // scrubbed like any other string.
        bundles: (p.bundles || []).map((b) => repl(b)),
        localDepsMissing: (p.localSpecs || []).filter((s) => !s.exists).length,
      })),
      sessions: report.dsh?.sessions,
      skills: (report.dsh?.skills || []).length,
      workspaceCount: report.dsh?.workspaceCount,
    },
    io: { tmp: report.io?.tmp, home: report.io?.home, encoding: report.io?.encoding },
    checks: (report.checks || []).map((c) => ({ ...c, detail: repl(c.detail) })),
    exit: report.exit,
  };
}
