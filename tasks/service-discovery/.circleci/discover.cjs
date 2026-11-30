// Generate a continuation config from the affected services in this checkout.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

// Match the YAML version used by the existing service fragments.
const yamlOptions = { version: '1.1', merge: true };

function git(...args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 32 * 1024 * 1024,
  });
}

function compareChanges() {
  const { CIRCLE_BRANCH: branch, DEFAULT_BRANCH: defaultBranch, PREVIOUS_REVISION } = process.env;
  if (!branch) return null;

  try {
    let base;
    if (branch === defaultBranch) {
      base = PREVIOUS_REVISION;
      if (!/^[0-9a-f]{40}$/.test(base) || base === git('rev-parse', 'HEAD').trim()) return null;
      git('merge-base', '--is-ancestor', base, 'HEAD');
    } else {
      git('fetch', '--quiet', 'origin', 'refs/heads/' + defaultBranch);
      base = git('merge-base', 'FETCH_HEAD', 'HEAD').trim();
    }
    const paths = git('diff', '--no-renames', '--name-only', '-z', base, 'HEAD').split('\0').filter(Boolean);
    return { base, paths };
  } catch (error) {
    if (error.code === 'ENOENT') throw error;
    return null;
  }
}

function selectServices(services, changes) {
  const selected = new Set();
  for (const file of changes) {
    if (file === 'README.md' || file === 'docs' || file.startsWith('docs/')) continue;
    const [folder, service, ...rest] = file.split('/');
    if (folder !== 'services' || !services.has(service) || rest.length === 0) {
      console.log('Shared or unmapped path ' + file + '. Selecting all registered services.');
      return new Set(services.keys());
    }
    selected.add(service);
  }
  return selected;
}

function writeConfig(destination, select = selectServices) {
  const services = new Map();
  for (const name of fs.readdirSync('services').sort()) {
    const file = path.join('services', name, '.circleci', 'workflow.yml');
    if (fs.existsSync(file)) services.set(name, file);
  }
  if (!services.size) throw new Error('Expected a workflow at services/NAME/.circleci/workflow.yml');

  const comparison = compareChanges();
  let selected;
  if (comparison) {
    selected = select(services, comparison.paths, comparison.base);
  } else {
    console.log('No verified comparison commit. Selecting all registered services.');
    selected = new Set(services.keys());
  }
  const jobs = Object.create(null);
  const workflows = Object.create(null);
  const owners = new Map();
  for (const [service, file] of services) {
    const fragment = YAML.parse(fs.readFileSync(file, 'utf8'), yamlOptions);
    if (!fragment || Object.keys(fragment).sort().join(',') !== 'jobs,workflow') {
      throw new Error(file + ' must contain jobs and workflow');
    }
    for (const name of Object.keys(fragment.jobs)) {
      if (owners.has(name)) throw new Error('Duplicate job ' + name + ' in ' + owners.get(name) + ' and ' + file);
      owners.set(name, file);
    }
    if (selected.has(service)) {
      Object.assign(jobs, fragment.jobs);
      workflows[service] = fragment.workflow;
    }
  }
  console.log('Selected ' + selected.size + ' of ' + services.size + ': ' + [...selected].sort().join(', '));
  if (!selected.size) {
    jobs['no-service-changes'] = {
      docker: [{ image: 'cimg/base:stable' }],
      steps: [{ run: "echo 'No service changes'" }],
    };
    workflows['no-service-changes'] = { jobs: ['no-service-changes'] };
  }
  fs.writeFileSync(destination, YAML.stringify({ version: 2.1, jobs, workflows }, yamlOptions));
}

if (require.main === module) writeConfig(process.argv[2]);
module.exports = { writeConfig };
