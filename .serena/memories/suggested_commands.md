Use the compact `*:ci` scripts, not raw commands: `npm run type-check:ci`, `test:ci`, `lint:fix:ci`, `format:ci`, `precommit:ci`, `diff:ci`, `doctor:ci`, `build:local:ci`.

- One test file: `npm run test:file -- <path>`; only affected: `npm run test:affected`.
- `build:local` deletes `node_modules` and `dist`, reinstalls, relinks and registers the plugin in Matterbridge.
- Never start/stop Matterbridge or run the plugin live without the user's approval: `.claude/instructions/local-matterbridge.md`.
- Wiki edits: commit and push inside `wiki/`, then commit the submodule pointer.
