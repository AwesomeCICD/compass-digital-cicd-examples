'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env,
    encoding: options.encoding === undefined ? 'utf8' : options.encoding,
    input: options.input,
    maxBuffer: options.maxBuffer || 128 * 1024 * 1024,
  });
  if (result.error) throw new Error(`Could not run ${command}: ${result.error.message}`, { cause: result.error });
  if (result.status !== 0) {
    const detail = result.stderr && String(result.stderr).trim();
    throw new Error(detail || `${command} exited with status ${result.status}.`);
  }
  return result;
}

function runInherited(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: 'inherit',
  });
  if (result.error) throw new Error(`Could not run ${command}: ${result.error.message}`, { cause: result.error });
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status}.`);
  return result;
}

function tryRun(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env,
    encoding: options.encoding === undefined ? 'utf8' : options.encoding,
    input: options.input,
    maxBuffer: options.maxBuffer || 128 * 1024 * 1024,
  });
  if (result.error) throw new Error(`Could not run ${command}: ${result.error.message}`, { cause: result.error });
  return result;
}

function output(command, args, options) {
  return run(command, args, options).stdout;
}

function aws(args, options) {
  return output('aws', args, options);
}

function appendBashExports(file, values) {
  if (!file) throw new Error('BASH_ENV is required for this CircleCI step.');
  const lines = Object.entries(values).map(([name, value]) => {
    const text = String(value);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`Invalid environment name: ${name}`);
    if (/[\r\n]/.test(text)) throw new Error(`${name} cannot contain a newline.`);
    return `export ${name}='${text.replace(/'/g, "'\\''")}'`;
  });
  fs.appendFileSync(file, `${lines.join('\n')}\n`, { mode: 0o600 });
}

function cli(main) {
  try {
    const status = main();
    if (Number.isInteger(status)) process.exitCode = status;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = Number.isInteger(error.exitCode) ? error.exitCode : 1;
  }
}

function argumentError(message) {
  const error = new Error(message);
  error.exitCode = 2;
  return error;
}

module.exports = { appendBashExports, argumentError, aws, cli, output, run, runInherited, tryRun };
