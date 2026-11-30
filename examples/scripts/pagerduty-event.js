#!/usr/bin/env node
'use strict';

const { argumentError } = require('./lib/process');

function enabled(value = process.env.PAGERDUTY_ENABLED || 'false') {
  const normalized = String(value).toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  throw new Error('PAGERDUTY_ENABLED must be true, 1, false, or 0.');
}

function eventBody(component, environment, version, env = process.env) {
  const routingKey = env.PAGERDUTY_ROUTING_KEY;
  if (!routingKey) throw new Error('Set PAGERDUTY_ROUTING_KEY when PagerDuty is enabled.');
  return {
    routing_key: routingKey,
    event_action: 'trigger',
    dedup_key: `deploy/${env.CIRCLE_PROJECT_REPONAME || 'poc'}/${component}/${environment}/${version}`,
    payload: {
      summary: `Production deployment failed: ${component} ${version}`,
      source: `CircleCI ${environment}`,
      severity: 'critical',
      custom_details: { component, environment, version },
    },
  };
}

async function sendEvent(component, environment, version, env = process.env) {
  if (!enabled(env.PAGERDUTY_ENABLED)) {
    process.stdout.write('PagerDuty is disabled; incident event skipped.\n');
    return 0;
  }
  if (!component || !environment || !version) {
    throw argumentError('Usage: node scripts/pagerduty-event.js <component> <environment> <version>');
  }
  if (environment !== 'production') {
    process.stdout.write(`Skipping PagerDuty for ${environment}.\n`);
    return 0;
  }
  const response = await fetch('https://events.pagerduty.com/v2/enqueue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(eventBody(component, environment, version, env)),
    redirect: 'manual',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`PagerDuty returned HTTP ${response.status}.`);
  process.stdout.write(`PagerDuty incident event sent for ${component} ${version}.\n`);
  return 0;
}

if (require.main === module) {
  sendEvent(...process.argv.slice(2)).then((status) => {
    process.exitCode = status;
  }).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = Number.isInteger(error.exitCode) ? error.exitCode : 1;
  });
}

module.exports = { enabled, eventBody, sendEvent };
