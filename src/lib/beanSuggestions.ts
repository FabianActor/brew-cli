/**
 * 豆子内部绑定的萃取建议（coffee_beans.data.brewSuggestions）的输入校验与增量编辑。
 *
 * 数据口径来自 brew-guide-fabianfork（src/types/app.d.ts 的 BeanBrewSuggestion）：
 * - 每条建议：{ id, name?, equipment?, params{coffee?,ratio?,temp?,grindSize?,water?,extractionTime?,liquidWeight?}, stages? }
 * - App 保存时用 createSuggestionFromMethod 归一化：id 为 UUID；name/equipment 去空白后为空则省略；
 *   常规 params 只写 coffee/ratio/temp/grindSize 四个变量（意式另有 extractionTime/liquidWeight）；
 *   总水量由 App 按 coffee × ratio 推算（意式有 liquidWeight 时优先），params.water 只是旧数据或
 *   缺 ratio（意式又没有 liquidWeight）时的可选兜底——CLI 只保留调用方显式给的值，不自动计算或补写；
 *   stages 为空则省略；stages[].water 是「本段新增注水量」，写成 "30g"（wait 步骤为空串）。
 * - 建议按豆子整组数组保存，不改器具方案库；本模块只负责 CLI 侧的解析、校验和增量合并。
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { EXIT, exitWithError } from './exit.ts';

export interface SuggestionOps {
  /** 要删除的目标：建议 id，或 1 起的序号（在既有列表上解析）。 */
  remove: string[];
  /** 整条替换已有建议（每条必须带已有 id）。 */
  set: Array<Record<string, unknown>>;
  /** 追加的新建议（id 已补齐）。 */
  add: Array<Record<string, unknown>>;
}

export interface SuggestionFlagPlan {
  /** --suggestions-json：整组替换，[] 表示清空。 */
  replace?: Array<Record<string, unknown>>;
  /** --suggestion-add / --suggestion-set / --suggestion-remove。 */
  ops?: SuggestionOps;
}

/**
 * 与 App 的 BeanBrewSuggestion.params 对齐的可选字符串键。
 * water 是可选兜底：常规四变量齐全时不用写（App 按 coffee × ratio 推算，意式有 liquidWeight 时优先），
 * CLI 只在调用方显式给出时保留，不自动补写。
 */
const STRING_PARAM_KEYS = ['coffee', 'ratio', 'temp', 'grindSize', 'water'] as const;

const ADD_EXAMPLE =
  '{"name":"冰手冲","equipment":"V60","params":{"coffee":"15g","ratio":"1:15","temp":"92°C","grindSize":"中细"},"stages":[{"label":"闷蒸","detail":"注入 30g 水，等待 30 秒","pourType":"circle","water":"30g","duration":30}]}';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function usageError(message: string): never {
  exitWithError(`Error: ${message}`, EXIT.USAGE);
}

/** citty 的可重复参数：单次出现是 string，多次出现是 string[]。 */
function collectRawValues(value: unknown, flag: string): string[] {
  if (value === undefined || value === null) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) {
    return value.map((item) => {
      if (typeof item !== 'string') usageError(`${flag} 的值必须是字符串。`);
      return item;
    });
  }
  usageError(`${flag} 缺少值：给 JSON，或用 @文件路径 指向一个 JSON 文件。`);
}

/**
 * 读取一个 JSON 参数：内联 JSON，或 `@文件路径`（文件可带 UTF-8 BOM）。
 * Windows 下内联 JSON 的双引号容易被 shell 吞掉，长内容建议写文件后用 @ 传入。
 */
function readJsonValue(raw: string, flag: string): unknown {
  let text = raw.trim();
  if (!text) usageError(`${flag} 的值不能为空：给 JSON，或用 @文件路径 指向一个 JSON 文件。`);
  if (text.startsWith('@')) {
    const filePath = text.slice(1).trim();
    if (!filePath) usageError(`${flag} 的 @ 后面缺少文件路径。`);
    try {
      text = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      usageError(`${flag} 读不到 JSON 文件 "${filePath}"：${reason}`);
    }
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    usageError(
      `${flag} 不是合法 JSON（${reason}）。含双引号时建议把 JSON 写进文件再用 @文件路径，例如 --suggestion-add @suggestion.json。`,
    );
  }
}

function normalizeOptionalString(value: unknown, context: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') usageError(`${context} 必须是字符串。`);
  const trimmed = value.trim();
  return trimmed || undefined;
}

function normalizeParamString(value: unknown, context: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) usageError(`${context} 必须是有限数字或字符串。`);
    return String(value);
  }
  if (typeof value !== 'string') usageError(`${context} 必须是字符串（数字也可以，会被转成字符串）。`);
  const trimmed = value.trim();
  return trimmed || undefined;
}

/** 液重统一写成 "36g"（App 的 createSuggestionFromMethod 会给纯数字补 g）。 */
function normalizeLiquidWeight(value: unknown, context: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  let text: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) usageError(`${context} 必须是正数克数（如 "36g" 或 36）。`);
    text = String(value);
  } else if (typeof value === 'string') {
    text = value.trim();
    if (!text) return undefined;
  } else {
    usageError(`${context} 必须是正数克数（如 "36g" 或 36）。`);
  }
  const match = text.match(/^(\d+(?:\.\d+)?)\s*(?:g|克)?$/i);
  const amount = match ? Number(match[1]) : NaN;
  if (!Number.isFinite(amount) || amount <= 0) {
    usageError(`${context} 必须是正数克数（如 "36g" 或 36），收到 "${String(value)}"。`);
  }
  return `${amount}g`;
}

/** 意式萃取时间：先要求是正数，单位秒；App 里存 number。 */
function normalizeExtractionTime(value: unknown, context: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  let amount: number;
  if (typeof value === 'number') {
    amount = value;
  } else if (typeof value === 'string' && value.trim() !== '') {
    amount = Number(value.trim());
  } else {
    usageError(`${context} 必须是正数秒数（如 28）。`);
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    usageError(`${context} 必须是正数秒数（如 28），收到 ${JSON.stringify(value)}。`);
  }
  return amount;
}

function normalizeSuggestionParams(raw: unknown, context: string): Record<string, unknown> {
  const rawParams = raw === undefined || raw === null ? {} : raw;
  if (!isPlainObject(rawParams)) {
    usageError(
      `${context}.params 必须是 JSON 对象（如 {"coffee":"15g","ratio":"1:15","temp":"92°C","grindSize":"中细"}）。`,
    );
  }
  // 保留未知键，避免把 App 未来新增的字段吃掉；已知字段按 App 口径归一化。
  const params: Record<string, unknown> = { ...rawParams };
  for (const key of STRING_PARAM_KEYS) {
    const normalized = normalizeParamString(rawParams[key], `${context}.params.${key}`);
    if (normalized === undefined) delete params[key];
    else params[key] = normalized;
  }
  const extractionTime = normalizeExtractionTime(rawParams.extractionTime, `${context}.params.extractionTime`);
  if (extractionTime === undefined) delete params.extractionTime;
  else params.extractionTime = extractionTime;

  const liquidWeight = normalizeLiquidWeight(rawParams.liquidWeight, `${context}.params.liquidWeight`);
  if (liquidWeight === undefined) delete params.liquidWeight;
  else params.liquidWeight = liquidWeight;

  return params;
}

/** 解析步骤里的水量（克）：接受数字或 "30g" / "30" 这类以数字开头的字符串。 */
function parseStageWater(value: unknown, context: string): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) usageError(`${context} 必须是正数克数（如 "30g" 或 30）。`);
    return value;
  }
  if (typeof value !== 'string') usageError(`${context} 必须是数字克数（如 "30g" 或 30）。`);
  const text = value.trim();
  if (!text) return null;
  const match = text.match(/^\d+(?:\.\d+)?/);
  const amount = match ? Number(match[0]) : NaN;
  if (!Number.isFinite(amount) || amount <= 0) {
    usageError(`${context} 必须是数字克数（如 "30g" 或 30），收到 "${value}"。`);
  }
  return amount;
}

/**
 * 归一化单个步骤，口径同 App 的 createSuggestionFromMethod：
 * - pourType 缺省为 circle；water 统一成 "30g"（wait 步骤固定为空串）
 * - duration 必填性放宽：给了就必须是非负有限秒数（没有 duration 的步骤 App 不会当作可直接执行的完整步骤）
 * - label/detail 缺省为空串（计时页会显示「阶段 N」之类的兜底）
 * - 兼容旧字段名 name → label；旧字段 time / pourTime 原样保留（time 是累计时间，不能当成 duration）
 */
function normalizeSuggestionStage(raw: unknown, context: string): Record<string, unknown> {
  if (!isPlainObject(raw)) usageError(`${context} 必须是 JSON 对象。`);
  const stage: Record<string, unknown> = { ...raw };

  const rawLabel = raw.label ?? raw.name;
  if (rawLabel === undefined || rawLabel === null) stage.label = '';
  else if (typeof rawLabel === 'string') stage.label = rawLabel.trim();
  else usageError(`${context} 的 label 必须是字符串。`);
  if (raw.label === undefined || raw.label === null) delete stage.name;

  if (raw.detail === undefined || raw.detail === null) stage.detail = '';
  else if (typeof raw.detail === 'string') stage.detail = raw.detail.trim();
  else if (typeof raw.detail === 'number') stage.detail = String(raw.detail);
  else usageError(`${context} 的 detail 必须是字符串。`);

  let pourType = 'circle';
  if (raw.pourType !== undefined && raw.pourType !== null) {
    if (typeof raw.pourType !== 'string') {
      usageError(`${context} 的 pourType 必须是字符串（circle / center / wait / bypass / extraction / beverage 等）。`);
    }
    const trimmed = raw.pourType.trim();
    if (trimmed) pourType = trimmed;
  }
  stage.pourType = pourType;

  if (pourType === 'wait') {
    // 等待步骤不注水；App 保存时也写成空串，避免把等待误计入总水量。
    stage.water = '';
  } else {
    const amount = parseStageWater(raw.water, `${context}.water`);
    stage.water = amount === null ? '' : `${Number(amount.toFixed(1))}g`;
  }

  const rawDuration = raw.duration;
  if (rawDuration !== undefined && rawDuration !== null) {
    let duration: number;
    if (typeof rawDuration === 'number') duration = rawDuration;
    else if (typeof rawDuration === 'string' && rawDuration.trim() !== '') duration = Number(rawDuration.trim());
    else usageError(`${context} 的 duration 必须是非负秒数。`);
    if (!Number.isFinite(duration) || duration < 0) usageError(`${context} 的 duration 必须是非负秒数。`);
    stage.duration = duration;
  }

  if (raw.valveStatus !== undefined && raw.valveStatus !== null) {
    if (raw.valveStatus !== 'open' && raw.valveStatus !== 'closed') {
      usageError(`${context} 的 valveStatus 只能是 "open" 或 "closed"。`);
    }
  }

  return stage;
}

export interface NormalizeSuggestionOptions {
  /** 没有 id 时直接报错（--suggestion-set 必须带已有 id）；默认自动生成 UUID。 */
  requireId?: boolean;
}

/**
 * 校验并归一化一条萃取建议。未知字段保留；输出可以直接写进 brewSuggestions。
 * 校验失败按 USAGE（exit 2）退出，和 parseStages 的处理方式一致。
 */
export function normalizeSuggestion(
  raw: unknown,
  context: string,
  options: NormalizeSuggestionOptions = {},
): Record<string, unknown> {
  if (!isPlainObject(raw)) usageError(`${context} 必须是 JSON 对象，例如：'${ADD_EXAMPLE}'。`);
  const result: Record<string, unknown> = { ...raw };

  if (raw.id === undefined || raw.id === null || (typeof raw.id === 'string' && raw.id.trim() === '')) {
    if (options.requireId) {
      usageError(
        `${context} 缺少 id。--suggestion-set 是整条替换已有建议，JSON 里必须带原来的 id；新增请用 --suggestion-add（可不给 id，会自动生成）。`,
      );
    }
    result.id = randomUUID();
  } else if (typeof raw.id !== 'string') {
    usageError(`${context} 的 id 必须是字符串。`);
  } else {
    result.id = raw.id.trim();
  }

  for (const field of ['name', 'equipment'] as const) {
    const normalized = normalizeOptionalString(raw[field], `${context}.${field}`);
    if (normalized === undefined) delete result[field];
    else result[field] = normalized;
  }

  result.params = normalizeSuggestionParams(raw.params, context);

  if (raw.stages === undefined || raw.stages === null) {
    delete result.stages;
  } else if (!Array.isArray(raw.stages)) {
    usageError(`${context} 的 stages 必须是数组（每项是一个步骤对象）。`);
  } else if (raw.stages.length === 0) {
    // App 保存时没有步骤就省略 stages 字段。
    delete result.stages;
  } else {
    result.stages = raw.stages.map((stage, index) =>
      normalizeSuggestionStage(stage, `${context} 的 stages[${index}]`),
    );
  }

  return result;
}

/** 解析 --suggestions-json：必须是数组，元素逐条归一化，id 自动补齐并保证唯一。 */
export function parseSuggestionsJson(raw: string, flag = '--suggestions-json'): Array<Record<string, unknown>> {
  const value = readJsonValue(raw, flag);
  if (!Array.isArray(value)) {
    usageError(
      `${flag} 必须是 JSON 数组（整组萃取建议），例如 '[${ADD_EXAMPLE}]'。要清空请给 [] 或 --clear brew-suggestions。`,
    );
  }
  const seen = new Set<string>();
  return value.map((item, index) => {
    const normalized = normalizeSuggestion(item, `${flag} 第 ${index + 1} 条`);
    const id = String(normalized.id);
    if (seen.has(id)) usageError(`${flag} 里出现重复的 id "${id}"；每条建议的 id 必须唯一。`);
    seen.add(id);
    return normalized;
  });
}

/**
 * 读取 bean update 上的萃取建议参数，产出执行计划；没有给任何建议参数时返回 undefined。
 * 下面几个 flag 的原始值来自 citty（字符串或字符串数组）。
 */
export function parseSuggestionFlags(args: Record<string, unknown>): SuggestionFlagPlan | undefined {
  const replaceValues = collectRawValues(args['suggestions-json'], '--suggestions-json');
  const addValues = collectRawValues(args['suggestion-add'], '--suggestion-add');
  const setValues = collectRawValues(args['suggestion-set'], '--suggestion-set');
  const removeValues = collectRawValues(args['suggestion-remove'], '--suggestion-remove');

  const hasIncremental = addValues.length > 0 || setValues.length > 0 || removeValues.length > 0;

  if (replaceValues.length > 0) {
    if (replaceValues.length > 1) usageError('--suggestions-json 只能给一次：它一次替换整组建议。');
    if (hasIncremental) {
      usageError(
        '--suggestions-json 是整组替换，不能和 --suggestion-add / --suggestion-set / --suggestion-remove 同时使用。增量修改只用后者；整组改请先用 bean get 看当前建议，再一次性给完整数组。',
      );
    }
    return { replace: parseSuggestionsJson(replaceValues[0], '--suggestions-json') };
  }

  if (!hasIncremental) return undefined;

  const add = addValues.map((raw, index) => {
    const context = `--suggestion-add 第 ${index + 1} 条`;
    return normalizeSuggestion(readJsonValue(raw, context), context);
  });
  const set = setValues.map((raw, index) => {
    const context = `--suggestion-set 第 ${index + 1} 条`;
    return normalizeSuggestion(readJsonValue(raw, context), context, { requireId: true });
  });
  const remove = removeValues.map((raw, index) => {
    const target = raw.trim();
    if (!target) usageError(`--suggestion-remove 第 ${index + 1} 个值不能为空：给建议 id，或 1 起的序号。`);
    return target;
  });

  return { ops: { remove, set, add } };
}

function describeSuggestions(items: unknown[]): string {
  if (items.length === 0) return '这款豆子目前没有萃取建议。';
  const lines = items.map((item, index) => {
    if (!isPlainObject(item)) return `  ${index + 1}. (无法识别的条目)`;
    const id = typeof item.id === 'string' ? item.id : '(无 id)';
    const name = typeof item.name === 'string' && item.name.trim() ? ` ${item.name.trim()}` : '';
    return `  ${index + 1}. ${id}${name}`;
  });
  return `当前共 ${items.length} 条：\n${lines.join('\n')}`;
}

/**
 * 在既有 brewSuggestions 上执行增量修改：先删（全部按修改前的列表解析目标），再整条替换，最后追加。
 * 不会改写没被操作到的既有条目；任何目标不存在都抛错（由调用方按失败退出，不静默跳过）。
 */
export function applySuggestionOps(existingRaw: unknown, ops: SuggestionOps): unknown[] {
  const existing: unknown[] = Array.isArray(existingRaw) ? [...existingRaw] : [];

  const removeIndexes = new Set<number>();
  for (const target of ops.remove) {
    // 先按 id 精确匹配，再退到 1 起的序号；典型 UUID 不会和纯数字冲突。
    let index = existing.findIndex((item) => isPlainObject(item) && item.id === target);
    if (index === -1 && /^\d+$/.test(target)) {
      const number = Number(target);
      if (Number.isInteger(number) && number >= 1 && number <= existing.length) index = number - 1;
    }
    if (index === -1) {
      throw new Error(`找不到要删除的萃取建议（id 或序号 "${target}"）。${describeSuggestions(existing)}`);
    }
    removeIndexes.add(index);
  }

  let list: unknown[] = existing.filter((_, index) => !removeIndexes.has(index));

  for (const suggestion of ops.set) {
    const id = String(suggestion.id);
    const index = list.findIndex((item) => isPlainObject(item) && item.id === id);
    if (index === -1) {
      throw new Error(
        `找不到 id 为 "${id}" 的萃取建议，--suggestion-set 只能整条替换已有建议（新增请用 --suggestion-add）。${describeSuggestions(list)}`,
      );
    }
    list = list.map((item, itemIndex) => (itemIndex === index ? { ...suggestion } : item));
  }

  for (const suggestion of ops.add) {
    const id = suggestion.id;
    if (list.some((item) => isPlainObject(item) && item.id === id)) {
      throw new Error(
        `萃取建议 id "${String(id)}" 已经存在，不能再用 --suggestion-add 追加；要整条替换请用 --suggestion-set，或换一个 id。`,
      );
    }
    list.push({ ...suggestion });
  }

  return list;
}
