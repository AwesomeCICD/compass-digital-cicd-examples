#!/usr/bin/env node
'use strict';

const { isDeepStrictEqual } = require('node:util');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { argumentError, aws, cli, output, run, tryRun } = require('./lib/process');

const root = path.resolve(__dirname, '..');
const functions = ['web', 'order-created', 'order-fulfilled'];
const emptyRouting = { AdditionalVersionWeights: {} };

function functionName(kind, environment, env = process.env) {
  const overrideName = {
    web: 'LAMBDA_WEB_FUNCTION_NAME',
    'order-created': 'LAMBDA_ORDER_CREATED_FUNCTION_NAME',
    'order-fulfilled': 'LAMBDA_ORDER_FULFILLED_FUNCTION_NAME',
  }[kind];
  const override = overrideName ? env[overrideName] : '';
  return override || `${env.LAMBDA_FUNCTION_PREFIX || 'orders-api'}-${environment}-${kind}`;
}

function validateVersion(version) {
  if (!/^[0-9a-f]{40}$/.test(version || '')) throw argumentError('A full 40-character commit SHA is required.');
}

function functionVersionFor(name, version) {
  return output('aws', [
    'lambda', 'list-versions-by-function', '--function-name', name,
    '--query', `Versions[?Description=='${version}'].Version | [-1]`, '--output', 'text',
  ]).trim();
}

function readAlias(name, alias = process.env.LAMBDA_ALIAS_NAME || 'live') {
  const result = tryRun('aws', ['lambda', 'get-alias', '--function-name', name, '--name', alias, '--output', 'json']);
  if (result.status === 0) return JSON.parse(result.stdout);
  const message = `${result.stderr || ''}${result.stdout || ''}`;
  if (message.includes('ResourceNotFoundException')) return null;
  throw new Error(message.trim() || `Could not read Lambda alias ${name}:${alias}.`);
}

function setAlias(name, version, routing = emptyRouting, alias = process.env.LAMBDA_ALIAS_NAME || 'live') {
  const live = readAlias(name, alias);
  const action = live === null ? 'create-alias' : 'update-alias';
  aws([
    'lambda', action, '--function-name', name, '--name', alias,
    '--function-version', version, '--routing-config', JSON.stringify(routing),
  ]);
}

function aliasState(name, alias) {
  const live = readAlias(name, alias);
  if (live === null) return { state: 'missing' };
  return {
    state: 'present',
    FunctionVersion: live.FunctionVersion,
    RoutingConfig: live.RoutingConfig || emptyRouting,
  };
}

function namesFor(environment, env = process.env) {
  return functions.map((kind) => ({ kind, name: functionName(kind, environment, env) }));
}

function saveSnapshot(file, environment, alias, env = process.env) {
  const snapshot = {};
  for (const { name } of namesFor(environment, env)) snapshot[name] = aliasState(name, alias);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const pending = `${file}.new`;
  fs.writeFileSync(pending, `${JSON.stringify(snapshot, null, 2)}\n`);
  fs.renameSync(pending, file);
  return snapshot;
}

function readSnapshot(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function restoreSnapshot(file, environment, alias, env = process.env) {
  const snapshot = readSnapshot(file);
  for (const { name } of namesFor(environment, env)) {
    const state = snapshot[name]?.state;
    if (state === 'missing') {
      if (readAlias(name, alias) !== null) aws(['lambda', 'delete-alias', '--function-name', name, '--name', alias]);
    } else if (state === 'present') {
      setAlias(name, snapshot[name].FunctionVersion, snapshot[name].RoutingConfig, alias);
    } else {
      throw new Error(`Alias snapshot has no saved state for ${name}.`);
    }
  }
  process.stdout.write(`Restored Lambda aliases from ${file}.\n`);
}

function assertSnapshotCurrent(file, environment, alias, env = process.env) {
  const expected = readSnapshot(`${file}.expected`);
  for (const { name } of namesFor(environment, env)) {
    if (!isDeepStrictEqual(aliasState(name, alias), expected[name])) {
      throw new Error(`${name}:${alias} changed after the canary. Start a new release.`);
    }
  }
}

function assertNoWeightedAliases(environment, alias, env = process.env) {
  for (const { name } of namesFor(environment, env)) {
    const live = readAlias(name, alias);
    const weights = live?.RoutingConfig?.AdditionalVersionWeights || {};
    if (Object.keys(weights).length > 0) {
      throw new Error(`${name}:${alias} already has a canary. Finish or roll it back first.`);
    }
  }
}

function withRestore(file, environment, alias, work, env = process.env) {
  try {
    return work();
  } catch (error) {
    if (fs.existsSync(file)) {
      process.stderr.write('Alias update failed. Restoring the saved group state.\n');
      try {
        restoreSnapshot(file, environment, alias, env);
      } catch {
        process.stderr.write('Automatic alias restore failed; run the Deploys rollback pipeline.\n');
      }
    }
    throw error;
  }
}

function publishVersion(name, s3Key, expectedSha, version) {
  const existing = functionVersionFor(name, version);
  if (existing && existing !== 'None') {
    process.stdout.write(`${name}: already published as Lambda version ${existing}.\n`);
    return;
  }
  aws(['lambda', 'update-function-code', '--function-name', name, '--s3-bucket', process.env.LAMBDA_ARTIFACT_BUCKET, '--s3-key', s3Key]);
  aws(['lambda', 'wait', 'function-updated', '--function-name', name]);
  const result = output('aws', [
    'lambda', 'publish-version', '--function-name', name,
    '--description', version, '--code-sha256', expectedSha,
    '--query', '[Version,CodeSha256]', '--output', 'text',
  ]).trim().split(/\s+/);
  const [publishedVersion, actualSha] = result;
  if (actualSha !== expectedSha) throw new Error(`Published code hash does not match the immutable S3 artifact for ${name}.`);
  process.stdout.write(`${name}: published Lambda version ${publishedVersion}.\n`);
}

function publishGroup(environment, version, alias, env = process.env) {
  if (!env.LAMBDA_ARTIFACT_BUCKET) throw new Error('Set LAMBDA_ARTIFACT_BUCKET.');
  validateVersion(version);
  const key = `orders-api/${version}.zip`;
  const expectedSha = output('aws', [
    's3api', 'head-object', '--bucket', env.LAMBDA_ARTIFACT_BUCKET, '--key', key,
    '--query', 'Metadata.sha256', '--output', 'text',
  ]).trim();
  if (!expectedSha || expectedSha === 'None') throw new Error(`Missing artifact metadata for ${key}.`);
  for (const { name } of namesFor(environment, env)) publishVersion(name, key, expectedSha, version);
}

function checkCandidateWeb(environment, version, env = process.env) {
  const web = functionName('web', environment, env);
  const candidate = functionVersionFor(web, version);
  if (!candidate || candidate === 'None') throw new Error(`No published Lambda version for ${web} at ${version}.`);
  const event = env.LAMBDA_HEALTH_EVENT || path.join(root, 'services/orders-api/health-event.json');
  run(process.execPath, [path.join(root, 'checks/invoke-web-candidate.js'), web, candidate, event], { cwd: root });
}

function moveGroup(environment, version, alias, env = process.env) {
  for (const { name } of namesFor(environment, env)) {
    const target = functionVersionFor(name, version);
    if (!target || target === 'None') throw new Error(`No published Lambda version for ${name} at ${version}.`);
    setAlias(name, target, emptyRouting, alias);
    process.stdout.write(`${name}:${alias} -> ${target}.\n`);
  }
}

function verifyCanaryStillActive(file, environment, version, alias, env = process.env) {
  const snapshot = readSnapshot(file);
  for (const { kind, name } of namesFor(environment, env)) {
    const previous = snapshot[name]?.FunctionVersion;
    if (!previous) throw new Error(`Alias snapshot has no previous version for ${name}.`);
    const live = readAlias(name, alias);
    if (live === null) throw new Error(`Lambda alias ${name}:${alias} is missing.`);
    const target = functionVersionFor(name, version);
    const weights = live.RoutingConfig?.AdditionalVersionWeights || {};
    if (kind === 'web' && target !== previous) {
      if (live.FunctionVersion !== previous || Number(weights[target] || 0) <= 0) {
        throw new Error(`${name}:${alias} no longer routes the approved canary.`);
      }
    } else if (live.FunctionVersion !== previous || Object.keys(weights).length > 0) {
      throw new Error(`${name}:${alias} changed after the canary.`);
    }
  }
}

function statusGroup(environment, alias, env = process.env) {
  for (const { name } of namesFor(environment, env)) {
    const result = output('aws', [
      'lambda', 'get-function-configuration', '--function-name', `${name}:${alias}`,
      '--query', '[FunctionName,Version,Description,CodeSha256]', '--output', 'text',
    ]);
    process.stdout.write(result);
  }
}

function runLambda(argv = process.argv.slice(2), env = process.env) {
  const [action = '', environment = '', version = '', percentText = '10'] = argv;
  const defaultSnapshot = path.join(env.TMPDIR || os.tmpdir(), `orders-api-${environment || 'unknown'}-aliases.json`);
  let snapshotFile = argv[4] || env.LAMBDA_SNAPSHOT_FILE || defaultSnapshot;
  const alias = env.LAMBDA_ALIAS_NAME || 'live';
  if (!environment) {
    throw argumentError('Usage: node scripts/lambda-group.js <deploy|canary|promote|rollback|restore|status> <environment> [version] [percent] [snapshot-file]');
  }

  switch (action) {
    case 'deploy':
      validateVersion(version);
      saveSnapshot(snapshotFile, environment, alias, env);
      return withRestore(snapshotFile, environment, alias, () => {
        publishGroup(environment, version, alias, env);
        checkCandidateWeb(environment, version, env);
        moveGroup(environment, version, alias, env);
      }, env);
    case 'canary': {
      validateVersion(version);
      const percent = Number(percentText);
      if (!/^[1-9][0-9]?$/.test(percentText) || percent >= 100) {
        throw argumentError('Canary percentage must be an integer from 1 through 99.');
      }
      saveSnapshot(snapshotFile, environment, alias, env);
      assertNoWeightedAliases(environment, alias, env);
      return withRestore(snapshotFile, environment, alias, () => {
        publishGroup(environment, version, alias, env);
        checkCandidateWeb(environment, version, env);
        const web = functionName('web', environment, env);
        const oldVersion = readAlias(web, alias)?.FunctionVersion || 'none';
        const newVersion = functionVersionFor(web, version);
        if (oldVersion === 'none') throw new Error('Bootstrap the live aliases before a production canary.');
        if (oldVersion === newVersion) {
          process.stdout.write(`web already points to ${version}; no traffic shift is needed.\n`);
        } else {
          const weight = (percent / 100).toFixed(2);
          setAlias(web, oldVersion, { AdditionalVersionWeights: { [newVersion]: Number(weight) } }, alias);
          process.stdout.write(`web: ${percent}% to ${version}; both async aliases remain pinned.\n`);
        }
        saveSnapshot(`${snapshotFile}.expected`, environment, alias, env);
      }, env);
    }
    case 'promote':
      validateVersion(version);
      if (!fs.existsSync(snapshotFile)) throw new Error(`Missing Lambda alias snapshot: ${snapshotFile}`);
      assertSnapshotCurrent(snapshotFile, environment, alias, env);
      verifyCanaryStillActive(snapshotFile, environment, version, alias, env);
      return withRestore(snapshotFile, environment, alias, () => moveGroup(environment, version, alias, env), env);
    case 'rollback':
      validateVersion(version);
      saveSnapshot(snapshotFile, environment, alias, env);
      return withRestore(snapshotFile, environment, alias, () => moveGroup(environment, version, alias, env), env);
    case 'restore': {
      const suppliedSnapshot = argv[3];
      if (!suppliedSnapshot || !fs.existsSync(suppliedSnapshot)) {
        throw argumentError('Usage: node scripts/lambda-group.js restore <environment> <version> <snapshot-file>');
      }
      snapshotFile = suppliedSnapshot;
      assertSnapshotCurrent(snapshotFile, environment, alias, env);
      return restoreSnapshot(snapshotFile, environment, alias, env);
    }
    case 'status':
      return statusGroup(environment, alias, env);
    default:
      throw argumentError(`Unknown action: ${action}`);
  }
}

if (require.main === module) cli(() => runLambda());

module.exports = {
  aliasState,
  assertNoWeightedAliases,
  functionName,
  functionVersionFor,
  readAlias,
  restoreSnapshot,
  runLambda,
  saveSnapshot,
  setAlias,
  verifyCanaryStillActive,
};
