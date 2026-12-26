# AGENTS.md

Guidance for coding agents working in this repository. This is the single source of truth for agent instructions — no per-tool copies.

## Project overview

`brew-cli` — a standalone Citty CLI for operating [brew-guide](https://github.com/chuthree/brew-guide) data in Supabase: coffee beans, brewing notes, equipment, brewing methods, roasters. It talks to the same tables the app syncs, so a record written here shows up in the app.

The `master` line is published to npm as **`@fabianactor/brew-cli`** (the unscoped `brew-cli` name is a permanently retired npm tombstone — do not try to use it), command name **`brew-guide`**. The `brew-cli-for-bgf` branch checked out here is built and used locally only — it has no npm publishing workflow and is never published to npm. `npm link` still works for a local build; `package.json` version is bumped by hand and tagged locally (`-bgf.N` prerelease).

### Branch-specific rules (`brew-cli-for-bgf`)

- This branch is the local-only CLI companion of [`brew-guide-fabianfork`](https://github.com/FabianActor/brew-guide-fabianfork). Do not add an npm publish/release workflow, a `prepublishOnly` script, or instructions telling users to install this branch from npm. `package.json` is `private`; versions are `<upstream base>-bgf.<N>` and tags are local source markers only.
- `coffee_beans.data.brewSuggestions` is a fork-only field. Edit it only through `src/lib/beanSuggestions.ts` and `bean update --suggestion-*` / `--suggestions-json` / `--clear brew-suggestions`; the schema notes live in `docs/supabase.md` and the agent workflow in `skills/brew-guide/references/bean-update.md`. Upstream brew-guide cannot render this field.
- `update-check` treats every `-bgf.N` version as a local build: `maybeNotifyUpdate`, `startBackgroundUpdateCheck` and `checkForUpdate` must not query npm, write the update cache, or print an npm install command. The non-bgf branch of `src/lib/updateCheck.ts` is upstream compatibility only; keep the local-build short circuit.
- `.github/workflows/ci.yml` is verify-only and its push trigger is `brew-cli-for-bgf`; `.github/workflows/publish.yml` must not be reintroduced. README and skills are written branch-first, not as an upstream manual with branch patches.

## Tech stack

- Node.js >= 18, TypeScript (ESM, `NodeNext`, strict)
- CLI framework: `citty`
- Supabase: `@supabase/supabase-js`
- Config loader: `c12`
- Bundler: `tsup` (esm, node18 target, shebang banner)
- Tests: node built-in test runner via `tsx`

## Commands

```bash
npm run dev               # run CLI from source via tsx (src/main.ts)
npm run build             # tsup bundle → dist/main.js (+ scripts/chmod-bin.mjs postbuild)
npm run build:watch       # watch mode
npm run typecheck         # tsc --noEmit
npm test                  # npm run typecheck && node --import tsx --test
npm link                  # expose the built CLI as `brew-guide` globally
```

Run a single test: `node --import tsx --test tests/bean-add.test.mjs`.

`tests/init.test.mjs` and `tests/config.test.mjs` contain POSIX-only assertions (0600 file mode) that skip on Windows — 11 skipped tests there is expected on this machine.

## Project layout

```
src/
  main.ts              # citty entry, subcommands registered here
  client.ts            # Supabase client factory
  config.ts            # c12 config loader; ~/.config/brew-guide/config.json
  logger.ts paths.ts
  commands/            # bean/ equipment/ method/ note/ roasters/ + init.ts backup.ts updateCheck.ts
  services/            # Supabase data access: base tables beans notes equipment methods roasters settings
  tools/               # upsertBean.ts / upsertNote.ts — the only write paths (record helpers)
  lib/                 # args argv exit output query summary weights ids blendComponents beanInput flavorPeriod crudCommands images imageFile imagePolicy timestamps roast noteInput equipmentTypes updateCheck greenBeans roasterLogo
  types/
tests/                 # *.test.mjs, node --test
skills/brew-guide/     # SKILL.md + references/ (agent-facing usage docs)
docs/supabase.md       # authoritative Supabase conventions — read first for DB work
CHANGELOG.md           # user-facing change log, one section per released version
```

## Supabase rules (critical — do not skip)

If a task touches Supabase access, schema assumptions, RPCs, RLS, SQL, or `@supabase/supabase-js` usage: read `docs/supabase.md` first, then look at the relevant `src/services/*` file, then change code.

### Data model facts

- The config field is `supabaseKey` (env `BREW_GUIDE_SUPABASE_KEY`), holding a publishable / legacy anon key — **not** a service_role key, and it does not bypass RLS. brew-guide's schema enables RLS with `USING (true)` / `WITH CHECK (true)` and grants CRUD to `anon`, so this key works there; the permission boundary **is** the RLS policy. The legacy config field `supabaseServiceRoleKey` is still read (with a stderr warning) — only for backwards compatibility, never write it.
- Tables: `coffee_beans`, `brewing_notes`, `custom_equipments`, `custom_methods`, `user_settings`. All rows are scoped by `user_id`; primary key is `(id, user_id)`, hence `onConflict: 'id,user_id'`.
- `user_id` is effectively a constant: the app hard-codes `DEFAULT_USER_ID = 'default_user'` (`brew-guide/src/lib/supabase/syncOperations.ts:190`), so `src/config.ts` exports the same `DEFAULT_USER_ID`, `init` does not ask for it, and any other value is a different, app-invisible dataset — `resolveConfig` warns on stderr when one is configured. `BREW_GUIDE_USER_ID` stays as the deliberate escape hatch.
- Business payload lives in the `data` JSONB column; `id` is mirrored into `data.id`.
- Soft delete via `deleted_at`. Every write sets `deleted_at: null`, so writing to a soft-deleted id **revives** it. Lists read `deleted_at is null` only.
- Writes are read-modify-write, so they must not clobber concurrent app edits: pass the `updated_at` you read into `upsertRecord` / `softDeleteRecord` (compare-and-swap, same convention as `brew-guide/src/lib/supabase/syncOperations.ts:867-878`). Zero affected rows throws `StaleRecordError` — report it, don't retry silently. Only fresh inserts (and the `upsertBeanRecord` / `upsertNoteRecord` tool layer) skip the guard.
- `fetchActiveRecords` pages with `.range()` in 500-row batches; never read a table with a single unbounded `select` (PostgREST caps the response and drops the rest silently).
- Time values inside `data` are **milliseconds since epoch**, not ISO strings (`timestamp`, `updatedAt`).
- Origin lives in `data.blendComponents[]`; flat flags (`--origin`, `--region`, …) are merged into the first component and removed from the top level on write.

- Inline photos (`data.image` / `data.backImage`, `brewing_notes.data.image`) are data URLs capped by purpose, mirroring the upstream app's compression targets (`brew-guide/src/lib/images/imagePolicy.ts`): **beans ≤ 0.3 MB, notes ≤ 0.1 MB, roaster logos ≤ 0.12 MB, input files ≤ 50 MB**. `src/lib/imageFile.ts` enforces the cap because the CLI never re-encodes (no image codec dependency); GIFs are exempt because the app stores them raw, so they only warn. `MAX_RECORD_PAYLOAD_BYTES` in `src/lib/images.ts` (3 MB) is a whole-row backstop, not the photo limit.
- Bean state: `data.beanState` is `roasted` (default) or `green`. Green beans carry `purchaseDate` and have **no** `roastDate`, `roastLevel`, `startDay` or `endDay` — the app swaps 「烘焙日期」for 「购买日期」. `isInTransit` and `isFrozen` are mutually exclusive display states, both default `false`.
- **Green beans are out of scope for the CLI** (`src/lib/greenBeans.ts`): every green-related entry point rejects with 「暂不支持生豆系列操作，请至 APP 查看并操作。」 — `--bean-state green` / `--purchase-date`, any `bean get/update/delete/consume` whose target is green, `note add --bean-id <green>`, and `bean list` hides them (with a stderr count). The app treats green beans as a workflow (purchase date, inventory, roasting records, `RoastingManager` conversion), so writing fields here produces state the app cannot render. Do not add a green-bean write path without implementing that workflow.
- Never invent bean content that the caller did not provide: roast level, flavor period (`startDay`/`endDay`) and in-transit used to be filled with guesses in `src/tools/upsertBean.ts`, which silently overrode whatever the command layer decided. Only shape defaults (`beanType`, `beanState`, `isFrozen`) belong there.
- Flavor period defaults come from the app's own settings: `user_settings.data.appSettings` (`roasterConfigs[].flavorPeriod` → `customFlavorPeriod` → built-in preset). Resolution lives in `src/lib/flavorPeriod.ts` and is read through `src/services/settings.ts`; `user_settings` has no `deleted_at` column, so it does not go through `services/base.ts`.
- Roaster logos also live in `user_settings.data.appSettings.roasterConfigs[]` (one entry per roaster: `{ roasterName, logoData?, logoUpdatedAt?, flavorPeriod?, updatedAt }`). `roasters logo` writes them through `fetchSettingsRow` + `updateSettingsData` (whole-row compare-and-swap, same `updated_at` guard as the tables) and must copy the app's versioning rule from `brew-guide/src/lib/stores/settingsStore.ts:544-578`: `logoUpdatedAt = Math.max(now, old + 1)`, `updatedAt = now`, and clearing deletes the key instead of blanking it — the app uses `logoUpdatedAt` to decide whether to re-fetch.
- `custom_methods` is **one row per equipment**, not per method: `data.equipmentId` + `data.methods[]`, each method `{ id: 'method-<ms>-<7 chars>', name, params{…}, timestamp }`. Method ids must come from `src/lib/ids.ts` so the equipment ↔ methods join keeps working.
- `roasters` depends on the Postgres RPC `public.get_all_roasters()`. That function is **not** in brew-guide's schema; any fresh Supabase project needs the DDL from README.

### Change rules

1. Preserve `user_id` scoping unless the task explicitly changes tenancy.
2. Preserve soft-delete semantics unless the task explicitly changes deletion behavior.
3. Do not change the `get_all_roasters()` contract without updating README and SQL.
4. If payload shape assumptions change, update `docs/supabase.md`, README and the affected `skills/brew-guide/` reference in the same change.
5. Any user-visible change gets a line in `CHANGELOG.md` under the current `[<base>-bgf.<N>]` section (or `[未发布]` while pending) — added / changed / fixed / breaking, with the old behavior. This branch has no npm upgrade command; its update step is `git pull` + `npm run build`.

## Code conventions

- ESM only (`"type": "module"`); import with `.ts` extensions (`allowImportingTsExtensions` + `rewriteRelativeImportExtensions`).
- Strict TypeScript — no `any` drift.
- One subcommand per file under `src/commands/<group>/`, re-exported from the group `index.ts`.
- Data access goes through `src/services/*`. Commands must not build queries themselves (the one exception is `src/lib/query.ts`'s paged list helper).
- Every command validates its own flags: build `const argsDef = { … } as const;` and call `assertKnownFlags(args, argsDef, '<group> <command>')` in `run()` — **`as const` is required**, otherwise citty's positional types widen.
- Exit through `exitWithError(message, EXIT.…)` from `src/lib/exit.ts`; route caught errors through `exitForError(error)`. Never call `process.exit` directly.
- Output: `printJson(value)` for `--format json` (single-line, stdout), `warn()` for diagnostics (stderr). Human-readable text goes to stdout. `printJson` escapes non-ASCII to `\uXXXX` on Windows when stdout is not a terminal (`BREW_GUIDE_JSON_ASCII` overrides) — a GBK console would otherwise eat the quotes and break the payload; never re-implement JSON printing with `console.log`.
- Human list rows go through `formatFields(...)` in `src/lib/output.ts`: it keeps empty columns as `-`. Never `.filter(Boolean)` a row — dropping a column shifts every value after it onto the wrong heading.
- Never truncate an ID in command output. A list whose IDs are unusable as the next command's argument is not a listing.
- get/delete commands are generated by `createGetCommand` / `createDeleteCommand` in `src/lib/crudCommands.ts` — extend the factory instead of hand-writing a sixth copy. Entities that store inline base64 photos (`coffee_beans.image`/`backImage`, `brewing_notes.image`) declare `imageFields` on the get spec: the factory swaps each photo for a `[image N KB…]` placeholder unless the user passes `--with-images`.
- Update checks must never block a command: upstream's `src/lib/updateCheck.ts` prints from a local cache (`update-check.json` next to the config) and only refreshes that cache in the background. On this branch `-bgf.N` local builds skip all registry/cache work; do not weaken that guard, add a synchronous registry request, or make any failure noisy.
- Blocking a bug that the app would also hit? Look at the companion app source under `../brew-guide-fabianfork/src` before guessing — if that directory is missing, clone it first: `git clone https://github.com/FabianActor/brew-guide-fabianfork ../brew-guide-fabianfork`.
- Required flags must match the app's form, not exceed it: only `bean add --name` is mandatory (the form marks only 咖啡豆名称 with `*`, `BasicInfo.tsx:481-521`), and `note add` has no required flags at all (the app lets you record a brew without picking a bean or a method — `BrewingNoteFormModal.tsx` can skip the method step). Anything the app lets you save empty must be optional here too; if something is genuinely unusable without it, warn on stderr instead of failing.

## Tests

- Add a case under `tests/` for any behavior that had a bug; keep them runnable without network access (fake Supabase builder in `tests/lib-behavior.test.mjs`, `tests/fixes-round2.test.mjs`).
- Fake rows **must** include `user_id: 'default_user'`, otherwise `eq('user_id')` filters everything out and the test silently passes on empty data.
- Never call `assertKnownFlags` directly from a test — it calls `process.exit` and kills the runner; test `findUnknownFlags` instead.
- `tests/helpers/cli.mjs` sets `BREW_GUIDE_NO_UPDATE_CHECK=1` by default so CLI-spawning tests never touch the network; pass `BREW_GUIDE_NO_UPDATE_CHECK: ''` to exercise the notice.
- Never hardcode the current package version in an assertion — read it from `package.json` and derive from there. A test that treats "0.3.1" as a future version turns into "we are the latest, nothing to notify" the day 0.3.1 ships, and fails only on CI (this happened when 0.3.1 was first released).

## Secrets and safety

- Never commit real keys or live credentials.
- Treat `~/.config/brew-guide/config.json` and `BREW_GUIDE_CONFIG_PATH` as sensitive.
- `brew-guide backup` is the cheap insurance before any batch write; run it first when a task will modify many rows.
