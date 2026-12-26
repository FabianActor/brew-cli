import { defineCommand } from 'citty';
import { createSupabaseClient } from '../../client.ts';
import { resolveConfig } from '../../config.ts';
import { createCommandLogger } from '../../logger.ts';
import { assertKnownFlags, nonEmptyString } from '../../lib/args.ts';
import { buildBlendComponents, componentFromFlags } from '../../lib/blendComponents.ts';
import { EXIT, exitWithError } from '../../lib/exit.ts';
import { printJson, warn } from '../../lib/output.ts';
import { redactImages } from '../../lib/images.ts';
import { parseDateOnly, parsePrice, resolveTransitFlags } from '../../lib/beanInput.ts';
import { BEAN_TYPES, normalizeRoastLevel } from '../../lib/roast.ts';
import { normalizeWeight } from '../../lib/weights.ts';
import { readImageAsDataUrl } from '../../lib/imageFile.ts';
import { BEAN_IMAGE_POLICY } from '../../lib/imagePolicy.ts';
import { getBean, updateBean } from '../../services/beans.ts';
import { isGreenBean, rejectGreenBean } from '../../lib/greenBeans.ts';
import { parseSuggestionFlags } from '../../lib/beanSuggestions.ts';

/** `--clear` 能清的标量字段：flag 名 → data 里的键名。 */
const CLEARABLE_SCALARS: Record<string, string> = {
  roaster: 'roaster',
  'roast-level': 'roastLevel',
  'bean-type': 'beanType',
  flavor: 'flavor',
  capacity: 'capacity',
  remaining: 'remaining',
  price: 'price',
  notes: 'notes',
  image: 'image',
  'back-image': 'backImage',
};

/** `--clear` 能清的成分字段：flag 名 → blendComponents 里的键名。 */
const CLEARABLE_COMPONENT_FLAGS: Record<string, string> = {
  origin: 'origin',
  country: 'country',
  region: 'region',
  estate: 'estate',
  'processing-station': 'processingStation',
  process: 'process',
  variety: 'variety',
  altitude: 'altitude',
  batch: 'batch',
};

const argsDef = {
id: { type: 'positional', required: true, description: 'Bean record ID.' },
  name: { type: 'string', description: 'Bean name.' },
  roaster: { type: 'string', description: 'Roaster name.' },
  'roast-level': { type: 'string', description: 'Roast level.' },
  capacity: { type: 'string', description: 'Total capacity.' },
  remaining: { type: 'string', description: 'Remaining amount.' },
  price: { type: 'string', description: '整包价格（元），只收数字，如 88 或 88.5。' },
  notes: { type: 'string', description: 'Notes.' },
  origin: { type: 'string', description: '产地（写进 blendComponents[--component-index]，编号从 1 开始）。' },
  process: { type: 'string', description: '处理法。' },
  country: { type: 'string', description: '产国。' },
  region: { type: 'string', description: '产区，如 "古吉 罕贝拉"。' },
  estate: { type: 'string', description: '庄园 / 处理厂 / 合作社。' },
  'processing-station': { type: 'string', description: '处理站。' },
  altitude: { type: 'string', description: '海拔，如 "1920-2020m"。' },
  variety: { type: 'string', description: '品种。' },
  batch: { type: 'string', description: '批次。' },
  percentage: { type: 'string', description: '成分占比 1-100。' },
  'component-index': { type: 'string', description: '改第几个成分，编号从 1 开始（默认 1）。' },
  component: {
    type: 'string',
    description:
      '整组替换成分，可重复：--component "origin=秘鲁;percentage=33" --component "origin=巴西;percentage=67"。',
  },
  'suggestions-json': {
    type: 'string',
    description:
      '整组替换豆子内部的萃取建议（JSON 数组，或 @文件路径）；[] 表示清空。每条形如 {"name":"冰手冲","equipment":"V60","params":{"coffee":"15g","ratio":"1:15","temp":"92°C","grindSize":"中细"},"stages":[{"label":"闷蒸","detail":"注入 30g 水，等待 30 秒","pourType":"circle","water":"30g","duration":30}]}。id 可省略（自动生成）；不能与 --suggestion-add / --suggestion-set / --suggestion-remove / --clear brew-suggestions 同用。',
  },
  'suggestion-add': {
    type: 'string',
    description:
      '追加一条萃取建议（JSON 对象，或 @文件路径），可重复；可不给 id（自动生成 UUID）。例：--suggestion-add \'{"name":"冰手冲","params":{"coffee":"15g","ratio":"1:15","temp":"92°C","grindSize":"中细"}}\'。',
  },
  'suggestion-set': {
    type: 'string',
    description:
      '按 id 整条替换一条已有萃取建议（JSON 对象，或 @文件路径，必须带原来的 id），可重复；没被替换的字段不会保留，未给的字段即清掉。',
  },
  'suggestion-remove': {
    type: 'string',
    description:
      '删除一条萃取建议：建议 id，或 1 起的序号（按修改前的列表，先 bean get 可看顺序），可重复。与 --suggestion-set / --suggestion-add 连用时先删、再替换、最后追加。',
  },
  'roast-date': { type: 'string', description: 'Roast date (YYYY-MM-DD).' },
  'bean-state': { type: 'string', description: '生豆（green）与状态互转暂不支持，请至 App 操作。' },
  'purchase-date': { type: 'string', description: '生豆字段，CLI 暂不支持（会被拒绝）。' },
  'in-transit': { type: 'boolean', description: '标记为在途（--no-in-transit 取消）。与 --is-frozen 互斥。' },
  'is-frozen': { type: 'boolean', description: '标记为冷冻保存（--no-frozen 取消）。与 --in-transit 互斥。' },
  'start-day': { type: 'string', description: 'Optimal start day after roast.' },
  'end-day': { type: 'string', description: 'Optimal end day after roast.' },
  'bean-type': { type: 'string', description: '豆种：filter / espresso / omni。' },
  flavor: { type: 'string', description: '风味，逗号分隔，如 "花香,莓果"。' },
  image: { type: 'string', description: '换正面图（本地文件），存成 data URL；支持 .jpg / .jpeg / .png / .webp / .gif，上限 0.3 MB、1024px（App 口径，CLI 不压缩）。' },
  'back-image': { type: 'string', description: '换背面图（本地文件），规则同 --image。' },
  clear: {
    type: 'string',
    description:
      '清空某个字段（可重复），如 --clear price --clear roaster。可清：roaster / roast-level / bean-type / flavor / capacity / remaining / price / notes / image / back-image / origin / country / region / estate / processing-station / process / variety / altitude / batch / brew-suggestions（把豆子内部绑定的萃取建议清空；也接受 suggestions）。',
  },
  'dry-run': { type: 'boolean', description: 'Preview the operation without executing.' },
  format: { type: 'string' },
} as const;

export default defineCommand({
  meta: {
    name: 'update',
    description: 'Update a coffee bean\'s fields.',
  },
  args: argsDef,
  async run({ args }) {
    const logger = createCommandLogger(['bean', 'update'], args as Record<string, unknown>);
    assertKnownFlags(args as Record<string, unknown>, argsDef, 'bean update');

    const updates: Record<string, unknown> = {};
    const name = nonEmptyString(args.name, '--name', '要改名字请给具体值');
    if (name !== undefined) updates.name = name;
    const roasterName = nonEmptyString(args.roaster, '--roaster');
    if (roasterName !== undefined) updates.roaster = roasterName;
    const roastLevelRaw = nonEmptyString(args['roast-level'], '--roast-level');
    if (roastLevelRaw !== undefined) {
      // 与 bean add 同一套归一化：把「浅度」补成「浅度烘焙」；不是标准值时提醒但仍照写。
      const normalized = normalizeRoastLevel(roastLevelRaw);
      if (normalized.warning) warn(normalized.warning);
      updates.roastLevel = normalized.value;
    }
    const beanType = nonEmptyString(args['bean-type'], '--bean-type');
    if (beanType !== undefined) {
      if (!BEAN_TYPES.includes(beanType as (typeof BEAN_TYPES)[number])) {
        exitWithError(`Error: --bean-type must be one of ${BEAN_TYPES.join(', ')}.`, EXIT.USAGE);
      }
      updates.beanType = beanType;
    }
    const flavorRaw = nonEmptyString(args.flavor, '--flavor');
    if (flavorRaw !== undefined) {
      updates.flavor = flavorRaw
        .split(/[,，]/)
        .map((item) => item.trim())
        .filter(Boolean);
    }
    const capacity = nonEmptyString(normalizeWeight(args.capacity), '--capacity', '用 150 或 150g');
    if (capacity !== undefined) updates.capacity = capacity;
    const remaining = nonEmptyString(normalizeWeight(args.remaining), '--remaining', '用 120 或 120g');
    if (remaining !== undefined) updates.remaining = remaining;
    const price = nonEmptyString(args.price, '--price');
    if (price !== undefined) updates.price = parsePrice(price);
    // notes 允许显式清空：--notes "" 视为"清掉备注"，这是唯一合法的空值。
    if (typeof args.notes === 'string') updates.notes = args.notes;

    // 照片和 App 一样存在 data 里：给文件就换成新图，--clear image / --clear back-image 清掉。
    for (const [argKey, dataKey, flag] of [
      ['image', 'image', '--image'],
      ['back-image', 'backImage', '--back-image'],
    ] as const) {
      const filePath = args[argKey];
      if (typeof filePath === 'string' && filePath) {
        try {
          updates[dataKey] = readImageAsDataUrl(filePath, { flag, policy: BEAN_IMAGE_POLICY });
        } catch (error) {
          exitWithError(`Error: ${error instanceof Error ? error.message : String(error)}`, EXIT.USAGE);
        }
      }
    }

    // 在途 / 冷冻：App 的显示状态，互斥。--no-in-transit / --no-frozen 取消。
    Object.assign(updates, resolveTransitFlags(args['in-transit'], args['is-frozen']));

    // 萃取建议：--suggestions-json 整组替换；--suggestion-add / --suggestion-set / --suggestion-remove
    // 在既有列表上增量改。先解析（还没连库）：JSON 不合法或字段类型不对都按 USAGE 退出。
    const suggestionPlan = parseSuggestionFlags(args as Record<string, unknown>);

    // 生豆在 CLI 里整体关闭（见 src/lib/greenBeans.ts）：既不给改状态，也不给写购买日期。
    if (args['bean-state'] !== undefined) rejectGreenBean();
    if (args['purchase-date'] !== undefined) rejectGreenBean();
    const componentSpecs = Array.isArray(args.component)
      ? args.component
      : typeof args.component === 'string' && args.component
        ? [args.component]
        : [];
    const componentFlags = componentFromFlags(args as Record<string, unknown>);

    if (componentSpecs.length > 0) {
      const components = buildBlendComponents(componentSpecs, {});
      updates.blendComponents = components;
    } else if (Object.keys(componentFlags).length > 0) {
      Object.assign(updates, componentFlags);
      const rawIndex = typeof args['component-index'] === 'string' ? Number(args['component-index']) : 1;
      if (!Number.isInteger(rawIndex) || rawIndex < 1) {
        exitWithError('Error: --component-index 必须是从 1 开始的整数。', EXIT.USAGE);
      }
      updates.componentIndex = rawIndex - 1;
    } else if (typeof args['component-index'] === 'string') {
      exitWithError('Error: --component-index 要配合成分字段（--origin / --region / --altitude …）使用。', EXIT.USAGE);
    }
    if (typeof args['roast-date'] === 'string' && args['roast-date']) {
      updates.roastDate = parseDateOnly(args['roast-date'], '--roast-date');
      // 给了烘焙日期通常意味着豆子已经到手；但如果用户显式说了「还在途」，就不覆盖他的判断。
      if (typeof args['in-transit'] !== 'boolean' && typeof args['is-frozen'] !== 'boolean') {
        updates.isInTransit = false;
      }
    }
    if (typeof args['start-day'] === 'string' && args['start-day']) {
      const n = Number(args['start-day']);
      if (!Number.isFinite(n) || n < 0) {
        exitWithError('Error: --start-day must be a non-negative number.', EXIT.USAGE);
      }
      updates.startDay = n;
    }
    if (typeof args['end-day'] === 'string' && args['end-day']) {
      const n = Number(args['end-day']);
      if (!Number.isFinite(n) || n < 0) {
        exitWithError('Error: --end-day must be a non-negative number.', EXIT.USAGE);
      }
      updates.endDay = n;
    }

    // --clear：显式清空某个字段。App 里这些字段都能删掉，CLI 也得能 —— 但不能靠
    // 「传个空字符串」来表达，那样和「忘了填」分不开，所以单独给一个开关。
    const clearRaw = args.clear as unknown;
    const clearSpecs = Array.isArray(clearRaw)
      ? clearRaw
      : typeof clearRaw === 'string' && clearRaw.trim()
        ? [clearRaw]
        : [];
    for (const spec of clearSpecs) {
      const field = String(spec).trim().toLowerCase().replace(/[_\s]+/g, '-');
      if (field === 'brew-suggestions' || field === 'suggestions') {
        if (suggestionPlan) {
          exitWithError(
            `Error: --clear ${field} 不能和萃取建议的整组/增量参数同时给。清空整组请只用 --clear ${field} 或 --suggestions-json []；否则去掉 --clear。`,
            EXIT.USAGE,
          );
        }
        updates.brewSuggestions = [];
        continue;
      }
      const scalarKey = CLEARABLE_SCALARS[field];
      if (scalarKey) {
        if (typeof args[field as keyof typeof args] === 'string' && args[field as keyof typeof args]) {
          exitWithError(`Error: --${field} 和 --clear ${field} 不能同时给。`, EXIT.USAGE);
        }
        updates[scalarKey] = '';
        continue;
      }
      const componentKey = CLEARABLE_COMPONENT_FLAGS[field];
      if (componentKey) {
        if (typeof args[field as keyof typeof args] === 'string' && args[field as keyof typeof args]) {
          exitWithError(`Error: --${field} 和 --clear ${field} 不能同时给。`, EXIT.USAGE);
        }
        updates[componentKey] = '';
        if (updates.componentIndex === undefined) {
          const rawIndex = typeof args['component-index'] === 'string' ? Number(args['component-index']) : 1;
          if (!Number.isInteger(rawIndex) || rawIndex < 1) {
            exitWithError('Error: --component-index 必须是从 1 开始的整数。', EXIT.USAGE);
          }
          updates.componentIndex = rawIndex - 1;
        }
        continue;
      }
      exitWithError(
        `Error: --clear 不认识字段 "${field}"。可清：${Object.keys(CLEARABLE_SCALARS).join(' / ')} / ${Object.keys(CLEARABLE_COMPONENT_FLAGS).join(' / ')} / brew-suggestions（也接受 suggestions）。`,
        EXIT.USAGE,
      );
    }

    if (suggestionPlan?.replace !== undefined) {
      updates.brewSuggestions = suggestionPlan.replace;
    }

    if (Object.keys(updates).length === 0 && !suggestionPlan?.ops) {
      exitWithError('No fields to update. Use --name, --roaster, etc.', EXIT.USAGE);
    }

    if (args['dry-run']) {
      const suggestionOps = suggestionPlan?.ops;
      if (args.format === 'json') {
        printJson({
          dryRun: true,
          action: 'update',
          id: args.id,
          updates,
          ...(suggestionOps ? { suggestionOps } : {}),
        });
      } else {
        // 增量修改要读当前行才知道最终数组；dry-run 不连库，只给出「会上报的修改动作」。
        const preview = suggestionOps ? { updates, suggestionOps } : updates;
        console.log(`[dry-run] Would update bean ${args.id}:\n${JSON.stringify(preview, null, 2)}`);
      }
      await logger.success();
      return;
    }

    try {
      const config = await resolveConfig();
      const supabase = createSupabaseClient(config);
      // 目标本身是生豆就拒绝：CLI 不支持生豆的任何写操作（详见 lib/greenBeans.ts）。
      const existing = await getBean(supabase, args.id, config.brewGuideUserId);
      if (existing && isGreenBean(existing)) rejectGreenBean();
      const result = await updateBean(
        supabase,
        args.id,
        updates,
        config.brewGuideUserId,
        suggestionPlan?.ops ? { suggestionOps: suggestionPlan.ops } : undefined,
      );

      if (!result) {
        await logger.error(`Bean ${args.id} not found`);
        exitWithError(`Bean ${args.id} not found.`, EXIT.FAILURE);
      }

      if (args.format === 'json') {
        // 和 `bean get` 一样把内嵌图片换成占位：不然一行 JSON 会把整段 base64 刷到屏幕上。
        printJson(redactImages(result as Record<string, unknown>, ['image', 'backImage']));
      } else {
        console.log(`Updated bean: ${result.name ?? args.id}`);
      }

      await logger.success();
    } catch (error) {
      await logger.error(error);
      const message = error instanceof Error ? error.message : String(error);
      exitWithError(`Error: ${message}`, EXIT.FAILURE);
    }
  },
});
