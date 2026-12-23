// Manifest loading and structural validation. Zero dependencies.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const MANIFEST_SCHEMA = 'mugendai.manifest/1';
export const LEVELS = ['L0', 'L1', 'L2', 'L3', 'L4'];
const ID_RE = /^[a-z][a-z0-9-]{1,40}$/;

const stripBom = (text) => (text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text);

export async function loadJson(file) {
  try { return JSON.parse(stripBom(await readFile(file, 'utf8'))); } catch { return null; }
}

export function validateManifest(m) {
  const errors = [];
  if (!m || typeof m !== 'object' || Array.isArray(m)) return ['manifest is not an object'];
  if (m.schema !== MANIFEST_SCHEMA) errors.push('schema must be ' + MANIFEST_SCHEMA);
  if (!Array.isArray(m.modules) || m.modules.length === 0) errors.push('modules must be a non-empty array');
  const seen = new Set();
  // A validator must describe a malformed manifest, not throw on its shape:
  // a null module, a number where a path belongs or a non-array `files` used to
  // crash validateManifest and turn a P0 report into an exit-70 traceback.
  for (const mod of Array.isArray(m.modules) ? m.modules : []) {
    if (!mod || typeof mod !== 'object' || Array.isArray(mod)) { errors.push('module must be an object'); continue; }
    const id = mod.id;
    if (typeof id !== 'string' || !id || !ID_RE.test(id)) errors.push('bad module id: ' + JSON.stringify(id));
    if (seen.has(id)) errors.push('duplicate module id: ' + id);
    seen.add(id);
    if (typeof mod.entry !== 'string' || !mod.entry || path.isAbsolute(mod.entry) || mod.entry.split(/[\\/]/).includes('..')) errors.push(id + ': entry must be a relative path inside the project');
    if (mod.files !== undefined && !Array.isArray(mod.files)) errors.push(id + ': files must be an array');
    for (const f of Array.isArray(mod.files) ? mod.files : []) {
      if (typeof f !== 'string' || !f || path.isAbsolute(f) || f.split(/[\\/]/).includes('..')) errors.push(id + ': bad file path ' + JSON.stringify(f));
    }
    if (!LEVELS.includes(mod.evidenceLevel)) errors.push(id + ': evidenceLevel must be one of ' + LEVELS.join('/'));
    const caps = mod.capabilities || {};
    for (const k of Object.keys(caps)) if (!['read', 'write', 'exec', 'net'].includes(k)) errors.push(id + ': unknown capability ' + k);
    for (const k of ['read', 'write', 'exec', 'net']) {
      const v = caps[k];
      if (v !== undefined && (!Array.isArray(v) || v.some((x) => typeof x !== 'string'))) errors.push(id + ': capability ' + k + ' must be a string array');
    }
    if (!Array.isArray(mod.checks) || mod.checks.length === 0) errors.push(id + ': checks must be a non-empty array');
  }
  return errors;
}

export function moduleFiles(mod) {
  const set = new Set([mod.entry, ...(mod.files || [])].filter(Boolean));
  return [...set].sort();
}
