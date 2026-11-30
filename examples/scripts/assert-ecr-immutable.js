#!/usr/bin/env node
'use strict';

const { argumentError, aws, cli } = require('./lib/process');

function repositoryFor(component, env = process.env) {
  if (component === 'notifications') return env.NOTIFICATIONS_ECR_REPOSITORY || '';
  if (component === 'catalog') return env.CATALOG_ECR_REPOSITORY || '';
  throw argumentError(`Unknown container component: ${component}`);
}

function assertImmutable(component, env = process.env) {
  const repository = repositoryFor(component, env);
  if (!repository) throw new Error(`Set the ECR repository name for ${component}.`);
  const mutability = aws([
    'ecr', 'describe-repositories', '--repository-names', repository,
    '--query', 'repositories[0].imageTagMutability', '--output', 'text',
  ], { env }).trim();
  if (mutability !== 'IMMUTABLE') {
    throw new Error(`ECR repository ${repository} must use IMMUTABLE image tags. Found ${mutability}.`);
  }
}

if (require.main === module) {
  cli(() => {
    assertImmutable(process.argv[2] || '');
  });
}

module.exports = { assertImmutable, repositoryFor };
