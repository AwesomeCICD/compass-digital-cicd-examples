#!/usr/bin/env node
'use strict';

const path = require('node:path');
const { runInherited } = require('./lib/process');

function evaluateMetric(payload, maximumFailureRate) {
  if (!payload || !Array.isArray(payload.result)) {
    throw new Error('Dynatrace response has no result array.');
  }

  const values = [];
  for (const result of payload.result) {
    for (const series of result.data || []) {
      for (const value of series.values || []) {
        if (typeof value === 'number' && Number.isFinite(value)) values.push(value);
      }
    }
  }

  if (values.length === 0) return 'no-data';
  return values.some((value) => value > maximumFailureRate) ? 'failure' : 'healthy';
}

function evaluatePoll(result, noDataCount, noDataLimit, finalPoll = false) {
  if (result === 'failure' || result === 'error') {
    return { action: 'rollback', noDataCount };
  }
  if (result === 'no-data') {
    const nextCount = noDataCount + 1;
    return {
      action: nextCount >= noDataLimit || finalPoll ? 'rollback' : 'continue',
      noDataCount: nextCount,
    };
  }
  if (result === 'healthy') return { action: 'continue', noDataCount: 0 };
  throw new Error(`Unknown Dynatrace poll result: ${result}`);
}

function envBoolean(name, defaultValue = 'false') {
  const value = (process.env[name] ?? defaultValue).toLowerCase();
  if (['true', '1'].includes(value)) return true;
  if (['false', '0'].includes(value)) return false;
  throw new Error(`${name} must be true, 1, false, or 0. Found '${value}'.`);
}

function positiveInteger(name, defaultValue) {
  const value = Number(process.env[name] ?? defaultValue);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a positive integer.`);
  return value;
}

async function sleep(seconds) {
  let remaining = seconds;
  while (remaining > 0) {
    const interval = Math.min(remaining, 60);
    await new Promise(resolve => setTimeout(resolve, interval * 1000));
    remaining -= interval;
    if (remaining > 0) process.stdout.write(`Bake continues. ${remaining} seconds until the next check.\n`);
  }
}

async function queryDynatrace() {
  const base = process.env.DYNATRACE_BASE_URL;
  const token = process.env.DYNATRACE_API_TOKEN;
  const metric = process.env.DYNATRACE_METRIC_SELECTOR;
  if (!base || !token || !metric) {
    throw new Error('DYNATRACE_BASE_URL, DYNATRACE_API_TOKEN, and DYNATRACE_METRIC_SELECTOR are required when Dynatrace is enabled.');
  }

  const baseUrl = new URL(base);
  const basePath = baseUrl.pathname.replace(/\/+$/, '');
  const url = new URL(`${basePath}/api/v2/metrics/query`, baseUrl.origin);
  url.searchParams.set('metricSelector', metric);
  url.searchParams.set('from', process.env.DYNATRACE_QUERY_FROM || 'now-5m');
  url.searchParams.set('resolution', process.env.DYNATRACE_RESOLUTION || 'Inf');
  if (process.env.DYNATRACE_ENTITY_SELECTOR) {
    url.searchParams.set('entitySelector', process.env.DYNATRACE_ENTITY_SELECTOR);
  }

  const response = await fetch(url, { headers: { Authorization: `Api-Token ${token}` }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Dynatrace query returned HTTP ${response.status}.`);
  return response.json();
}

function rollback(component, environment, version) {
  const root = path.resolve(__dirname, '..');
  let script;
  let args;
  if (component === 'orders-api' && process.env.LAMBDA_SNAPSHOT_FILE) {
    script = path.join(root, 'scripts/lambda-group.js');
    args = [script, 'restore', environment, version, process.env.LAMBDA_SNAPSHOT_FILE];
  } else {
    if (!version) throw new Error('ROLLBACK_VERSION is required to restore this component.');
    script = path.join(root, 'scripts/deploy-component.js');
    args = [script, 'rollback', component, environment, version];
  }
  runInherited(process.execPath, args, { cwd: root });
}

async function runMonitor(checkOnly = false) {
  if (!envBoolean('DYNATRACE_ENABLED')) {
    const bakeSeconds = Number(process.env.DYNATRACE_BAKE_SECONDS || 600);
    if (!Number.isInteger(bakeSeconds) || bakeSeconds < 0) throw new Error('DYNATRACE_BAKE_SECONDS must be zero or greater.');
    if (checkOnly) return 0;
    process.stdout.write(`Dynatrace is disabled. No metric check will run; baking for ${bakeSeconds} seconds.\n`);
    if (bakeSeconds > 0) await sleep(bakeSeconds);
    return 0;
  }

  const component = process.env.COMPONENT_NAME;
  const environment = process.env.DEPLOY_ENVIRONMENT;
  const targetVersion = process.env.DEPLOY_VERSION;
  const rollbackVersion = process.env.ROLLBACK_VERSION;
  if (!component || !environment || !targetVersion) {
    throw new Error('COMPONENT_NAME, DEPLOY_ENVIRONMENT, and DEPLOY_VERSION are required.');
  }

  const threshold = Number(process.env.DYNATRACE_MAX_FAILURE_RATE || 5);
  if (!Number.isFinite(threshold) || threshold < 0) throw new Error('DYNATRACE_MAX_FAILURE_RATE must be a non-negative number.');
  const pollCount = positiveInteger('DYNATRACE_POLL_COUNT', 10);
  const interval = Number(process.env.DYNATRACE_POLL_INTERVAL_SECONDS || 60);
  if (!Number.isInteger(interval) || interval < 0) throw new Error('DYNATRACE_POLL_INTERVAL_SECONDS must be zero or greater.');
  const noDataLimit = positiveInteger('DYNATRACE_NO_DATA_POLL_LIMIT', 3);

  if (!process.env.DYNATRACE_BASE_URL || !process.env.DYNATRACE_API_TOKEN || !process.env.DYNATRACE_METRIC_SELECTOR) {
    throw new Error('Set the Dynatrace URL, token and metric selector before deploying.');
  }
  new URL(process.env.DYNATRACE_BASE_URL);
  if (!process.env.LAMBDA_SNAPSHOT_FILE && !/^[0-9a-f]{40}$/.test(rollbackVersion || '')) {
    throw new Error('Set a known previous production version before enabling automatic rollback.');
  }
  if (checkOnly) return 0;

  let noDataCount = 0;
  for (let poll = 1; poll <= pollCount; poll += 1) {
    let result;
    try {
      result = evaluateMetric(await queryDynatrace(), threshold);
    } catch (error) {
      process.stderr.write(`Metric query failed: ${error.message}\n`);
      result = 'error';
    }
    process.stdout.write(`Dynatrace poll ${poll}/${pollCount}: ${result}.\n`);
    const decision = evaluatePoll(result, noDataCount, noDataLimit, poll === pollCount);
    noDataCount = decision.noDataCount;
    if (decision.action === 'rollback') {
      process.stderr.write(`Validation failed (${result}). Restoring ${component}.\n`);
      rollback(component, environment, rollbackVersion);
      return 1;
    }
    if (poll < pollCount && interval > 0) await sleep(interval);
  }
  process.stdout.write(`Dynatrace bake passed for ${component} ${targetVersion}.\n`);
  return 0;
}

async function runCommand(mode = process.argv[2]) {
  if (mode === '--check-production' && process.env.DEPLOY_ENVIRONMENT !== 'production') return 0;
  if (mode === '--bake-if-production' && process.env.DEPLOY_ENVIRONMENT !== 'production') {
    process.stdout.write('Dynatrace monitoring applies to production releases only.\n');
    return 0;
  }
  return runMonitor(mode === '--check' || mode === '--check-production');
}

if (require.main === module) {
  runCommand().then((status) => { process.exitCode = status; }).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { evaluateMetric, evaluatePoll, envBoolean, rollback, runCommand, runMonitor };
