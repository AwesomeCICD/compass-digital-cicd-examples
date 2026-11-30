// Use the workspace's Nx dependency graph to select CircleCI service workflows.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeConfig } = require('./discover.cjs');

function selectAffected(services, changes, base) {
  const files = changes.filter(file => file !== 'README.md' && !file.startsWith('docs/'));
  if (!files.length) return new Set();

  const cli = require.resolve('nx/bin/nx', { paths: [process.cwd()] });
  function nx(...args) {
    return execFileSync(process.execPath, [cli, ...args], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 32 * 1024 * 1024,
    });
  }

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-service-graph-'));
  let projects;
  try {
    const graphFile = path.join(temp, 'graph.json');
    nx('graph', '--file=' + graphFile);
    projects = Object.values(JSON.parse(fs.readFileSync(graphFile, 'utf8')).graph.nodes);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }

  const byRoot = new Map(projects.map(project => [project.data.root, project.name]));
  for (const service of services.keys()) {
    if (!byRoot.has('services/' + service)) {
      throw new Error('Register services/' + service + ' as an Nx project before running its workflow.');
    }
  }
  // A root lockfile or a file outside known project roots can affect every service.
  const roots = [...byRoot.keys()].filter(root => root && root !== '.');
  if (files.some(file => !roots.some(root => file.startsWith(root + '/')))) {
    console.log('Change outside a known Nx project. Selecting all registered services.');
    return new Set(services.keys());
  }

  const affected = new Set(JSON.parse(nx('show', 'projects', '--affected', '--base=' + base, '--head=HEAD', '--json')));
  console.log('Nx affected projects: ' + [...affected].sort().join(', '));
  return new Set([...services.keys()].filter(service => affected.has(byRoot.get('services/' + service))));
}

writeConfig(process.argv[2], selectAffected);
