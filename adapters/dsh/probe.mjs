import path from 'node:path';
import { detectDshConflicts } from './lib.mjs';

const args = process.argv.slice(2);
const homeIndex = args.indexOf('--home');
const home = homeIndex >= 0 && args[homeIndex + 1] ? path.resolve(args[homeIndex + 1]) : undefined;
const report = await detectDshConflicts(home, { sampledAt: new Date().toISOString(), version: '0.4.0' });
console.log(JSON.stringify(report, null, 2));
