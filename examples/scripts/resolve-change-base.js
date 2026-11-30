#!/usr/bin/env node
'use strict';

const { appendBashExports, cli, tryRun } = require('./lib/process');

function git(args, cwd) {
  return tryRun('git', args, { cwd });
}

function resolveBase(env = process.env, cwd = process.cwd()) {
  let candidate = '';
  if (env.CIRCLE_BRANCH === 'main') {
    candidate = env.LAST_REVISION || '';
    if (!/^[a-f0-9]{40}$/.test(candidate)) {
      candidate = env.CIRCLE_COMPARE_URL?.match(/\/compare\/([a-f0-9]{7,40})\.\.\./)?.[1] || '';
    }
  } else {
    git(['fetch', '--quiet', '--depth=100', 'origin', '+refs/heads/main:refs/remotes/origin/main'], cwd);
    const mergeBase = git(['merge-base', 'origin/main', 'HEAD'], cwd);
    candidate = mergeBase.status === 0 ? mergeBase.stdout.trim() : '';
  }

  const resolved = candidate && /^[a-f0-9]{7,40}$/.test(candidate)
    ? git(['rev-parse', '--verify', '--quiet', `${candidate}^{commit}`], cwd)
    : { status: 1, stdout: '' };
  if (resolved.status === 0 && /^[a-f0-9]{40}$/.test(resolved.stdout.trim())) {
    return { valid: true, base: resolved.stdout.trim() };
  }
  const head = env.CIRCLE_SHA1 || '';
  if (!/^[a-f0-9]{40}$/.test(head)) throw new Error('CIRCLE_SHA1 must be a full 40-character commit SHA.');
  return { valid: false, base: head };
}

function run(env = process.env, cwd = process.cwd()) {
  const result = resolveBase(env, cwd);
  appendBashExports(env.BASH_ENV, {
    BASE_VALID: result.valid ? 'true' : 'false',
    PATH_FILTERING_BASE: result.base,
  });
  if (!result.valid) process.stdout.write('No safe comparison base is available. Testing every service.\n');
}

if (require.main === module) cli(() => run());

module.exports = { resolveBase, run };
