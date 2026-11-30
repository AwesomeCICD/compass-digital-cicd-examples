#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { argumentError, cli, output, run } = require('./lib/process');

const root = path.resolve(__dirname, '..');

function copyFiles(source, destination) {
  if (!fs.existsSync(source)) return;
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(to, { recursive: true });
      copyFiles(from, to);
    } else if (entry.isFile()) {
      fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    }
  }
}

function collectServiceFiles(section) {
  const directory = path.join(root, 'services');
  return fs.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const source = path.join(directory, entry.name, '.circleci', section);
      if (!fs.existsSync(source)) return [];
      return fs.readdirSync(source, { withFileTypes: true })
        .filter((file) => file.isFile() && file.name.endsWith('.yml'))
        .map((file) => ({ source: path.join(source, file.name), name: file.name }));
    });
}

function addServiceFiles(stage, section) {
  const destination = path.join(stage, section);
  fs.mkdirSync(destination, { recursive: true });
  for (const file of collectServiceFiles(section)) {
    const target = path.join(destination, file.name);
    if (fs.existsSync(target)) throw new Error(`Duplicate ${section} entry: ${file.name}`);
    fs.copyFileSync(file.source, target);
  }
}

function outputPath(argv) {
  if (argv.length !== 2 || argv[0] !== '--output' || !argv[1]) {
    throw argumentError('Usage: node scripts/pack-config.js --output CONFIG.yml');
  }
  return path.resolve(argv[1]);
}

function pack(outputFile) {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'compass-config-'));
  try {
    copyFiles(path.join(root, '.circleci/continuation'), stage);
    addServiceFiles(stage, 'jobs');
    addServiceFiles(stage, 'workflows');
    const config = output('circleci', ['config', 'pack', stage], { cwd: root });
    fs.writeFileSync(outputFile, config);
    run('circleci', ['config', 'validate', outputFile], { cwd: root });
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

if (require.main === module) {
  cli(() => pack(outputPath(process.argv.slice(2))));
}

module.exports = { pack, collectServiceFiles };
