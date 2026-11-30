#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { argumentError, aws, cli } = require('../scripts/lib/process');

function invokeCandidate(functionName, version, eventFile) {
  if (!functionName || !/^[1-9][0-9]*$/.test(version || '') || !eventFile || !fs.existsSync(eventFile)) {
    throw argumentError('Usage: node checks/invoke-web-candidate.js FUNCTION_NAME NUMBERED_VERSION HEALTH_EVENT.json');
  }
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'lambda-candidate-'));
  const payloadFile = path.join(stage, 'payload.json');
  try {
    const result = aws([
      'lambda', 'invoke', '--function-name', functionName, '--qualifier', version,
      '--cli-binary-format', 'raw-in-base64-out', '--payload', `fileb://${eventFile}`,
      '--output', 'json', payloadFile,
    ]);
    const invoke = JSON.parse(result);
    if (invoke.StatusCode !== 200 || invoke.FunctionError != null || String(invoke.ExecutedVersion) !== version) {
      throw new Error(`Lambda failed to invoke candidate version ${version} successfully.`);
    }
    const payload = JSON.parse(fs.readFileSync(payloadFile, 'utf8'));
    if (typeof payload.statusCode !== 'number' || payload.statusCode < 200 || payload.statusCode >= 300) {
      throw new Error('The candidate did not return a 2xx application response.');
    }
    process.stdout.write(`Candidate passed the health check on version ${version}.\n`);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

if (require.main === module) cli(() => invokeCandidate(...process.argv.slice(2)));

module.exports = { invokeCandidate };
