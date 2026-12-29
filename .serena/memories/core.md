Matterbridge plugin exposing Roborock vacuums to Matter (Roborock cloud REST + MQTT + local TCP).

Source map (`src/`): `module.ts` platform entry; `platformRunner.ts` routes messages to `runtimes/handlers/`; `platform/` lifecycle, config, migrations; `services/`; `core/` domain + application; `behaviors/`; `roborockCommunication/` protocol, transport, adapters; `share/` pure helpers; `types/` device + payloads; `cli/` standalone tool; `tests/` mirrors `src`.

Invariants:

- Project knowledge is already curated elsewhere; do not copy it into Serena memories. Pitfalls and decisions: `.claude/memory.md` (older: `.claude/memory-archive.md`). Domain flows: `wiki/*.md` (git submodule, own commits; index `wiki/Home.md`; version facts there may lag `package.json`).
- Claude Code rules: `.claude/CLAUDE.md`. Other tools: `.github/copilot-instructions.md`.
- Never mix logic and test changes in one step.

Read `mem:tech_stack` for versions and toolchain constraints, `mem:conventions` before editing code, `mem:suggested_commands` for running things, `mem:task_completion` before calling a change done.
