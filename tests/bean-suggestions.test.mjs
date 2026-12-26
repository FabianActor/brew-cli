import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { updateBean } from '../src/services/beans.ts';
import { runCliSync } from './helpers/cli.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UPDATE_DRY = ['bean', 'update', 'bean_test', '--dry-run', '--format', 'json'];

function updateOutput(extra) {
  const result = runCliSync([...UPDATE_DRY, ...extra]);
  assert.equal(
    result.status,
    0,
    `exit ${result.status}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`,
  );
  return JSON.parse(result.stdout);
}

function failUpdate(extra) {
  const result = runCliSync([...UPDATE_DRY, ...extra]);
  assert.equal(
    result.status,
    2,
    `应该按用法错误退出（exit 2），实际 ${result.status}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`,
  );
  return result;
}

// ── CLI：--suggestion-add 与归一化口径 ──────────────────────────────────────

test('bean update --suggestion-add 自动生成 UUID，并按 App 口径归一化建议', () => {
  const input = {
    name: ' 冰手冲 ',
    equipment: ' V60 ',
    params: {
      coffee: ' 15g ',
      ratio: '1:15',
      temp: 92,
      grindSize: '中细',
      water: '   ',
      liquidWeight: '36',
      extractionTime: '28',
      futureParam: 'kept',
    },
    stages: [
      { label: ' 闷蒸 ', detail: ' 注入 30g 水 ', pourType: 'circle', water: 30, duration: 30 },
      { name: ' 等待 ', detail: ' 滴完 ', pourType: 'wait', water: '99g', time: '20' },
      { label: '第二次注水', water: '60克', pourType: 'center', detail: '画圈' },
    ],
    futureField: { a: 1 },
  };
  const output = updateOutput(['--suggestion-add', JSON.stringify(input)]);

  assert.equal(output.dryRun, true);
  assert.deepEqual(output.updates, {});
  assert.deepEqual(output.suggestionOps.remove, []);
  assert.deepEqual(output.suggestionOps.set, []);
  assert.equal(output.suggestionOps.add.length, 1);

  const suggestion = output.suggestionOps.add[0];
  assert.match(suggestion.id, UUID_RE);
  assert.equal(suggestion.name, '冰手冲');
  assert.equal(suggestion.equipment, 'V60');
  assert.deepEqual(suggestion.params, {
    coffee: '15g',
    ratio: '1:15',
    temp: '92',
    grindSize: '中细',
    liquidWeight: '36g',
    extractionTime: 28,
    futureParam: 'kept',
  });
  assert.equal(suggestion.futureField.a, 1);

  assert.deepEqual(suggestion.stages[0], {
    label: '闷蒸',
    detail: '注入 30g 水',
    pourType: 'circle',
    water: '30g',
    duration: 30,
  });

  // wait 步骤不注水；旧字段 time 是「累计时间」，原样保留但不冒充 duration；name 只是 label 的别名。
  const wait = suggestion.stages[1];
  assert.equal(wait.label, '等待');
  assert.equal(wait.detail, '滴完');
  assert.equal(wait.pourType, 'wait');
  assert.equal(wait.water, '');
  assert.equal(wait.time, '20');
  assert.equal(wait.duration, undefined);
  assert.equal(wait.name, undefined);

  // duration 没给就保持缺省（App 会把它当成只有参数/不完整的步骤），水量兼容「克」。
  assert.equal(suggestion.stages[2].detail, '画圈');
  assert.equal(suggestion.stages[2].pourType, 'center');
  assert.equal(suggestion.stages[2].water, '60g');
  assert.equal(suggestion.stages[2].duration, undefined);
});

test('建议只给参数或 stages 为空时省略 name/stages，并保留调用方给的 id', () => {
  const output = updateOutput([
    '--suggestion-add',
    JSON.stringify({ id: ' my-id ', name: '   ', equipment: '', params: { coffee: '   ', liquidWeight: 40.5 }, stages: [] }),
  ]);
  const suggestion = output.suggestionOps.add[0];
  assert.equal(suggestion.id, 'my-id');
  assert.equal(suggestion.name, undefined);
  assert.equal(suggestion.equipment, undefined);
  assert.deepEqual(suggestion.params, { liquidWeight: '40.5g' });
  assert.equal(suggestion.stages, undefined);
});

// ── CLI：整组替换 / 清空 / 互斥 / 校验 ──────────────────────────────────────

test('bean update --suggestions-json 整组替换，保留已有 id 并补齐新 id', () => {
  const existingId = '11111111-1111-4111-8111-111111111111';
  const output = updateOutput([
    '--suggestions-json',
    JSON.stringify([
      {
        id: existingId,
        name: ' 冰手冲 ',
        params: { coffee: ' 15g ', ratio: '1:15', temp: '92°C', grindSize: '中细' },
        stages: [{ label: '闷蒸', detail: '注入 30g 水', pourType: 'circle', water: '30g', duration: 30 }],
      },
      { name: '只有参数', params: { coffee: '18g', extractionTime: 28 } },
    ]),
  ]);

  assert.equal(output.suggestionOps, undefined);
  assert.equal(output.updates.brewSuggestions.length, 2);
  assert.equal(output.updates.brewSuggestions[0].id, existingId);
  assert.equal(output.updates.brewSuggestions[0].name, '冰手冲');
  assert.match(output.updates.brewSuggestions[1].id, UUID_RE);
  assert.equal(output.updates.brewSuggestions[1].stages, undefined);
  assert.deepEqual(output.updates.brewSuggestions[1].params, { coffee: '18g', extractionTime: 28 });
});

test('--suggestions-json [] 与 --clear brew-suggestions / --clear suggestions 都表示清空整组', () => {
  assert.deepEqual(updateOutput(['--suggestions-json', '[]']).updates.brewSuggestions, []);
  assert.deepEqual(updateOutput(['--clear', 'brew-suggestions']).updates.brewSuggestions, []);
  assert.deepEqual(updateOutput(['--clear', 'suggestions']).updates.brewSuggestions, []);
  // 和其它字段一起清：互不干扰
  const both = updateOutput(['--clear', 'brew-suggestions', '--clear', 'price', '--notes', '换豆单']);
  assert.deepEqual(both.updates.brewSuggestions, []);
  assert.equal(both.updates.price, '');
  assert.equal(both.updates.notes, '换豆单');
});

test('整组替换 / --clear 与增量参数互斥（直接报用法错误，不连库）', () => {
  const cases = [
    ['--suggestions-json', '[]', '--suggestion-add', '{"name":"x"}'],
    ['--suggestions-json', '[]', '--suggestion-remove', '1'],
    ['--clear', 'brew-suggestions', '--suggestion-remove', '1'],
    ['--clear', 'brew-suggestions', '--suggestion-add', '{"name":"x"}'],
    ['--clear', 'brew-suggestions', '--suggestions-json', '[]'],
  ];
  for (const extra of cases) {
    const result = failUpdate(extra);
    assert.match(result.stderr, /不能和/);
  }
});

test('bean update 只给增量建议参数也算「有修改项」', () => {
  const output = updateOutput(['--suggestion-remove', '1']);
  assert.deepEqual(output.updates, {});
  assert.deepEqual(output.suggestionOps, { remove: ['1'], set: [], add: [] });
});

test('可重复的 --suggestion-add / --suggestion-set / --suggestion-remove 按出现顺序收集', () => {
  const output = updateOutput([
    '--notes',
    '换豆单',
    '--suggestion-remove',
    '1',
    '--suggestion-remove',
    'abc-id',
    '--suggestion-add',
    '{"name":"新增 A"}',
    '--suggestion-add',
    '{"name":"新增 B"}',
    '--suggestion-set',
    JSON.stringify({ id: 'abc-id', name: '替换后', params: { coffee: '20g' } }),
  ]);
  assert.equal(output.updates.notes, '换豆单');
  assert.deepEqual(output.suggestionOps.remove, ['1', 'abc-id']);
  assert.equal(output.suggestionOps.add.length, 2);
  assert.equal(output.suggestionOps.add[0].name, '新增 A');
  assert.equal(output.suggestionOps.add[1].name, '新增 B');
  assert.notEqual(output.suggestionOps.add[0].id, output.suggestionOps.add[1].id);
  assert.equal(output.suggestionOps.set.length, 1);
  assert.equal(output.suggestionOps.set[0].id, 'abc-id');
  assert.equal(output.suggestionOps.set[0].name, '替换后');
});

test('坏的 JSON、错误类型、重复 id、set 不带 id 都按用法错误退出', () => {
  const cases = [
    { extra: ['--suggestion-add', '{bad json'], match: /不是合法 JSON/ },
    { extra: ['--suggestion-add', 'null'], match: /必须是 JSON 对象/ },
    { extra: ['--suggestion-add', '["not-object"]'], match: /必须是 JSON 对象/ },
    { extra: ['--suggestion-add', '{"name":"x","id":123}'], match: /id 必须是字符串/ },
    { extra: ['--suggestion-add', '{"name":"x","params":"oops"}'], match: /params 必须是 JSON 对象/ },
    { extra: ['--suggestion-add', '{"name":"x","params":{"extractionTime":"abc"}}'], match: /extractionTime 必须是正数秒数/ },
    { extra: ['--suggestion-add', '{"name":"x","params":{"extractionTime":0}}'], match: /extractionTime 必须是正数秒数/ },
    { extra: ['--suggestion-add', '{"params":{"liquidWeight":"abc"}}'], match: /liquidWeight 必须是正数克数/ },
    { extra: ['--suggestion-add', '{"stages":"nope"}'], match: /stages 必须是数组/ },
    { extra: ['--suggestion-add', '{"stages":[{"label":"x","duration":-1}]}'], match: /duration 必须是非负秒数/ },
    { extra: ['--suggestion-add', '{"stages":[{"label":"注水","water":"abc"}]}'], match: /water 必须是数字克数/ },
    { extra: ['--suggestion-add', '{"stages":[{"label":"x","pourType":"wait","valveStatus":"half"}]}'], match: /valveStatus/ },
    { extra: ['--suggestions-json', '{"name":"x"}'], match: /必须是 JSON 数组/ },
    {
      extra: ['--suggestions-json', JSON.stringify([{ id: 'dup' }, { id: 'dup' }])],
      match: /重复的 id/,
    },
    { extra: ['--suggestion-set', '{"name":"没有 id"}'], match: /缺少 id/ },
    { extra: ['--suggestion-remove', '   '], match: /不能为空/ },
  ];
  for (const { extra, match } of cases) {
    const result = failUpdate(extra);
    assert.match(result.stderr, match, `参数：${extra.join(' ')}\nstderr：${result.stderr}`);
  }
});

test('@文件 方式读取建议 JSON：支持 UTF-8 BOM，坏路径/坏 JSON 报用法错误', () => {
  const dir = mkdtempSync(join(tmpdir(), 'brew-cli-suggestions-'));
  try {
    const listFile = join(dir, 'suggestions.json');
    writeFileSync(
      listFile,
      '\uFEFF' + JSON.stringify([{ name: '文件里的建议', params: { coffee: '15g', ratio: '1:15' } }]),
      'utf8',
    );
    const replaced = updateOutput(['--suggestions-json', `@${listFile}`]);
    assert.equal(replaced.updates.brewSuggestions.length, 1);
    assert.equal(replaced.updates.brewSuggestions[0].name, '文件里的建议');
    assert.match(replaced.updates.brewSuggestions[0].id, UUID_RE);

    const singleFile = join(dir, 'one.json');
    writeFileSync(singleFile, JSON.stringify({ name: '文件新增', params: { ratio: '1:16' } }), 'utf8');
    const added = updateOutput(['--suggestion-add', `@${singleFile}`]);
    assert.equal(added.suggestionOps.add[0].name, '文件新增');
    assert.equal(added.suggestionOps.add[0].params.ratio, '1:16');

    const missing = failUpdate(['--suggestion-add', `@${join(dir, 'no-such-file.json')}`]);
    assert.match(missing.stderr, /读不到 JSON 文件/);

    const badFile = join(dir, 'bad.json');
    writeFileSync(badFile, '[{"name":', 'utf8');
    const bad = failUpdate(['--suggestions-json', `@${badFile}`]);
    assert.match(bad.stderr, /不是合法 JSON/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── 服务层：与普通字段同一次读取 / 同一次 compare-and-swap 写回 ────────────────

function createFakeSupabase({ rows = [] } = {}) {
  const updates = [];

  function from(table) {
    const state = { filters: [], limit: null, patch: null };
    const matches = (row) => {
      for (const filter of state.filters) {
        if (filter.op === 'is') {
          const value = row[filter.column];
          if (filter.value === null && value !== null && value !== undefined) return false;
          if (filter.value !== null && value !== filter.value) return false;
          continue;
        }
        if (row[filter.column] !== filter.value) return false;
      }
      return true;
    };
    const result = () => {
      if (state.patch) {
        const hits = rows.filter(matches);
        for (const row of hits) Object.assign(row, state.patch);
        updates.push({ table, patch: state.patch, matched: hits.length, filters: state.filters.map((f) => ({ ...f })) });
        return { data: hits.map((row) => ({ id: row.id })), error: null };
      }
      let hits = rows.filter(matches);
      if (state.limit !== null) hits = hits.slice(0, state.limit);
      return { data: hits, error: null };
    };
    const api = {
      select: () => api,
      eq: (column, value) => {
        state.filters.push({ op: 'eq', column, value });
        return api;
      },
      is: (column, value) => {
        state.filters.push({ op: 'is', column, value });
        return api;
      },
      limit: (n) => {
        state.limit = n;
        return api;
      },
      update: (patch) => {
        state.patch = patch;
        return api;
      },
      then: (onFulfilled, onRejected) => Promise.resolve(result()).then(onFulfilled, onRejected),
    };
    return api;
  }

  return { supabase: { from }, updates };
}

function makeRow(id, data) {
  return {
    id,
    data,
    user_id: 'default_user',
    updated_at: new Date(1766000000000).toISOString(),
    deleted_at: null,
  };
}

const SUGGESTION_A = {
  id: 's-a',
  name: 'A 不动',
  equipment: 'V60',
  params: { coffee: '15g', ratio: '1:15', temp: '92°C', grindSize: '中细' },
  stages: [{ label: '闷蒸', detail: '30g', pourType: 'circle', water: '30g', duration: 30, extraStageKey: 'keep' }],
  customTop: 'keep me',
};
const SUGGESTION_B = { id: 's-b', name: 'B 旧', params: { coffee: '18g' }, stages: [{ label: '一段', detail: '', water: '50g', duration: 20 }] };
const SUGGESTION_C = { id: 's-c', name: 'C 待删', params: { ratio: '1:16' } };

test('updateBean 把建议的删/替换/追加和其它字段合并在同一次 CAS 写回里', async () => {
  const row = makeRow('bean_1', {
    id: 'bean_1',
    name: '原豆名',
    notes: '旧备注',
    timestamp: 123,
    blendComponents: [{ origin: '埃塞俄比亚' }],
    brewSuggestions: [SUGGESTION_A, SUGGESTION_B, SUGGESTION_C],
  });
  const oldUpdatedAt = row.updated_at;
  const { supabase, updates } = createFakeSupabase({ rows: [row] });
  const newB = { id: 's-b', name: 'B 改', params: { coffee: '20g' } };
  const newD = { id: 's-d', name: 'D 新', params: { coffee: '15g' } };

  const result = await updateBean(
    supabase,
    'bean_1',
    { notes: '新备注' },
    'default_user',
    { suggestionOps: { remove: ['3'], set: [newB], add: [newD] } },
  );

  // 只写了一次：字段和建议在同一个 patch 里。
  assert.equal(updates.length, 1);
  const write = updates[0];
  assert.equal(write.table, 'coffee_beans');
  assert.equal(write.matched, 1);
  assert.equal(write.patch.data.id, 'bean_1');
  assert.equal(write.patch.data.notes, '新备注');
  assert.equal(write.patch.data.name, '原豆名');
  assert.equal(write.patch.data.timestamp, 123);
  assert.deepEqual(write.patch.data.blendComponents, [{ origin: '埃塞俄比亚' }]);

  // 序号 "3" 按修改前的列表解析成 C；B 整条替换；D 追加在末尾；A 原样保留（包括未知字段）。
  assert.deepEqual(write.patch.data.brewSuggestions, [SUGGESTION_A, newB, newD]);
  assert.deepEqual(result.brewSuggestions, [SUGGESTION_A, newB, newD]);
  assert.equal(result.notes, '新备注');

  // compare-and-swap：带上了读到的 updated_at、id、user_id，并要求未软删。
  assert.ok(write.filters.some((f) => f.op === 'eq' && f.column === 'updated_at' && f.value === oldUpdatedAt));
  assert.ok(write.filters.some((f) => f.op === 'eq' && f.column === 'user_id' && f.value === 'default_user'));
  assert.ok(write.filters.some((f) => f.op === 'eq' && f.column === 'id' && f.value === 'bean_1'));
  assert.ok(write.filters.some((f) => f.op === 'is' && f.column === 'deleted_at' && f.value === null));
  assert.equal(row.updated_at, write.patch.updated_at);
  assert.deepEqual(row.data.brewSuggestions, [SUGGESTION_A, newB, newD]);
});

test('updateBean 的增量操作按「先删、再整条替换、最后追加」执行，id 优先于序号', async () => {
  const numericId = { id: '1', name: 'id 恰好是数字 1' };
  const row = makeRow('bean_2', { name: '数字 id', brewSuggestions: [numericId, SUGGESTION_A, SUGGESTION_B] });
  const { supabase, updates } = createFakeSupabase({ rows: [row] });

  // remove "1" 命中 id 为 "1" 的条目；remove "2" 才按序号命中 A。
  // set SUGGESTION_B；add 一个被删掉的 id（s-a）是允许的（删后列表里已没有它）。
  const readded = { id: 's-a', name: 'A 重建', params: {} };
  const result = await updateBean(supabase, 'bean_2', {}, 'default_user', {
    suggestionOps: { remove: ['1', '2'], set: [SUGGESTION_B], add: [readded] },
  });
  assert.equal(updates.length, 1);
  assert.deepEqual(result.brewSuggestions, [SUGGESTION_B, readded]);
});

test('updateBean 也支持整组替换 brewSuggestions（与普通字段同一次写回）', async () => {
  const row = makeRow('bean_3', { name: '旧名', brewSuggestions: [SUGGESTION_A, SUGGESTION_B] });
  const { supabase, updates } = createFakeSupabase({ rows: [row] });
  const replacement = [{ id: 'only-one', name: '全新的', params: { coffee: '16g' } }];
  const result = await updateBean(supabase, 'bean_3', { name: '新名', brewSuggestions: replacement }, 'default_user');
  assert.equal(updates.length, 1);
  assert.deepEqual(result.brewSuggestions, replacement);
  assert.equal(result.name, '新名');
  assert.equal(row.data.name, '新名');
});

test('旧豆子还没有 brewSuggestions 时可以直接追加；删除/替换则报错且不写', async () => {
  const addRow = makeRow('bean_4', { name: '旧豆' });
  const first = createFakeSupabase({ rows: [addRow] });
  const added = await updateBean(first.supabase, 'bean_4', {}, 'default_user', {
    suggestionOps: { remove: [], set: [], add: [{ id: 'new-1', name: '第一条', params: { coffee: '15g' } }] },
  });
  assert.equal(first.updates.length, 1);
  assert.deepEqual(added.brewSuggestions, [{ id: 'new-1', name: '第一条', params: { coffee: '15g' } }]);
  assert.equal(addRow.data.name, '旧豆');

  const removeRow = makeRow('bean_5', { name: '旧豆' });
  const second = createFakeSupabase({ rows: [removeRow] });
  await assert.rejects(
    updateBean(second.supabase, 'bean_5', {}, 'default_user', { suggestionOps: { remove: ['1'], set: [], add: [] } }),
    /找不到要删除的萃取建议.*目前没有萃取建议/s,
  );
  assert.equal(second.updates.length, 0);

  const setRow = makeRow('bean_6', { name: '旧豆' });
  const third = createFakeSupabase({ rows: [setRow] });
  await assert.rejects(
    updateBean(third.supabase, 'bean_6', {}, 'default_user', {
      suggestionOps: { remove: [], set: [{ id: 's-x', name: '替换不存在的' }], add: [] },
    }),
    /找不到 id 为 "s-x" 的萃取建议/,
  );
  assert.equal(third.updates.length, 0);
});

test('删除/替换/追加找不到目标或 id 冲突时抛错，不产生任何写入（普通字段也不动）', async () => {
  const cases = [
    {
      label: '删除不存在的 id',
      ops: { remove: ['no-such-id'], set: [], add: [] },
      match: /找不到要删除的萃取建议（id 或序号 "no-such-id"）/,
    },
    {
      label: '删除越界序号',
      ops: { remove: ['9'], set: [], add: [] },
      match: /找不到要删除的萃取建议（id 或序号 "9"）/,
    },
    {
      label: '替换不存在的 id',
      ops: { remove: [], set: [{ id: 'no-such-id', name: 'x' }], add: [] },
      match: /找不到 id 为 "no-such-id" 的萃取建议/,
    },
    {
      label: '替换刚被删掉的条目',
      ops: { remove: ['s-a'], set: [{ id: 's-a', name: 'x' }], add: [] },
      match: /找不到 id 为 "s-a" 的萃取建议/,
    },
    {
      label: '追加已有 id',
      ops: { remove: [], set: [], add: [{ id: 's-b', name: '重复' }] },
      match: /萃取建议 id "s-b" 已经存在/,
    },
    {
      label: '同批追加重复 id',
      ops: { remove: [], set: [], add: [{ id: 'dup-add', name: '一' }, { id: 'dup-add', name: '二' }] },
      match: /萃取建议 id "dup-add" 已经存在/,
    },
  ];

  for (const { label, ops, match } of cases) {
    const row = makeRow('bean_err', { name: '不该被改', notes: 'old', brewSuggestions: [SUGGESTION_A, SUGGESTION_B] });
    const { supabase, updates } = createFakeSupabase({ rows: [row] });
    await assert.rejects(
      updateBean(supabase, 'bean_err', { notes: 'new' }, 'default_user', { suggestionOps: ops }),
      match,
      label,
    );
    assert.equal(updates.length, 0, `${label}：出错后不应有写入`);
    assert.equal(row.data.notes, 'old', `${label}：普通字段不应被单独写掉`);
    assert.equal(row.data.brewSuggestions.length, 2, `${label}：建议列表不应被改`);
  }
});

test('updateBean 拒绝同时整组替换和增量修改', async () => {
  const row = makeRow('bean_conflict', { name: '豆', brewSuggestions: [SUGGESTION_A] });
  const { supabase, updates } = createFakeSupabase({ rows: [row] });
  await assert.rejects(
    updateBean(supabase, 'bean_conflict', { brewSuggestions: [] }, 'default_user', {
      suggestionOps: { remove: [], set: [], add: [{ id: 's-new', name: '新' }] },
    }),
    /不能同时整组替换和增量修改/,
  );
  assert.equal(updates.length, 0);
});
