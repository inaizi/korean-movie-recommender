// scripts/test.cjs
const { readdirSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const files = readdirSync('__tests__').filter(name => /\.test\.tsx?$/.test(name));
const result = spawnSync(process.execPath, [
  '--require', './scripts/register.cjs', '--test',
  ...files.map(file => `__tests__/${file}`),
], { stdio: 'inherit' });
process.exit(result.status ?? 1);
