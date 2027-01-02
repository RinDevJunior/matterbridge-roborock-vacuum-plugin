# Memory Archive

Overflow from `.claude/memory.md` (capped at 10 bullets/section). Still true unless contradicted by newer code — consult when working on the matching area; not read at session start by any agent.

## Common Pitfalls (archived)

- `classifyIslands` (`legacyIslandDetection.ts`) size heuristic (Jul 27, fixed): was gated map-wide via `hasNoWallOrZoneData`; now evaluated per-island as last-resort fallback.
- `lint:fix(:ci)` with `matterbridge` unlinked auto-deletes valid type assertions (Dec 27, 2026); run `npm link matterbridge` first, and check `git diff` if it already ran.

## Decisions Made (archived)

- Persist-cleaning-state (Oct 12, 2026): `platform.cleaningRunStateStore` exists only when flag ON; after restart seed mirror flag true + `activeMapId`, confirm-or-discard on first update; validate by `mapId:areaId:roomId` fingerprint (areaIds positional). See `workspace/feature-persist-cleaning-state/plan.md`.
- Filter monitoring (Sep 23, 2026 plan): `matterbridge@^3.10.9` already has built-in `MatterbridgeEndpoint.createDefaultHepaFilterMonitoringClusterServer()` (`@matterbridge/core` `matterbridgeEndpoint.js:1270`) — call directly, no `addClusterServer(HepaFilterMonitoringServer.with(...))` needed. Reset hook is `addCommandHandler('HepaFilterMonitoring.resetCondition', ...)` (distinct key from bare `'resetCondition'`), same `configureHandler` pipeline as IDENTIFY/PAUSE/etc.
- Q10 reconnect race fix (Sep 20, 2026): `AreaManagementService.pendingQ10RoomResolution` cache (30s TTL) filled on silent-failure branches of `resolveAreaFromCleaningInfo`; retried via `deviceConfigurator.ts` `registerAreasListener` callback → `PlatformRunner.updateRobotWithPayload` (single subscriber; see `workspace/q10-room-resolution-race-fix/plan.md`).

## Architecture Insights (archived)

- `ProgressStruct.estimatedTime` (ServiceArea) spec: set once at Progress-entry creation, unlike `estimatedEndTime` which re-publishes every tick. No per-room historical duration data exists (confirmed Jul 2026); only the active area can get a non-null estimate.
- `ModeUtils.assertModeChange` (matter.js mode-base) never checks operational state for Run/Clean Mode — only "is newMode supported"; mid-clean mode changes already work with zero guards anywhere in the chain.
- `ModeResolver.resolveFallback()` (`modeResolver.ts:55`, pre-fix Jul 22) discarded suction power/water flow entirely once the exact `suctionPower:waterFlow:mopRoute` triple missed all ~19 presets — always returned generic "...Default" (Auto tag). Any real mode (e.g. Max) with a non-canonical water/route combo showed as "Automatic" in HomeKit. Fix: category-aware match on suction power (vacuum/vacuum+mop) or water flow (mop-only) before falling to generic Default.
- Room data (supportedAreas, roomIndexMap) is in-memory only inside `AreaManagementService` private Maps keyed by duid — no file/db persistence.
- Room name resolution (`getSupportedAreas.ts:109-113`): `iot_name` → lookup by `iot_name_id` → `Unknown Room ${randomInt(1000,9999)}`. B01 path normalizes firmware tokens via `normalizeB01RoomName()`; R2 deterministic fallback deferred.
- Q7 map fetch: `Q7MessageDispatcher.getRoomMap`/`getRoomMapV2` fire `service.upload_by_maptype` (`get_room_mapping`) with `{ force: 1, map_type: 0 }` — primary-only, no fallback retry; `activeMap` param retained but not sent.
- `AreaManagementService.clearAll()` wipes all in-memory area data including room names. Fallback room name suffix (`RANDOM_ROOM_MIN=1000`, `MAX=9999`) is non-deterministic — changes every startup.
- `getSupportedAreas` is called from 3 sites: `areaManagementService.getMapInfo`, `areaManagementService.getRoomMap`, `mapInfoListener.updateAreas`.
- V10 cloud `tag` and B01 `roomTypeId` use different numbering (e.g. V10 Kitchen=14, B01 Kitchen=6). B01 sets `RoomMapping.areaType` via `roomTypeIdToAreaTag()` (covers 0–11 + extended 2001–2011 per ioBroker); V10 uses `populateAreaNamespaceTag` tag switch.
- `deviceCapabilityRegistry.ts` (clean-mode-only): `getExtraModes` returns `[]` without feature context, else `[vacFollowedByMopModeConfig]` if `is_clean_then_mop_mode_supported`; `hasSmartPlan` returns `features.is_smart_clean_mode_set_supported`; `getAllKnownModeConfigs` hardcodes `[vacFollowedByMopModeConfig, ...baseCleanModeConfigs]`.
- Feature-gated mode wiring: `deviceConfigurator.ts` → `behaviorFactory.ts` → `buildBehaviorConfig` → `getAllModesForDevice` thread `featureSet`/`newFeatureSet`; `roborockVacuumCleaner.ts` passes them to `getSupportedCleanModes`.
- `cleanModeHandler.ts:35` has only `DeviceSpecs` in scope (no featureSet) — out of scope for feature-gating. `matterStateNames.ts:6` calls `getAllKnownModeConfigs()` at module level (pure name lookup) — no change needed.
- SmartPlan (mode 4) gated by feature flag; VacAndMopDeep (mode 12) dropped — no feature flags found in DeviceFeatures. Decision: drop rather than gate by model string.
- `RoomMapping` stable key candidates: `id` (number), composite `${id}-${iot_map_id}` (string, matches `roomInfos` Map key), `iot_name_id` (string).
- Room data (supportedAreas, roomIndexMap) is in-memory only inside `AreaManagementService` private Maps keyed by duid — no file/db persistence.
- Room name resolution (`getSupportedAreas.ts:109-113`): `iot_name` → lookup by `iot_name_id` → `Unknown Room ${randomInt(1000,9999)}`. B01 path normalizes firmware tokens via `normalizeB01RoomName()`; R2 deterministic fallback deferred.
- Q7 map fetch: `Q7MessageDispatcher.getRoomMap`/`getRoomMapV2` fire `service.upload_by_maptype` (`get_room_mapping`) with `{ force: 1, map_type: 0 }` — primary-only, no fallback retry; `activeMap` param retained but not sent.

## Common Pitfalls (archived)

- `handleCleaningWithoutInfo`'s `robot.getAttribute(ServiceArea.id,'currentArea',...)` reuse read (`serviceAreaHandler.ts:309`, PR #150/ef1efb1) was suspected unreliable from an older capture — SUPERSEDED (Aug 3, 2026): re-checked against `exampleData/matterbridge.log` (this is the only call site of that read, 34/34 occurrences match the prior write) — reads correctly in this capture. The "Fix (Jul 25): `AreaManagementService.lastKnownAreaCache`" previously recorded here was never actually implemented (`grep` confirms zero occurrences anywhere in `src/`) — treat as an unimplemented/aspirational note, not a shipped fix.
- `src/roborockCommunication/map/v1/` (not `map/legacy/`) is the live import path for `mapParser.js`/`v1MapDecryptor.js` — pre-existing uncommitted rename (Jul 3, 2026); don't revert if dirty.
- `Device` (`roborockCommunication/models/device.ts`) has no `.rooms` — room data lives in `Device.mapInfos: MapEntry[]` (each entry has `.rooms: MapRoomDto[]`).
- `npm run format` covers `**/*.md` — it can reformat markdown emphasis in unrelated dirty files. Diff-check after formatting and revert out-of-scope changes.
- `LegacyMapParser` V1 widths: position x/y are `Int32LE` 4 bytes apart (`+0`, `+4`); image `segmentCount` `UInt32LE` at `+0x08`, top/left/height/width `Int32LE` at `+0x0c..+0x18`. Cross-check binary layouts against a second OSS parser.

## Decisions Made (archived)

- `commonCommands.ts` `SELECT_AREAS` handler only calls `setSelectedAreas` (queued, no live redirect); `trySwitchMap` fires an unguarded map-switch — do not enable `ServiceArea.Feature.SelectWhileRunning` until an idle/running guard exists.
- Group C masks `2147483648` (2^31) and `1073741824` (2^30) use `!== 0` comparison (JS signed-32-bit bitwise behavior).
- Legacy V1 map room names: not in `"rr"` binary — from `get_multi_maps_list` (`rooms[].iot_name`) filtered by active `mapFlag` (`map_status >> 2`); helpers in `src/cli/mapListHelpers.ts`. Active map unknown (sentinel 63) → `(unnamed)`, never flatten all maps (room ID collision).
- B01 `currentPose`/`roomMatrix` (Q10): Protocol 301 carries the whole payload as one opaque buffer (`messageDeserializer.ts:120-128`) — no new Protocol enum/listener; fields are siblings of `roomDataInfo` in `SCMap.RobotMap` already reaching `tryParseB01MapBinary()`. Extend `roborockProto.ts`/`b01MapParser.ts`/`types.ts` only.
- `roomMatrix` pixel decode deliberately unimplemented (`resolveRoomFromPose()` → `undefined`): no OSS reference decodes it, and a wrong guess would silently corrupt `currentArea`. Skeleton shipped; algorithm deferred until real Q10 capture.
- Two-phase pattern for unverifiable device-protocol features: Phase 1 = standalone CLI command (`connectDevice()` + `waitForPush()` skeleton) for real-hardware verification; Phase 2 wires the shared dependency-free pure module into production.
- Pose (`MapInfoListener`) and status (`B01StatusListener`) are decoupled — join via cache-write/read pair on `AreaManagementService` (per-duid `Map` + `setX`/`getX`, like `supportedAreaIndexMaps`), NOT a new `ServiceAreaUpdateMessage` field.
- Matterbridge SDK's `RoboticVacuumCleaner.createDefaultServiceAreaClusterServer` hardcodes `ServiceArea.Feature.Maps` only, no feature-flag param — enabling `ProgressReporting` requires overriding the method in `RoborockVacuumCleaner`, not a constructor arg. Override must copy base class's default literal arrays verbatim (line 154-175 `roboticVacuumCleaner.ts` in SDK).
- `ServiceAreaBaseServer.selectAreas()` (`@matter/node` SDK) has zero operational-state guard — SDK never enforces `SelectWhileRunning`; safety must come from our own command handler.
- B01/V1 status listener isolation: register `B01StatusListener` only when `device.pv === ProtocolVersion.B01`, `V1StatusListener` otherwise — in `connectionService.ts` `initializeMessageClientForLocal`. `MapInfoListener` stays dual-protocol (internal guards); do not split `ResponseBroadcasterFactory.register()`.
- SkipArea: `RoborockServiceAreaServer` extends `MatterbridgeServiceAreaServer`; V10 `stop_segment_clean` via `skipRoomCleaning`; Q10/Q7 throw → `InvalidInMode`. Progress/currentArea via `finalizeSkipArea()` + `markAreaSkipped`/`getNextPendingArea`.
- `resolveInitialAreas` (`areaManagementService.ts:273`) fetches the device's CURRENTLY-ACTIVE map's rooms first (`fetchAndApplyRoomMap(duid,-1)`) before the per-map loop (line 276) — that map's rooms always land as areaId 0..N-1 regardless of its `mapInfo.maps` index, so `supportedAreas` order silently depends on which map was active at restart, not map index. Fix: sort by mapId once after bootstrap, not inside `mergeSupportedAreasByMap` (reused by live-update runtime paths where insertion-order stability matters).
- `src/errors/` had 22/30 dead subclasses (whole `CommunicationError.ts`/`ConfigurationError.ts`/`ValidationError.ts` files) with test coverage only in their own dedicated `src/tests/errors/*.test.ts` — no production `throw`/`instanceof`. Verify via per-class grep before trusting an audit's dead-code count.
- `deviceBuilder.ts:buildDevices()` (CLI-only) vs `deviceManagementService.ts:listDevices()` (plugin runtime) build similar `Device` shapes but scenes-source differs: CLI reads embedded `device.scenes`, service calls live `getScenes()` API — not safe to unify without dropping the live call or changing `buildDevices()`'s signature.
- `MatterbridgeServiceAreaServer.selectAreas` (`@matterbridge/core`) unconditionally calls `super.selectAreas(request)` with the ORIGINAL request AFTER our command handler runs, writing `this.state.selectedAreas` directly (bypasses `updateAttribute`). Any empty-input resolution must intercept in `RoborockServiceAreaServer.selectAreas` and forward a RESOLVED request to `super.selectAreas`, not `updateAttribute` from `roborockVacuumCleaner.ts`'s command handler — that write always loses the race.
- `extra_time` → `estimatedEndTime` removed (Jul 2026); replacement: V1-only opt-in `enableEstimatedEndTime` (default off) + `clean_time`/`clean_percent` linear ETA in `src/share/estimatedEndTime.ts`; B01/Q7/Q10 stay `null`.
- `robot.homeInFo.activeMapId` inits to `-1` (`deviceConfigurator.ts:105`), only written via B01/Q7 `onActiveMapChanged` — V10/V1 NEVER updates it. `RoomIndexMap.getAreaId(roomId,mapId)` then always misses for V10/V1 multi-map; `getAreaIdV2(roomId)` is the correct fallback.
- No "currently selected map" Matter attribute exists — Apple Home infers active map from which map's rooms appear first in `supportedAreas`/`selectedAreas` (mirrors `roborockService.ts:350` `buildCleanCommand`).
- `handleActiveMapChanged` (`serviceAreaHandler.ts:234-275`) has no idle/cleaning guard — unconditionally overwrites `selectedAreas`/`currentArea`/`progress`; only matters if the device reports a genuinely different active map mid-clean.
- Shared state-update helper pattern (`applyResolvedStateUpdates`, `deviceStateHandler.ts:22-49`): extract identical Promise.all/snapshot/completion blocks into a private async helper; callers keep their own state resolution and return values.
- `AreaManagementService.supportedRoutines` (routine-as-room, `mapId=999`) is structurally separate from `supportedAreas` — "all rooms of active map" logic from `getSupportedAreas` excludes routines automatically.
- `homeInFo.activeMapId` alone is unreliable for active-map inference (stays -1 for V10/V1). Fallback order used in `SELECT_AREAS` empty-list handling: Matter `selectedAreas` mapId → `activeMapId` (if not -1) → first `supportedAreas` mapId.
- `progress` reset-on-new-clean (Jul 13, 2026): triggers are `selectAreas` and `handleServiceAreaUpdate`'s Idle branch (direct `[]` clear). NOT `RoborockService.startClean` — its `HandlerContext` never carries `robot`/`device`.
- Dock→Matter mapping (Jul 2026): default bundle Items 1+2+3+4 in `DockStationStatus.ts` only; Item 3 vs 5 mutually exclusive (full dss vs dustBag-only); codes 32/33/35 as `DockErrorCode` enum; dss priority clearWater→dirty→dustBag→cleanFluid→filter→updown.
- `progress` reset (Jul 14, 2026), 3rd trigger: `handleServiceAreaUpdate` compares stored-vs-current "actively cleaning" classification (Docked/Stopped/Error = not cleaning), not raw `CLEANING_STATES` (false positives on `ReturningDock` detours). Flag lives in `AreaManagementService`.
- Vacuum→Matter mapping (Jul 2026): bundle ideas 2–6 in `VacuumStatus.ts`; export `VACUUM_ERROR_TO_MATTER`; unknown non-zero → `UnableToCompleteOperation`; add `VacuumErrorCode.AutoEmptyDockFanError=33`; 8 semantic refinements per spike answer.md.

## Common Pitfalls (archived)

- Plan contracts can be internally inconsistent (param signature contradicting stated behavior) — implementer following the plan literally can still ship an unused-param diagnostic; reviewer must verify plan intent, not just conformance.
- `handleDeviceStatusSimpleUpdate` (`deviceStateHandler.ts`) had zero direct test coverage as of Jul 2026 audit — only `handleDeviceStatusUpdate` was tested; check before assuming refactors there are test-guarded.
- `decodeFeatureSet` returns all-false on invalid `featureSet` (try/catch around `BigInt()`); Group D nibble extraction returns false on out-of-range/non-hex chars.
- `Device` (`roborockCommunication/models/device.ts`) has no `.rooms` — room data lives in `Device.mapInfos: MapEntry[]` (each entry has `.rooms: MapRoomDto[]`).
- `npm run format` covers `**/*.md` — it can reformat markdown emphasis in unrelated dirty files. Diff-check after formatting and revert out-of-scope changes.

## Test Patterns (archived)

- **handleActiveMapChanged Matter guard:** pass `matterSupportedAreas` as 3rd arg to `createMockRobot` — `getAttribute(ServiceArea.id,'supportedAreas')` must intersect service-cache areas or `updateAttribute(selectedAreas)` is skipped.
- **mapInfoListener V1 enrichment:** call `onMessage` twice (map-info msg then room-map msg) on same listener; `getAreasPassedToService()` asserts `locationName`/`mapId` from `pendingV1MapInfo`.
- **AreaManagementService live bootstrap:** `resolveInitialAreas` with `liveMapUpdates=true` still calls sync `getMapInfo`/`getRoomMap` (not V2); public `getMapInfo`/`getRoomMap` on live service use V2 only — assert sync mocks not called on public methods.
- **SkipArea progress helpers:** unit-test exported `markAreaSkipped`/`getNextPendingArea` in `serviceAreaHandler.test.ts`; multi-room no-info path keeps `selectedAreas`, sets `currentArea` to first — update `platformRunner.test.ts` if stale.
- **estimatedEndTime handler tests:** all platform mocks need `configManager: createMockConfigManager(enabled)`; use `vi.useFakeTimers()` + `vi.setSystemTime` for handler ETA assertions (not the pure helper).
- **estimatedEndTime pure helper:** test `computeEstimatedEndTimeFromCleanProgress` with injected `nowEpochSeconds` — no fake timers; `cleanPercent=25,cleanTime=60` → `now+180`; `cleanPercent=100` → `now`.
- **createDefaultRvcCleanModeClusterServer tests:** override declares `RvcCleanMode.Feature.DirectModeChange` via `.with(...)`; defaults `currentMode=1`, three modes (Vacuum/1, Mop/2, DeepClean/3); returns `this` for chaining.
- **VacuumStatus tests:** `it.each` full `VACUUM_ERROR_TO_MATTER` table in `src/tests/model/VacuumStatus.test.ts`; unknown `999`/`47` → `UnableToCompleteOperation`; `hasError` for None/unknown/33; `VACUUM_ERROR_TO_MATTER.size` vs enum count. Slim semantic groups in `getOperationalStates.test.ts`.
- **CLI command tests (`src/tests/cli/`):** mock module boundaries via `vi.mock` with relative `.js` paths, static-import after the mocks. Class constructor mocks need a real `function` (not arrow) in `mockImplementation` or `new` throws.
- **AreaManagementService.resolveInitialAreas tests:** calls `getMapInfo` then `getRoomMap`, catches errors without throwing. Verify call order with `mock.invocationCallOrder`, error logging with `logger.error`.
- **RoborockVacuumCleaner constructor:** pass `resolvedAreas`/`resolvedMaps` (7th/8th params); `initializeDeviceConfiguration` merges resolved first, routines appended (map 999 if `showRoutinesAsRoom`). Use `asPartial<...>` for both config mocks.
- **handleDeviceStatusSimpleUpdate tests:** shared `applyResolvedStateUpdates` helper; mock `DockStationStatus` via `asPartial` with all 6 status codes + `hasError`. Test Idle/Cleaning, operationalError resolution, dss short-circuit, completion timing.
- **buildProgressUpdate tests:** `estimatedTime` set only on newly-created active-area entry; existing entries never overwritten; status transitions preserve `estimatedTime`. Call with `(existing, selectedAreas, activeAreaId, estimatedTimeForActiveArea)`.

## B01/Q7/Q10 current-room detection — reference research (external)

- No reference (python-roborock, ioBroker.roborock, roborock-gitlab) has a working current-room resolver for B01/Q7/Q10 — unsolved across the whole OSS ecosystem.
- python-roborock Q10 has `Q10TracePacket.robot_position` (protocol-302-style trace packet, `02 01` marker, `b01_q10_map_parser.py`) — live x/y from a different message than the room-list map; cached in `MapContentTrait.robot_position` but never joined to a room id.
- ioBroker.roborock `Q10MapCreator.ts` dock-anchor fallback (~70-79, 853-904) exists because the live map often omits the robot pose in the field — Q10 live position is unreliable in practice.
- roborock-gitlab `b01.proto` declares a richer `SCMap.RobotMap` (mapData, currentPose, roomMatrix, roomChain) than our `roborockProto.ts`; `MapContainerB01.getRobotPosition()` (:19-26) is a working `currentPose` reader — the empty `MapRendererB01.render()` stub is an unrelated class.
- `roborock-gitlab` (`@functor/roborock`) is reference-quality but NOT in `wiki/reference-workspaces.md` — flagged as a doc gap.
- No reference derives current-room from clean-record/history data — those carry only aggregate session totals, never per-room breakdowns.

## featureSet / newFeatureSet (python-roborock reference)

- Python ref: `feature_set`/`new_feature_set` (str) on `HomeDataDevice` (`containers.py:298-299`) from home data API; third source `feature_info` (int array) via `APP_GET_INIT_STATUS` RPC. All decoded by `DeviceFeatures.from_feature_flags()` (`device_features.py:560-640`).
- `featureSet` → 64-bit int (`new_feature_info`): lower and upper 32 bits gate different feature groups. `newFeatureSet` → hex string (`new_feature_info_str`): bits extracted by nibble index from the right.
- Our plugin: `featureSet`/`newFeatureSet` typed on `Device` (`models/device.ts:38-39`); capability gating was static model-string lookup only until `featureSetDecoder`.
- `NewFeatureStrBit` enum: 79 members, values 32–120 with gaps; `TIDYUP_ZONES = MECHANICAL_ARM_MODE = 89` (alias).
- `DeviceFeatures` dataclass: 7 source groups + 3 raw (`int`/`str`/`list[int]`) diagnostic fields.
- `featureSetDecoder.ts` (`src/share/`, first hex-parsing code in `src/`): `decodeFeatureSet` wraps `BigInt(featureSet)` in try/catch → private `buildAllFalse()` on failure; bit 89 intentionally decoded into both `is_mechanical_arm_mode_supported` and `is_tidyup_zones_supported`.
- **ModeHandler tests (IdleModeHandler):** test `canHandle(mode, activity)` returns true only for target activity (Idle), false for others (Cleaning/Mapping/unknown). Integration: add tests to `behaviorConfig.test.ts` that call `registry.handle(duid, mode, activity, context)` and verify `roborockService` method + logger call; run on both DefaultBehavior and BehaviorSmart configs.
- **Run-end progress tests (Oct 11, 2026):** use `createStatefulProgressPlatform(initial, wasActive, selectedAreas|'none')` (stored get/set mock) to assert same-call finalize + Idle re-read; `'none'` sentinel avoids default-param trap on `undefined`.
- **ModeResolver.createDefaultModeResolver/createSmartModeResolver tests:** gated feature branches (e.g., OneTime→VacFollowedByMop mode 11) require two test paths — unsupported configs array (baseCleanModeConfigs, smartPlanModeConfig only) + supported array (inject vacFollowedByMopModeConfig). Test both branches and priority order (OneTime before isCustomMode before exact-match). Serialization key is `suctionPower:waterFlow:mopRoute` (sequenceType omitted).

## Memory cleanup — 2026-10-12

Moved out of `.claude/memory.md` to restore the 10-bullet cap (oldest undated entries first), plus full-length originals of bullets shortened to 2 lines. Decisions Made bullets on `homeInFo.activeMapId`, "no currently selected map attribute", `handleActiveMapChanged` guard, `applyResolvedStateUpdates`, `supportedRoutines`, and active-map fallback order were dropped from memory.md because they already exist verbatim in "Decisions Made (archived)" above.

### Test Patterns (moved)

- **Publish-path tests need Running:** `serviceAreaHandler` run-end guard skips publish when operationalState is Docked/Charging; platformRunner ServiceAreaUpdate tests must mock `operationalState: Running`.
- **RoborockServiceAreaServer.selectAreas override tests:** spy on parent prototype's selectAreas via `vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'selectAreas')` and mock its response to avoid deep matterbridge machinery; verify override calls `device.resolveAllRoomsForActiveMap()` for empty input, `device.trySwitchMap(areas)` for non-empty input, forwards resolved/original request to super with correct arguments.
- **Status listener error-code tests (V1StatusListener, handleHomeDataMessage):** listener fires `onError` whenever error-related field is _defined_ (including 0/None), not only non-zero; test three cases: payload with None/0 codes, field-absent (no call), sequential error→clear (both called). For home-data, `updateRobotWithPayload(ErrorOccurred)` only if errorCode defined; missing field never dispatches.
- **handleCleaningWithoutInfo + resolveV1CurrentArea tests:** test realistic multi-room `selectedAreas = [0, 1, 2...]` (not empty arrays) to match real-world scheduled-clean scenarios. Verify V1 resolution attempts before falling back to pin-first-area. Cover: fresh cache (resolves correct room), cache miss (pin-first + refresh), segment outside selectedAreas (pin-first + no refresh), non-V1 protocol (pin-first + no V1 calls), single area (immediate pin, no resolution), zero areas (null + empty).
- **DockStationStatus tests:** parse raw dss integers, 5-field priority in `hasError()`/`getMatterOperationalError()` (clearWater→dirty→dustBag→cleanFluid→filter, EXCLUDE isUpdownWaterReady). `isUpdownWaterReady` still parsed but false-positive on real hardware (dss=2729 idle = bit Error), verified via real-log fixture. Use `createDockStatus()` helper + `OK`/`ERR` constants for override tests.
- **resolveAreaFromCleaningInfo falsy-zero tests:** test areaId=0 separately (segment→0 resolves as 0, not null); verify `mappedArea === undefined` check (not `!mappedArea`). RoomIndexMap mock: multi-area roomMapData + roomInfo for segment→areaId mapping.
- **handleCleaningWithoutInfo last-known-area tests:** mock `getAttribute(ServiceArea.id, 'currentArea')` to return prior value; test first-update (undefined → fallback selectedAreas[0]), mid-run valid (→ reuse), mid-run falsy-zero (0 in selectedAreas[0,1,2] → use 0), stale value (not in selectedAreas → fallback). Use separate mockImplementation for each currentArea return value.
- **RoborockServiceAreaServer.skipArea override tests (Oct 2, 2026; was a stray bullet under the Archive heading):** parent-prototype spy on `super.skipArea` via `vi.spyOn(Object.getPrototypeOf(Object.getPrototypeOf(server)), 'skipArea')` mocks native response; verify rejection paths never call super via `toHaveBeenCalledTimes(0)` assertions; verify Success path calls `finalizeSkipArea` after native response; map handler throws → `InvalidInMode` with empty statusText (same as pre-refactor behavior).

### Common Pitfalls (moved)

- Implementer must NOT run full builds or the whole test suite — its gate is `format:ci` → `lint:fix:ci` → `type-check:ci` only; `build:local:ci`/`test:ci` belong to compiler/test-writer.
- `platformRunner.ts:120` writes `activeMapId` BEFORE `handleActiveMapChanged` — a guard inside the handler can't prevent `activeMapId` desync, and the same-map guard (`:119`) then swallows an identical-mapId retry.
- `SELECT_AREAS` empty-input path (`roborockVacuumCleaner.ts:164-176`) must NOT call `trySwitchMap` — keep empty vs explicit branches structurally separate with early `return`, else V10/V1 (`activeMapId=-1`) fires unguarded `switchMap` on every global-clean.

### Decisions Made (moved)

- `RvcRunMode.ChangeToMode(Idle)` is now handled via `IdleModeHandler` (new, Jul 10 2026) → `roborockService.pauseClean`. `Mapping` deferred: `AbstractMessageDispatcher` (V10/Q7/Q10) has zero mapping/explore-start command.
- `getSupportedAreas()` (`initialData/getSupportedAreas.ts`) is the single point enforcing "Areas non-null mapId ⇒ supportedMaps non-empty" (Matter `#assertSupportedAreas`). `processValidData` branch always assigns numeric `mapId`; empty `mapInfo.maps` (e.g. `MapInfo.empty()` fallback) previously left `supportedMaps=[]` — fixed via `buildPlaceholderSupportedMaps` (pair, don't null — matches existing `createFallbackArea` convention).
- V1 currentArea fallback (planned): CLI's `extractNamedRooms`/`roomDisplayName` (`cli/mapListHelpers.ts`) stay CLI-only — runtime resolves `segmentId → areaId` via existing `roomIndexMap.getAreaId`/`getAreaIdV2`, doesn't need room names, so no move/share needed.
- `RoborockVacuumCleaner.roborockService` exposed as `public readonly` (not private) to enable behaviors/servers (e.g., `RoborockServiceAreaServer`) to call `setProgress()`/`getProgress()` directly without routing through platform. Companion to existing public readonly `device` and `homeInFo` fields.

### Full-length originals of bullets shortened in memory.md

- (Architecture) V1 room-detection flip-flop root cause (confirmed Aug 3, 2026, real S8 log + floor-plan photo): `MapInfoListener.tryParseV1MapBinary` (`mapInfoListener.ts:211-238`) resolves+publishes a room from EVERY independent V1 map push with zero temporal smoothing (`onV1RoomResolved`→`AreaManagementService.setV1ResolvedSegment`, unconditional overwrite). Rc05's containment tiers (PR #154) are correct per-snapshot; the miss is one layer up. Floor plans where one room (e.g. a corridor) borders most others amplify this: `resolveCurrentRoom`'s tier-3 `findNearestSegment` (bounding-box center, not true centroid) flips between different neighbors on tiny pose noise near that hub. Fix: 2-consecutive-match confirmation gate added to `setV1ResolvedSegment` (`v1PendingResolution` map) — see `workspace/room-detection-flip-flop-investigation/plan.md`.
- (Architecture) `MapInfoListener.tryParseB01MapBinary` skips `Protocol.map_response` when `deviceProtocol === ProtocolVersion.V1` (`mapInfoListener.ts:165`), but a SEPARATE `tryParseV1MapBinary` (`:211-238`) handles V1 map binaries via `decryptAndUnzipV1Map`→`resolveCurrentRoom`→`onV1RoomResolved`; confirmed firing correctly in real S8 logs (Jul 25, corrects a prior stale claim that V1 binaries were dropped entirely).
- (Architecture) `OperationStatusCode.WashingTheMop`(23) override (`stateResolver.ts:128-139`) writes `operationalState=FillingWaterTank` for ~2-3min at clean-start (real mop-pad wash phase) before `Running` — Apple Home master tile likely shows this as "Preparing" (unconfirmed, HomeKit-side); `RvcRunMode.currentMode`/`RvcCleanMode.currentMode` update correctly/promptly throughout, independent clusters.
- (Architecture) V1 `mapParser.ts` `resolveCurrentRoom`: exact-pixel-match tier only matches pixels where `parseImageBlock` recorded a segment — misses on wall/obstacle/type-0 pixels, common at room boundaries. Fallback tiers: (1) bounding-box containment check (single-match-only, Jul 28 merged), (2) nearest-centroid distance. **Jul 28:** `LegacySegmentInfo` now carries `boundingBox` (raw pixel-space); `findContainingSegment` private method inserted in `resolveCurrentRoom` between exact-pixel and `findNearestSegment`, returns single segment only (0 or 2+ → falls through to centroid). No shared point-in-rect helper (`legacyIslandDetection.ts` only has rect-rect `boxesOverlap`).
- (Architecture) V1 `"rr"`-frame block types beyond this repo's known 4 (charger=1, image=2, robot=8, cleaned=11): `FORBIDDEN_ZONES=9` (no-go zone), `VIRTUAL_WALLS=10`, `NO_MOP_ZONE=12` — same buffer, same `get_map_v1` RPC, no new RPC needed (corroborated byte-for-byte by ioBroker.roborock + roborock-gitlab, independent authors). Wall payload = 2 (x,y) endpoints/8 bytes; zone payload (9 and 12 share one decoder) = 4 corners/16 bytes; count field is `u32` at block offset `+0x08`, entries start at `dataPosition+hlength`. Coordinate units inferred as raw mm (same space as robotPosition), medium confidence only — no real captured buffer with these blocks populated exists anywhere checked (this repo or the 2 corroborating OSS repos). See `workspace/virtual-wall-detection-feasibility/answers-virtual-wall.md`.
- (Known Patterns) **Subagent toolsets (macOS, re-verified Jul 10 2026):** native `Glob`/`Grep` absent from Task subagents — `mcp__glob-grep__*` is the only working search. `LSP` newly reachable in wildcard-tools subagents via deferred ToolSearch (one probe; explicit `tools:` lists historically never got it) — don't rely on it in agent definitions.
- (Known Patterns) **Subagent task tracking:** `TaskCreate`/`TaskUpdate`/`TodoWrite` never reach Task subagents (verified Jul 10 2026, direct-executor probe) — never list them in agent frontmatter; EM tracks pipeline steps in the main session, subagents report plain text (use a `progress.md` file in the task folder if live status is ever needed).
- (Decisions) `extra_time` → `estimatedEndTime` removed (Jul 2026); replacement: opt-in `enableEstimatedEndTime` (default off) + `clean_time`/`clean_percent` linear ETA in `src/share/estimatedEndTime.ts`. UPDATE (Sep 20, 2026): B01/Q10 no longer stays `null` — `b01StatusListener.ts`'s `tryHandleQ10Push` now reads DP 87 (`clean_progress`) into `cleaningProcess.clean_percent`, so the flag now works for B01/Q10 too when enabled. Q7 (`tryHandleQ7Response`) still does not read an equivalent field — Q7 stays `null`.
- (Decisions) `progress` reset-on-new-clean (Jul 13, 2026, revised): TWO reset triggers — `selectAreas` AND `handleServiceAreaUpdate`'s Idle branch (replaces old Operating→Completed flip with direct `[]` clear, since both writes happen in one sync call with no observable gap). NOT `RoborockService.startClean` — its `HandlerContext` chain never carries `robot`/`device`.
- (Decisions) `progress` reset on start-of-clean (Jul 14, 2026): 3rd trigger added — `handleServiceAreaUpdate` compares stored-vs-current `operationalState` "actively cleaning" classification (Docked/Stopped/Error = not cleaning), NOT raw `CLEANING_STATES` membership (misses `ReturningDock`/`EmptyingDustContainer` detours → false positives). Flag stored in `AreaManagementService` (proxied via `RoborockService`), not a module-level var.
- (Decisions) `dss` field `isUpdownWaterReady` (bits 0-1) does NOT reliably follow the shared Unknown/Error/OK convention on real hardware: dss=2729 shows it=1 (Error) persistently while idle/charging with zero other error signal — false positive. Excluded from `hasError()`/`DSS_FIELD_PRIORITY` (Jul 22, 2026 fix); still parsed, just not error-consulted. Prior Item-3 inclusion (Jul 2026) was only "medium confidence" (ioBroker label, no RVC enum) — now disproven. Re-check (Jul 22): python-roborock `v1_containers.py:277-278` is `hatch_door_status` (bits 12-14), NOT bits 0-1 as previously miscited — python-roborock parses no field at bits 0-1 at all, any version.
- (Decisions) Q10 reconnect race fix (Sep 20, 2026): `AreaManagementService` gets a `pendingQ10RoomResolution` cache (30s TTL, mirrors `v1RoomResolutionCache` pattern) — `resolveAreaFromCleaningInfo` caches on both silent-failure branches, clears on success/idle/map-change. Retry is triggered by `deviceConfigurator.ts`'s existing `registerAreasListener` callback re-dispatching the cached message via `PlatformRunner.updateRobotWithPayload` (NOT a second `areasListeners` subscriber — kept single-subscriber deliberately, see `workspace/q10-room-resolution-race-fix/plan.md`).
- (Decisions) Persist-cleaning-state design (Oct 12, 2026, planned): store `platform.cleaningRunStateStore` exists only when flag ON; first status after restart looks like a new run (`lastActivelyCleaningState` false, `homeInFo.activeMapId=-1`) — seed mirror flag true + `activeMapId`, confirm-or-discard on first update. areaIds are positional, so validate by `mapId:areaId:roomId` fingerprint. See `workspace/feature-persist-cleaning-state/plan.md`.
- (Test Patterns) **ModeResolver.resolveFallback category-aware tests:** import `vacuumOnlyModeConfigs`, `mopOnlyModeConfigs`, `vacuumAndMopModeConfigs` alongside `baseCleanModeConfigs`; test Max/Balanced/Quiet suction with non-canonical water/route → match same-category mode (not Default); test vacuum-off/mop-off branches; test unrecognized suction → Default fallback. Exact-triple match still takes priority (no regression).
- (Test Patterns) **handleErrorOccurred error state tests:** test 9 branch paths — (1) includeVacuumErrorStatus disabled (no updates), (2) vacuum error present (set Error + errorStateId), (3) Running+no-error (clear), (4) not-Running+no-vacuum+dock-disabled (the bug fix: clear instead of return), (5) dockStationStatus present+error (set error, assert robot.dockStationStatus side-effect), (6) dockStationStatus+no-error (clear), (7) dockErrorCode active (set), (8) dockErrorCode NoError (clear), (9) fallback both-undefined (clear). Use `buildOperationalError()` helper for exact-shape assertions; mock robot.getAttribute to control operationalState per test case.
- (Test Patterns) **LegacyMapParser tests (virtual walls/zones, containment tier):** V1 block decoders via `buildWallBlock`/`buildZoneBlock` (8-byte-per-wall, 16-byte-per-zone stride); truncated buffers drop partial entries. Bounding-box containment tier (new Jul 28): tests verify 5 scenarios — (1) containment wins over numerically-closer centroid, (2) ambiguous 2+ matches fall back to nearest-center, (3) zero matches fall back to nearest-center, (4) exact-pixel match still takes priority, (5) namedRooms name lookup works through containment path. Fixtures use multi-pixel segments to test bbox containment; robot mm→pixel conversion uses Y-flip: `pyRel = height - 1 - (pyAbs - top)`. Island detection: 4-connectivity BFS only (diagonal non-adjacent), wall tolerance ±3px, size-heuristic 30% threshold per-island (not map-wide).
- (Test Patterns) **V1 room-detection debounce tests (AreaManagementService.setV1ResolvedSegment/getV1ResolvedSegment, Aug 3, 2026):** debounce requires 2 consecutive matching calls to confirm; test matrix: (1) single call → undefined (not published), (2) two same → published, (3) two-matching + one-outlier → still first value (outlier doesn't reset published, only resets pending counter), (4) outlier + two-matching-new → new value published, (5) all-different sequence → never published, (6) clearAll() resets both pending+confirmed maps (test single call before/after clear), (7) per-duid isolation. Existing TTL tests must call setV1ResolvedSegment twice before time assertions.
- (Test Patterns) **B01StatusListener nested-DPS guard tests (Sep 20, 2026):** test extraction of deeply-nested Q10 DPS values via `extractQ10RoomId` helper; malformed-input guards (common_request=non-object, clean_expand=missing/non-object, room_id_list=empty/non-array) must never throw and leave state unchanged (returns undefined). Sticky-cache pattern: store last valid roomId in instance field and reuse across subsequent messages (matches existing lastBattery/lastState pattern). Test both update (fresh roomId received) and reuse (no roomId in this message but lastRoomId persists) paths. Condition gate: if ANY of cleanArea/cleanTime/cleanTaskType/**roomId**/cleanProgress !== undefined, trigger onServiceAreaUpdate (Sep 20: added roomId and cleanProgress to existing 3-field gate).
- (Pitfalls) `classifyIslands` (`legacyIslandDetection.ts`) size-heuristic bug (Jul 27, fixed): was gating per `hasNoWallOrZoneData` map-wide; now evaluates per-island as last-resort fallback — deleted 4-line variable, removed gate from condition, updated doc comment.
- (Pitfalls) `handleCleaningWithoutInfo`'s `selectedAreas[0]` pin (`serviceAreaHandler.ts:311`) DOES reuse last-known `currentArea` first (PR #150/ef1efb1) via `robot.getAttribute(ServiceArea.id,'currentArea',...)` — this is the ONLY call site of that read in `src/`; re-verified Aug 3, 2026 against a fresh real-S8 log: all 34 occurrences match the prior write correctly. A prior note claiming this read was unreliable and had an Aug-25 `AreaManagementService.lastKnownAreaCache` fix was WRONG — that field never existed in `src/` (confirmed via grep) — do not rely on it existing.
- (Pitfalls) `DockStationStatus.isUpdownWaterReady` (bits 0-1 of dss) is parsed/observable but EXCLUDED from `hasError()`/`getMatterOperationalError()` (Jul 22, 2026 fix, `rvc-unable-to-complete-cleaning-error`). Real hardware shows it=1 (Error) as steady-state idle/charging, not transient fault — unreliable error signal, unlike the 5 other dss fields.
- (Pitfalls) `modeResolver.ts`'s `createDefaultModeResolver`/`createSmartModeResolver` `customCheckFn` OneTime branch (pre-fix Jul 22) unconditionally returned `VacFollowedByMop` mode (11) regardless of `configs` — real `seq_type` wire field (`v1StatusListener.ts:96`) reaches it on ANY non-B01 device (`connectionService.ts:161`), not just capability-gated ones. Fix: gate on `configs.some(mode===11)`, computed once per factory call (closures already have `configs` in scope, no signature change).
- (Pitfalls) `errorStateHandler.ts` `handleErrorOccurred`'s `!includeDockStationStatus` guard (fixed Sep 13 2026): was bare `return;` with NO clear of `operationalError` when not-Running+no-vacuum-error — permanently stuck a real vacuum error's `errorStateId` forever (Grafana 5+ day stale). Fix: changed to `buildOperationalError` helper, clear error before early return, added `errorStateDetails` to all 7 writes (+ 1 in deviceStateHandler); no public signature changes.
- (Pitfalls) B01/Q10 currentArea fix (Sep 20, 2026): `resolveAreaFromCleaningInfo`/`RoomIndexMap.getAreaId` (`serviceAreaHandler.ts:392-444`) has no V1-only gate — reused unmodified by having `B01StatusListener.tryHandleQ10Push` populate `ServiceAreaUpdateMessage.cleaningInfo.segment_id` from Q10's `common_request`(101)→`clean_expand`(91)→`room_id_list`, instead of always sending `undefined`. No changes needed to `serviceAreaHandler.ts`/`MessagePayloads.ts`.
- (Module Notes) Q10 fix landed: `b01MapParser.ts.parseRoomsFromEncryptedBinary` routes `0x01 0x01`-prefixed payloads to new `b01Q10MapParser.ts`/`lz4BlockDecompressor.ts` (hand-rolled, zero-dep); Q7 AES+zlib pipeline untouched. `0x02 0x01` trace packets now route to `b01Q10TraceParser.ts` (`parseQ10TracePacket` → `B01MapInfo.currentPose` = last point; rooms/mapId/roomMatrix always empty/undefined) instead of falling through to the Q7 path — superseded a same-day minimal "recognize+skip, no parse" fallback that had landed on `dev` first.
- (Module Notes) `0x02 0x01` confirmed = python-roborock `Q10TracePacket` (10-byte header + repeating i16be x/y pairs, robot_position=last point); NOT corroborated by ioBroker (different wire format, no `02 01` marker at all). Real-hardware repro: 598B during active cleaning vs 7076B full map. Live-validated on real Q10 S5+: real changing (x,y) coordinates, zero crashes across 8 invocations. `mapInfoListener.ts`/`roomMatrixResolver.ts` needed zero changes (already consume `currentPose` generically); area/room wiring stays out of scope.
- (Test Patterns) ConnectionService UDP tests (Oct 12, 2026): `udpStub` (hoisted) needs `disconnect`; `disconnect.mockReset()` + `mockResolvedValue` in `beforeEach`. Sync-throw variant via `mockImplementationOnce`.
- (Test Patterns) **V1 room-detection debounce tests (AreaManagementService.setV1ResolvedSegment/getV1ResolvedSegment, Aug 3, 2026):** debounce requires 2 consecutive matching calls to confirm; test matrix: (1) single call → undefined, (2) two same → published, (3) two-matching + one-outlier → still first value, (4) outlier + two-matching-new → new value published, (5) all-different → never published, (6) clearAll() resets pending+confirmed, (7) per-duid isolation. Existing TTL tests must call setV1ResolvedSegment twice before time assertions.

## Common Pitfalls (archived, moved from memory.md Oct 18)

- Fire-and-forget handlers (Oct 16): `behaviorHandler.executeCommand(...).catch(...)` throws on `vi.fn()` mocks (returns undefined) — use `vi.fn().mockResolvedValue(undefined)`.
- `DockStationStatus.isUpdownWaterReady` (bits 0-1) is parsed but EXCLUDED from `hasError()`/`getMatterOperationalError()` (Jul 22, 2026): reads Error as steady idle state on real hardware, unlike the 5 other dss fields.

## Test Patterns (archived, moved from memory.md Oct 18)

- **LegacyMapParser tests:** `buildWallBlock`/`buildZoneBlock` (8B/16B stride; truncated drops partial). Containment tier (Jul 28): containment beats closer centroid; 2+ or 0 matches → nearest-center; exact pixel wins; namedRooms lookup. Y-flip `pyRel = height - 1 - (pyAbs - top)`. Islands: 4-connectivity BFS, wall tol ±3px, per-island 30% heuristic.
- **scripts/ tests (Oct 11, 2026):** run real `.mjs` via child process; PATH = fake `git`/`codegraph`/`npx` bin dir (+ `/bin/cat` symlink) for POSIX-only `describe.skipIf(win32)`. Pure helpers via `node --input-type=module -e` harness.
- **B01StatusListener nested-DPS tests (Sep 20, 2026):** `extractQ10RoomId` malformed guards (non-object `common_request`, missing `clean_expand`, empty/non-array `room_id_list`) never throw → undefined. Sticky `lastRoomId` reused when absent. `onServiceAreaUpdate` gate: any of cleanArea/cleanTime/cleanTaskType/roomId/cleanProgress defined.
- **ModeResolver.resolveFallback category-aware tests:** import `vacuumOnlyModeConfigs`/`mopOnlyModeConfigs`/`vacuumAndMopModeConfigs` + `baseCleanModeConfigs`; Max/Balanced/Quiet with non-canonical water/route → same-category mode; test vacuum-off/mop-off, unknown suction → Default; exact-triple still wins.
- **handleErrorOccurred tests (9 branches):** includeVacuumErrorStatus off; vacuum error; Running+no-error; not-Running+no-vacuum+dock-disabled (clear, the bug fix); dock status error/no-error; dockErrorCode active/NoError; both-undefined. Use `buildOperationalError()`; mock `robot.getAttribute` for operationalState.
- **`*:ci` guard:** `ciScripts.test.ts` enforces single `node scripts/<x>.mjs` values; new `:ci` scripts must follow it.

## Decisions Made (archived, moved from memory.md Dec 25)

- `extra_time`→`estimatedEndTime` removed (Jul 2026); opt-in `enableEstimatedEndTime` (default off) + `clean_time`/`clean_percent` linear ETA in `src/share/estimatedEndTime.ts`. Sep 20: Q10 reads DP 87 (`b01StatusListener.ts` `tryHandleQ10Push`) so flag works for Q10; Q7 stays `null`.

## Test Patterns (archived, moved from memory.md Dec 25)

- **Enum name-lookup tests (Oct 18, 2026):** `MopWaterFlow[name]`/`MopRoute[name]` reverse lookup covered in `enums/enums.test.ts`; config-name cases in `cleanModeUtils.test.ts` "name lookup" block.

## Common Pitfalls (archived, moved from memory.md Dec 25)

- Valley flag (Oct 18): `decodeFeatureSet` sets `is_supported_valley_electricity` for BOTH a187 and a306 strings — use featureSet `'0'` for the "no valley" case.

## Known Patterns (archived, moved from memory.md Dec 25)

- **Commit messages:** `<type>: <short summary>` + optional why-body, no scope (see `.claude/templates/commit-message.md`). Types: `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `style`, `perf`. Imperative mood; no `Co-Authored-By`.

## Test Patterns (archived, moved from memory.md Dec 25)

- **LZ4/getSupportedAreas regression (Oct 18, 2026):** truncated LZ4 cases go in `it.each` (`[0xf0]`, `[0x1f,0x41,0x01,0x00]`); nameless-room cases use `result.roomIndexMap.areaInfo.get(i)`.

## Test Patterns (archived, moved from memory.md Dec 25)

- **Water-slide codes (Oct 18, 2026):** `waterSlide.ts` normalizes 221-250 by position; 225/235/245 map to 201-203 in `ModeResolver.resolve` before lookup. Raw setting still goes to `customCheckFn`.

## Decisions Made (archived, moved from memory.md Dec 26)

- Matterbridge 3.10.12 native skipArea (PR #643) forwards to the `skipArea` command handler BEFORE `assertSkipServiceArea`; plugin `RoborockServiceAreaServer.skipArea` must validate (#172 rule) first, then `super.skipArea`, then `finalizeSkipArea`.

- **`it.each` typing for CleanModeLabelInfo:** it's keyed by `CleanModeLabel`, not `CleanModeDisplayLabel`. Pass `.mode` numbers in the tuple (`it.each<[number, number]>`).

- ESLint `preserve-caught-error` requires re-thrown errors to carry `{ cause: err }` — omitting it fails `lint:fix:ci` even when the message embeds the original error text.
- **Mocking `node:crypto.randomInt` (Oct 12, 2026):** `vi.mock('node:crypto', importOriginal => ({...actual, randomInt: vi.fn()}))`; set `mockImplementation` in `beforeEach` (not once at top). `MapInfo` names never undefined (`Default Map N`), so use `asPartial<MapInfo>` for the `?? 'Map <id>'` arm.

## Known Patterns (archived, moved from memory.md Dec 26)

- Per-device override pattern: array of objects with key (`serialNumber`) + value (`productName`), gated by a boolean in its own section. See `DeviceProductNameOverride` (`deviceNaming.deviceProductNames`).
- V1 room-detection flip-flop (Aug 3, 2026): `MapInfoListener.tryParseV1MapBinary` (`mapInfoListener.ts:211-238`) published a room per V1 map push with no smoothing; hub rooms flip `findNearestSegment`. Fix: 2-consecutive-match gate in `setV1ResolvedSegment`; see `workspace/room-detection-flip-flop-investigation/plan.md`.
- ESLint `no-base-to-string` prohibits stringifying `err.cause` directly in templates (`String(err.cause)`) — check `if (cause instanceof Error)` first, then safely access `.message`; this prevents accidental `[object Object]` in logs.
- **Run-start grace tests (Oct 18, 2026):** `vi.useFakeTimers()`+`setSystemTime` in describe `beforeEach`; set `robot.runStartSeededAtMs` directly on `createMockRobot`. Boundary: 29 999 kept, 30 000 cleared.
- Static `import` of `scripts/*.mjs` from `src/tests` breaks `type-check:ci` (checkJs TS7006 + tsconfig rootDir TS6059). Test scripts via child process instead.
- **persistCleaningRunState tests (Oct 12, 2026):** SAVE only runs when `operationalState` attr is actively cleaning; CLEAR runs for Docked/Charging unless `message.state` is a cleaning state. Confirmed-restore with attr Docked + Cleaning msg → no clear, no save.
- `resolveAreaFromCleaningInfo`'s falsy-zero check is fixed (`mappedArea === undefined`, `serviceAreaHandler.ts:405`) — confirmed correct Jul 25, no gap.
- `modeResolver.ts` `createDefaultModeResolver`/`createSmartModeResolver` OneTime branch (pre-fix Jul 22) always returned mode 11 regardless of `configs`; real `seq_type` reaches it on any non-B01 device. Fix: gate on `configs.some(mode===11)`, computed once per factory call.

## Common Pitfalls (archived, moved from memory.md Dec 31)

- `format:ci` reflows edited files mid-task (Nov 4): Edit anchors on wrapped lines fail; re-Read before further edits. Q10 `// #endregion` comments use one tab.

## Test Patterns (archived, moved from memory.md Dec 31)

- **Lint-driven test fixes (Dec 26, 2026):** wrap object literals reported as matter structs in `new <NS>.<Class>(...)`; `asPartial<T>` for other classes; `asType<Enum|number>` for enum casts. `StatusChangeMessage` ctor is positional, use `asPartial`.

## Common Pitfalls (archived, moved from memory.md Dec 31, 2026)

- Prettier (`format:ci`) rewraps `fn({` into `fn(\n\t{`, so multi-line Edit anchors fail after a format run; re-Read before editing.

## Common Pitfalls (archived, moved from memory.md Jan 1, 2027)

- `handleCleaningWithoutInfo`'s `selectedAreas[0]` pin (`serviceAreaHandler.ts:311`) reuses last-known `currentArea` first (PR #150) — sole call site of that read; re-verified Aug 3 against real-S8 log (34/34). `AreaManagementService.lastKnownAreaCache` never existed in `src/` — don't rely on it.
- `errorStateHandler.ts` `handleErrorOccurred` (fixed Sep 13 2026): `!includeDockStationStatus` guard did bare `return;` without clearing `operationalError`, sticking a vacuum `errorStateId` forever. Fix: `buildOperationalError` helper clears before early return; `errorStateDetails` on all writes.

- Picker dropdown tests must set `discovery.devices` first.

## Test Patterns (archived, moved from memory.md Jan 1, 2027)

- **Command-handler wrapper tests (Oct 18, 2026):** `vi.spyOn(vacuum,'addCommandHandler')` pre-configureHandler, then invoke `mock.calls` handler with `asType<CommandHandlerPayload>`; `describeCommandSender` returns exact strings (no regex on PASE parens).

- **Picker-schema tests (Jan 1, 2027):** type platform mocks as `MockedFunction<MatterbridgeDynamicPlatform['getSchema']>` (not `ReturnType<typeof vi.fn>`, TS2322).

## Decisions Made (archived, moved from memory.md Jan 1, 2027)

- `RoboticVacuumCleanerOptions.progress` exists only on the options-object ctor (positional is deprecated); min Matterbridge = 3.10.14. npm `dev` build 20261002-6a30fb3 predates PR #643 (no skipArea/progress) — wait for npm 3.10.12.
- `dss` `isUpdownWaterReady` (bits 0-1) is unreliable on real hardware (dss=2729 → Error while idle, no other error): excluded from `hasError()`/`DSS_FIELD_PRIORITY` (Jul 22, 2026), still parsed. python-roborock parses nothing at bits 0-1 (`v1_containers.py:277-278` is `hatch_door_status`, bits 12-14).
- Consumable/filter-life DPs exist in the wire protocol but are unread: V1 `Protocol.ts` has `main_brush_work_time=125`/`side_brush_work_time=126`/`filter_work_time=127`; Q10 `Q10RequestCode.ts` mirrors them (125-127) + `reset_filter=22` etc — `b01StatusListener.ts`/`V10MessageDispatcher.ts` never read/request them. Rated-life constants (main brush 300h, side 200h, filter 150h, sensor 30h) confirmed by 2 independent reference repos (python-roborock `const.py`, ioBroker `V1ConsumableService.ts`). Q10's DP unit (percent vs elapsed-seconds) is only medium-confidence — no real capture disambiguates.

## Test Patterns and Common Pitfalls (archived, moved from memory.md Jan 1, 2027)

- **selectAreas/skipArea progress (Oct 16, 2026):** writes go via `this.state.progress`/`currentArea` (no `updateAttribute`); assert `updateAttribute` calls filtered by attr name, read state via `server['state']`.
- B01/Q10 currentArea (Sep 20, 2026): `resolveAreaFromCleaningInfo`/`RoomIndexMap.getAreaId` (`serviceAreaHandler.ts:392-444`) has no V1-only gate; `B01StatusListener.tryHandleQ10Push` now fills `cleaningInfo.segment_id` from `common_request`(101)→`clean_expand`(91)→`room_id_list`. No handler changes.
- **Saved-config simulation (archived Jan 1, 2027):** replace `platform.config = {...}`, never mutate its sections (the configManager shares them).

## Test Patterns (archived Jan 1, 2027, Section cap)

- **selectAreas same-list no-op tests (Oct 18, 2026):** `spyOnParentSelectAreas(server)` helper; `it.each` objects with `$label`. Mocked super never writes, so no-op guards also need `setProgress`/`trySwitchMap` not-called asserts.
- **Select-key tests (Dec 31, 2026):** `makeDevice` in deviceDiscovery.test sets `serialNumber` not `sn`; use `Object.assign(makeDevice(...), { sn })`. Configurator no-serial case selects `'mock-serial'` (testUtils `getSerialNumber`).

## Decisions Made (archived Jan 1, 2027, Section cap)

- Downgrade (Dec 26): mirrorOldSettings copies back at first start and on saves (saveConfig/onConfigChanged, only with oldSettingsCopied marker), never on normal starts.
- Settings restructure: 8 sections, no master switch; step 2 gated = master AND old; no schema `default` on moved keys.

- Common Pitfalls (Dec 31, 2026): Picker key is the serial number (`setSelectDevice(sn || duid)`); a duid key makes Matterbridge list the vacuum twice. Moved from memory.md (cap).
- Test Patterns (Dec 2026): settings-validation tests read the schema via `fs`; private `platform['snackbarMessage'] = vi.fn()` (`vi.spyOn` type-fails). Moved from memory.md (cap).
- Filter monitoring config flag (Sep 25, 2026 addendum): opt-in `advancedFeature.settings.enableFilterMonitoring` (default `false`) gates cluster creation + reset-command + consumable polling. Gates at: `roborockVacuumCleaner` line 280 (AND with `isV1Device`), stored as `private readonly supportsFilterMonitoring` field, reset handler at line 226, consumable polling in `roborockService.activateDeviceNotify`. Follows exact pattern of `enableLiveMapUpdates`/`enableEstimatedEndTime`.
- **Hello-order tests (Jan 1, 2027):** `createClient(hint)` and `vi.mocked(waitFor).mock.calls.map(([v]) => v)` give the hello order.
- **Startup multi-map tests (Jan 1, 2027):** fake timers + `vi.runAllTimersAsync()` around `resolveInitialAreas`; a stateful `switchMap`/`getMapState` pair simulates the robot. `RoomDto.id` is the numeric `iot_name_id`.

## Common Pitfalls (archived Jan 1, 2027, Section cap)

- vitest 4 `vi.mock` constructor fakes: use `vi.fn(function () { return obj; })`, not arrow impls (`new` fails). `vi.fn<Fn>()` for typed toast/restart mocks. `platform.log` is a FilterLogger: `vi.spyOn(platform.log, 'debug')`.
- `axios-logger` `errorLogger` uses `console.log` and bypasses `FilterLogger`; pass `{ data: false }` (it prints response bodies by default).

## Test Patterns (archived Jan 1, 2027, Section cap)

- **Map-switch confirm tests (Jan 1, 2027):** a stuck robot must leave the current map on the first switch (limbo id), or the switch-back confirms at once; `Date.now()` in the `switchMap` mock times the settle delay.

## Common Pitfalls (archived Jan 1, 2027, Section cap)

- `updateFromHomeData` sends Error/Battery first, which sets `lastUpdateAt`; `isStale` is then false and cloud state is skipped for connected vacuums (Jan 1, 2027).

## Test Patterns (archived Jan 1, 2027, Section cap)

- **Legacy-key migration tests (Dec 2026, settings-actions):** `migrateLegacySwitches` deletes keys, so assert with `Object.hasOwn(x ?? {}, key)` — `not.toHaveProperty` throws on undefined parents. Module tests mutate `platform.config` via `asType<RoborockPluginPlatformConfig>`.

## Common Pitfalls (archived Jan 1, 2027, PR 235 cap)

- `HelloResponseListener` holds one handler/timer; a superseded waitFor still rejects 10 s later, so stale hello attempts must not mutate shared state once connected.

## Known Patterns (archived Jan 1, 2027, PR 235 cap)

- **Subagent toolsets (macOS, Jul 10 2026):** native `Glob`/`Grep` absent from Task subagents — use `mcp__glob-grep__*`. `LSP` only reachable via deferred ToolSearch in wildcard-tools subagents — don't rely on it in agent definitions.

## Common Pitfalls (archived Jan 1, 2027, Common Pitfalls cap)

- A single-target restore marker overwritten per switch loses the floor when a run stops between switches.

## Module Notes (archived Jan 2, 2027, Module Notes cap)

- `roomNameNormalizer.ts` (b01): pure module, no imports. `normalizeB01RoomName(roomName, roomTypeId?, roomId?)` returns non-empty; callers may still chain `|| fallback`. `rr_other` (typeId 0) always resolves to `Room ${roomId}`.

## Common Pitfalls (archived Jan 2, 2027, Common Pitfalls cap)

- CI skip (`scripts/detect-ci-changes.mjs`) masks only listed version fields; a bump that writes a version to a new place runs full CI until added.

## Decisions Made (archived Jan 2, 2027, Decisions Made cap)

- Filter monitoring → Q10 (Nov 4, 2026 plan): `ConsumableStatus` gets optional `filterConditionPercent` (DP127 `filter_life`, assumed already a 0-100 percent, not elapsed-sec like V1) + `resolveFilterConditionPercent()` merges both shapes; gate widened to `isV1Device||isQ10Device`. DP127/DP22 semantics unverified on real hardware — see `workspace/filter-monitoring-q10/plan.md`.

## Decisions Made (archived Jan 2, 2027, Decisions Made cap)

- Import cycles (Jan 2027, planned): `dist/` has none; source cycles are missing `import type`. Check via oxlint
  `import/no-cycle` (already in CI lint), no custom script. Handler-context refactor skipped: high churn, no gain.

## Test Patterns (archived Jan 2, 2027, Section cap)

- **Factory-built platform tests (config migration):** use `initializePlugin` + `setReadOnlyProperty(p,'log',…)`, stub `saveConfig` (BroadcastChannel). Legacy keys must be set BEFORE construction.
- **Legacy-to-new settings fixtures (Dec 2026):** spread `...createDefaultSettingsSections()` and override one section (`homeApp: { ...defaults.homeApp, x }`); `as RoborockPluginPlatformConfig` casts need the full section shape.

## Tooling & Environment (archived Jan 2, 2027, Section cap)

- **Edit tab counts (Dec 26):** Edit fails silently on wrong tab depth; check with `grep -n '...' file | od -c` before retrying, and anchor on unique text.

## Test Patterns (archived Jan 2, 2027, Section cap)

- **Schema-shape tests (Dec 2026):** `schemaShapeLock.test.ts` walks properties/items/dependencies then/else/allOf/$ref (skips `if`) and compares sorted `path: type` lines.

## Common Pitfalls (archived Jan 2, 2027, Section cap)

- Confirming a switch back by `map_status` proves nothing if the first switch was never confirmed.
- `container.destroy()` does not cancel a running `resolveInitialAreas`; restore steps are lost on shutdown.

## Decisions Made (archived Jan 2, 2027, Decisions Made cap)

- V1 map request (Jan 2027): send-only, at least 10 s apart per vacuum; room confirmation needs 2 map pushes, so a new current room can take 10 s or more.

## Module Notes (archived Jan 2, 2027, Module Notes cap)

- Q10 map format: python-roborock's `lz4_block_decompress` (`b01_q10_map_parser.py:190-237`) is a hand-rolled zero-dep LZ4 _block_-format decoder, NOT a call into the Python `lz4` package — no size param, decodes until input exhausted.

## Common Pitfalls (archived Jan 2, 2027, login-section tests)

- The constructor fills missing sections, so test fixtures on the old layout still pass while their settings are ignored.
- `LocalNetworkClient.onMessage` now keeps a trailing partial frame; `ChunkBuffer.consume` must exist on every buffer mock or onMessage logs "read socket buffer error" (Jan 1, 2027).

## Decisions Made (archived Jan 2, 2027, status page)

- Settings popup (Jan 2, 2027): `PlatformConfigManager.username` returns the trimmed email; `loadUserData` compares both sides trimmed. Saved config and login are not rewritten.
- **Coverage gaps (Jan 1, 2027):** run `--coverage.reporter=json` and list zero `b`/`s` entries per file; debug-body asserts use `stringContaining('deserialized body')` because `debugStringify` adds ANSI codes. No report file is written if any test fails.

## Common Pitfalls (archived Jan 2, 2027, Common Pitfalls cap)

- **node-persist before first start (Jan 2, 2027):** `persist.init()` only runs in `onStart`; buttons before that throw in `setItem`. Use memoised `initStorage()`, never a second `init()`.

## Decisions Made (archived Jan 2, 2027, terminal tab)

- Startup waits (Jan 2027, planned): parallel only for local connect + serial (areas/registration stay sequential); hello hint = proven `localProtocol-<duid>` only, not `pv`.

## Test Patterns (archived Jan 2, 2027, terminal tab tests)

- **Reconnect/backoff tests (Jan 1, 2027):** fake timers; detect a new socket via `globalThis.mockSocketQueue` length; `advanceTimersByTimeAsync(0)` after each emit. `vi.fn<() => void>()` for `BackoffTimer` tasks.

## Module Notes (archived Jan 2, 2027, terminal cli)

- ioBroker's Q10 parser lives at `ioBroker.roborock/src/lib/map/q10/Q10YxMapParser.ts` (not `b01/`) — a structurally different "YxMap" format (28-byte header, version/pixLen/pixLzLen fields) vs python-roborock's `01 01`+offset-27/29 layout; only LZ4-block-format + big-endian u16 width/height are cross-corroborated.
- **Shared-UDP/IP-lookup tests (Jan 1, 2027):** `udpStub.registerListener` mock arg 0 is the listener; with `isReady` false, call `onMessage` without await, then `vi.runAllTimersAsync()`. `vi.getTimerCount()` proves no leftover retry.

## Module Notes (archived Jan 2, 2027, plugin page setting)

- Battery pipeline (Nov 6, 2026, bug investigation — no fix needed): `batteryStateHandler.ts:22` `batPercentRemaining = batteryLevel*2` is spec-correct (Matter half-percent 0-200); confirmed in real log (94%→75%, 20 clean writes, exact math, no errors). Endpoint default is hardcoded 80% in `@matterbridge/core` `roboticVacuumCleaner.js:47`, not 100 — not the "stuck 100%" source. If reported again, suspect Apple Home's own battery-tile client cache, not this plugin; see `workspace/battery-percent-stuck-100-apple-home/answer.md`.
- **Outage-report tests (Jan 1, 2027):** `onDisconnected` spy once per outage; a retry socket needs `emit('connect')` + `advanceTimersByTimeAsync(0)` before `isReady()`. Stale events after `disconnect()` emit on the old socket.

## Common Pitfalls (archived Jan 2, 2027, memory.md cap)

- **Emit on a socket not yet created throws** (no `error` listener): advance the timer to the retry first so the queued socket exists. Check `mockSocketQueue` length to confirm.
- **TS 7 + oxlint (Dec 27, 2026):** ESLint is gone, rules live in `.oxlintrc.json` (`// oxlint-disable`); run `npm link matterbridge` after any npm install, or type-aware lint reports false errors.
