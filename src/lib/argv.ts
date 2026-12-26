/**
 * 进入 citty 之前的 argv 修正。
 *
 * 1. `roasters` 既是命令也是命令组（`roasters list` / `roasters logo`）。
 *    citty 没有「默认子命令」：有 subCommands 时它先跑子命令，之后仍会执行父命令的
 *    `run`；父命令只有 run、又没有位置参数时又会抛 `No command specified`。
 * 2. bean / note / equipment / method 的 get / delete / update 等命令把记录 ID 放在
 *    位置参数里。App 用 nanoid 生成 ID，字符集包含 `-`，首字符也可能就是 `-`。
 *    citty 的底层解析器会把任何以 `-` 开头的词当 flag，于是 `bean get -abc` 里的
 *    ID 会被拆成一串 flag，真正的 ID 反而丢了。ID 本身是合法数据，应该在这里给它
 *    加上 `--` 结束符保护；参数定义仍由各命令自己维护，这里从命令树读取。
 */
export function normalizeArgv(argv: string[], root?: CommandShape): string[] {
  const normalized = normalizeRoasters(argv);
  return root ? shieldIdArguments(normalized, root) : normalized;
}

function normalizeRoasters(argv: string[]): string[] {
  if (argv[0] !== 'roasters') return argv;

  const rest = argv.slice(1);
  if (rest.some((arg) => arg === '--help' || arg === '-h')) return argv;
  // 只省略了子命令（`roasters --format json`）才补 list：第一个词不是 flag 时
  // 可能真的是子命令，也可能拼错了，交给 citty 报「Unknown command」，别把错误吞掉。
  if (rest.length > 0 && !rest[0].startsWith('-')) return argv;

  return ['roasters', 'list', ...rest];
}

type FlagKind = 'string' | 'boolean';

/** citty 的命令定义是纯对象时就能静态读取。 */
export interface CommandShape {
  readonly args?: unknown;
  readonly subCommands?: unknown;
}

interface IdCommand {
  /** 命令在 argv 里占前几项（例如 `bean get` 是 2）。 */
  argvPrefixLength: number;
  /** 这个命令声明的长 flag → 是否带值。 */
  options: Map<string, FlagKind>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * 从命令树里找出「带唯一位置参数 id」的命令，并记下它们的全部 flag 类型。
 * 只需要处理静态 args / subCommands；本项目所有命令都是这样定义的。
 */
function collectIdCommands(root: CommandShape): Map<string, Map<string, FlagKind>> {
  const commands = new Map<string, Map<string, FlagKind>>();

  const visit = (node: unknown, path: string[]): void => {
    if (!isRecord(node)) return;

    const args = isRecord(node.args) ? node.args : {};
    const positionals = Object.entries(args).filter(
      ([, def]) => isRecord(def) && def.type === 'positional',
    );
    if (path.length > 0 && positionals.length === 1) {
      const options = new Map<string, FlagKind>();
      for (const [name, def] of Object.entries(args)) {
        if (isRecord(def) && (def.type === 'string' || def.type === 'boolean')) {
          options.set(name, def.type);
        }
      }
      commands.set(path.join(' '), options);
    }

    if (!isRecord(node.subCommands)) return;
    for (const [name, child] of Object.entries(node.subCommands)) {
      visit(child, [...path, name]);
    }
  };

  visit(root, []);
  return commands;
}

function findIdCommand(argv: string[], root: CommandShape): IdCommand | null {
  let found: IdCommand | null = null;
  for (const [commandPath, options] of collectIdCommands(root)) {
    const parts = commandPath.split(' ');
    if (parts.length > argv.length) continue;
    if (!parts.every((part, index) => argv[index] === part)) continue;
    if (found === null || parts.length > found.argvPrefixLength) {
      found = { argvPrefixLength: parts.length, options };
    }
  }
  return found;
}

interface KnownOption {
  kind: FlagKind;
  hasInlineValue: boolean;
}

/** 只识别长 flag；本 CLI 还没用 citty 的短别名。 */
function knownOption(token: string, options: Map<string, FlagKind>): KnownOption | null {
  if (!token.startsWith('--') || token === '--') return null;

  const body = token.slice(2);
  const equals = body.indexOf('=');
  const name = equals === -1 ? body : body.slice(0, equals);

  if (name.startsWith('no-') && options.has(name.slice(3))) {
    return { kind: 'boolean', hasInlineValue: true };
  }

  const kind = options.get(name);
  if (!kind) return null;
  return { kind, hasInlineValue: equals !== -1 };
}

/**
 * 若位置参数 ID 以 `-` 开头，把其它参数保持原顺序、ID 放到 `--` 后面。
 * citty 的 mri 解析器遇到 `--` 会把后面所有词原样放进位置参数，不再当 flag。
 *
 * 例：`bean get -jn-abc --format json` → `bean get --format json -- -jn-abc`
 * 普通 ID 原样返回，不改变任何既有调用。
 */
function shieldIdArguments(argv: string[], root: CommandShape): string[] {
  // 帮助优先；citty 自己也会扫描整个 argv 里的 -h / --help。
  if (argv.includes('--help') || argv.includes('-h')) return argv;

  const command = findIdCommand(argv, root);
  if (!command) return argv;

  const tail = argv.slice(command.argvPrefixLength);
  let idIndex = -1;

  for (let index = 0; index < tail.length; ) {
    const token = tail[index];

    // 用户已经手动写了 `--`，交给 citty 按标准语义处理。
    if (token === '--') break;

    const option = knownOption(token, command.options);
    if (option) {
      if (
        option.kind === 'string' &&
        !option.hasInlineValue &&
        tail[index + 1] !== undefined &&
        !tail[index + 1].startsWith('-')
      ) {
        index += 2;
      } else {
        index += 1;
      }
      continue;
    }

    // 第一个不是已知 flag、也不是 flag 取值的位置就是 ID。
    idIndex = index;
    break;
  }

  if (idIndex === -1) return argv;
  const id = tail[idIndex];
  if (!id.startsWith('-')) return argv;

  const otherArgs = tail.filter((_, index) => index !== idIndex);
  return [...argv.slice(0, command.argvPrefixLength), ...otherArgs, '--', id];
}
