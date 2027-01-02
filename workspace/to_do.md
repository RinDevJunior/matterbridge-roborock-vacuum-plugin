# To Do

Completed items have been archived to `workspace/to_do_archive.md`. This file tracks active pending work only.

`[ ]` planned, `[~]` in progress (code changed, not yet merged into `dev`), `[x]` done.

## Pending

### Code to do

- [x] T1 **UDP discovery: bad packet causes an unhandled rejection** — `udpClient.ts` `onMessage` now has try/catch; bad packets logged and dropped; not tried on a real robot; coverage not measured; uncommitted, unmerged (branch fix/shutdown-and-log-volume, with T76 and T77). Follow-up: T91, T92
- [ ] T2 **Possible bug: restored cleaning run shares progress objects** — `roborockVacuumCleaner.ts` / `deviceConfigurator.ts`; endpoint and mirror share progress objects, so updates might be missed; mechanism confirmed in code only, not verified on a real vacuum, controller app or CLI
- [ ] T3 **Older issues #107, #63, #42** — still open on GitHub (#80 and #69 are closed)
- [ ] T4 **Q10 RvcOperationalState badge follow-up (issue #166 residual)** — Q10 raw 101/103 can still show "Error" on the Matter RvcOperationalState badge; may need stateResolver.ts or function.ts
- [x] T119 **Settings popup: five review findings** — token not sent on region lookup; saved region asked first; LOG IN uses only the form password; Gmail/iCloud server settings now saved to config (replaces T112 "never written to config"); vacuum list description — merged in PR #239. **Remaining:** tests
- [x] T107 **Settings popup bugs: VERIFY keeps typed values, messages close in seconds, login works before first restart** — VERIFY `buttonSave` false and plugin saves email/region/login method after login; all snackbar timeouts in seconds; storage opened before any button action; email trimmed; reviewer APPROVE; VERIFY and message timeout checked live 2027-01-02 — merged in PR #239
- [x] T112 **Settings popup item 10: email provider list (Gmail, iCloud, Other)** — `smtpProvider` fills in SMTP host, port and TLS on read and for SEND TEST EMAIL; preset values are now saved to config; schema hides server fields for Gmail and iCloud; existing configs unchanged; reviewer APPROVE; popup show/hide checked live, no real Gmail/iCloud send (T113) — merged in PR #239
- [x] T114 **Type CLEAR to confirm CLEAR STORAGE (rjsf item 11)** — merged in PR #239. Popup row and button grey/enable checked live 2027-01-02. **Remaining:** button not pressed
- [x] T115 **Settings popup group A: wording and defaults (with rjsf item 14)** — short button labels, section descriptions, option names, visible defaults, wording, debug off for new installs; no radio buttons or placeholders; merged in PR #239. Labels, section text and option names checked live 2027-01-02, not saved. **Remaining:** saved values not checked live
- [x] T116 **Settings popup group B: vacuum list title and box, pick vacuums by name, hide settings that do not fit your vacuums (rjsf items 13, 9, 7)** — enum with `ui:enumNames`; per-vacuum model rows pick by vacuum name; V1/Q10-only toggles hidden unless on or unknown; finish time text says "V1 and Q10"; merged in PR #239; reviewer APPROVE; saved values and login unchanged; multi-vacuum tested with fakes only. Live check 2027-01-02 on one V1 vacuum passed (title, list, name picker, new row), not saved. **Remaining:** Confirm, hiding and several vacuums not checked live
- [x] T117 **Settings popup group C: "Logged in as ...", find the region automatically, LOG IN button for passwords (rjsf items 4, 5, 6)** — merged in PR #239; reviewer APPROVE; `test:ci` passed; automatic region asks US, EU, CN, RU and saves the returned region. Popup checked live 2027-01-02, not saved: "Logged in as" line, steps return on another email, five region options, LOG IN shown for password (not pressed). **Remaining:** real Roborock server login with automatic region; cleared password field may fall back to the saved password (unverified)
- [x] T111 **Settings popup items 8 and 12: live warnings and hints in conditional settings** — schema only; rendered with RJSF 6.11.1 and a copy of the Matterbridge `ui:*` hoisting, live check 2027-01-02: port/TLS and log warnings and water flow help shown; two-vacuum warning not seen; all placeholders then removed (Matterbridge repeats the field title as a floating label), `ui:help` and warnings kept; greying out unsupported options not done (needs code) — merged in PR #239. **Remaining:** two-vacuum warning not seen live; greying out needs code
- [ ] T118 **Wiki and Code-Structure behind the settings popup work** — wiki still documents the old `pluginConfiguration` and `advancedFeature.settings` sections; Code-Structure lacks the new files. Predates this work. **Why pending:** wiki refresh is batched (wiki-manager update mode). **Revisit when:** before the next release.

### Check on real device

- [ ] T113 **Email provider list (T112): real Gmail/iCloud send** — popup show/hide for Gmail, iCloud and Other passed live 2027-01-02 (not saved). A real send with an app password is not done. **Why pending:** needs real app passwords. **Revisit when:** before the release that ships T112.
- [ ] T108 **Settings popup bug fixes (T107): live check of login before first restart** — VERIFY and message timeout passed live 2027-01-02. SEND CODE/VERIFY on a freshly added plugin is not checked. **Why pending:** needs a fresh plugin install. **Revisit when:** before the release that ships T107.

### Waiting for your decision

- [x] T8 **Settings restructure: changes made while downgraded** — closed: not migrated again by design; documented in CHANGELOG.md
- [ ] T9 **Known limitation: Idle-code status between Start and first active status** — can clear Pending seed
- [ ] T10 **Known limitation: mid-run recharge resume and plugin restart mid-run** — decide whether to persist/restore

### Deferred

- [ ] T11 **Roadmap page: live GitHub tab (deferred per user)** — page needs a claude.ai connector named `GitHub`; the GitHub plugin does not serve it, so the tab is snapshot only; live loading was removed from `workspace/roadmap/build.mjs`. **Why deferred:** a claude.ai `GitHub` connector is missing and the user chose to skip it for now. **Revisit when:** a connector is set up.
- [ ] T12 **Q10 S5+ battery reading investigation (postponed 2026-07-11)** — see `workspace/investigate-battery-capacity-q10/answer.md`; open: 10+ min debug log spanning a battery change, confirm `refreshInterval` and local vs MQTT-only mode, ask whether restart un-sticks the value. **Why deferred:** a debug log spanning a battery change is needed. **Revisit when:** that log is available.
- [ ] T13 **ChangeToMode(Mapping) support** — deferred; no dispatcher command across V1-protocol devices. **Why deferred:** no command exists to start a mapping run on V1-protocol devices. **Revisit when:** such a command is found.
- [ ] T14 **RVC SelectWhileRunning (idea 2, deferred)** — change selected areas while running. **Why deferred:** not recorded; it was skipped. **Revisit when:** the user asks for it.
- [ ] T109 **`as` cast in `module.onAction.test.ts:261`** — replace with a typed fake. **Why deferred:** test-only cleanup, no behaviour risk. **Revisit when:** that test file is next edited.
- [ ] T110 **Settings popup enhancement ideas (rjsf)** — numbers as in `workspace/rjsf-settings-ui/answer.md`; items 8 and 12 are in T111; item 10 is in T112; item 11 is in T114; item 14 and the wording batch are in T115; items 13, 9 and 7 are in T116. **Why deferred:** user chose to fix the popup bugs first (T107). **Revisit when:** the user picks the next item. **Item 15 (load vacuums without a restart) dropped 2027-01-02:** Matterbridge asks for a restart on every Confirm, whatever changed, and the login flow tells users to press Confirm. It would only help a user who logs in, changes nothing else and skips Confirm, at large effort and with the untested risk of adding devices after startup in server mode. **Revisit when:** Matterbridge can apply a saved config without a restart.
  - 15 Load vacuums without a restart
  - [~] 16 Our own settings and status page — read-only status page (vacuum cards, rooms, bug report) in `src/platform/statusPage/` and `apps/frontend/build/`; implemented, tested, reviewed, review findings fixed; PR open, unmerged. **Remaining:** light theme, password-protected Matterbridge, real vacuums, behind Home Assistant. Since the PR was opened: `npm run dev:page`, plugin logo in header and favicon, original layout restyled in bolder teal with footer at window bottom (approved by user; earlier redesigns and mockups rejected), wiki page `wiki/Plugin-Web-Page.md`; footer change uncommitted
  - [~] 17 Terminal tab on the plugin web page — runs all command-line tool commands (incl. start, stop, custom) inside the running plugin; on only when `advanced.enableStatusPage` is on (default off; replaces the earlier no-setting decision); POST command via onFetch; task folder `workspace/plugin-terminal-cli/`; implemented, tested, reviewed (APPROVE), browser-checked off and on, empty Matterbridge with no account; unmerged, uncommitted. **Remaining:** real vacuum checks (Q7/Q10 answers, status, start, stop, custom and privacy filter on real data), password-protected Matterbridge, copy over plain http on a non-localhost address. Cosmetic leftovers: T121
- [ ] T120 **Terminal tab: reuse the command class via onCommand** — follow-up from the Terminal tab work; the POST path is used for now. **Why pending:** needs Matterbridge PR 661, not released yet. **Revisit when:** Matterbridge PR 661 is released.
- [~] T121 **Terminal tab cosmetic leftovers** — "Terminal: start sent" is logged before the send; legacy-map-info-v2 in the plugin mentions files it does not write. Both fixed in the enableStatusPage work (2027-01-02); unmerged, uncommitted. **Why pending:** kept `[~]` until the branch is merged. **Revisit when:** the branch merges (then mark `[x]`).
- [ ] T122 **Optional secret code before plugin commands** — the page would ask for a code before any command runs. **Why deferred:** not planned by user decision (2027-01-02). **Revisit when:** the user asks for it.
- [ ] T15 **External room list R2 (deferred per user)** — deterministic `"Room {id}"` fallback in `getSupportedAreas.ts`. **Why deferred:** user preference; no further reason recorded. **Revisit when:** the user asks for it.
- [ ] T16 **B01 currentPose Phase 2 (deferred)** — `roomMatrix` pixel-to-room decode once Q10 wire layout confirmed. **Why deferred:** real Q10 data is needed to confirm the map layout. **Revisit when:** the `roomMatrix` layout is confirmed.
- [ ] T17 **MapInfoListener room name enrichment (deferred)** — apply `enrichMapRoomDtoFromMapInfo` on push path if needed. **Why deferred:** only to be applied if needed; no condition recorded. **Revisit when:** room names are missing on the push path.
- [ ] T73 **Log redactor gaps** — `share/logSafety.ts` misses `accessToken`, `refreshToken`, `code` keys, escaped nested JSON, and values with spaces or quotes; `Error` cause/metadata and `Map` are not walked; `redactSecrets` can throw on getters. **Why deferred:** not reachable from current call sites; new shapes are redacted at the call site. **Revisit when:** FilterLogger or logSafety is next touched, or a call site logs one of these shapes.
- [ ] T74 **filterSensitive logs redacted objects as `[object Object]` when sanitize is on** — pre-existing. **Why deferred:** out of scope of the log privacy fix. **Revisit when:** FilterLogger or logSafety is next touched.
- [ ] T89 **Retry timeouts still log at error on every retry** — local reconnect logs each failed attempt at error level. **Why deferred:** found in review; log level change is not part of the connection fix. **Revisit when:** log volume from reconnects is reported, or the log-volume work (T81) is next touched.
- [x] T90 **UDP listener not reopened after a UDP error** — discovery restarts now reopen the listener after a UDP error (PR 235 review fix); not tried on a real robot — merged in PR #235. **Remaining:** no real UDP socket error seen yet to confirm the reopen. **Revisit when:** a real UDP socket error is seen in logs, or discovery is next changed.
- [ ] T91 **Two `as` casts in new tests** — in the T76/T77 test files; replace with typed fakes. **Why deferred:** test-only cleanup, no behaviour risk. **Revisit when:** those test files are next edited.
- [ ] T92 **Some fake-timer tests can time out under full-suite load** — seen intermittently in `test:ci`. **Why deferred:** passes on rerun; root cause not yet isolated; 11 timeouts in two untouched test files seen at load average 265 (2027-01-02). **Revisit when:** a timeout failure repeats in CI or `test:ci`, or the timer tests are next edited.
- [ ] T93 **Apply cloud state at startup** — cloud home data supplies only error, battery and clean mode at startup; the vacuum state comes from the live request (T78). **Why deferred:** user chose to commit T78 as is. **Revisit when:** a real bridge shows old cloud data for a few seconds at startup, or the startup flow is next changed.
- [ ] T94 **`as` casts in `roborockService.test.ts`** — new T78 tests use casts; replace with typed fakes. **Why deferred:** test-only cleanup, no behaviour risk. **Revisit when:** that test file is next edited.
- [ ] T95 **No test for the stale hello-hint case** — a hint arriving after connect must not change state; the `!this.connected` guard has no test. **Why deferred:** found in review, fix is in place and covered by the other tests; test-only gap. **Revisit when:** the connection service or its hint logic is next edited.
- [ ] T96 **Persist wiring in `serviceContainer.ts` untested** — protocol hint persistence is not covered by a test. **Why deferred:** test-only gap; the path is simple wiring. **Revisit when:** the protocol hint storage changes or `serviceContainer.ts` is next edited.
- [x] T97 **One connect rejection registers no vacuum at startup** — other vacuums are now kept when one connect fails (PR 235 review fix); not tried on a real multi-vacuum install — merged in PR #235. **Remaining:** real multi-vacuum check. **Revisit when:** a real multi-vacuum install is tested, or startup connect is next changed.
- [ ] T98 **Switched-off vacuum can delay later vacuums about 20 s** — the room lookup runs sequentially, so one unreachable vacuum holds up the next. **Why deferred:** needs the room lookup made parallel; not tried with several vacuums. **Revisit when:** a multi-vacuum real-bridge test is done or startup delay is reported.
- [~] T99 **Shutdown mid-switch can leave the robot on the other floor** — the next start moves the robot back when it is idle, still on a floor visited in that run and less than 24 hours passed (PR 235 review fix); merged in PR #235. **Why deferred:** user chose not to build the shutdown move-back now; best effort only, since the next start already restores. **Remaining:** not moved back during shutdown itself. **Revisit when:** a shutdown during a switch is seen in logs.
- [ ] T100 **Current floor can lose rooms when map state is unknown** — with unknown map state the saved or listed areas of another floor suppress the current floor read. **Why deferred:** found in review; PR 235 only added a retry for a failed read when the current floor is known. **Revisit when:** a floor is seen without rooms after startup.
- [ ] T101 **Map id reuse detected only by `add_time`** — a reused map id is caught only when the `add_time` differs. **Why deferred:** no real robot has shown a reused id; the check is the only signal available. **Revisit when:** a wrong room list is reported after a map is recreated.
- [~] T102 **Room list read right after a switch may be wrong and gets saved** — PR 235 added a check that a list matching the previous floor is read again and never saved (merged in PR #235). Follow-up fix on branch `fix/floor-switch-followups` (`workspace/floor-switch-followups/`), merged in PR #237; reviewer APPROVE; gates pass incl. `test:ci` and build; not tried on a real robot. **Remaining:** limits in `workspace/floor-switch-followups/business-brief.md` ("Limits"); the check cannot work if the previous floor was not read. **Revisit when:** a saved list does not match its floor.
- [ ] T103 **`switchFirst` option has no production caller** — the option exists only for tests. **Why deferred:** no caller needed yet; removing or wiring it is a separate choice. **Revisit when:** the map switch flow is next changed, or the option is needed.
- [ ] T104 **Handlers still take the whole platform after the T87 split** — the service area handlers get the full platform; the edges are type-only. **Why deferred:** the full handler-context refactor was judged high churn with no behaviour gain (see memory). **Revisit when:** a handler needs a new dependency, or the handler context is next refactored.
- [ ] T105 **MapInfo/MapRoom still use cloud data types and `nameDecoder` from the communication layer** — `core/application/models` depends on cloud shapes. **Why deferred:** moving them needs a new core model and mapper; no bug or cycle remains. **Revisit when:** a core model is next changed, or a second transport needs these types.
- [ ] T75 **debugStringify still runs with debug off** — in `runtimes/handlers`, `areaManagementService`, `mqttClient` and `deviceDiscovery`; cost paid even when nothing is printed. **Why deferred:** out of scope of the log privacy fix. **Revisit when:** FilterLogger is next touched.

### Proposed, not started

Source: `workspace/codebase-improvement-review/answer.md` (numbers match its items). Items 1 and 8 are covered by T72. **Why deferred:** proposals only; the user has not picked the order. **Revisit when:** the user picks the next flow (the review suggests connection and transport first).

- [x] T76 **Review item 2: local connection not retried after some failures** — `local/localClient.ts`; one reconnect loop with backoff (new `helper/backoffTimer.ts`); failed checkConnection reconnects are now retried; not tried on a real robot; coverage not measured — merged in PR #235
- [x] T77 **Review item 3: UDP discovery accepts any robot and leaks connections** — replies matched on `duid`, old clients closed (`clientRouter.ts`); done with T1; not tried on a real robot; coverage not measured — merged in PR #235
- [x] T78 **Review item 4: real status right after startup** — live state and filter read at startup (cloud supplies only error, battery and clean mode); a vacuum that does not answer stays "Docked"; not tried on a real bridge; coverage not measured — merged in PR #235. Follow-up: T93, T94
- [x] T79 **Review item 5: shorten connection waits at startup** — last working protocol first; wait on an event, not polling; parallel vacuum setup; not tried on a real vacuum — merged in PR #235. Follow-up: T95–T98
- [x] T80 **Review item 6: do not switch maps on every startup** — room lists saved per map (`mapRooms-<duid>`); switch only when idle and the list is unknown or re-saved, confirmed via `map_status`; not tried on a real robot — merged in PR #235. Follow-up: T99–T103
- [x] T81 **Review item 7: less log output and fewer overlapping status requests** — log at `notice` only on change; status requests limited to one per 2.5 s (a robot push is deferred, not dropped); not tried on a real robot; coverage not measured — merged in PR #235
- [x] T82 **Review item 9: V1 map request waits for a filtered-out reply** — send-only map request; one open request per vacuum; not tried on a real robot — merged in PR #235
- [x] T83 **Review item 10: client shutdown and unawaited sends** — sends and disconnects awaited; disconnect cleans up when offline; pending reconnect cancelled and polling stopped first; not tried on a real robot — merged in PR #235
- [x] T85 **Review item 12: partial TCP frames dropped** — `isMessageComplete` keeps the rest in the buffer — merged in PR #235
- [x] T86 **Review item 13: import cycles and layer direction** — types moved to `core/`; `import/no-cycle` added to lint — merged in PR #235. Follow-up: T105
- [x] T87 **Review item 14: split the service area handler, group per-vacuum state** — — merged in PR #235. Follow-up: T104
- [x] T88 **Review item 15: dead code and small duplicates** — unused members and tests removed — merged in PR #235
- [x] T106 **PR 235 review fixes (six findings)** — other vacuums kept when one connect fails; current floor read once more; repeated room list not saved; discovery restarts; robot moved back after an interrupted floor switch; "Local" email label. Reviewer APPROVE; gates pass incl. `test:ci` and build; not tried on a robot — merged in PR #235. Follow-ups: T90, T97, T99, T100, T102

### Finished, not yet archived

- [x] T72 **Log privacy: secrets out of the log at every level** — not tried on a real robot — merged in PR #233
- [x] T84 **Review item 11: one email per event, not one per vacuum** — one listener per connection, 60 s quiet period per duid; not tried against a real outage — merged in PR #234
- [x] T5 **CI skip: Markdown is not format-checked on skipped PRs** — `build.yml` checks changed `.md` files on the Node 24.x Ubuntu job; not yet seen running on GitHub (2027-01-01) — merged in PR #226
- [x] T7 **README screenshots are no longer in the npm package** — the six links are now absolute `raw.githubusercontent.com` URLs on `main` — merged in PR #226
- [x] T19 **wiki/ submodule** — wiki pushed (5a2d397..1.3.0-rc01) and pointer updated (2027-01-01) — merged in PR #226
- [x] T20 **`.github/instructions` files say TypeScript 7** — updated both files (2027-01-01) — merged in PR #226
- [x] T6 **Old `.npmignore` let `.cli-session.json` into local packs** — manual publishes ended before the CLI existed, later ones came from CI, and no local tarball was shared (user, 2027-01-01)
- [x] T18 **buildCleanCommand room collapse (Bug B)** — closed as intended behaviour: selecting all rooms starts a whole-home clean (user decision 2027-01-01)
- [x] T21 **Duplicate vacuum row fix** — logic and tests merged (PR #212); closed on user report 2027-01-01
- [x] T22 **Manual test email after nodemailer 11 upgrade** — use SEND TEST EMAIL with a real SMTP server (confirmed by user 2027-01-01)
- [x] T23 **Config migration: real-install check with an old config** — confirm `configMigration.ts` runs once on a real config from an older version and sets `configVersion` (confirmed by user 2027-01-01)
- [x] T24 **Settings restructure: real-Matterbridge check of the 8-section settings page and password masking** — both passwords use format `password`; not verified in a live UI (confirmed by user 2027-01-01)
- [x] T25 **Settings restructure: upgrade with a real config file** — confirm migration step 2 moves old keys to the new sections once, keeps a switch that was off off, and does not re-run on restart (confirmed by user 2027-01-01)
- [x] T26 **Settings restructure: manual downgrade from rc10 test** — on a real install, downgrade and confirm every value is restored (old places copied at first start and on saves) (confirmed by user 2027-01-01)
- [x] T27 **Settings: region dropdown and recipient email format on a real Matterbridge settings page** — verified statically only (confirmed by user 2027-01-01)
- [x] T28 **Settings: real SMTP check of SEND TEST EMAIL** — confirm success and failure toasts against a real server (confirmed by user 2027-01-01)
- [x] T29 **Settings actions: real-install check of RE-LOGIN and CLEAR STORAGE buttons** — confirm toast, restart request, and clean storage on a live Matterbridge (confirmed by user 2027-01-01)
- [x] T30 **Settings actions: migration on a real config** — verify old `forceAuthentication` and `clearStorageOnStartup` set to true apply once and are removed (confirmed by user 2027-01-01)
- [x] T31 **Guided setup: real-install check of add-from-list button** — confirm it appears for the nested `pluginConfiguration.whiteList` (confirmed by user 2027-01-01)
- [x] T32 **Guided setup: real-device check of SEND CODE / VERIFY** — end to end login with a real verification code (confirmed by user 2027-01-01)
- [x] T33 **Real-device check of rc07 over several days** — beyond the one full clean passed on 2026-10-18; watch for stuck transactions (confirmed by user 2027-01-01)
- [x] T34 **V1 legacy room fallback real-device validation** — currentArea updates via V1 fallback during real clean (cleaning_info absent from status pushes) (confirmed by user 2027-01-01)
- [x] T35 **V1 zone/wall coordinate-unit real-device validation** — confirm mapParser blocks 9/10/12 use raw mm on a device with virtual walls/no-go zones (confirmed by user 2027-01-01)
- [x] T36 **B01/Q10 currentArea real-device validation** — multi-room cleaning tracks the room correctly (confirmed by user 2027-01-01)
- [x] T37 **RVC estimatedEndTime real-device validation** — V1/B01/Q10 `clean_percent` tracks progress with `enableEstimatedEndTime` (confirmed by user 2027-01-01)
- [x] T38 **RVC SkipArea real-device validation** — expect success on V10, `InvalidInMode` on B01/Q7 (confirmed by user 2027-01-01)
- [x] T39 **Live-device: full multi-room clean** — Completed/Skipped stay after docking; next Start shows Pending (PR #175/#176) (confirmed by user 2027-01-01)
- [x] T40 **Live-device: pause→resume** — progress preserved across pause/resume (confirmed by user 2027-01-01)
- [x] T41 **Live-device: skip rooms (PR #174 native API)** — skip current and non-active rooms (confirmed by user 2027-01-01)
- [x] T42 **Real-device test of selectAreas fix with restart (PR #184)** — scheduled Apple Home clean after Matterbridge restart; one full cycle passed 2026-10-18; restart case still open; confirm no stuck transaction (confirmed by user 2027-01-01)
- [x] T43 **Persisted cleaning run state (PR #181, `enablePersistCleaningState` default OFF)** — needs real-robot test before enabling by default (confirmed by user 2027-01-01)
- [x] T44 **RVC FillingWaterTank real-device validation** — `wash_status` / `replenish_mode` disambiguation on dock-fill robots (confirmed by user 2027-01-01)
- [x] T45 **B01/Q10 Apple Home icon validation** — room category icons on real device (IDs 2001–2011) (confirmed by user 2027-01-01)
- [x] T46 **Q7 upload_by_maptype hardware validation** — R1 map fetch on real Q7 (confirmed by user 2027-01-01)
- [x] T47 **Legacy map hex fixture** — optional A187 `"rr"` binary fixture from live run (confirmed by user 2027-01-01)
- [x] T48 **Startup room name real-device validation** — real names (not "Room 1"–"Room 4") on V10 after restart (confirmed by user 2027-01-01)
- [x] T49 **CI skip: check on GitHub** — PR #226 skipped the heavy steps, PR #227 ran them all (checked 2027-01-01)
- [x] T50 **Commit TS 7 / oxlint work** — merged in PR #208; both files tracked (checked 2027-01-01)
- [x] T51 **Local Node below npm-check-updates 23 requirement** — this machine now has Node 26.15.1 (checked 2027-01-01)
- [x] T52 **Lint: `unified-signatures` disable pair in `roborockVacuumCleaner.ts` reported unused** — the disable pair is no longer in the file (checked 2027-01-01)
- [x] T53 **`main` branch protection still requires Node 25.x checks** — now requires Node 24.x checks; PR #165 merged (checked 2027-01-01)
- [x] T54 **Config migration: old-to-new key mapping** — `PLAIN_SETTING_MOVES` in `configMigration.ts` (checked 2027-01-01)
- [x] T55 **Settings: check account and SMTP password fields on the settings page** — both use format `password` in the schema (checked 2027-01-01)
- [x] T56 **PR #165 (dev to main, 1.2.0 release PR)** — merged and 1.2.0 released 2026-12-31 (checked 2027-01-01)
- [x] T57 **Skip PR CI for docs-only and version-bump PRs** — gates pass (2026-12-31, uncommitted)
- [x] T58 **CI skip: allow version-only `package-lock.json` changes and the `wiki` pointer** — approved and done (2026-12-31, uncommitted)
- [x] T59 **binary-parser 3.0.0 upgrade** — gates pass (2026-12-31, uncommitted)
- [x] T60 **Package content check and Dependabot** — gates pass (2026-12-27, uncommitted)
- [x] T61 **TypeScript 7 + oxlint replaces ESLint** — gates pass, reviewer APPROVE (2026-12-27, uncommitted)
- [x] T62 **vitest 5 upgrade and audit fixes** — done, gates pass (2026-12-27, uncommitted)
- [x] T63 **Lint: 531 errors from typescript-eslint 8.77** — fixed without disabling rules; `eslint .` passes (2026-12-26, uncommitted)
- [x] T64 **Release 1.2.0-rc10** — published to npm `dev` tag (2026-12-26)
- [x] T65 **.claude/memory.md over cap** — all sections back to 10 bullets or fewer (2026-12-25)
- [x] T66 **Merge the shared project memory into `.claude/memory.md`** — seven missing notes copied (2026-12-25)
- [x] T69 **Raise dependency versions (12 packages)** — 5 runtime minimums and 7 dev dependencies; merged in PR #229 (2027-01-01)
- [x] T70 **Vacuum checkbox dropdown in settings popup** — merged in PR #231 (2027-01-01); live-checked on one vacuum; RE-LOGIN, CLEAR STORAGE and two real vacuums not yet checked
- [x] T71 **README restyle, license and Q10 text** — merged in PR #230 (2027-01-01)

### Open Feature Gaps

- [ ] T67 **Gap 3** — Firmware-version-aware device capability selection (low, complex; could leverage featureSetDecoder)
- [ ] T68 **Gap 4** — `roomNames` config override for manual room name assignment (low, ready to implement when user reports)
