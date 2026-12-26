# test-plan.md format

```markdown
## Task
<task description — same task as plan.md>

## Test File
`src/tests/path/to/file.test.ts`

## Cases to Cover
- <case 1 — input/state, expected outcome>
- <case 2 — edge case>
- ...

## Fixtures / Mocks Needed
- <existing helper to reuse, or new mock/fixture to create>

## Constraints
- Do NOT modify production code
- Follow existing test patterns in <file>

## Status
ready
```
