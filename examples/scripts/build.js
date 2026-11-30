#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { argumentError, cli, run, tryRun } = require('./lib/process');

const root = path.resolve(__dirname, '..');

function validateVersion(component, version) {
  if (component !== 'orders-api' || !/^[0-9a-f]{40}$/.test(version || '')) {
    throw argumentError('Usage: node scripts/build.js orders-api <40-character-commit-sha>');
  }
}

function metadata(bucket, key) {
  const result = tryRun('aws', [
    's3api', 'head-object', '--bucket', bucket, '--key', key,
    '--query', 'Metadata.sha256', '--output', 'text',
  ]);
  return result.status === 0 ? result.stdout.trim() : null;
}

function buildArtifact(component, version, env = process.env) {
  validateVersion(component, version);
  if (!env.LAMBDA_ARTIFACT_BUCKET) throw new Error('Set LAMBDA_ARTIFACT_BUCKET to the target S3 bucket.');
  if (!env.AWS_REGION) throw new Error('Set AWS_REGION.');

  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'orders-api-build-'));
  const zipFile = path.join(stage, 'orders-api.zip');
  const source = path.join(root, 'services/orders-api/src');
  try {
    run('python3', [path.join(__dirname, 'lib/lambda-zip.py'), source, version, zipFile], { cwd: root });
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(zipFile)).digest('base64');
    const key = `orders-api/${version}.zip`;
    const existing = metadata(env.LAMBDA_ARTIFACT_BUCKET, key);
    if (existing !== null) {
      if (existing !== sha256) throw new Error(`Refusing to replace immutable artifact s3://${env.LAMBDA_ARTIFACT_BUCKET}/${key}.`);
      process.stdout.write(`Reusing immutable artifact s3://${env.LAMBDA_ARTIFACT_BUCKET}/${key}.\n`);
      return { bucket: env.LAMBDA_ARTIFACT_BUCKET, key, sha256, reused: true };
    }

    const upload = tryRun('aws', [
      's3api', 'put-object',
      '--bucket', env.LAMBDA_ARTIFACT_BUCKET,
      '--key', key,
      '--body', zipFile,
      '--metadata', `sha256=${sha256}`,
      '--if-none-match', '*',
    ]);
    if (upload.status !== 0 && metadata(env.LAMBDA_ARTIFACT_BUCKET, key) !== sha256) {
      throw new Error('Artifact upload failed or an immutable key has different content.');
    }
    process.stdout.write(`Built once: s3://${env.LAMBDA_ARTIFACT_BUCKET}/${key}\n`);
    process.stdout.write(`CodeSha256: ${sha256}\n`);
    return { bucket: env.LAMBDA_ARTIFACT_BUCKET, key, sha256, reused: false };
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

if (require.main === module) {
  cli(() => buildArtifact(process.argv[2] || '', process.argv[3] || ''));
}

module.exports = { buildArtifact };
