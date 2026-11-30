#!/usr/bin/env node
'use strict';

const path = require('node:path');
const { appendBashExports, argumentError, aws, cli, output, run, runInherited, tryRun } = require('./lib/process');

const root = path.resolve(__dirname, '..');
const shaPattern = /^[0-9a-f]{40}$/;
const digestPattern = /^sha256:[0-9a-f]{64}$/;

function parseJson(value, description) {
  try {
    return JSON.parse(value);
  } catch (error) {
    throw new Error(`${description} returned invalid JSON: ${error.message}`);
  }
}

function containerDigest(repository, version) {
  const digest = output('aws', [
    'ecr', 'describe-images', '--repository-name', repository,
    '--image-ids', `imageTag=${version}`,
    '--query', 'imageDetails[0].imageDigest', '--output', 'text',
  ]).trim();
  if (!digestPattern.test(digest)) throw new Error(`ECR has no immutable image for ${repository}:${version}.`);
  return digest;
}

function assertEcsTaskDefinition(task, expectedFamily, expectedImage, container) {
  const matches = (task.containerDefinitions || []).filter((item) => item.name === container);
  if (task.family !== expectedFamily || matches.length !== 1 || matches[0].image !== expectedImage) {
    throw new Error(`Saved ECS task definition ${expectedFamily} does not match the immutable image digest.`);
  }
}

function readEcsTask(taskRef) {
  return parseJson(output('aws', [
    'ecs', 'describe-task-definition', '--task-definition', taskRef,
    '--query', 'taskDefinition', '--output', 'json',
  ]), `ECS task definition ${taskRef}`);
}

function prepareEcs(operation, environment, version, env = process.env) {
  const repository = env.NOTIFICATIONS_ECR_REPOSITORY || '';
  const cluster = env.NOTIFICATIONS_ECS_CLUSTER || '';
  const service = env.NOTIFICATIONS_ECS_SERVICE || '';
  const container = env.NOTIFICATIONS_CONTAINER_NAME || 'notifications';
  const family = env.NOTIFICATIONS_ECS_TASK_FAMILY || service;
  if (!env.ECR_REGISTRY) throw new Error('Set ECR_REGISTRY.');
  if (!repository) throw new Error('Set NOTIFICATIONS_ECR_REPOSITORY.');
  if (!service) throw new Error('Set NOTIFICATIONS_ECS_SERVICE.');

  const digest = containerDigest(repository, version);
  const image = `${env.ECR_REGISTRY}/${repository}@${digest}`;
  const targetFamily = `${family}-${environment}-${version}`;
  let task;
  const saved = tryRun('aws', [
    'ecs', 'describe-task-definition', '--task-definition', targetFamily,
    '--query', 'taskDefinition', '--output', 'json',
  ]);

  if (operation === 'rollback') {
    if (saved.status !== 0) throw new Error(`No saved ECS task definition exists for ${targetFamily}.`);
    task = parseJson(saved.stdout, `ECS task definition ${targetFamily}`);
    assertEcsTaskDefinition(task, targetFamily, image, container);
  } else if (saved.status === 0) {
    task = parseJson(saved.stdout, `ECS task definition ${targetFamily}`);
    assertEcsTaskDefinition(task, targetFamily, image, container);
  } else {
    if (!cluster) throw new Error('Set NOTIFICATIONS_ECS_CLUSTER.');
    const current = output('aws', [
      'ecs', 'describe-services', '--cluster', cluster, '--services', service,
      '--query', 'services[0].taskDefinition', '--output', 'text',
    ]).trim();
    if (!current || current === 'None') throw new Error(`ECS service ${service} has no task definition.`);
    const source = readEcsTask(current);
    const matches = (source.containerDefinitions || []).filter((item) => item.name === container);
    if (matches.length !== 1) throw new Error(`Task definition must contain exactly one ${container} container.`);

    for (const key of [
      'taskDefinitionArn', 'revision', 'status', 'requiresAttributes', 'compatibilities', 'registeredAt', 'registeredBy',
    ]) delete source[key];
    source.family = targetFamily;
    source.containerDefinitions = source.containerDefinitions.map((item) => (
      item.name === container ? { ...item, image } : item
    ));
    const registered = output('aws', [
      'ecs', 'register-task-definition', '--cli-input-json', JSON.stringify(source),
      '--query', 'taskDefinition.taskDefinitionArn', '--output', 'text',
    ]).trim();
    task = readEcsTask(registered);
    assertEcsTaskDefinition(task, targetFamily, image, container);
  }

  const arn = task.taskDefinitionArn;
  if (!arn || arn === 'None') throw new Error(`ECS task definition ${targetFamily} has no registered ARN.`);
  if (env.BASH_ENV) appendBashExports(env.BASH_ENV, { NOTIFICATIONS_ECS_TARGET_ARN: arn });
  env.NOTIFICATIONS_ECS_TARGET_ARN = arn;
  return arn;
}

function verifyEcs(environment, version, suppliedArn, env = process.env) {
  const repository = env.NOTIFICATIONS_ECR_REPOSITORY || '';
  const cluster = env.NOTIFICATIONS_ECS_CLUSTER || '';
  const service = env.NOTIFICATIONS_ECS_SERVICE || '';
  const container = env.NOTIFICATIONS_CONTAINER_NAME || 'notifications';
  const family = env.NOTIFICATIONS_ECS_TASK_FAMILY || service;
  if (!env.ECR_REGISTRY) throw new Error('Set ECR_REGISTRY.');
  if (!repository) throw new Error('Set NOTIFICATIONS_ECR_REPOSITORY.');
  if (!cluster) throw new Error('Set NOTIFICATIONS_ECS_CLUSTER.');
  if (!service) throw new Error('Set NOTIFICATIONS_ECS_SERVICE.');

  const digest = containerDigest(repository, version);
  const image = `${env.ECR_REGISTRY}/${repository}@${digest}`;
  const targetFamily = `${family}-${environment}-${version}`;
  const task = readEcsTask(targetFamily);
  assertEcsTaskDefinition(task, targetFamily, image, container);
  const savedArn = task.taskDefinitionArn;
  const expectedArn = suppliedArn || env.NOTIFICATIONS_ECS_TARGET_ARN || savedArn;
  if (savedArn !== expectedArn) throw new Error(`Saved ECS task ARN for ${targetFamily} changed during deployment.`);

  const active = output('aws', [
    'ecs', 'describe-services', '--cluster', cluster, '--services', service,
    '--query', 'services[0].taskDefinition', '--output', 'text',
  ]).trim();
  if (active !== expectedArn) throw new Error(`ECS service ${service} did not deploy ${targetFamily}.`);
  process.stdout.write(`${service} uses ${image} in ${environment} with task ${expectedArn}.\n`);
}

function deployEcs(operation, environment, version, env = process.env) {
  const cluster = env.NOTIFICATIONS_ECS_CLUSTER || '';
  const service = env.NOTIFICATIONS_ECS_SERVICE || '';
  if (!cluster) throw new Error('Set NOTIFICATIONS_ECS_CLUSTER.');
  if (!service) throw new Error('Set NOTIFICATIONS_ECS_SERVICE.');
  const arn = prepareEcs(operation, environment, version, env);
  aws(['ecs', 'update-service', '--cluster', cluster, '--service', service, '--task-definition', arn]);
  aws(['ecs', 'wait', 'services-stable', '--cluster', cluster, '--services', service]);
  verifyEcs(environment, version, arn, env);
}

function helmValues(release, namespace, revision) {
  const args = ['get', 'values', release, '--namespace', namespace];
  if (revision !== undefined) args.push('--revision', String(revision));
  args.push('--output', 'json');
  const result = tryRun('helm', args);
  if (result.status !== 0) return null;
  return parseJson(result.stdout, `Helm values for ${release}`);
}

function deployEks(action, environment, version, env = process.env) {
  const repository = env.CATALOG_ECR_REPOSITORY || '';
  const cluster = env.EKS_CLUSTER_NAME || '';
  const release = env.CATALOG_HELM_RELEASE || 'catalog';
  const namespace = env.KUBERNETES_NAMESPACE || '';
  if (!env.ECR_REGISTRY) throw new Error('Set ECR_REGISTRY.');
  if (!repository) throw new Error('Set CATALOG_ECR_REPOSITORY.');
  if (!cluster) throw new Error('Set EKS_CLUSTER_NAME.');
  if (!namespace) throw new Error('Set KUBERNETES_NAMESPACE for this environment.');
  const digest = containerDigest(repository, version);
  const imageRepository = `${env.ECR_REGISTRY}/${repository}`;
  run('aws', ['eks', 'update-kubeconfig', '--name', cluster, '--region', env.AWS_REGION]);

  if (action === 'rollback') {
    const history = parseJson(output('helm', ['history', release, '--namespace', namespace, '--output', 'json']), 'Helm history');
    const revisions = history.slice().reverse()
      .filter((item) => item.status === 'deployed' || item.status === 'superseded');
    const match = revisions.find((item) => {
      const values = helmValues(release, namespace, item.revision);
      return values && values.releaseVersion === version && values.image?.digest === digest;
    });
    if (!match) throw new Error(`No saved Helm revision exists for ${release} version ${version}.`);
    run('helm', [
      'rollback', release, String(match.revision), '--namespace', namespace,
      '--wait', '--timeout', env.HELM_TIMEOUT || '5m',
    ]);
    const restored = helmValues(release, namespace);
    if (!restored || restored.releaseVersion !== version || restored.image?.digest !== digest) {
      throw new Error(`Helm rollback did not restore ${release} version ${version} at ${digest}.`);
    }
  } else {
    run('helm', [
      'upgrade', '--install', release, path.join(root, 'services/catalog/chart'),
      '--namespace', namespace, '--wait', '--atomic',
      '--timeout', env.HELM_TIMEOUT || '5m', '--history-max', env.HELM_HISTORY_MAX || '50',
      '--set-string', `image.repository=${imageRepository}`,
      '--set-string', `image.digest=${digest}`,
      '--set-string', `releaseVersion=${version}`,
    ]);
  }
  process.stdout.write(`${release} now uses ${imageRepository}@${digest} in ${environment}.\n`);
}

function invokeLambda(action, environment, version) {
  runInherited(process.execPath, [path.join(__dirname, 'lambda-group.js'), action, environment, version], { cwd: root });
}

function deployComponent(action, component, environment, version, env = process.env) {
  if (!shaPattern.test(version || '')) {
    throw argumentError('Usage: node scripts/deploy-component.js <deploy|rollback|prepare-deploy|prepare-rollback|verify> <orders-api|notifications|catalog> <environment> <40-character-commit-sha>');
  }
  if (!['deploy', 'rollback', 'prepare-deploy', 'prepare-rollback', 'verify'].includes(action)) {
    throw argumentError('Action must be deploy, rollback, prepare-deploy, prepare-rollback, or verify.');
  }
  if (!env.AWS_REGION) throw new Error('Set AWS_REGION.');

  if (component === 'orders-api') {
    if (action === 'deploy') return invokeLambda('deploy', environment, version);
    if (action === 'rollback' || action === 'prepare-rollback') return invokeLambda('rollback', environment, version);
    throw argumentError(`Action ${action} does not apply to orders-api.`);
  }
  if (component === 'notifications') {
    if (action === 'deploy' || action === 'rollback') return deployEcs(action, environment, version, env);
    if (action === 'prepare-deploy') return prepareEcs('deploy', environment, version, env);
    if (action === 'prepare-rollback') return prepareEcs('rollback', environment, version, env);
    if (action === 'verify') return verifyEcs(environment, version, undefined, env);
  }
  if (component === 'catalog') {
    if (action === 'deploy') return deployEks('deploy', environment, version, env);
    if (action === 'rollback' || action === 'prepare-rollback') return deployEks('rollback', environment, version, env);
    throw argumentError(`Action ${action} does not apply to catalog.`);
  }
  throw argumentError(`Unknown component: ${component}`);
}

if (require.main === module) {
  cli(() => deployComponent(...process.argv.slice(2)));
}

module.exports = { assertEcsTaskDefinition, containerDigest, deployComponent, prepareEcs, verifyEcs };
