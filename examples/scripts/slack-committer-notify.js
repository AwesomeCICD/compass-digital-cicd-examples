#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function parseEnabled(value = process.env.SLACK_ENABLED ?? 'false') {
  if (['true', '1'].includes(String(value).toLowerCase())) return true;
  if (['false', '0'].includes(String(value).toLowerCase())) return false;
  throw new Error('SLACK_ENABLED must be true, 1, false, or 0.');
}

function resolveCommitter(email, mapping) {
  email = email.trim().toLowerCase();
  const user = email.match(/^(?:\d+\+)?([a-z0-9-]+)@users\.noreply\.github\.com$/)?.[1];
  const mapped = mapping[user] || mapping[email];
  if (!mapped) return null;
  if (!/^[UW][A-Z0-9]+$/.test(mapped)) throw new Error('Invalid Slack member ID.');
  return mapped;
}

function buildMessage({ action, component, version, slackUserId, jobUrl }) {
  if (!['build', 'deploy', 'rollback'].includes(action)) throw new Error('Invalid failure type.');
  if (!/^[a-z0-9-]+$/.test(component)) throw new Error('Invalid component.');
  if (!/^[a-f0-9]{40}$/.test(version)) throw new Error('A full commit SHA is required.');
  const mention = slackUserId ? `<@${slackUserId}> ` : '';
  return `${mention}${component} ${action} failed for ${version}.${jobUrl ? ' ' + jobUrl : ''}`;
}

function getMessage(argv = process.argv.slice(2), env = process.env) {
  if (!parseEnabled(env.COMPASS_SLACK_ENABLED ?? env.SLACK_ENABLED)) return null;
  const [action, component, version] = argv;
  if (!/^[a-f0-9]{40}$/.test(version)) throw new Error('Invalid release SHA.');
  const repo = path.resolve(__dirname, '..');
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  try { git('cat-file', '-e', version + '^{commit}'); } catch { git('fetch', '--quiet', 'origin', version); }
  const [committer, author] = git('show', '-s', '--format=%ce%n%ae', version).split('\n');
  const email = /^(?:noreply@github\.com|web-flow@users\.noreply\.github\.com)$/i.test(committer) ? author : committer;
  const mapping = JSON.parse(env.SLACK_COMMITTER_MAP_JSON || fs.readFileSync(path.join(repo, 'config/github-slack-users.json'), 'utf8'));
  const slackUserId = resolveCommitter(email, mapping);
  return buildMessage({ action, component, version, slackUserId, jobUrl: env.CIRCLE_BUILD_URL });
}

function run(argv = process.argv.slice(2), env = process.env) {
  const message = getMessage(argv, env);
  if (message) process.stdout.write(message);
  return message;
}

if (require.main === module) {
  try { run(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { buildMessage, getMessage, parseEnabled, resolveCommitter, run };
