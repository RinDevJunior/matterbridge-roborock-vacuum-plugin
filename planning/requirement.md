---
type: implement
complexity: high
branch: feat/restructure-settings
---

# Fix all ESLint errors after the typescript-eslint 8.77.0 upgrade

531 errors (97 production, 434 tests): 438 `no-unsafe-class-instance-assignment`, 92 `no-unsafe-enum-assignment`,
1 unused `eslint-disable unified-signatures` pair in `src/types/roborockVacuumCleaner.ts`.

## Rules (user)
- Do the best to avoid turning a rule off: no config changes and no disable comments. If an error truly cannot be fixed
  otherwise, list it with evidence for the user to decide.
- Production code first, then tests, in separate steps.
- Runtime behaviour must not change (values sent to matterbridge, change detection in `padOptionalStructKeys`).

## Context
- Full list: run `npx eslint --max-warnings=0 . -f json`. `lint:fix:ci` prints only 25 lines and its --fix deletes the
  unified-signatures disable pair.
- Matter structs (`RvcOperationalState.OperationalStateStruct`, `ServiceArea.Area`) are real classes and can be
  constructed; other classes are unchecked.
- The working tree already holds uncommitted nodemailer 11 and ESLint package upgrades; keep them.
