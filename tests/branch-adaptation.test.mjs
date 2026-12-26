import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runCliSync } from './helpers/cli.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const IS_LOCAL_BUILD = /-bgf\.\d+$/.test(packageJson.version);

test('the branch package is private and carries no npm publish hook', () => {
  assert.equal(packageJson.private, true);
  assert.equal(packageJson.scripts?.prepublishOnly, undefined);
  assert.match(packageJson.version, /-bgf\.\d+$/);
  assert.match(packageJson.description, /brew-guide-fabianfork/);
});

test('the branch CI is verify-only, follows this branch, and has no publish workflow', async () => {
  const workflowDir = path.join(root, '.github', 'workflows');
  const files = await fs.readdir(workflowDir);
  assert.equal(files.includes('publish.yml'), false);

  const ci = await fs.readFile(path.join(workflowDir, 'ci.yml'), 'utf8');
  assert.match(ci, /push:\s*\n\s*branches:\s*\n\s*- brew-cli-for-bgf/);
  assert.doesNotMatch(ci, /npm publish|registry\.npmjs|id-token/);
});

test('CLI help presents this as the local-only brew-guide-fabianfork companion', () => {
  const result = runCliSync(['--help'], { env: { BREW_GUIDE_NO_UPDATE_CHECK: '1' } });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Local-only CLI for brew-guide-fabianfork/);
  assert.match(result.stdout, new RegExp(packageJson.version.replace(/\./g, '\\.')));
});

test('update-check help and local-build message describe this branch without npm instructions', { skip: IS_LOCAL_BUILD ? false : '当前不是 -bgf.N 本地构建' }, () => {
  const help = runCliSync(['update-check', '--help'], { env: { BREW_GUIDE_NO_UPDATE_CHECK: '1' } });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /local branch build version/);
  assert.match(help.stdout, /"source"/);

  const result = runCliSync(['update-check'], { env: { BREW_GUIDE_NO_UPDATE_CHECK: '' } });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /本地构建（不发布到 npm）/);
  assert.match(result.stdout, /npm run build/);
  assert.doesNotMatch(result.stdout, /npm install -g/);
});
