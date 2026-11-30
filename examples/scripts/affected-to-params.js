#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const { argumentError, cli } = require('./lib/process');

function parameters(value) {
  const selected = String(value).trim().split(/\s+/).filter(Boolean);
  const all = selected.includes('ALL');
  return {
    orders_changed: all || selected.includes('orders-api'),
    notifications_changed: all || selected.includes('notifications'),
    catalog_changed: all || selected.includes('catalog'),
  };
}

function run(argv = process.argv.slice(2), env = process.env) {
  if (argv[0] === '--fallback-if-unsafe') {
    if (argv.length !== 2) throw argumentError('Usage: node scripts/affected-to-params.js --fallback-if-unsafe OUTPUT.json');
    if (env.BASE_VALID === 'true' || env.BASE_VALID === '1') return 0;
    if (!['false', '0'].includes(env.BASE_VALID)) throw new Error('BASE_VALID must be true, 1, false, or 0.');
    fs.writeFileSync(argv[1], `${JSON.stringify(parameters('ALL'))}\n`);
    return 0;
  }
  if (argv.length > 1) throw argumentError('Usage: node scripts/affected-to-params.js [ALL|service service]');
  process.stdout.write(`${JSON.stringify(parameters(argv[0] || ''))}\n`);
  return 0;
}

if (require.main === module) cli(() => run());

module.exports = { parameters, run };
