import path from 'node:path';
import { readFileSync } from 'node:fs';
import { detectDshConflicts } from './lib.mjs';

const args = process.argv.slice(2);
const homeIndex = args.indexOf('--home');
if (homeIndex >= 0) {
  const given = args[homeIndex + 1];
  if (!given || given.startsWith('-')) { console.error('mugendai: --home needs a directory'); process.exit(64); }
}
const homeArg = homeIndex >= 0 ? args[homeIndex + 1] : null;
const home = homeArg ? path.resolve(homeArg) : undefined;
const redactHome = args.includes('--redact');

// A --patch overlay belongs to one invocation, so the host cannot tell us about it
// afterwards: the caller passes the same files it passes to dsh. Repeatable.
const patches = [];
for (let index = 0; index < args.length; index++) {
  if (args[index] !== '--patch') continue;
  const file = args[index + 1];
  if (!file) { console.error('mugendai: --patch needs a file'); process.exit(64); }
  let raw;
  try { raw = readFileSync(file); } catch { console.error('mugendai: cannot read --patch file: ' + file); process.exit(64); }
  // Keep the raw bytes for file-hash evidence; text is only for row counting.
  patches.push({ file, text: raw.toString('utf8'), raw });
}

const version = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
// Evidence must name a command the reader can re-run: the adapter path is documented as
// relative to the package root, and the home is echoed exactly as given (or the env default).
// --redact replaces the paths with placeholders, because an exported report must not carry
// an absolute path (METHODOLOGY section 3, step 7).
// Quote arguments that would otherwise split when the recorded command is re-run.
const quoteArg = (s) => /[\s"]/.test(s) ? '"' + s.replace(/"/g, '\\"') + '"' : s;
const patchFlags = patches.map((patch) => ' --patch ' + (redactHome ? '<PATCH>' : quoteArg(patch.file))).join('');
const command = 'node adapters/dsh/probe.mjs --home ' + (redactHome ? '<DSH_HOME>' : quoteArg(homeArg || '$DSH_HOME')) + patchFlags;
const report = await detectDshConflicts(home, { sampledAt: new Date().toISOString(), version, command, patches, redact: redactHome });
console.log(JSON.stringify(report, null, 2));
