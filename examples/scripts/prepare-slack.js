#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const { getMessage } = require('./slack-committer-notify');
const { appendBashExports, cli, runInherited } = require('./lib/process');

function haltSlackStep() {
  runInherited('circleci-agent', ['step', 'halt']);
}

function prepareSlack(argv = process.argv.slice(2), env = process.env) {
  let message;
  try {
    message = getMessage(argv, env);
  } catch (error) {
    process.stderr.write('Could not prepare the Slack notification.\n');
    haltSlackStep();
    return 0;
  }
  if (!message) {
    process.stdout.write('Slack notifications are disabled.\n');
    haltSlackStep();
    return 0;
  }
  appendBashExports(env.BASH_ENV, { COMPASS_SLACK_MESSAGE: message });
  fs.appendFileSync(env.BASH_ENV,
    'export SLACK_ACCESS_TOKEN="${SLACK_ACCESS_TOKEN:-${SLACK_BOT_TOKEN:-}}"\n' +
    'export SLACK_DEFAULT_CHANNEL="${SLACK_DEFAULT_CHANNEL:-${SLACK_CHANNEL:-}}"\n');
  return 0;
}

if (require.main === module) cli(() => prepareSlack());

module.exports = { prepareSlack };
