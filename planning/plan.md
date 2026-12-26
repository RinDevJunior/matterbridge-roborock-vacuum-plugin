## Task
Fix all 531 ESLint errors after the typescript-eslint 8.77.0 upgrade (97 production, 434 tests) without config changes or disable comments, and without changing runtime behaviour. This plan covers production only; tests are in `test-plan.md`.

## Complexity
high

## Approach
1. Matter structs: construct them with `new <Namespace>.<Class>({...})`.
2. Our own message classes: change the handler parameter to the plain payload type.
3. Wire numbers typed as enums: declare `EnumName | number` (same convention as `CloudMessageResult`).
4. Remove the unused `unified-signatures` disable/enable pair.

Nothing needs a disabled rule.

### Evidence (scratch prototype, `<scratch>` = `/private/tmp/claude-501/s/906473692163/scratchpad`; may be cleared)
- Prototype of all steps below: 0 ESLint errors in production, 0 `tsc` errors in production, 4137/4137 tests pass. Production diff: `<scratch>/prod.diff` was taken before the `EnumName | number` notation; the code in `<scratch>/proto/src` is final.
- Matter struct classes copy the given values as own properties (`ClassForValueModel.js`). A few have defaults (`newAreas`, `operationalStateId`, `errorStateId`, `ModeBase.modeTags`); we always pass those.
- Real matter.js server: constructed and plain values compare equal in `updateAttribute`; repeat writes behave the same; command responses encode to identical bytes; events are accepted.
- `deepEqual` (matterbridge), `isDeepEqual` (matter.js) and vitest `toEqual` ignore the prototype. `debugStringify` uses `Object.entries`, so logs do not change.
- **Hazard found:** a direct `this.state.x = value` write stores class instances **by reference** (plain objects are copied). A later change to the plugin's own object then changes matter state silently, and the next `updateAttribute` returns `false` (no notification). `updateAttribute` itself copies and is safe. Only one site is affected (step 9).
- Pre-existing and unchanged: endpoint constructor values are held by reference for plain objects too. Possible follow-up, out of scope.
- Not verified: no real device or controller app run; no CLI run.

## Contracts
- `src/model/DockStationStatus.ts`: the six constructor fields are `public readonly <name>: DockStationStatusCode | number`; `DOCK_ERROR_TO_MATTER: ReadonlyMap<DockErrorCode | number, RvcOperationalState.ErrorState>`; `public static parseDockErrorCode(dockErrorCode: DockErrorCode | number)`
- `src/model/VacuumStatus.ts`: `VACUUM_ERROR_TO_MATTER: ReadonlyMap<VacuumErrorCode | number, RvcOperationalState.ErrorState>`
- `vacuumError.ts`: `vacuumErrorCode: VacuumErrorCode | number`, `dockErrorCode: DockErrorCode | number`
- `deviceStatus.ts`: `StatusChangeMessage.status: OperationStatusCode | number`; `getVacuumErrorCode(): VacuumErrorCode | number`; `getDockErrorCode(): DockErrorCode | number`
- `dockInfo.ts`: field and constructor `DockType | number`
- `batteryMessage.ts`: `BatteryMessage.deviceStatus: OperationStatusCode | number | undefined`; `DeviceErrorMessage` codes as in `VacuumError`
- `product.ts`: `model: DeviceModel; category: DeviceCategory;` (`import type`)
- `MessagePayloads.ts`: `ServiceAreaUpdateMessage.state`, `DeviceStatusPayload.data.status`, `DeviceStatusSimplePayload.data.status` are `OperationStatusCode | number`; `ErrorOccurredPayload` codes as in `VacuumError`; add `washStatus?: number; replenishMode?: number;` to `DeviceStatusPayload.data`
- `handleBatteryUpdate(robot, message: BatteryUpdatePayload['data'], platform)`
- `handleDeviceStatusUpdate(robot, message: DeviceStatusPayload['data'], platform)`
- `handleDeviceStatusSimpleUpdate(robot, message: DeviceStatusSimplePayload['data'], platform)`
- `stateResolver.ts`: every `message: StatusChangeMessage` parameter becomes `DeviceStatusPayload['data']`
- `authClient.ts`, `iotClient.ts`: `axiosFactory: Pick<AxiosStatic, 'create'> = axios`
- New in `roborockVacuumCleaner.ts` (module level):
  - `function createFallbackArea(areaId: number, locationName: string, floorNumber: number, areaType: number): ServiceArea.Area` (mapId null, landmarkInfo null)
  - `function createFallbackCleanMode(label: string, mode: number, tag: RvcCleanMode.ModeTag): RvcCleanMode.ModeOption`
  - `interface ChangeToModeCommandRequest { newMode: number; }`
- New in `cleaningRunSnapshot.ts`: `function isOperationalStatus(value: unknown): value is ServiceArea.OperationalStatus` returning `typeof value === 'number' && OPERATIONAL_STATUS_VALUES.has(value)`

## Files to Modify
All under `src/`.

| File | Change |
| --- | --- |
| `behaviors/roborock.vacuum/core/cleanModeConfig/helpers.ts` | `new RvcCleanMode.ModeOption`, tags mapped to `new RvcCleanMode.ModeTagStruct(tag)` |
| `behaviors/roborock.vacuum/core/runModeConfig.ts` | same with `RvcRunMode`; 11 `new RvcOperationalState.OperationalStateStruct` |
| `behaviors/roborockServiceAreaServer.ts` | `new ServiceArea.SelectAreasResponse` / `SkipAreaResponse` / `SelectAreasRequest`; `structuredClone` |
| `initialData/getSupportedAreas.ts` | `new ServiceArea.Area`, `AreaInfo`, `Map` (replace `satisfies`) |
| `initialData/getSupportedRoutines.ts` | `new ServiceArea.Area` + `AreaInfo` |
| `initialData/getSupportedCleanModes.ts` | `new ModeOption` + three `ModeTagStruct` |
| `initialData/mergeSupportedAreasByMap.ts` | `new ServiceArea.Area({ ...area, areaId: index })` |
| `initialData/getOperationalStates.ts` | `new RvcOperationalState.ErrorStateStruct` |
| `runtimes/handlers/errorStateHandler.ts` | same |
| `runtimes/handlers/operationCompletionTracker.ts` | `new OperationalState.OperationCompletionEvent` (not `RvcOperationalState`, which has none) |
| `runtimes/handlers/serviceAreaHandler.ts` | `new ServiceArea.Progress`; widen `state` params and `CLEANING_STATES` |
| `runtimes/handlers/batteryStateHandler.ts`, `deviceStateHandler.ts`, `share/stateResolver.ts` | payload parameter types |
| `services/areaManagementService.ts` | `new ServiceArea.Area` in the sort |
| `services/deviceManagementService.ts`, `cli/deviceBuilder.ts` | drop `as DeviceModel` / `as DeviceCategory` in `products.set` |
| `platform/deviceConfigurator.ts`, `roborockCommunication/routing/listeners/implementation/mapInfoListener.ts` | `new ServiceArea.Map` (mapInfoListener needs the `ServiceArea` import) |
| `platform/authActionHandler.ts`, `deviceDiscovery.ts` | `const axiosInstance: Pick<axios.AxiosStatic, 'create'> = axios.default ?? axios;` |
| `roborockCommunication/api/authClient.ts`, `iotClient.ts` | factory parameter type |
| `roborockCommunication/models/{vacuumError,deviceStatus,dockInfo,batteryMessage,product}.ts`, `model/{DockStationStatus,VacuumStatus}.ts`, `types/MessagePayloads.ts` | types per Contracts |
| `roborockCommunication/protocol/deserializers/messageDeserializer.ts` | `protocolsWithoutPayload: (Protocol \| number)[]` |
| `roborockCommunication/routing/handlers/abstractMessageHandler.ts` | `onStatusChanged` status type |
| `roborockCommunication/routing/listeners/implementation/b01StatusListener.ts` | `lastState: OperationStatusCode \| number` |
| `share/cleaningRunSnapshot.ts` | type guard; restored `progress` rows use `new ServiceArea.Progress` |
| `types/roborockVacuumCleaner.ts` | fallback areas/modes via new helpers, `new ServiceArea.Map`, request interface (drop `ModeBase` import), remove disable pair |

## Files to Create
None.

## Implementation Steps
1. Edit the model and payload types (Contracts). Keep existing enum imports.
2. Widen `lastState`, `onStatusChanged`, `serviceAreaHandler` state parameters and `CLEANING_STATES = new Set<OperationStatusCode | number>([...])`.
3. Change the three handler signatures and `stateResolver.ts`. Do not touch the callers in `platformRunner.ts`.
4. `product.ts` types, then remove the casts.
5. Axios annotations and factory parameter types. Keep `axios.default ?? axios` (a test covers the fallback).
6. `cleaningRunSnapshot.ts`: add the guard, use `if (!isOperationalStatus(status)) return undefined;` then `rows.push({ areaId, status });`.
7. Wrap struct literals in constructors. Keep key names and values exactly. `finalizeProgressOnRunEnd` returns `new ServiceArea.Progress({ ...entry, status })` and `new ServiceArea.Progress(entry)`.
8. `roborockVacuumCleaner.ts` edits.
9. `roborockServiceAreaServer.skipArea`: `this.state.progress = structuredClone(updatedProgress);` with the comment "matter.js stores class instances by reference on direct state writes".
10. Verify: `npx eslint --max-warnings=0 src --ignore-pattern "src/tests/**"` has no errors (run `format:ci` first). `type-check:ci` reports **exactly 8 errors, all under `src/tests/`** (string literals for `Product.model` / `category`); they are fixed in the test step. `test:ci` passes.

## Constraints
- No edits to `eslint.config.js`, no `eslint-disable`, no tests in this step.
- Do not change `padOptionalStructKeys`; its spread output stays a plain object.
- Any new direct `this.state.*` write of a struct must use a copy (`structuredClone`).
- Keep the uncommitted nodemailer and ESLint package changes.

## Regression Guard
Callers/tests found by grep; paths relative to `src/`.

| Symbol | Callers | Tests | Why intact |
| --- | --- | --- | --- |
| `getModeOptions`, `getSupportedCleanModes` | `getSupportedCleanModes.ts`, `roborockVacuumCleaner.ts:354` | cleanModeConfig, getSupportedCleanModes | same values; tag arrays are now copies |
| `getRunModeOptions` | `roborockVacuumCleaner.ts:361` | no direct test, case added | same values |
| `getDefaultOperationalStates` | `getOperationalStates.ts:12` | function.test | same values |
| `createErrorState`, `buildOperationalError` | same-file callers | getOperationalStates, errorStateHandler | same keys |
| `maybeEmitOperationCompletion` | `deviceStateHandler.ts:56` | operationCompletionTracker | same payload keys |
| `selectAreas`, `skipArea` | matter command path | roborockServiceAreaServer | same bytes; step 9 keeps copy semantics, case added |
| `toSupportedMaps`, `getSupportedAreas`, `getSupportedRoutines` | `areaManagementService.ts`, `roborockVacuumCleaner.ts:369`, `deviceConfigurator.ts:141` | getSupportedAreas, getSupportedRoutines | same keys |
| `mergeSupportedAreasByMap`, `sortSupportedAreasByMap` | `areaManagementService.ts` | mergeSupportedAreasByMap, areaManagementService | same keys |
| `buildProgressUpdate`, `finalizeProgressOnRunEnd`, `markAreaSkipped` | `roborockVacuumCleaner.ts:410,418`, `serviceAreaHandler.ts` | serviceAreaHandler | same keys |
| Handlers and `resolveDeviceState` | `platformRunner.ts:102-115`, `deviceStateHandler.ts` | handler and stateResolver tests | types only |
| Enum-to-number types, `parseDockErrorCode`, `VACUUM_ERROR_TO_MATTER` | listeners, `errorStateHandler.ts` | model tests | types only |
| `parseCleaningRunSnapshot`, `validateSnapshotForRestore` | `cleaningRunStateStore.ts:28`, `deviceConfigurator.ts:195` | cleaningRunSnapshot | identical check; same keys |
| Axios factory parameters | `deviceDiscovery.ts`, `serviceContainer.ts`, `cli/commands/*` | authClient, iotClient, deviceDiscovery | types only; only `.create` is used (tsc passes) |
| `createDefaultServiceAreaClusterServer`, `createDefaultRvcCleanModeClusterServer` | `roborockVacuumCleaner.ts` base class | roborockVacuumCleaner | same fallback values |
| `buildDevices` | `cli/commands/devices.ts`, `login.ts` | NO test | cast removal only, no runtime change |
| `Product` type | `deviceManagementService.ts`, `deviceBuilder.ts`, `handleHomeDataMessage.ts`, `iotClient.ts` | several | types only. It states that the API returns a known model; this is unchecked, exactly like the old casts |

## Status
ready
