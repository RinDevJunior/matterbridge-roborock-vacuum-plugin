## Task
Fix all 531 ESLint errors (same task as `plan.md`). This step covers test files only, after the production step.

## Test File
All under `src/tests/`. 38 files had errors. After the production step: 398 lint errors and 8 type errors remain.

## Cases to Cover

### A. Mechanical wrapping (about 300 errors, verified)
Wrap each reported object literal in its constructor, using the range from `npx eslint -f json` (`line`, `column`, `endLine`, `endColumn`):
- `Progress`, `Area`, `AreaInfo`, `Map`, `SelectAreasRequest`, `SkipAreaRequest` with `new ServiceArea.X(...)`
- `ChangeToModeRequest` with `new ModeBase.ChangeToModeRequest(...)`; `IdentifyRequest` with `new Identify.IdentifyRequest(...)`
- Only messages starting "This object literal". Insert from the end of the file backwards, so nested `Area` / `AreaInfo` work.
- A one-off Node script in the scratchpad is recommended (trial script: `/private/tmp/claude-501/s/906473692163/scratchpad/codemod.mjs`, may be cleared). Do not commit it. Then run `format:ci`.
- Then fix imports: add `Identify` to the clusters import in `roborockVacuumCleaner.test.ts` (check for a doubled comma); any `import type { ServiceArea }` that now constructs must become a value import.

Trial result: about 95 errors left, tests 4137/4137 pass, 8 type errors.

### B. Remaining errors, by hand

| Type (count) | Fix |
| --- | --- |
| `BehaviorFactoryResult` (26) | `asPartial<BehaviorFactoryResult>({ ... })` |
| `DeviceModel` (17), `DeviceCategory` (3), and the 8 type errors | `asType<DeviceModel>('x')` / `asType<DeviceCategory>('x')`; no `as` assertions |
| `RoomEntity` (7) | `new RoomEntity(id, name)` |
| `RoborockService` (6), `HeaderMessage` (4), `RoborockIoTApi`, `LocalStorage`, `RoborockVacuumCleaner`, `ResponseBody` (1 each) | `asPartial<T>({ ... })` |
| `Scene` (5) | `asPartial<Scene>({ ... })` at the definition |
| `PlatformConfigManager` (4) | `asType<PlatformConfigManager>(value)` |
| `V1ResponseBroadcaster` (1) | `asType<V1ResponseBroadcaster>(...)` instead of `as` |
| `Progress` (5) | fix where the value is defined: `.map((e) => new ServiceArea.Progress(e))`; `const progress = [new ServiceArea.Progress(...)]` |
| `ChangeToModeRequest` (2), `SelectAreasRequest`, `Area`, `Map` (1 each) | construct at the definition (`originalRequest`, `request`, `maps`, `mock-generators.ts:156`) |
| `VacuumErrorCode` (3), `DockErrorCode` (1) | plain `999`, no assertion |
| `Protocol` (1) | `Protocol.rpc_response` |
| `Q7RequestMethod` (1) | `asType<Q7RequestMethod>('prop.post')` |
| `StatusChangeMessage` (2) | `new StatusChangeMessage(...)` with the same values; check the matching `toHaveBeenCalledWith` |

The forms `new ...`, `asPartial`, `asType`, `new RoomEntity`, `new StatusChangeMessage` and plain `999` were linted in a scratch probe. The individual edits in table B were not applied.

### C. New regression tests
- `behaviors/roborockServiceAreaServer.test.ts`: after a successful `skipArea`, change `status` on an entry of the array returned by `finalizeSkipArea`; `server['state'].progress` must keep the old status.
- Run mode options (in the existing cleanModeConfig or runModeConfig tests): `getRunModeOptions(baseRunModeConfigs)` equals the expected modes, and its `modeTags` array is not the same reference as the config array.

## Fixtures / Mocks Needed
- Existing `asPartial` and `asType` from `helpers/testUtils.ts`.
- No new shared helper is needed: inline constructors are enough.

## Constraints
- Do NOT modify production code, `eslint.config.js`, or add disable comments.
- Do not change assertions or test intent. `toEqual` ignores the class; keep `toStrictEqual` passing.
- `{ ... } as ServiceArea.Area` partial fixtures keep the same keys (do not add fields).
- Done when `npx eslint --max-warnings=0 .`, `type-check:ci` and `test:ci` are all clean.

## Status
ready
