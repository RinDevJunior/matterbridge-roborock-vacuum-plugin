# Fix ESLint errors

**Branch:** `feat/restructure-settings`
**Status:** planned, waiting for approval. No lint fix has been written yet.

## Why

Updating vulnerable dependencies also moved `typescript-eslint` from 8.62.1 to 8.77.0. The newer version reports 531 errors in code that passed before (commit `3a7af1f`).

| Errors | Count |
| --- | --- |
| Production code | 97 |
| Tests | 434 |
| **Total** | **531** |

## What the errors are

| Rule | Count | Meaning |
| --- | --- | --- |
| `no-unsafe-class-instance-assignment` | 438 | A plain object `{ ... }` is used where a class is expected |
| `no-unsafe-enum-assignment` | 92 | A plain number or string is used where an enum is expected |
| Unused disable comment | 1 | An old `eslint-disable unified-signatures` is no longer needed |

## How we fix them

We turn no rule off and add no `eslint-disable` comment.

**Smart home data: build the real class.**

```ts
// before
const area = { areaId: 1, mapId: null, areaInfo };
// after
const area = new ServiceArea.Area({ areaId: 1, mapId: null, areaInfo });
```

**Our own messages: type the parameter as the plain data it receives**, instead of a message class.

**Codes sent by the vacuum: say the value can be any number.**

```ts
// before
dockErrorCode: DockErrorCode
// after
dockErrorCode: DockErrorCode | number
```

**The old disable comment: remove it.**

## Order of work

1. **Production code.** Done when `src` (without tests) has no lint errors. Type-check then shows exactly 8 errors, all in tests.
2. **Tests.** About 300 errors can be wrapped by a one-off script; the rest are fixed by hand. Add two regression tests.
3. **Finished** when lint, type-check and tests are all clean.

Assertions and test intent stay the same.

## Risk

The data sent to the smart home app should not change. One exception needs care: when the plugin writes state directly, matter.js keeps a class instance **by reference** (a plain object is copied). A later change could then go unnoticed, and the progress screen would not update.

Only `skipArea` in `roborockServiceAreaServer.ts` is affected. It gets a copy (`structuredClone`) and a test.

## What has been checked

- A trial of the production changes: no lint or type errors in production code, and all 4,137 tests passed.
- A trial of the scripted test fixes: about 95 errors left, tests passing.
- The hand fixes for tests are only partly checked.
- **Not checked:** a real vacuum, a phone app, or the command line tool.

## More detail

- [plan.md](plan.md): production changes, file by file
- [test-plan.md](test-plan.md): test changes
- [business-brief.md](business-brief.md): short summary for approval
