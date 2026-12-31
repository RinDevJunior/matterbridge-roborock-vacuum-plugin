# plan.md format

```markdown
## Task
<task description>

## Complexity
low | medium | high

## Approach
<high-level strategy, pattern to follow>

## Contracts
<exact signatures for every function/interface created or changed — copy-paste ready:>
- `src/services/x.ts` — `public async getRoomStatus(duid: string): Promise<RoomStatus | undefined>`
- error paths: throw `<XError from src/errors/>` when <condition>; return undefined when <condition>

## Files to Modify
- `src/path/to/file.ts` — what to change and why

## Files to Create
- `src/path/to/new.ts` — purpose

## Implementation Steps
1. <step with exact file, function name, and what to do>
2. ...

## Constraints
- Follow existing patterns in <file>
- Do NOT change <file> (test only)
- Match naming: <example>

## Regression Guard
<for each symbol in Files to Modify — callers and tests found by Grep:>
- `src/x.ts` — `fooBar()` — callers: `a.ts:12`, `b.ts:40`; tests: `x.test.ts` — stays intact because <signature unchanged / new branch only / identical for existing inputs>
- `src/y.ts` — `bazQux()` — callers: `c.ts:88`; ⚠️ NO covering test → regression case added to test-plan.md | flagged in business-brief Risks
<if any symbol cannot be shown intact, do NOT mark Status: ready>

## Status
ready
```
