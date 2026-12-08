import path from 'node:path';
import { readFileSync } from 'node:fs';
import { detectDshConflicts } from './lib.mjs';

const args = process.argv.slice(2);
const homeIndex = args.indexOf('--home');
const homeArg = homeIndex >= 0 && args[homeIndex + 1] ? args[homeIndex + 1] : null;
const home = homeArg ? path.resolve(homeArg) : undefined;
const redactHome = args.includes('--redact');
const version = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
// Evidence must name a command the reader can re-run: the adapter path is documented as
// relative to the package root, and the home is echoed exactly as given (or the env default).
// --redact replaces it with a placeholder, because an exported report must not carry
// an absolute path (METHODOLOGY section 3, step 7).
const command = 'node adapters/dsh/probe.mjs --home ' + (redactHome ? '<DSH_HOME>' : (homeArg || '$DSH_HOME'));
const report = await detectDshConflicts(home, { sampledAt: new Date().toISOString(), version, command });
console.log(JSON.stringify(report, null, 2));
