// Tests are not shipped in the package (test/pack-install.test.mjs enforces
// that). Without this guard, npm test in an installed package ran zero tests and
// exited 0, which reads as a pass. Fail loudly instead.
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (!existsSync(path.join(ROOT, 'test'))) {
  console.error('mugendai: tests are not shipped in the package; run them from a checkout');
  process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', 'test/*.test.mjs'], { cwd: ROOT, stdio: 'inherit' });
process.exit(result.status === null ? 1 : result.status);
