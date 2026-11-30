#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { appendBashExports, aws, cli } = require('./lib/process');

function required(env, name) {
  if (!env[name]) throw new Error(`Set ${name}.`);
  return env[name];
}

function assumeRole(env = process.env) {
  const region = required(env, 'AWS_REGION');
  const roleArn = required(env, 'AWS_ROLE_ARN');
  const token = required(env, 'CIRCLE_OIDC_TOKEN_V3');
  const bashEnv = required(env, 'BASH_ENV');
  const sessionName = `ci-${env.CIRCLE_BUILD_NUM || ''}`;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'compass-oidc-'));
  fs.chmodSync(directory, 0o700);
  const tokenFile = path.join(directory, 'oidc-token');
  const configFile = path.join(directory, 'aws-config');
  fs.writeFileSync(tokenFile, token, { mode: 0o600 });
  fs.writeFileSync(configFile, [
    '[default]',
    `region = ${region}`,
    `role_arn = ${roleArn}`,
    `web_identity_token_file = ${tokenFile}`,
    `role_session_name = ${sessionName}`,
    '',
  ].join('\n'), { mode: 0o600 });

  const commandEnv = {
    ...env,
    AWS_CONFIG_FILE: configFile,
    AWS_WEB_IDENTITY_TOKEN_FILE: tokenFile,
    AWS_ROLE_SESSION_NAME: sessionName,
  };
  const arn = aws(['sts', 'get-caller-identity', '--profile', 'default', '--query', 'Arn', '--output', 'text'], { env: commandEnv }).trim();
  process.stdout.write(`${arn}\n`);

  const exports = {
    AWS_CONFIG_FILE: configFile,
    AWS_WEB_IDENTITY_TOKEN_FILE: tokenFile,
    AWS_ROLE_SESSION_NAME: sessionName,
  };
  if (env.ECR_REGISTRY) {
    const account = env.ECR_REGISTRY.match(/^([0-9]{12})\.dkr\.ecr\./)?.[1];
    if (!account) throw new Error('ECR_REGISTRY must be a private ECR registry host.');
    exports.AWS_ACCOUNT_ID = account;
  }
  appendBashExports(bashEnv, exports);
  return { configFile, tokenFile, arn };
}

if (require.main === module) cli(() => assumeRole());

module.exports = { assumeRole };
