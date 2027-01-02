# Project Shared Memory

Durable knowledge store. Read at session start **only** by: `technical-architect`, `investigator`, `implementer`, `reviewer`, `test-writer` (and `wiki-manager` as a gather-mode source). Other agents skip it. `implementer`, `reviewer` and `test-writer` read only the sections named in their own file, so keep the section headings as they are.
It is version-controlled — commit and push changes so teammates can pull the latest knowledge.

**Pruning rules:** max 10 bullets per section, **max 2 lines per bullet**. When adding would exceed the cap, move the oldest/least-durable entry to `.claude/memory-archive.md` (never delete outright). Whoever adds an entry enforces the caps; `reviewer` is read-only and hands its notes to `documenter`. Compress wording — keep file paths and hard facts, drop rationale prose.

---

## Architecture Insights

<!-- Patterns and relationships discovered during analysis -->

- Matterbridge saveConfig is async: saveConfigFromJson replaces platform.config with a clone and calls onConfigChanged, so configManager.rawConfig goes stale; start() also writes platform.config without onConfigChanged.
- Live map updates: `resolveInitialAreas` must sync-bootstrap via `fetchAndApplyMapInfo`/`fetchAndApplyRoomMap` (ignore V2); public `getMapInfo`/`getRoomMap` stay V2-only when `liveMapUpdates`. `handleActiveMapChanged` must intersect with Matter `supportedAreas` before writing `selectedAreas`.
- Multi-map areas: partial room-map fetch/push merges by `mapId` via `mergeSupportedAreasByMap` (keeps other maps, re-indexes areaIds); full `mapInfo.allRooms` / V1 map-info push stays full replace.
- Multi-map + `enableMultipleMap`: ON → bootstrap all physical maps via `switchMap`+sync fetch, merge by mapId; OFF → primary only (`maps[0]`) via `getSupportedAreas(..., false)` — wired from `configManager.isMultipleMapEnabled`.
- No code path calls V1 `dispatcher.getHomeMap` (`get_map_v1`) on a recurring basis — `PollingService` only calls `getDeviceStatus`; `AreaManagementService.startPeriodicRefresh` only calls `getMapInfo` (`get_multi_maps_list`). A V1 position-based fallback needs its own explicit trigger.
- `tryParseB01MapBinary` skips `Protocol.map_response` for V1 (`mapInfoListener.ts:165`); separate `tryParseV1MapBinary` (`:211-238`) handles V1 binaries via `decryptAndUnzipV1Map`→`resolveCurrentRoom`→`onV1RoomResolved` (confirmed in real S8 logs, Jul 25).
- `WashingTheMop`(23) override (`stateResolver.ts:128-139`) writes `operationalState=FillingWaterTank` ~2-3min at clean-start before `Running` (Apple Home likely shows "Preparing", unconfirmed); Run/Clean mode clusters update independently.
- V1 `resolveCurrentRoom` (`mapParser.ts`): exact-pixel tier misses wall/obstacle pixels at room boundaries. Tiers: exact → `findContainingSegment` (bbox, single match only, Jul 28; `LegacySegmentInfo.boundingBox`) → nearest-centroid. No shared point-in-rect helper.
- Reachability (opt-in `enableReachability`, Oct 18 2026): `ReachabilityMonitor` (`platform/reachabilityMonitor.ts`) fed by `setDeviceNotify` markAlive (non-HomeData) + HomeData `online:true`; down waits `reachabilityDelaySeconds` (min 120, default 600) via `watchdog` sweep; `RoborockVacuumCleaner.setReachable` picks BasicInformation (server) vs BridgedDeviceBasicInformation (matter) mode.
- V1 `rr` block types beyond charger=1/image=2/robot=8/cleaned=11: `FORBIDDEN_ZONES=9`, `VIRTUAL_WALLS=10`, `NO_MOP_ZONE=12` (same `get_map_v1` buffer). Wall=2 endpoints/8B, zone (9,12)=4 corners/16B, count `u32` at block `+0x08`; units likely mm (medium confidence, no real capture). See `workspace/virtual-wall-detection-feasibility/answers-virtual-wall.md`.

## Known Patterns

<!-- Coding patterns established in this project -->

- **Config mirror (`configMigration.ts`, Dec 26):** `mirrorOldSettings` copies new values back to old paths (`SETTINGS_MIRRORS`); hidden `oldSettingsCopied` marker stops step 2 re-running.
- Conditional settings use `dependencies` + `if/then` inside their schema section (`cleanModes`, `email`, ...); there is no master "advanced" switch.
- **Agent frontmatter:** `effort`/`maxTurns` after `color`, before `tools`; `tools` MUST be a comma-separated string — YAML block lists silently fail and the subagent falls back to Read/Write/Edit/Bash only.
- Connection listener events carry `mqtt-<user>` for MQTT and the duid for local.
- **Mode enum name lookup (Oct 18, 2026):** `cleanModeUtils.ts` resolves `MopWaterFlow[str]`/`MopRoute[str]` by member NAME, so new members (Min/Max/Extreme/SmartWater/DeepPlusCn) now accept those config strings instead of falling back.
- **format:ci rewrites files:** it reflows edited code (e.g. `(x) =>` arrows, wrapped args); re-Read the file before any further edit.
- **Subagent task tracking:** `TaskCreate`/`TaskUpdate`/`TodoWrite` never reach Task subagents (Jul 10 2026) — don't list in frontmatter; EM tracks steps in main session, subagents report plain text.
- **Retiring config keys (settings-actions, Dec 2026):** keep old key `@deprecated` optional in the type, read+`delete` it in a pure migration fn (`platform/legacySwitchMigration.ts`), persist via `saveConfig`.

- **Settings validation (Dec 2026):** `normalizeSettings` (`platform/settingsNormalizer.ts`) runs in `PlatformConfigManager` ctor (one warn per field). Frontend rjsf bundles ajv-formats (`format:"email"` ok); `oneOf`+`const`+`title` renders a select. `EmailNotificationService.send` swallows errors; test button uses throwing `sendTestEmail`.
- **Config migrations (`platform/configMigration.ts`):** append-only `CONFIG_MIGRATIONS` steps (step N = index N-1), run in `initializePlugin`; `configVersion` hidden in schema, no `default`. Copy-only-if-new-absent; never remove old steps.

## Decisions Made

<!-- Architectural and design decisions with rationale -->

- Q7 has zero brush/filter/consumable data source at any layer (`Q7RequestCode.ts` string-prop system, no numeric DPS keyspace) — permanent exclusion for any consumable-monitoring feature, not a gap to fill later.
- Log privacy (Jan 2027, planned): secrets redacted by key name always (`share/logSafety.ts`); `sanitizeSensitiveLogs` covers personal data only; `FilterLogger` level-gates (delegate, global callback, log file).
- Send/poll (Jan 2027): `PollingService` gates `get_status` (2.5s; push-triggered deferred, not dropped).
  Startup (planned): handlers on → home data → polling + one immediate status/filter read, so live wins over cloud.
- Local reconnect (Jan 2027, planned): one `BackoffTimer` loop in `LocalNetworkClient`, stopped only by `disconnect()`; ping check just drops. One shared UDP listener in `ConnectionService`.
- Startup state (Jan 1, 2027): at startup the live read supplies the state; home data supplies only error, battery and clean mode. A vacuum that does not answer stays "Docked".
- Startup maps (Jan 2027, planned): save raw room mapping per map (`mapRooms-<duid>`, `add_time`); switch only when idle and
  unknown/re-saved, confirm via `map_status` before reading. Empty room reply = maybe timeout, never save.
- Email presets (Jan 2027, planned): `SMTP_PROVIDER_PRESETS` overrides host/port/TLS on read, never saved; schema hides them
  with a nested `if` in `email` (keep every field in its `ui:order`). RJSF 6.11.1 keeps hidden nested values.
- Login popup (Jan 2, 2027, planned): region `AUTO` asks four servers; `userData.selectedRegion` keeps logins after
  Confirm rewrites region; `platform/loginSchema.ts` shows "Logged in" only for a token that worked this run.
- Status page (Jan 2027, planned): `onFetch` answers only `GET status`, built from a fixed field list in `platform/statusPage/`; no build step,
  page files in `apps/frontend/build/`. `lastUpdateAt` also counts cloud snapshots, so it does not prove the vacuum answered.
- Terminal tab (Jan 2027, planned): `platform/pluginCommands/` owns the fixed list (later also `onCommand`); `onFetch` takes `POST command` with a JSON
  body only, which blocks other websites (Matterbridge sets no CORS headers). `onFetch` gets no request headers, so no `Origin`/`Host` check.

## Test Patterns

- **Shared-UDP/IP-lookup tests (Jan 1, 2027):** `udpStub.registerListener` mock arg 0 is the listener; with `isReady` false, call `onMessage` without await, then `vi.runAllTimersAsync()`. `vi.getTimerCount()` proves no leftover retry.
- **Outage-report tests (Jan 1, 2027):** `onDisconnected` spy once per outage; a retry socket needs `emit('connect')` + `advanceTimersByTimeAsync(0)` before `isReady()`. Stale events after `disconnect()` emit on the old socket.
- **Startup-read tests (Jan 1, 2027):** mock objects need `requestStatusOnUpdate` + `requestConsumableStatusOnce`; order asserts use `mock.invocationCallOrder[0]`; `vi.waitFor` for a logged rejection.

- **Phase 1 frame/throttle tests (Jan 1, 2027):** `consume` mock on ChunkBuffer; `vi.advanceTimersByTime(9_999)` then `1` proves the 10 s gap; `delete mock.method` tests the optional-method path.

- **Shared-stub identity (Jan 1, 2027):** `udpStub` is one object per `new`; stale-client guards need `mockImplementationOnce` returning a distinct client. Floor mocks need different rooms per map id.
- **Nested then schema tests (Jan 2, 2027):** fields under `dependencies.X.then.then.properties` need a recursive `then` in the test interface; `findSetting`-style helpers must look one level deeper.
- **Literal unions in it.each (Jan 2, 2027):** write `provider: 'gmail' as const`; a plain string fails TS2322 when assigned to a typed config field.
- **Real shipped schema in picker tests (Jan 2, 2027):** `JSON.parse(readFileSync(path.join(process.cwd(), '<name>.schema.json')))` into `unknown`, then `asType<PlatformSchema>`. Protocol fixtures: `'1.0'`/`'L01'` = V1, `'B01'`+`ss..` = Q10, `'B01'`+`sc..` = Q7.
- **Status page tests (Jan 2, 2027):** `tests/helpers/statusSources.ts` builds `StatusSources`/robot mocks; set `lastHeardAt` near `Date.now()` when going through `readStatusPage`, else the vacuum is silent.
- **Static page tests (Jan 2, 2027):** `test:affected` misses `apps/frontend/build` edits; run `platform/statusPage/pageFiles.test.ts`. Its URL check allows `//` and one-line `/** */` comments.

## Common Pitfalls

<!-- Things to avoid — bugs found, anti-patterns, footguns -->

- **Vacuum registry (Jan 2, 2027):** `registry.getDevice` is empty for every vacuum until its message client starts; absence does not mean it was skipped by single-vacuum mode.
- Picker option lists are `items.enum` + `ui:enumNames` on the list (Jan 2, 2027): zip both arrays in tests; `items.oneOf` asserts now read `undefined`.
- **`getSchema` in module tests (Jan 2, 2027):** Matterbridge 3.11.9 `getSchema` times out after 250 ms per try (`onStart` via `loginSchema.publish`); unstubbed it fails under fake timers. Stub it to resolve `undefined`.
- matter.js structs: build with `new <Cluster>.<Struct>(...)`; a direct `this.state.x =` write keeps class instances by reference (`structuredClone` first), `updateAttribute` copies.
- Axios interceptor tests: authClient registers its request interceptor in private `apiForUser`, iotClient in the constructor; read the error handler as arg 2 of `request.use` mock calls.
- `redactSecrets` matches exact key names only and does not walk an `Error`'s `cause`/`metadata` or a `Map`; redact at the call site for new secret shapes.
- **Emit on a socket not yet created throws** (no `error` listener): advance the timer to the retry first so the queued socket exists. Check `mockSocketQueue` length to confirm.

- **regionUrls mocks (Jan 2, 2027):** a `vi.mock` of `regionUrls.js` with only `getBaseUrl` throws for region `AUTO`; add `REGION_URLS` (`getLookupUrls` reads it).
- V10 `getRoomMap` returns `[]` on timeout, so an empty answer never proves a floor has no rooms.
- Cached login: `refreshToken` makes no server call and `UserData` has no expiry; a rejected token fails at `getHomeDetail`,
  userData kept. Matterbridge logs button `value` (notice) and the whole ws message (debug).

## Tooling & Environment

<!-- npm/OS/shell footguns -->

- **TS 7 + oxlint (Dec 27, 2026):** ESLint is gone, rules live in `.oxlintrc.json` (`// oxlint-disable`); run `npm link matterbridge` after any npm install, or type-aware lint reports false errors.
- **TS 7 language server (Dec 27, 2026):** after a TS 6→7 install, a running server reports "Cannot find name 'Promise'"; restart the TS server, the tsconfig is fine.
- Windows CRLF checkout: `format:ci` rewrites ~400 files to LF, shown as `M` in `git status` with no content diff (`git diff --numstat` lists real changes).
- `*:ci` scripts must avoid raw POSIX shell syntax (`>/dev/null`, `;` chaining) — npm defaults to cmd.exe on Windows and it can't parse them; wrap in a node script instead (see `scripts/run-test-summary.mjs`).
- `release-comment.mjs` `isReleasePr` skips `release/*` heads, dev→main PRs and version-only titles (#164 false positive fixed). Workflow `if:` must check `github.event_name` — `null == false` is true on dispatch.
- `lint:fix:ci` `no-base-to-string`: `String(x)`/template on an `unknown` field fails lint; narrow the field type first (e.g. `string | number`).
- Keep the `vitest (24.x, <os>)` and `coverage` job names; skip with step-level `if`, not job-level, so required checks still report.
- `import/no-cycle` (oxlint) ignores `import type`. `oxlint -A all ... --fix` also strips `oxlint-disable` comments it sees as unused: check the diff.
- Matterbridge 3.11.9 calls `onShutdown` only after `onStart` resolved (`pluginManager.shutdown`); during startup only SIGINT/SIGTERM reach us, then `process.exit`.
- `format:ci` fixes files in place and reports `FORMAT: N file(s)`; it is not a PASS until a second run prints `FORMAT PASS` (same after `lint:fix:ci`).

## Module Notes

<!-- Notes about specific modules, non-obvious behaviors -->

- Matterbridge popup (3.11.9): `buttonSave` saves the values from popup open (no validation); snackbar `timeout` is in seconds;
  a plugin `saveConfig` does not refresh the plugin list, so a reopened popup is stale until page reload.
- ioBroker's Q10 parser lives at `ioBroker.roborock/src/lib/map/q10/Q10YxMapParser.ts` (not `b01/`) — a structurally different "YxMap" format (28-byte header, version/pixLen/pixLzLen fields) vs python-roborock's `01 01`+offset-27/29 layout; only LZ4-block-format + big-endian u16 width/height are cross-corroborated.
- Q10 fix: `b01MapParser.ts.parseRoomsFromEncryptedBinary` routes `0x01 0x01` payloads to `b01Q10MapParser.ts`/`lz4BlockDecompressor.ts` (zero-dep); Q7 AES+zlib untouched. `0x02 0x01` trace packets → `b01Q10TraceParser.ts` (`parseQ10TracePacket` → `B01MapInfo.currentPose` = last point; rooms/mapId/roomMatrix empty).
- `0x02 0x01` = python-roborock `Q10TracePacket` (10B header + i16be x/y pairs, position = last point); not in ioBroker. Real Q10 S5+: 598B active vs 7076B full map; live-validated. `mapInfoListener.ts`/`roomMatrixResolver.ts` needed no changes; area wiring out of scope.
- Matterbridge 3.11.8 config: writes `platform.config` after `onStart` resolves; `saveConfig` goes via BroadcastChannel and swaps `platform.config` for a clone.
- Matterbridge loads config+schema for disabled/failed plugins too: a migrated property must have no schema `default` (saving the settings page would fill it before the step runs).
- Matterbridge settings UI reads `ui:*` only via `properties`/`items`/`allOf` entries, not `then`/`else`/`dependencies`; keys absent from schema are kept on Save.
- Battery pipeline (Nov 6, 2026, bug investigation — no fix needed): `batteryStateHandler.ts:22` `batPercentRemaining = batteryLevel*2` is spec-correct (Matter half-percent 0-200); confirmed in real log (94%→75%, 20 clean writes, exact math, no errors). Endpoint default is hardcoded 80% in `@matterbridge/core` `roboticVacuumCleaner.js:47`, not 100 — not the "stuck 100%" source. If reported again, suspect Apple Home's own battery-tile client cache, not this plugin; see `workspace/battery-percent-stuck-100-apple-home/answer.md`.
- Vacuum dropdown (Jan 2027): `platform/vacuumPickerSchema.ts` rewrites the schema; every saved entry needs one option. `selectFrom` only works top-level.
  Implemented: list = `items.enum` + `ui:enumNames` on the property (title/box needs `uniqueItems`); name picker uses `oneOf` in the array item; model-only toggles hidden unless on.
- Settings popup (Jan 2027): Confirm writes the old form region over what VERIFY / LOG IN saved, so `userData.selectedRegion`
  also keeps a login (`savedLoginRegions`). `platform/loginSchema.ts` owns `properties.authentication` at runtime.

## Open Questions

<!-- Unresolved questions for the team -->

- Does our TypeScript plugin call `APP_GET_INIT_STATUS`? If so, are `newFeatureInfo`/`newFeatureInfoStr`/`featureInfo` captured and stored?
- `roomMatrix` (RobotMap field 13) confirmed undecoded in python-roborock/ioBroker.roborock/roborock-gitlab too — all define it, none decode it (room-pixel data comes from `roomChain`/occupancy grid instead). Still needs real Q10 packet capture.
- `OperationStatusCode` 104: confirmed absent from canonical status enum in all 3 reference repos (identical `103→202` gap everywhere). The only "104" found is an unrelated DP-id (`BREAKPOINT_CLEAN`), not a status value — coincidence, not the answer.

## Archive

Older entries and one-off research (B01/Q7/Q10 current-room detection, featureSet decoding reference) live in `.claude/memory-archive.md` — consult it when working on those areas.
