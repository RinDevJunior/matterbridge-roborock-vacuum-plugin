Code change: `npm run format:ci`, `lint:fix:ci`, `type-check:ci`, `test:ci` must all pass (`precommit:ci` adds dup-check and doctor). Docs only: `format:ci`.
Coverage thresholds in `vite.config.ts` (`npm run test:coverage`); CI also enforces Codecov patch coverage.
Packaging changes: build, then `node scripts/check-package-content.mjs`.
Commit and push only when the user asks.
