# To Do

Completed items have been archived to `workspace/to_do_archive.md`. This file tracks active pending work only.

## Pending

- [x] **Skip PR CI for docs-only and version-bump PRs** — gates pass (2026-12-31, uncommitted)
- [ ] **CI skip: check on GitHub** — a docs-only PR reports the four required checks as passed; a code PR runs all steps
- [x] **CI skip: allow version-only `package-lock.json` changes and the `wiki` pointer** — approved and done (2026-12-31, uncommitted)
- [ ] **CI skip: Markdown is not format-checked on skipped PRs** — `format:check` covers `*.md`; decide whether to check changed files in the `changes` job
- [x] **binary-parser 3.0.0 upgrade** — gates pass (2026-12-31, uncommitted)
- [ ] **UDP discovery: bad packet causes an unhandled rejection** — `udpClient.ts` `onMessage` has no try/catch (older than the upgrade)
- [ ] **Duplicate vacuum row fix** — logic done; update tests, then check the devices page on a real Matterbridge (2026-12-31)
- [x] **Package content check and Dependabot** — gates pass (2026-12-27, uncommitted)
- [ ] **Old `.npmignore` let `.cli-session.json` into local packs** — CI publishes from a clean checkout, so releases should not have it; check only if any version was published or a tarball shared from this machine
- [ ] **README screenshots are no longer in the npm package** — relative `./screenshot/` links only resolve on GitHub and npmjs; decide whether to make them absolute
- [x] **TypeScript 7 + oxlint replaces ESLint** — gates pass, reviewer APPROVE (2026-12-27, uncommitted)
- [ ] **Commit TS 7 / oxlint work** — include untracked `.oxlintrc.json` and `.prettierignore`
- [ ] **wiki/ submodule** — commit wiki edits in the submodule first, then update the pointer
- [ ] **`.github/instructions` files still say TypeScript 5.x** — update to TypeScript 7
- [x] **vitest 5 upgrade and audit fixes** — done, gates pass (2026-12-27, uncommitted)
- [ ] **Local Node below npm-check-updates 23 requirement** — needs 24.15+, this machine has 24.13.1 (install warning only)
- [ ] **Manual test email after nodemailer 11 upgrade** — use SEND TEST EMAIL with a real SMTP server
- [x] **Lint: 531 errors from typescript-eslint 8.77** — fixed without disabling rules; `eslint .` passes (2026-12-26, uncommitted)
- [ ] **Possible bug: restored cleaning run shares progress objects** — `roborockVacuumCleaner.ts` / `deviceConfigurator.ts`; endpoint and mirror share progress objects, so updates might be missed; mechanism confirmed in code only, not verified on a real vacuum, controller app or CLI
- [ ] **Lint: `unified-signatures` disable pair in `roborockVacuumCleaner.ts` reported unused** — `lint:fix:ci` deletes it; decide whether to keep it
- [ ] **`main` branch protection still requires Node 25.x checks** — blocks PR #165; CI runs 22, 24 and 26
- [x] **Release 1.2.0-rc10** — published to npm `dev` tag (2026-12-26)
- [ ] **Config migration: real-install check with an old config** — confirm `configMigration.ts` runs once on a real config from an older version and sets `configVersion`
- [ ] **Config migration: old-to-new key mapping** — none yet; append a `moveSettings([...])` step when a real key move is needed
- [ ] **Settings: check account and SMTP password fields on the settings page** — noticed by TA, unverified; confirm whether they show as plain text and mask them if so
- [ ] **Settings restructure: real-Matterbridge check of the 8-section settings page and password masking** — both passwords use format `password`; not verified in a live UI
- [ ] **Settings restructure: upgrade with a real config file** — confirm migration step 2 moves old keys to the new sections once, keeps a switch that was off off, and does not re-run on restart
- [ ] **Settings restructure: manual downgrade from rc10 test** — on a real install, downgrade and confirm every value is restored (old places copied at first start and on saves)
- [ ] **Settings restructure: changes made while downgraded** — not migrated again; decide whether to handle or document
- [ ] **Settings: region dropdown and recipient email format on a real Matterbridge settings page** — verified statically only
- [ ] **Settings: real SMTP check of SEND TEST EMAIL** — confirm success and failure toasts against a real server
- [ ] **Settings actions: real-install check of RE-LOGIN and CLEAR STORAGE buttons** — confirm toast, restart request, and clean storage on a live Matterbridge
- [ ] **Settings actions: migration on a real config** — verify old `forceAuthentication` and `clearStorageOnStartup` set to true apply once and are removed
- [ ] **Guided setup: real-install check of add-from-list button** — confirm it appears for the nested `pluginConfiguration.whiteList`
- [ ] **Guided setup: real-device check of SEND CODE / VERIFY** — end to end login with a real verification code
- [ ] **Real-device check of rc07 over several days** — beyond the one full clean passed on 2026-10-18; watch for stuck transactions
- [ ] **PR #165 (dev to main, 1.2.0 release PR)** — still open; description updated 2026-10-18; public 1.2.0 still needs version bump + GitHub release
- [ ] **Older issues #107, #80, #69, #63, #42** — unchanged
- [ ] **Q10 RvcOperationalState badge follow-up (issue #166 residual)** — Q10 raw 101/103 can still show "Error" on the Matter RvcOperationalState badge; may need stateResolver.ts or function.ts
- [ ] **V1 legacy room fallback real-device validation** — currentArea updates via V1 fallback during real clean (cleaning_info absent from status pushes)
- [ ] **V1 zone/wall coordinate-unit real-device validation** — confirm mapParser blocks 9/10/12 use raw mm on a device with virtual walls/no-go zones
- [ ] **buildCleanCommand room collapse investigation (Bug B)** — app_start sent without room list when "all rooms" selected
- [ ] **Q10 S5+ battery reading investigation (postponed 2026-07-11)** — see `workspace/investigate-battery-capacity-q10/answer.md`; open: 10+ min debug log spanning a battery change, confirm `refreshInterval` and local vs MQTT-only mode, ask whether restart un-sticks the value
- [ ] **ChangeToMode(Mapping) support** — deferred; no dispatcher command across V1-protocol devices
- [ ] **B01/Q10 currentArea real-device validation** — multi-room cleaning tracks the room correctly
- [ ] **RVC estimatedEndTime real-device validation** — V1/B01/Q10 `clean_percent` tracks progress with `enableEstimatedEndTime`
- [ ] **RVC SkipArea real-device validation** — expect success on V10, `InvalidInMode` on B01/Q7
- [ ] **Live-device: full multi-room clean** — Completed/Skipped stay after docking; next Start shows Pending (PR #175/#176)
- [ ] **Live-device: pause→resume** — progress preserved across pause/resume
- [ ] **Live-device: skip rooms (PR #174 native API)** — skip current and non-active rooms
- [ ] **Real-device test of selectAreas fix with restart (PR #184)** — scheduled Apple Home clean after Matterbridge restart; one full cycle passed 2026-10-18; restart case still open; confirm no stuck transaction
- [ ] **Persisted cleaning run state (PR #181, `enablePersistCleaningState` default OFF)** — needs real-robot test before enabling by default
- [ ] **Known limitation: Idle-code status between Start and first active status** — can clear Pending seed
- [ ] **Known limitation: mid-run recharge resume and plugin restart mid-run** — decide whether to persist/restore
- [x] **.claude/memory.md over cap** — all sections back to 10 bullets or fewer (2026-12-25)
- [x] **Merge the shared project memory into `.claude/memory.md`** — seven missing notes copied (2026-12-25)
- [ ] **RVC FillingWaterTank real-device validation** — `wash_status` / `replenish_mode` disambiguation on dock-fill robots
- [ ] **RVC SelectWhileRunning (idea 2, deferred)** — change selected areas while running
- [ ] **B01/Q10 Apple Home icon validation** — room category icons on real device (IDs 2001–2011)
- [ ] **External room list R2 (deferred per user)** — deterministic `"Room {id}"` fallback in `getSupportedAreas.ts`
- [ ] **Q7 upload_by_maptype hardware validation** — R1 map fetch on real Q7
- [ ] **B01 currentPose Phase 2 (deferred)** — `roomMatrix` pixel-to-room decode once Q10 wire layout confirmed
- [ ] **Legacy map hex fixture** — optional A187 `"rr"` binary fixture from live run
- [ ] **Startup room name real-device validation** — real names (not "Room 1"–"Room 4") on V10 after restart
- [ ] **MapInfoListener room name enrichment (deferred)** — apply `enrichMapRoomDtoFromMapInfo` on push path if needed

### Open Feature Gaps

- [ ] **Gap 3** — Firmware-version-aware device capability selection (low, complex; could leverage featureSetDecoder)
- [ ] **Gap 4** — `roomNames` config override for manual room name assignment (low, ready to implement when user reports)
