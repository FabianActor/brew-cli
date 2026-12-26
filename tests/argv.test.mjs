import assert from 'node:assert/strict';
import test from 'node:test';

import beanCommand from '../src/commands/bean/index.ts';
import equipmentCommand from '../src/commands/equipment/index.ts';
import methodCommand from '../src/commands/method/index.ts';
import noteCommand from '../src/commands/note/index.ts';
import { normalizeArgv } from '../src/lib/argv.ts';
import { runCliSync } from './helpers/cli.mjs';

const commandTree = {
  subCommands: {
    bean: beanCommand,
    equipment: equipmentCommand,
    method: methodCommand,
    note: noteCommand,
  },
};

const LEADING_HYPHEN_ID = '-jn-JfweI4bSpE_bH0__4';

const ID_COMMANDS = [
  ['bean', 'get'],
  ['bean', 'update'],
  ['bean', 'delete'],
  ['bean', 'consume'],
  ['equipment', 'get'],
  ['equipment', 'update'],
  ['equipment', 'delete'],
  ['method', 'get'],
  ['method', 'update'],
  ['method', 'delete'],
  ['note', 'get'],
  ['note', 'update'],
  ['note', 'delete'],
];

test('roasters 省略子命令时补成 list', () => {
  assert.deepEqual(normalizeArgv(['roasters']), ['roasters', 'list']);
  assert.deepEqual(normalizeArgv(['roasters', '--format', 'json']), ['roasters', 'list', '--format', 'json']);
  assert.deepEqual(normalizeArgv(['roasters', '--format=json']), ['roasters', 'list', '--format=json']);
});

test('显式写了子命令、help 或拼错的子命令都原样走', () => {
  assert.deepEqual(normalizeArgv(['roasters', 'list', '--format', 'json']), ['roasters', 'list', '--format', 'json']);
  assert.deepEqual(normalizeArgv(['roasters', 'logo']), ['roasters', 'logo']);
  assert.deepEqual(normalizeArgv(['roasters', '--help']), ['roasters', '--help']);
  assert.deepEqual(normalizeArgv(['roasters', 'bogus']), ['roasters', 'bogus']);
});

test('其它命令完全不受影响', () => {
  assert.deepEqual(normalizeArgv(['bean', 'list', '--limit', '2']), ['bean', 'list', '--limit', '2']);
  assert.deepEqual(normalizeArgv([]), []);
});

test('roasters --format json 不再被当成子命令（缺配置时是 exit 64，不是 Unknown command）', () => {
  const result = runCliSync(['roasters', '--format', 'json'], {
    env: {
      BREW_GUIDE_SUPABASE_URL: '',
      BREW_GUIDE_SUPABASE_KEY: '',
      BREW_GUIDE_USER_ID: '',
      BREW_GUIDE_CONFIG_PATH: '/tmp/does-not-exist-config.json',
    },
  });

  assert.equal(result.status, 64);
  assert.match(result.stderr, /Error: Config/i);
  assert.doesNotMatch(result.stderr, /Unknown command/i);
});

test('以 - 开头的 ID 被挪到 -- 后面，所有带位置参数的实体命令都生效', () => {
  for (const command of ID_COMMANDS) {
    assert.deepEqual(
      normalizeArgv([...command, LEADING_HYPHEN_ID, '--format', 'json'], commandTree),
      [...command, '--format', 'json', '--', LEADING_HYPHEN_ID],
    );
  }

  // 不止一个前导连字符、甚至只有一个 -，也是合法位置参数。
  for (const id of ['--double-hyphen-ID', '-', '---triple']) {
    assert.deepEqual(
      normalizeArgv(['bean', 'get', id], commandTree),
      ['bean', 'get', '--', id],
    );
  }
});

test('普通 ID 不受影响；内部连字符、下划线、等号和空格（作为一个 argv 传入时）都不是问题', () => {
  for (const id of ['abc_def-123', '_leading', 'abc=def', 'a b', '中文-id', '9lives']) {
    assert.deepEqual(
      normalizeArgv(['bean', 'get', id, '--format', 'json'], commandTree),
      ['bean', 'get', id, '--format', 'json'],
    );
  }
});

test('ID 前后的 flag 重排后仍保留取值', () => {
  assert.deepEqual(
    normalizeArgv(
      ['bean', 'update', '--notes', 'hello world', '--dry-run', LEADING_HYPHEN_ID, '--format', 'json'],
      commandTree,
    ),
    ['bean', 'update', '--notes', 'hello world', '--dry-run', '--format', 'json', '--', LEADING_HYPHEN_ID],
  );
  assert.deepEqual(
    normalizeArgv(['bean', 'update', '--name=x', '--dry-run', LEADING_HYPHEN_ID], commandTree),
    ['bean', 'update', '--name=x', '--dry-run', '--', LEADING_HYPHEN_ID],
  );
});

test('真实入口：bean / note / equipment / method 的 dry-run 都接受以 - 开头的 ID', () => {
  const cases = [
    { args: ['bean', 'update', LEADING_HYPHEN_ID, '--name', 'x', '--dry-run', '--format', 'json'], id: LEADING_HYPHEN_ID },
    { args: ['bean', 'delete', LEADING_HYPHEN_ID, '--dry-run', '--format', 'json'], id: LEADING_HYPHEN_ID },
    { args: ['bean', 'consume', LEADING_HYPHEN_ID, '--amount', '15', '--dry-run', '--format', 'json'], id: LEADING_HYPHEN_ID },
    { args: ['equipment', 'update', LEADING_HYPHEN_ID, '--name', 'x', '--dry-run', '--format', 'json'], id: LEADING_HYPHEN_ID },
    { args: ['method', 'update', LEADING_HYPHEN_ID, '--name', 'x', '--dry-run', '--format', 'json'], id: LEADING_HYPHEN_ID },
    { args: ['note', 'update', LEADING_HYPHEN_ID, '--notes', 'x', '--dry-run', '--format', 'json'], id: LEADING_HYPHEN_ID },
    // flag 写在 ID 前面，以及 ID 有两个前导连字符，也都走真实解析器。
    { args: ['bean', 'delete', '--dry-run', '--format', 'json', LEADING_HYPHEN_ID], id: LEADING_HYPHEN_ID },
    { args: ['bean', 'delete', '--double-hyphen-ID', '--dry-run', '--format', 'json'], id: '--double-hyphen-ID' },
  ];

  for (const { args, id } of cases) {
    const result = runCliSync(args, { env: { BREW_GUIDE_NO_UPDATE_CHECK: '1' } });
    assert.equal(result.status, 0, `${args.join(' ')}\n${result.stderr}`);
    let output;
    assert.doesNotThrow(() => {
      output = JSON.parse(result.stdout.trim());
    }, `${args.join(' ')}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`);
    assert.equal(output.id, id);
  }
});
