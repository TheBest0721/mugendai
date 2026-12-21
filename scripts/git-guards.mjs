#!/usr/bin/env node
/**
 * git-guards: install, check or remove this repository's git hooks.
 *
 * The hooks live in .githooks/ and are versioned with the repository, but Git
 * only consults them when core.hooksPath points at that directory. Installing
 * therefore changes one local config value for this clone and nothing else.
 *
 * usage:
 *   node scripts/git-guards.mjs install [--force]
 *   node scripts/git-guards.mjs check
 *   node scripts/git-guards.mjs uninstall
 *
 * exit codes: 0 ok, 1 problem, 2 usage
 */
import { chmodSync, existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOKS_DIR = path.join(ROOT, '.githooks');
const HOOKS = ['pre-rebase', 'reference-transaction', 'pre-push'];
const TARGET = '.githooks';

function gitResult(args) {
  try {
    const stdout = execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, stdout: String(stdout).trim(), stderr: '' };
  } catch (error) {
    return { ok: false, stdout: '', stderr: error && error.stderr ? String(error.stderr).trim() : '' };
  }
}

function git(args) {
  const result = gitResult(args);
  return result.ok ? result.stdout : null;
}

function writeFailure(key, result) {
  console.error('git-guards: failed to update ' + key + (result.stderr ? ' — ' + result.stderr : ''));
  process.exit(1);
}

function usage() {
  console.error('usage: node scripts/git-guards.mjs install [--force] | check | uninstall');
  process.exit(2);
}

function hooksPath() {
  return git(['config', '--get', 'core.hooksPath']);
}

function requireWorkTree() {
  if (git(['rev-parse', '--is-inside-work-tree']) !== 'true') {
    console.error('git-guards: not inside a git work tree: ' + ROOT);
    process.exit(1);
  }
}

function missingHooks() {
  return HOOKS.filter((name) => !existsSync(path.join(HOOKS_DIR, name)));
}

function install(force) {
  requireWorkTree();
  const missing = missingHooks();
  if (missing.length > 0) {
    console.error('git-guards: missing hook file(s): ' + missing.join(', '));
    process.exit(1);
  }
  const current = hooksPath();
  if (current && current !== TARGET && !force) {
    console.error('git-guards: core.hooksPath is already "' + current + '"');
    console.error('git-guards: rerun with --force to replace it');
    process.exit(1);
  }
  const write = gitResult(['config', 'core.hooksPath', TARGET]);
  // A failed git config write used to be swallowed and followed by a success
  // line. Verify the value the next process will actually read before claiming
  // the guards are installed.
  if (!write.ok || hooksPath() !== TARGET) writeFailure('core.hooksPath', write);
  for (const name of HOOKS) {
    try {
      chmodSync(path.join(HOOKS_DIR, name), 0o755);
    } catch {
      // Windows has no executable bit; Git for Windows runs the shebang.
    }
  }
  console.log('git-guards: installed core.hooksPath=' + TARGET + ' (' + HOOKS.length + ' hooks)');
}

function check() {
  requireWorkTree();
  const problems = [];
  const current = hooksPath();
  if (current === null) {
    problems.push('core.hooksPath is not set; run: node scripts/git-guards.mjs install');
  } else if (current !== TARGET) {
    problems.push('core.hooksPath is "' + current + '", expected "' + TARGET + '"');
  }
  const missing = missingHooks();
  if (missing.length > 0) problems.push('missing hook file(s): ' + missing.join(', '));
  if (process.platform !== 'win32') {
    for (const name of HOOKS) {
      const file = path.join(HOOKS_DIR, name);
      if (!existsSync(file)) continue;
      if ((statSync(file).mode & 0o111) === 0) problems.push('.githooks/' + name + ' is not executable');
    }
  }
  if (problems.length > 0) {
    for (const problem of problems) console.error('git-guards: ' + problem);
    process.exit(1);
  }
  console.log('git-guards: OK, core.hooksPath=' + TARGET + ', ' + HOOKS.length + ' hooks present');
}

function uninstall() {
  requireWorkTree();
  const current = hooksPath();
  if (current !== TARGET) {
    console.log('git-guards: nothing to remove (core.hooksPath is ' + (current === null ? 'unset' : '"' + current + '"') + ')');
    return;
  }
  const write = gitResult(['config', '--unset', 'core.hooksPath']);
  if (!write.ok || hooksPath() !== null) writeFailure('core.hooksPath', write);
  console.log('git-guards: removed core.hooksPath; hooks are no longer active in this clone');
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'install') install(rest.includes('--force'));
else if (command === 'check') check();
else if (command === 'uninstall') uninstall();
else usage();
