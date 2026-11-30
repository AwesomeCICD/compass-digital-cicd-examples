#!/usr/bin/env node
'use strict';

const { appendBashExports, cli, tryRun } = require('./lib/process');

function exportReleaseSha(version = process.argv[2], env = process.env, cwd = process.cwd()) {
  if (!/^[a-f0-9]{40}$/.test(version || '')) throw new Error('A full 40-character release SHA is required.');
  const found = tryRun('git', ['cat-file', '-e', `${version}^{commit}`], { cwd });
  if (found.status !== 0) {
    const fetched = tryRun('git', ['fetch', '--quiet', 'origin', version], { cwd });
    if (fetched.status !== 0) throw new Error(fetched.stderr.trim() || 'Could not fetch the release commit.');
  }
  appendBashExports(env.BASH_ENV, { CIRCLE_SHA1: version });
}

if (require.main === module) cli(() => exportReleaseSha());

module.exports = { exportReleaseSha };
