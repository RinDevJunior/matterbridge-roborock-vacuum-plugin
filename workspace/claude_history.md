# Claude History

Entries are listed in reverse chronological order (most recent first). Older entries (2026-10-02 and earlier) have been moved to `workspace/claude_history_archive.md` to keep this file focused on recent work.

---

## 2027-01-02 — Plugin web page: dev server, logo, restyle, wiki page (branch feat/plugin-web-page, PR open, unmerged)

**Task:** After the PR was opened, add a hot reload dev server, show the plugin logo, restyle the page and document it.
**Changes:**

- `npm run dev:page` — hot reload dev server for the page (commit 078d54b)
- `apps/frontend/build/index.html` — plugin logo in header and favicon
- `apps/frontend/build/style.css` — original layout with a bolder teal look (bd9f8d2); footer at window bottom (uncommitted)
- `wiki/Plugin-Web-Page.md` (new) — wiki page for the plugin web page

**Outcome:** Look approved by the user. Two earlier redesigns (including the smart-home dashboard with vacuum drawing and battery ring) and three mockups in `workspace/plugin-page-design/` were rejected and did not ship.

---

## 2027-01-02 — Status page setting enableStatusPage and five review fixes (settings-popup item 16/17, branch feat/plugin-web-page, uncommitted, unmerged)

**Task:** Add `advanced.enableStatusPage` (default off; when off the plugin page shows only a notice and refuses data and commands) and fix five code-review findings (task folder `workspace/plugin-terminal-cli/`).
**Changes:**

- `src/model/RoborockPluginPlatformConfig.ts`, `matterbridge-roborock-vacuum-plugin.schema.json`, `matterbridge-roborock-vacuum-plugin.config.json` — new `advanced.enableStatusPage` setting (default false)
- `src/module.ts` — page and `onFetch` gated on the setting, read from live `this.config`
- `src/platform/statusPage/statusPage.ts`, `statusTexts.ts` — off notice; Wi-Fi name and IP masked; DNS-rebinding advice corrected
- `src/cli/b01Answers.ts` (new), `src/cli/commands/status.ts`, `cleanMode.ts`, `rooms.ts`, `mapInfo.ts`, `legacyMapInfoV2.ts`, `src/cli/vacuumCommands.ts` — Q7/Q10 answers, honest command log, map file mentions
- `src/platform/pluginCommands/pluginCommands.ts`, `answerPrivacy.ts` — Terminal command handling
- `apps/frontend/build/index.html`, `page.js` — notice when the page is off
- `README.md`, `docs/README_CLI.md`, `docs/README_REPORT_ISSUE.md` — docs updated
- `src/tests/platform/statusPage/statusPage.test.ts`, `pageFiles.test.ts`, `src/tests/platform/pluginCommands/pluginCommands.test.ts`, `answerPrivacy.test.ts`, `src/tests/cli/vacuumCommands.test.ts`, `src/tests/cli/b01Answers.test.ts` (new), `src/tests/cli/b01Rooms.test.ts` (new), `src/tests/platform/settingsRestructureMigration.test.ts`, `src/tests/schema/schemaShapeLock.test.ts` — tests added/updated

**Outcome:** Implemented, tested and reviewed (APPROVE). Browser-checked off and on, empty Matterbridge with no account. Still open: Q7/Q10 answers and commands on real vacuums, password-protected Matterbridge. Not committed. Known flaky test: `connectionService.localSetup` B01 "different IP" can time out at 5 s in a full run and pass on rerun.

---

## 2027-01-02 — Terminal tab runs all command-line tool commands (settings-popup item 17, branch feat/plugin-web-page, uncommitted, unmerged)

**Task:** Wire the plugin web page Terminal tab to all command-line tool (`src/cli.ts`) commands, including start, stop and custom, run inside the running plugin; on for everyone, no opt-in setting (user decision). Task folder `workspace/plugin-terminal-cli/`.
**Changes:**

- `src/cli/runCliCommand.ts`, `src/cli/vacuumCommands.ts` (new) — CLI commands callable from the plugin
- `src/roborockCommunication/routing/deviceConnection.ts` (new) — device connection for plugin-run commands
- `src/platform/pluginCommands/vacuumCommand.ts`, `answerPrivacy.ts` (new) — command handling and privacy filter
- `src/cli/commands/*.ts`, `src/cli/connection.ts`, `src/cli/main.ts`, `src/cli/waitForPush.ts` — shared with the plugin
- `src/platform/pluginCommands/pluginCommands.ts`, `src/platform/statusPage/statusSnapshot.ts`, `src/services/roborockService.ts` — wiring
- `apps/frontend/build/index.html`, `page.js` — Terminal tab
- `src/tests/cli/runCliCommand.test.ts`, `vacuumCommands.test.ts`, `waitForPush.test.ts` (new); `src/tests/platform/pluginCommands/answerPrivacy.test.ts`, `vacuumCommand.test.ts` (new); `pluginCommands.test.ts`, `pageFiles.test.ts` and other existing tests updated
- `src/tests/helpers/commandContext.ts` (new)

**Outcome:** Implemented, tested and reviewed (APPROVE). Browser-checked on an empty Matterbridge with no account. Still open: real vacuum checks (status, start, stop, custom answers and privacy filter on real data), password-protected Matterbridge. Two cosmetic leftovers tracked as T121. Not committed.

---

## 2027-01-02 — Read-only Terminal tab on the plugin web page (settings-popup item 17, branch feat/plugin-web-page, uncommitted, unmerged)

**Task:** Add a read-only Terminal tab to the plugin web page with commands help, diagnose, devices and consumable, sent by POST command via onFetch (task folder `workspace/plugin-terminal-tab/`).
**Changes:**

- `src/platform/pluginCommands/` (new) — read-only command handling for help, diagnose, devices and consumable
- `apps/frontend/build/` — Terminal tab added to the page
- `src/platform/statusPage/statusPage.ts` — routes the POST command request
- `src/tests/platform/pluginCommands/` (new) — command tests
- `src/tests/platform/statusPage/` — routing and page file tests updated

**Outcome:** Implemented, tested and reviewed (APPROVE). Checked in a browser on an empty Matterbridge with no account. Still open: real vacuum consumable answer (Q10 filter number unconfirmed), copy over plain http on a non-localhost address, password-protected Matterbridge. Follow-up T120 (onCommand reuse) waits for Matterbridge PR 661 release. Not committed.

---

## 2027-01-02 — Read-only status page (settings-popup item 16, branch feat/plugin-web-page, uncommitted, unmerged)

**Task:** Build a read-only status page (vacuum cards, rooms, bug report) served by the plugin (T110 item 16; task folder `workspace/plugin-web-page/`).
**Changes:**

- `src/platform/statusPage/` (new) — builds the status from a fixed field list; answers only `GET status`
- `apps/frontend/build/` (new) — static page files, no build step
- `src/tests/helpers/statusSources.ts` (new) — status source and robot mocks
- `src/tests/platform/statusPage/` (new) — status page unit tests
- `src/tests/module.statusPage.test.ts` (new) — module wiring test

**Outcome:** Implemented, tested and reviewed; review findings fixed. Still open: light theme, password-protected Matterbridge, real vacuums, behind Home Assistant. Not committed.

---

## 2027-01-02 — PR 239 merged; to_do T107, T111, T112, T114–T117, T119 marked merged

`workspace/to_do.md` — merged items marked `[x]` with remaining checks kept open; T112 "never written to config" corrected. Not committed.

---

## 2027-01-02 — Five review findings on the settings popup work (branch feat/settings-popup-enhancements, uncommitted)

**Task:** Fix five review findings before PR 239 is merged.
**Changes:**

- `src/roborockCommunication/api/authClient.ts` — region lookup sends no token; saved login asks its own region's server first
- `src/platform/authActionHandler.ts` — LOG IN uses only the form password when the form is sent
- `src/module.ts` — Gmail/iCloud host, port and TLS are saved to the config, so a downgrade keeps them
- `matterbridge-roborock-vacuum-plugin.schema.json` — vacuum list description no longer repeats the title

**Outcome:** format, lint and type check pass. `test:ci`: one expected failure (`authActionHandler.test.ts`, config password fallback with a form); tests to be updated by the test-writer.

---

## 2027-01-02 — Settings popup work committed in PR 239 (branch feat/settings-popup-enhancements)

**Task:** Record that the settings popup work (T107, T111, T112, T114–T117) is committed in one PR into dev, and add the wiki follow-up.
**Changes:**

- `workspace/to_do.md` — T107, T111, T112, T114–T117 point to PR 239 and stale "commit" items removed; T118 added (wiki still documents the old `pluginConfiguration`/`advancedFeature.settings` sections and Code-Structure lacks the new files; revisit before the next release)
- `workspace/claude_history.md` — this entry
- `wiki/` — Configuration-Domain, Email-Notifications and Authentication-Flow refreshed for these changes (by the user's wiki step; not edited by the Documenter); wiki push pending

**Outcome:** Items stay `[~]` until PR 239 is merged. Live checks from the earlier entries still apply; real Roborock login and real Gmail/iCloud send remain open (T113, T117). No memory notes.

---

## 2027-01-02 — Settings popup group C: Logged in as, automatic region, LOG IN button (branch feat/settings-popup-login, uncommitted, unmerged, stacked on six unmerged branches)

**Task:** Login section shows "Logged in as ...", region "Automatic" finds the account's region, LOG IN button for the password method (items 4, 5, 6 of `workspace/rjsf-settings-ui/answer.md`).
**Changes:**

- `src/platform/loginSchema.ts` (new) — "Logged in as" only for a token that worked this run; hides login steps
- `src/initialData/regionChoice.ts` (new) — region "Automatic" asks US, EU, CN, RU
- `src/services/authentication/savedLoginRegions.ts` (new) — returned region saved
- `src/roborockCommunication/api/authClient.ts`, `src/roborockCommunication/models/userData.ts` — region lookup and stored region
- `src/services/authentication/PasswordAuthStrategy.ts`, `TwoFactorAuthStrategy.ts`, `UserDataRepository.ts` — saved region used on login
- `src/platform/authActionHandler.ts`, `src/module.ts` — LOG IN button wiring
- `matterbridge-roborock-vacuum-plugin.schema.json` — login section and LOG IN row
- `src/tests/platform/loginSchema.test.ts`, `src/tests/initialData/regionChoice.test.ts`, `src/tests/services/authentication/savedLoginRegions.test.ts`, `src/tests/roborockCommunication/api/authClient.region.test.ts` (new); existing auth, module and schema tests updated

**Outcome:** Reviewer APPROVE. `test:ci` passed. Not tried against real Roborock servers or in the live popup. Known limit: a cleared password field may fall back to the saved password (unverified). Uncommitted, unmerged. to_do T117 `[~]`; T110 items 4, 5, 6 moved there.

---

## 2027-01-02 — Settings popup group B: vacuum list, vacuum names, vacuum-aware settings (branch feat/settings-popup-vacuum-aware, uncommitted, unmerged, stacked on five unmerged branches)

**Task:** Vacuum list title and box, pick vacuums by name, hide settings that do not fit the user's vacuums (items 13, 9, 7 of `workspace/rjsf-settings-ui/answer.md`).
**Changes:**

- `matterbridge-roborock-vacuum-plugin.schema.json` — vacuum list as enum with `ui:enumNames` (title and box); per-vacuum model name rows pick by vacuum name; V1/Q10-only toggles hidden unless on or unknown
- `src/platform/vacuumPickerSchema.ts` — enum and names built from the vacuums
- `src/platform/deviceDiscovery.ts` — vacuum name and model data for the picker
- `src/module.ts` — picker wiring
- `src/tests/platform/vacuumPickerSchema.test.ts`, `src/tests/platform/deviceDiscovery.test.ts`, `src/tests/module.vacuumPicker.test.ts` — tests updated

**Outcome:** Reviewer APPROVE. Saved values and login unchanged. Estimated finish time text now says "V1 and Q10". Multi-vacuum and other-model cases tested with fakes only; not checked in the live popup. Greying out unsupported options (part of item 7) not done; they are hidden instead. `test:ci` passed. Uncommitted, unmerged. to_do T116 `[~]`.

---

## 2027-01-02 — Settings popup group A: wording and defaults (branch feat/settings-popup-wording, uncommitted, unmerged, stacked on four unmerged branches)

**Task:** Short button-row labels, section descriptions, readable option names, visible defaults, wording cleanup, debug off for new installs (item 14).
**Changes:**

- `matterbridge-roborock-vacuum-plugin.schema.json` — labels, descriptions, `oneOf` option names; defaults equal to the unset behaviour; `distanceOff` if/then moved out of `allOf` so its default applies
- `matterbridge-roborock-vacuum-plugin.config.json` — `debug` false
- `src/tests/schema/schemaShapeLock.test.ts`, `src/tests/schema/settingsValidationSchema.test.ts` — updated

**Outcome:** Checked with RJSF 6.11.1 in the scratchpad: Confirm only adds values the code already uses; warnings and preset hiding unchanged. Not checked live. `textLabel` not added (duplicates the label). One `test:ci` timeout in `connectionService.localSetup.test.ts` (T92); the file passes alone.

---

## 2027-01-02 — Settings popup item 11: type CLEAR to confirm CLEAR STORAGE (branch feat/clear-storage-confirm, uncommitted, unmerged)

**Task:** CLEAR STORAGE only deletes when the word CLEAR is typed (item 11 of `workspace/rjsf-settings-ui/answer.md`).
**Changes:**

- `matterbridge-roborock-vacuum-plugin.schema.json` — `buttonField` row with "Type CLEAR" placeholder
- `src/platform/maintenanceActionHandler.ts` — word check (trimmed, any case), warning toast; `clearStorageWithoutConfirmation()` for the migration
- `src/module.ts` — passes the typed value; migration uses the unconfirmed method
- `README.md`, `wiki/Configuration-Domain.md`, tests — updated

**Outcome:** Not checked live.

---

## 2027-01-02 — Settings popup item 10: email provider list (branch feat/email-provider-list, uncommitted, unmerged, stacked on T107 and T111)

**Task:** Email provider list (item 10 of `workspace/rjsf-settings-ui/answer.md`): a new `smtpProvider` setting (Gmail, iCloud, Other) fills in SMTP host, port and TLS; server fields hidden for Gmail and iCloud.
**Changes:**

- `matterbridge-roborock-vacuum-plugin.schema.json` — `smtpProvider` setting; server fields hidden for gmail/icloud
- `README.md` — email provider setup described
- `src/constants/email.ts` — provider presets (host, port, TLS)
- `src/model/RoborockPluginPlatformConfig.ts` — `smtpProvider` field
- `src/platform/platformConfigManager.ts` — presets applied on read; never written to config
- `src/platform/emailActionHandler.ts` — presets used for SEND TEST EMAIL
- `src/tests/constants/email.test.ts`, `src/tests/platform/emailActionHandler.test.ts`, `src/tests/platform/platformConfig.test.ts` — tests added/updated
- `src/tests/schema/schemaShapeLock.test.ts`, `src/tests/schema/settingsActionsSchema.test.ts`, `src/tests/schema/settingsHintsSchema.test.ts`, `src/tests/schema/settingsValidationSchema.test.ts` — schema tests updated

**Outcome:** Reviewer APPROVE. Existing configs unchanged; older plugin versions ignore the provider. Not tried in the live popup; no real Gmail or iCloud send. Uncommitted, unmerged. to_do T112 `[~]`. Gates: 11 timeouts seen in two untouched test files under load average 265 (related to T92); rerun needed before commit.

---

## 2027-01-02 — Settings popup items 8 and 12: warnings and hints (branch feat/settings-popup-hints, uncommitted, unmerged)

**Task:** Live warnings while editing (item 8) and hints inside conditional settings (item 12), schema only.
**Changes:**

- `matterbridge-roborock-vacuum-plugin.schema.json` — warnings for two vacuums with own-device off, SMTP port/TLS mismatch, private data not hidden; `items` blocks with help for clean mode and email fields (placeholders removed after the live check: Matterbridge repeats the field title as a floating label)
- `src/tests/schema/settingsHintsSchema.test.ts` — new tests

**Outcome:** Gates pass incl. `test:ci`. Rendered in the scratchpad with RJSF 6.11.1: saved values and validation errors unchanged. Live check: port/TLS and log warnings and water flow help shown; two-vacuum warning not seen. Greying out unsupported options skipped (needs code). to_do T111 `[~]`.

---

## 2027-01-02 — Settings popup bug fixes: VERIFY, message timeouts, login before first restart (branch fix/settings-popup-login-bugs, uncommitted, unmerged)

**Task:** Fix three settings popup bugs: VERIFY losing typed values, snackbar messages closing too soon, and login buttons failing before the first restart. Email also trimmed.
**Changes:**

- `matterbridge-roborock-vacuum-plugin.schema.json` — VERIFY has `buttonSave` false
- `src/platform/authActionHandler.ts`, `src/platform/emailActionHandler.ts`, `src/platform/maintenanceActionHandler.ts` — plugin saves email, region and login method after login; snackbar timeouts in seconds; storage opened before button actions
- `src/platform/platformConfigManager.ts` — `username` returns trimmed email
- `src/platform/deviceConfigurator.ts`, `src/module.ts` — storage opened before any popup button action
- `src/services/authentication/UserDataRepository.ts` — saved-login comparison trims email
- `src/services/authentication/TwoFactorAuthStrategy.ts`, `src/services/roborockService.ts`, `src/types/WssSendSnackbarMessage.ts` — timeout and login wiring
- `README.md` — login steps updated
- `src/tests/module.onAction.test.ts`, `src/tests/module.orchestration.test.ts`, `src/tests/platform/authActionHandler.test.ts`, `src/tests/platform/deviceConfigurator.test.ts`, `src/tests/platform/emailActionHandler.test.ts`, `src/tests/platform/maintenanceActionHandler.test.ts`, `src/tests/platform/platformConfig.test.ts`, `src/tests/schema/guidedSetupSchema.test.ts`, `src/tests/services/authentication/TwoFactorAuthStrategy.gaps.test.ts`, `src/tests/services/authentication/UserDataRepository.test.ts`, `src/tests/services/roborockService/roborockService.authentication.test.ts` — tests updated
- `.claude/memory.md` — reviewer note added

**Outcome:** Reviewer APPROVE. Not yet tried in the live popup (needs user approval). Uncommitted, unmerged. to_do T107 stays `[~]`. Follow-ups: T108 (live check), T109 (`as` cast in `module.onAction.test.ts:261`), T110 (rjsf enhancement ideas, deferred).

---

**Live check (2027-01-02):** with the saved email cleared, SEND CODE then VERIFY kept the popup open and restored email/region/method (config identical to the original); success message sent with timeout 10 and closed. Login before first restart not checked.

## 2027-01-01 — T102: recheck the room list read after a floor switch (branch fix/floor-switch-followups, uncommitted, unmerged)

**Task:** Follow-up to PR 235 (task folder `workspace/floor-switch-followups/`): T102 only, so a room list that still matches the previous floor is read again and never saved. T99 (move the robot back on shutdown) was not built.
**Changes:**

- `src/services/areaManagementService.ts` — T102 recheck of a room list that matches the previous floor
- `src/tests/services/areaManagementService.startupMaps.test.ts` — tests updated for the T102 recheck

**Outcome:** Reviewer APPROVE after one round of fixes. Gates pass, including `test:ci` and build. Not tried on a real robot. Remaining limits are in `workspace/floor-switch-followups/business-brief.md` ("Limits"). Uncommitted, unmerged. to_do T102 stays `[~]`; T99 stays `[~]`, deferred by user choice.

---

## 2027-01-01 — PR 235 review fixes: six findings (branch fix/shutdown-and-log-volume, uncommitted, unmerged)

**Task:** Fix the six PR 235 review findings (task folder `workspace/pr235-review-fixes/`): other vacuums still added when one connect fails; extra room read; "Local" email label; discovery restarts; repeated room list not saved; robot moved back after an interrupted floor switch.
**Changes:**

- `src/constants/timeouts.ts`, `src/platform/deviceConfigurator.ts`, `src/services/connectionService.ts` — connect failure keeps the other vacuums; discovery restart fix
- `src/roborockCommunication/local/udpClient.ts` — UDP listener reopened after an error
- `src/roborockCommunication/routing/listeners/implementation/disconnectNotificationListener.ts` — "Local" email label
- `src/services/areaManagementService.ts` — extra room read removed; robot moved back after an interrupted floor switch
- `src/services/mapRoomStore.ts` — repeated room list saved
- `src/tests/platform/deviceConfigurator.test.ts`, `src/tests/roborockCommunication/local/udpClient.gaps.test.ts`, `src/tests/roborockCommunication/routing/listeners/disconnectNotificationListener.test.ts`, `src/tests/services/connectionService.localSetup.test.ts`, `src/tests/services/connectionService.test.ts`, `src/tests/services/areaManagementService.gaps.test.ts`, `src/tests/services/areaManagementService.startupMaps.test.ts`, `src/tests/services/mapRoomStore.test.ts` — tests added/updated

**Outcome:** Reviewer APPROVE. Gates pass, including `test:ci` and build. Not tried on a real robot or a multi-vacuum install. Uncommitted, unmerged. Plan approved by user. to_do T90, T97, T99, T100, T102 set to `[~]` with remaining gaps; T106 added.

---

## 2027-01-01 — T82, T85–T88: review items 9, 12–15 (branch fix/shutdown-and-log-volume, committed locally, unpushed)

**Task:** Review items 9, 12, 13, 14, 15: V1 map request send-only; keep partial TCP frames; break import cycles; split the service area handler and group per-vacuum state; remove dead code and small duplicates.
**Changes:**

- `694af26` (items 9, 12): `src/services/areaManagementService.ts`, `src/services/messageRoutingService.ts`, `src/constants/timeouts.ts`, `src/roborockCommunication/local/localClient.ts`, `src/roborockCommunication/helper/chunkBuffer.ts`, `src/roborockCommunication/protocol/dispatcher/V10MessageDispatcher.ts`, `src/roborockCommunication/protocol/dispatcher/abstractMessageDispatcher.ts` — send-only map request; partial frame kept in buffer; tests updated
- `d82fc7e` (item 15): `src/core/**`, `src/platform/deviceRegistry.ts`, `src/services/clientManager.ts`, `src/services/deviceManagementService.ts`, `src/services/serviceContainer.ts`, `src/roborockCommunication/routing/**`, `src/share/helper.ts` — dead code and duplicates removed; matching tests removed or updated
- `6ce492f` (item 13): `src/core/domain/**` (moved `CleanModeSetting`, `AreaInfo`, enums), `src/core/application/models/**`, `src/behaviors/roborock.vacuum/**`, `src/roborockCommunication/**`, `src/services/**`, `.oxlintrc.json` — import cycles removed; `import/no-cycle` added to lint
- `306e716` (item 14): `src/runtimes/handlers/serviceAreaHandler.ts`, `src/runtimes/handlers/serviceAreaStates.ts` (new), `src/runtimes/handlers/cleaningRunRestore.ts` (new), `src/core/application/areaProgress.ts` (new), `src/services/areaManagementService.ts`, `src/types/roborockVacuumCleaner.ts`, `src/behaviors/roborockServiceAreaServer.ts` — handler split; per-vacuum state grouped; tests in `src/tests/services/areaManagementService.test.ts`
- `.claude/memory.md` — memory notes added (see Decisions Made)

**Outcome:** Reviewer approved all phases. Gates pass, including `test:ci` and build. Not tried on a real robot. Committed locally as 694af26, d82fc7e, 6ce492f, 306e716; unpushed, unmerged (to_do T82, T85–T88 `[~]`). Deferred follow-ups: T104, T105.

---

## 2027-01-01 — T80: do not switch maps on every startup (branch fix/shutdown-and-log-volume, uncommitted)

**Task:** Review item 6: save each floor's room list and switch maps at startup only when idle and the list is unknown or re-saved.
**Changes:**

- `workspace/startup-maps/` — task folder (plan, answers)
- `src/services/mapRoomStore.ts` (new) — per-map room list store (`mapRooms-<duid>`, keyed by `add_time`)
- `src/model/DeviceMapState.ts` (new) — per-device map state model
- `src/share/mapStatus.ts` (new) — map status helper
- `src/services/areaManagementService.ts`, `src/services/messageRoutingService.ts`, `src/services/serviceContainer.ts` — startup map switch only when idle and unknown or re-saved; confirm via `map_status` before reading
- `src/cli/mapListHelpers.ts`, `src/core/application/models/MapInfo.ts`, `src/roborockCommunication/protocol/dispatcher/V10MessageDispatcher.ts`, `src/roborockCommunication/protocol/dispatcher/abstractMessageDispatcher.ts` — supporting changes for the map flow
- `src/constants/timeouts.ts` — timeout values used by the map flow
- `src/tests/services/mapRoomStore.test.ts` (new), `src/tests/services/areaManagementService.startupMaps.test.ts` (new) — tests added
- `src/tests/services/areaManagementService.test.ts`, `src/tests/services/areaManagementService.gaps.test.ts`, `src/tests/services/messageRoutingService.gaps.test.ts`, `src/tests/core/application/models/MapInfo.test.ts`, `src/tests/roborockCommunication/protocol/dispatcher/V10MessageDispatcher.gaps.test.ts` — tests updated

**Outcome:** Reviewer requested changes: the robot could be left on the wrong floor, and a failed load could overwrite saved rooms. Both fixed and tested. Gates pass, including `test:ci`. Not tried on a real robot. A saved list can be old, so a room choice may clean a different area until it is refreshed. Uncommitted, unmerged (to_do T80 `[~]`). Deferred follow-ups: T99–T103.

---

## 2027-01-01 — T79: shorter connection waits at startup (branch fix/shutdown-and-log-volume, uncommitted)

**Task:** Review item 5: shorten connection waits at startup: remember each vacuum's last working local protocol, wait on an event instead of polling, and connect local vacuums in parallel.
**Changes:**

- `workspace/startup-waits/` — task folder (plan, answers)
- `src/constants/timeouts.ts`, `src/platform/deviceConfigurator.ts`, `src/roborockCommunication/local/localClient.ts`, `src/roborockCommunication/routing/clientRouter.ts`, `src/services/connectionService.ts`, `src/services/serviceContainer.ts` — startup connect: protocol hint, event-based waits, parallel local connect
- `src/tests/platform/deviceConfigurator.test.ts`, `src/tests/roborockCommunication/broadcast/clientRouter.test.ts`, `src/tests/roborockCommunication/local/localNetworkClient.reconnect.test.ts` — tests updated
- `src/tests/services/connectionService.protocolHint.test.ts` (new) — tests added

**Outcome:** Reviewer APPROVE. Reviewer found a stale-hello hint race; fixed with a `!this.connected` guard (no test for that case yet, T95). Gates pass, including `test:ci` and build. Not tried on a real vacuum. Uncommitted, unmerged (to_do T79 `[~]`). Deferred follow-ups: T95–T98.

---

## 2027-01-01 — T78: real status right after startup (branch fix/shutdown-and-log-volume, uncommitted)

**Task:** Review item 4: the first status after startup should come from the vacuum, not the cloud; filter read at start.
**Changes:**

- `src/platform/deviceConfigurator.ts` — startup asks each vacuum once for live state and filter status
- `src/services/pollingService.ts` — startup read ordered before the first poll
- `src/services/roborockService.ts` — live status and filter request helpers used at startup
- `src/tests/platform/deviceConfigurator.test.ts`, `src/tests/services/pollingService.test.ts`, `src/tests/services/roborockService.test.ts`, `src/tests/services/roborockService/roborockService.coverage.test.ts` — tests updated
- `workspace/startup-status/` — task folder (plan, answers)

**Outcome:** Reviewer APPROVE. Gates pass, including `test:ci`. Coverage not measured. Not tried on a real bridge. At startup the cloud data supplies only error, battery and clean mode; the state comes from the live request (user accepted 2027-01-01). A vacuum that does not answer stays "Docked". Uncommitted, unmerged (to_do T78 `[~]`). Deferred follow-ups: T93 (apply cloud state at startup), T94 (`as` casts in `roborockService.test.ts`).

---

## 2027-01-01 — T76 + T77 + T1: local reconnect with backoff, UDP discovery matching and safe packets (branch fix/shutdown-and-log-volume, uncommitted)

**Task:** Review items 2 and 3 plus the UDP unhandled-rejection bug: retry local connections with backoff, match UDP replies on duid and close old clients, and stop bad UDP packets from causing unhandled rejections.
**Changes:**

- `src/roborockCommunication/helper/backoffTimer.ts` (new) — reusable backoff timer for the reconnect loop
- `src/roborockCommunication/local/localClient.ts` — one reconnect loop with backoff; failed checkConnection reconnects are retried
- `src/roborockCommunication/local/udpClient.ts` — try/catch around packet handling; bad packets are logged and dropped
- `src/roborockCommunication/routing/clientRouter.ts` — UDP replies matched on duid; old clients closed
- `src/services/connectionService.ts`, `src/constants/timeouts.ts` — local setup uses the new backoff values
- `src/tests/roborockCommunication/helper/backoffTimer.test.ts` (new) — tests added
- `src/tests/roborockCommunication/broadcast/client/LocalNetworkClient.test.ts`, `src/tests/roborockCommunication/broadcast/client/LocalNetworkUDPClient.test.ts`, `src/tests/roborockCommunication/broadcast/clientRouter.test.ts`, `src/tests/roborockCommunication/local/localNetworkClient.reconnect.test.ts`, `src/tests/services/connectionService.localSetup.test.ts` — tests updated

**Outcome:** Reviewer APPROVE with three warnings; all three fixed and tested afterwards. All gates pass, including `test:ci` (314 files, 4419 tests). Coverage not measured. Not tried on a real robot. Uncommitted, unmerged (to_do T76, T77, T1 `[~]`). Deferred follow-ups recorded in to_do (T89–T92).

---

## 2027-01-01 — T83 + T81: client shutdown, unawaited sends, log volume and status requests (branch fix/shutdown-and-log-volume)

**Task:** Review items 10 and 7: await sends and disconnects, clean up on shutdown, cut repeated log output and overlapping status requests.
**Changes:**

- `src/roborockCommunication/routing/abstractClient.ts`, `src/roborockCommunication/local/localClient.ts`, `src/roborockCommunication/mqtt/mqttClient.ts` — sends and disconnect awaited; disconnect cleans up when offline; internal send errors reported
- `src/roborockCommunication/routing/listeners/implementation/connectionStateListener.ts` — pending reconnect cancelled on stop
- `src/services/serviceContainer.ts`, `src/services/connectionService.ts` — polling stopped first on shutdown; disconnects awaited
- `src/services/pollingService.ts`, `src/services/connectionService.ts`, `src/constants/timeouts.ts` — status requests limited to one per 2.5 s; a robot push is deferred to the end of the gap, not dropped; clock step-back handled
- `src/platform/burstPollingManager.ts`, `src/runtimes/handlers/deviceStateHandler.ts`, `src/runtimes/handlers/cleanModeHandler.ts` — three repeating log lines at notice only on change
- `src/tests/platform/burstPollingManager.test.ts`, `src/tests/roborockCommunication/broadcast/*`, `src/tests/roborockCommunication/routing/abstractClient.gaps.test.ts`, `src/tests/roborockCommunication/routing/listeners/implementation/connectionStateListener.gaps.test.ts`, `src/tests/runtimes/handlers/*`, `src/tests/services/connectionService*.test.ts`, `src/tests/services/pollingService.test.ts`, `src/tests/services/serviceContainer.test.ts` — tests updated

**Outcome:** Reviewer APPROVE. All gates pass, including `test:ci`. Coverage not measured. Not tried on a real robot. Unmerged (to_do T83 and T81 `[~]`). Plan approved as one plan, one PR.

---

## 2027-01-01 — T84: one disconnect email per outage (branch fix/log-privacy, uncommitted)

**Task:** One email per event, not one per vacuum (review item 11).
**Changes:**

- `src/services/connectionService.ts` — email listener registered once per shared ClientRouter
- `src/roborockCommunication/routing/listeners/implementation/disconnectNotificationListener.ts` — first failure event emails; later ones for the same duid are suppressed until 60 s of quiet or a reconnect
- `src/constants/timeouts.ts` — `OUTAGE_EMAIL_QUIET_PERIOD_MS`
- `src/tests/services/connectionService.test.ts`, `disconnectNotificationListener.gaps.test.ts` — tests added

**Outcome:** format, lint, type-check and tests pass. Not tried against a real outage or SMTP server. Uncommitted, unmerged (to_do T84 `[~]`).

---

## 2027-01-01 — Log privacy: keep secrets out of the log (branch release/1.3.0-rc02, uncommitted)

**Task:** Keep account secrets and personal data out of the log at every level, and log short device summaries instead of whole objects.
**Changes:**

- `src/share/logSafety.ts` (new) — key-name redaction of secrets (localKey, token, rriot values, passwords, signed headers)
- `src/share/filterLogger.ts` — always-on secret redaction; level checked before formatting
- `src/platform/deviceDiscovery.ts`, `src/platform/deviceConfigurator.ts` — log device summaries, not whole devices
- `src/roborockCommunication/api/authClient.ts`, `src/roborockCommunication/api/iotClient.ts` — HTTP loggers no longer print headers or (on errors) response bodies
- `src/roborockCommunication/mqtt/mqttClient.ts` — MQTT topics redacted
- `src/roborockCommunication/protocol/deserializers/messageDeserializer.ts`, `src/runtimes/handleHomeDataMessage.ts`, `src/services/authenticationService.ts` — log calls changed to avoid secrets
- `src/tests/share/logSafety.test.ts` (new), `src/tests/share/filterLogger.test.ts`, and `*.gaps.test.ts` for the files above — tests added/updated

**Outcome:** Reviewer APPROVE; the response-body gap found in review was fixed. All gates pass, including `test:ci`. Coverage not measured. Not tried on a real robot. Uncommitted, unmerged (to_do T72 `[~]`). Also covers review item 8 (level checked before formatting).

---

## 2027-01-01 — Vacuum checkbox dropdown in settings popup (branch feat/vacuum-dropdown)

**Task:** Replace the "Only use these vacuums" list (menu and + buttons) with a checkbox dropdown of vacuum names.
**Changes:**

- `src/platform/vacuumPickerSchema.ts` (new) — fills the dropdown after vacuums load (getSchema tried up to 3 times)
- `src/platform/deviceDiscovery.ts` — publishes the dropdown before filtering
- `src/module.ts` — keeps the dropdown on developer schema reload
- `matterbridge-roborock-vacuum-plugin.schema.json` — shipped schema hides the list, shows a login note
- `README.md` — describes the popup; button name is Confirm
- `src/tests/platform/vacuumPickerSchema.test.ts` (new), `src/tests/module.vacuumPicker.test.ts` (new) — tests added
- `src/tests/platform/deviceDiscovery.test.ts`, `src/tests/schema/guidedSetupSchema.test.ts` — tests updated

**Outcome:** Review approved, `precommit:ci` passes. Saved value unchanged; old DUIDs show the vacuum name; saved vacuums not in the account show as "Unknown vacuum N (not in your account)". Checked live on Matterbridge 3.11.9 with one vacuum. Not checked live: RE-LOGIN, CLEAR STORAGE, two real vacuums. Uncommitted, no PR yet.

---

## 2027-01-01 — Raise runtime and dev dependency versions (branch chore/raise-runtime-deps)

**Task:** Raise runtime minimums past releases with published security advisories, then take the remaining dev dependency upgrades (12 packages).
**Changes:**

- `package.json`, `package-lock.json` — runtime: axios ^1.23.0, mqtt ^5.18.1, nodemailer ^11.4.1, protobufjs ^8.8.1, semver ^7.8.6 (range strings only)
- dev: @stylistic/eslint-plugin ^6.1.2, rimraf ^6.1.7, @types/node ^26.6.12, @types/semver ^7.8.0, jscpd ^5.5.0, oxlint 1.100.0, prettier ^3.10.3

**Outcome:** `precommit:ci` passes, `npm audit` finds 0 vulnerabilities, `checkDependencies` lists nothing.

---

## 2027-01-01 — To-do cleanup, Markdown CI check and README links (branch release/1.3.0-rc01)

**Task:** Clear stale to-do items and close out T5 and T7.
**Changes:**

- `.github/workflows/build.yml` — check changed Markdown on pull requests that skip CI
- `README.md` — screenshot links are absolute
- `workspace/to_do.md` — stale items ticked, T numbers, reasons for deferred items

**Outcome:** Local format checks pass. Markdown check not yet run on GitHub.

---

## 2027-01-01 — Roadmap page artifact mirroring to_do.md

**Task:** A page showing planned, in-progress and done work, plus open issues and PRs.
**Changes:**

- `workspace/to_do.md` — grouped under headings, added `[~]` for in progress
- `workspace/roadmap/build.mjs` (new, gitignored) — builds the page; republish to https://claude.ai/artifact/55pACKBkFKf7NkCMFwxjdn

**Outcome:** Page works from a snapshot. Live GitHub deferred and removed (no claude.ai GitHub connector); the tab is snapshot only. Not committed.

---

## 2026-12-31 — Skip PR CI for docs-only and version-bump PRs (branch chore/rebuild-dev)

**Task:** Skip the heavy CI steps on pull requests that only change Markdown files and version strings.
**Changes:**

- `scripts/detect-ci-changes.mjs` + test (new) — writes `run_ci`; any doubt runs CI
- `build.yml`, `coverage.yml`, `codeql.yml` — `changes` job and step-level `if`, so required check names still report
- Widened after approval: version-only `package-lock.json` changes and `wiki` submodule pointer updates also skip

**Outcome:** Gates pass. Not yet run on GitHub. Not committed.

---

## 2026-12-31 — binary-parser 3.0.0 upgrade (branch chore/binary-parser-3)

**Task:** Upgrade binary-parser 2.3.0 to 3.0.0 (exact pin).
**Changes:**

- `package.json`, `package-lock.json` — binary-parser 3.0.0
- `messageDeserializer.ts`, `udpClient.ts` — import from `binary-parser`
- `CHANGELOG.md` — Unreleased dependency note

**Outcome:** Gates pass. Old and new library gave identical results for all 4 parser definitions on random and truncated input. Not committed.

---

## 2026-12-31 — Duplicate vacuum row on the devices page (branch fix/duplicate-vacuum-row)

**Task:** Fix one vacuum showing twice on the Matterbridge devices page.
**Changes:**

- `src/platform/deviceDiscovery.ts`, `src/platform/deviceConfigurator.ts` — picker entries keyed by serial number (DUID when none)
- `src/platform/platformConfigManager.ts` — vacuum filter accepts serial number or DUID
- `CHANGELOG.md` — Unreleased fix note

**Outcome:** Logic gates pass. Tests not yet updated. Not committed.

---

## 2026-12-27 — Package content check and Dependabot (branch chore/typescript7-oxlint)

**Task:** Add a CI check of the published package and a Dependabot config.
**Changes:**

- `package.json` — `files` allowlist; `.npmignore` deleted
- `scripts/check-package-content.mjs` (new) — fails on private or test files, or missing entry point or schema
- `.github/workflows/build.yml` — `package` job (audit of production dependencies, build, content check)
- `.github/dependabot.yml` (new) — weekly npm and GitHub Actions updates against `dev`

**Outcome:** Pass. Package went from 2562 to 1163 files; packed tarball installs and `dist/module.js` imports. Not committed.

---

## 2026-12-27 — TypeScript 7 and ESLint replaced by oxlint (branch feat/restructure-settings)

**Task:** Upgrade to TypeScript 7.1.2 and replace ESLint with oxlint 1.99.0 + oxlint-tsgolint (variant A: eslint-plugin-n and simple-import-sort run as oxlint JS plugins).
**Changes:**

- `package.json`, `package-lock.json` — typescript 7.1.2, oxlint 1.99.0, oxlint-tsgolint; eslint kept only as an unused peer
- `.oxlintrc.json` (new) — oxlint rules replacing `eslint.config.js` (deleted)
- `.prettierignore` (new) — Prettier ignore list
- `tsconfig.vitest.json` — deleted
- `.github/workflows/build.yml`, `.github/workflows/publish.yml` — `format:check` added to CI; JSON/Markdown lint dropped
- `scripts/*.mjs` — wrapper scripts updated for oxlint
- `src/**` — 4 unused private fields removed (exact files not itemised)

**Outcome:** Pass. 309 files, 4140 tests, all gates green; reviewer APPROVE. Not committed. Pending: commit (include untracked `.oxlintrc.json`, `.prettierignore`); `wiki/` submodule needs its own commit, then pointer update.

---

## 2026-12-27 — Dev dependency upgrades: vitest 5 (branch feat/restructure-settings)

**Task:** Clear `npm audit` findings and upgrade to vitest 5.
**Changes:**

- `package.json`, `package-lock.json` — vitest and `@vitest/coverage-v8` ^5.1.2, rimraf ^6.1.6, npm-check-updates ^23.1.1
- `src/tests/helpers/testUtils.ts`, `src/tests/roborockCommunication/local/localNetworkClient.reconnect.test.ts` — explicit return types for two mock factories (TS2883 under vitest 5)

**Outcome:** Format, lint, type-check, tests and `eslint .` pass. `npm audit` has 3 low dev-only findings (katex under `@eslint/markdown`); production audit is clean. Not committed.

---

## 2026-12-26 — Fix ESLint errors after typescript-eslint 8.77 (branch feat/restructure-settings)

**Task:** Fix all ESLint errors after the typescript-eslint 8.77.0 upgrade, production code first, then tests, without disabling rules.
**Changes:**

- `src/types/roborockVacuumCleaner.ts`, `src/types/MessagePayloads.ts` — wire codes typed as enum | number
- `src/share/cleaningRunSnapshot.ts`, `src/share/stateResolver.ts`, `src/model/VacuumStatus.ts`, `src/model/DockStationStatus.ts` — Matter structs built with constructors
- `src/behaviors/roborockServiceAreaServer.ts` — skipArea writes a structuredClone to matter state
- `src/behaviors/roborock.vacuum/core/**`, `src/initialData/**`, `src/platform/**`, `src/roborockCommunication/**`, `src/runtimes/handlers/**`, `src/services/**`, `src/cli/deviceBuilder.ts` — lint-only typing and construction changes
- `src/tests/**` — lint-only fixes across the test tree; regression tests added for the fixes above (exact files not itemised here)
- `planning/*` — moved out of the repo to `workspace/` (shown as deleted)

**Outcome:** Pass. All gates and `eslint .` pass; no rules disabled. Not committed. Possible separate bug noted in to_do (restored cleaning run shares progress objects between endpoint and mirror); mechanism confirmed in code only.

---

## 2026-12-26 — nodemailer 11 and eslint tooling upgrade (branch feat/restructure-settings)

**Task:** Upgrade nodemailer to 11, upgrade the eslint tooling and fix the lint errors.
**Changes:**

- `package.json`, `package-lock.json` — nodemailer ^11.3.0, `@types/nodemailer` removed (own types), eslint tooling at latest non-major versions
- `src/services/emailNotificationService.ts` and its test — import the `Transporter` type by name

**Outcome:** Format, type-check and tests pass; production audit is clean. Lint still fails with 531 errors (97 production, 434 tests); the earlier "25" was the line cap of `lint:fix:ci`. Lint fixes not started. Nothing committed.

---

## 2026-12-26 — Platform-neutral settings wording (branch feat/restructure-settings)

**Task:** Remove Apple-only wording from settings text; the plugin also works with Google Home and Amazon Alexa.
**Changes:**

- `matterbridge-roborock-vacuum-plugin.schema.json` — five model-name titles/descriptions now say "your Home app" or drop "(Apple Home)"; no property, type or default changes

**Outcome:** Pass (format, lint, type-check, tests). No tests asserted on the old text. Nothing committed.

---

## 2026-12-26 — Settings old-value copy and schema-version tests (branch feat/restructure-settings)

**Task:** Keep the old settings in sync with the new ones so a downgrade restores every value, and cover upgrade and downgrade paths with tests built on test schema JSON.
**Changes:**

- `src/platform/configMigration.ts` — `mirrorOldSettings` copies current values back to old places at first start and on saves (`saveConfig`, `onConfigChanged`), tracked by a hidden `oldSettingsCopied` marker; old SMTP password and lists are no longer deleted
- `src/module.ts`, `src/model/RoborockPluginPlatformConfig.ts` — wire the mirror into save paths; add the `oldSettingsCopied` field
- `src/tests/helpers/testSchemas.ts` — new test schema fixtures for versions 1, 2 and 3
- `src/tests/platform/configSchemaVersions.test.ts` — new; upgrade 1→2, 1→3, 2→3 with no change, downgrade 2→1 and 3→1
- `src/tests/module.oldSettingsCopy.test.ts` — new; copy-back on first start and saves, no copy on normal starts
- `src/tests/platform/configMigration.test.ts`, `settingsRestructureMigration.test.ts`, `src/tests/module.orchestration.test.ts` — updated for the new behaviour

**Outcome:** Pass (all gates), reviewer approved. Nothing committed. Not yet checked: a manual downgrade from rc10 on a real install. Two CHANGELOG wording warnings from review still open.

---

## 2026-12-26 — Settings restructure review fixes (branch feat/restructure-settings)

**Task:** Fix three review findings on the settings restructure.
**Changes:**

- `src/platform/configMigration.ts` — new `'list'` move kind; the old vacuum list and per-device model names are deleted once carried over, so a lost `configVersion` cannot restore an emptied list
- `CHANGELOG.md` — downgrade note lists what to re-enter and the `pluginConfiguration` section needed after a fresh install; Buy Me a Coffee link added
- `src/tests/platform/settingsRestructureMigration.test.ts`, `configMigration.test.ts` — cover the deletion and the re-run

**Outcome:** Pass (all gates). Nothing committed.

---

## 2026-12-26 — Restructure plugin settings into 8 sections (branch feat/restructure-settings)

**Task:** Regroup the plugin settings into 8 sections, remove the `enableAdvancedFeature` master switch, carry saved values over in a migration step, mask both passwords, and lock the schema shape with a test.
**Changes:**

- `matterbridge-roborock-vacuum-plugin.schema.json` — 8 sections (authentication, devices, homeApp, cleanModes, deviceNaming, email, advanced, troubleshooting); master switch removed; both passwords use format `password`; no schema `default` on moved keys
- `src/platform/configMigration.ts` — migration step 2 moves saved values; gated switch = master AND old value
- `src/tests/schema/schemaShapeLock.test.ts` — new; fails when a schema property is renamed, removed or changes type
- `README.md`, `CHANGELOG.md` — settings layout and migration notes

**Outcome:** Pass (all gates), reviewer approved. Nothing committed. Not verified on a real Matterbridge: settings page rendering and password masking, upgrade from a real config file. Settings changed while downgraded are not migrated again (noted as a to-do, not yet in CHANGELOG).

---

## 2026-12-26 — Local Matterbridge guide (branch feat/restructure-settings)

**Task:** Document how to check the plugin settings popup and read logs on a local Matterbridge.
**Changes:**

- `.claude/instructions/local-matterbridge.md` — new guide: build, start, settings popup in Safari, config and logs; linked from `.claude/CLAUDE.md`
- `.claude/tools/safari/` — `daemon.py` and `call.py` helpers for `safaridriver --mcp`

**Outcome:** Pass (format, doctor). Popup opening and helper stop were tested; the start steps were not. 1.2.0-rc10 was published.

---

## 2026-12-26 — Changelog for 1.2.0-rc10 (branch release/1.2.0-rc10-changelog)

**Task:** Complete the rc10 changelog entry after #204 was merged. rc10 was never published, so the version stays the same.
**Changes:**

- `CHANGELOG.md` — rc10 entry now covers everything merged since rc09, dated 2026-12-26

**Outcome:** Pass (format). Not published yet.

---

## 2026-12-26 — Claude setup follow-ups (branch feat/guided-setup)

**Task:** Fix the release publish check, warn about outdated wiki pages, move the memory archive out of the wiki, shorten the architect prompt.
**Changes:**

- `.claude/agents/release-manager.md` — publish check reads version and changelog on the remote, so a squash merge no longer stops it; the bump also updates the version in three wiki pages
- `scripts/orchestration-doctor.mjs` — warns (never fails) when wiki pages name missing files, unknown names or an old version; not part of `precommit:ci` or GitHub CI
- `.claude/memory-archive.md` — moved here from `wiki/memory-archive.md`; agent files updated
- `.claude/agents/technical-architect.md` — output formats moved to `.claude/templates/architect/`

- `.claude/hooks/guard-subagent-git.test.mjs` — hook tests moved out of `src/tests/` so GitHub CI only checks the plugin; run with `npm run test:hooks`
- `wiki/` — 10 pages corrected against the code, mainly `Code-Structure.md`
- `.claude/agents/compiler.md` — deleted; the main session runs the `*:ci` scripts itself
- `.claude/agents/reviewer.md`, `documenter.md` — reviewer is read-only and lists memory notes in its report; documenter saves them
- `.claude/agents/implementer.md`, `test-writer.md`, `reviewer.md` — read only the memory sections they need
- `src/tests/platform/schemaWatcher.test.ts` — new, 17 tests; brings function coverage back above the 99% minimum

**Outcome:** Pass (precommit, coverage, hook tests). The hook was confirmed to block a real subagent. One `doctor` wiki warning left (`bridgedNode`, a false alarm).

---

## 2026-12-25 — Claude setup cleanup and CodeGraph removal (branch feat/guided-setup)

**Task:** Fix contradictions and dead references in the `.claude/` setup; remove CodeGraph.
**Changes:**

- `.claude/agents/*`, `.claude/instructions/*`, `.claude/skills/ref-idea` — test-writer now runs before reviewer; lite path adds type-check and history updates; implementer prompt carries the approval; finalizer stages by explicit path; memory overflow is archived, not deleted
- `.claude/settings.json` — `attribution` replaces deprecated `includeCoAuthoredBy`; `*:ci` scripts allowlisted
- `.claude/hooks/guard-subagent-git.mjs` and `src/tests/scripts/guardSubagentGit.test.ts` — new; blocks `git commit`/`git push` by subagents, except `release-manager` committing the bump on `release/*`
- `.claude/agents/release-manager.md` — Discord post moved from the version-bump flow to after a successful GitHub release
- `.claude/memory.md`, `wiki/memory-archive.md` — one bullet archived from each of three over-full sections
- `package.json` — `codegraph:*` scripts removed
- `scripts/run-affected-tests.mjs` and its test — now uses `vitest related` on changed and untracked files under `src/`
- `docs/README_CODEGRAPH.md` — deleted
- `AGENTS.md`, `docs/`, `.serena/project.yml`, `.gitignore` — CodeGraph and deleted `.cursor/` references removed

**Outcome:** Pass (format, doctor, lint, type-check, tests). Seven notes copied from the shared memory file; parent `CLAUDE.md` excluded locally.

---

## 2026-12-25 — Versioned config migration with hidden configVersion (branch feat/guided-setup)

**Task:** Add a versioned config migration framework driven by a hidden `configVersion` config field (task folder `workspace/config-migration`).
**Changes:**

- `src/platform/configMigration.ts` — new; versioned migration runner that reads and advances the hidden `configVersion`
- `src/tests/**` — migration tests added

**Outcome:** Pass (format, lint, type-check, tests). Reviewed. No old-to-new key mapping yet; the `moveSettings` helper is ready for the first real move. Follow-ups tracked in `workspace/to_do.md`.

---

## 2026-12-20 — Settings: SEND TEST EMAIL button, stricter settings, start test email removed (branch feat/settings-actions)

**Task:** Add a SEND TEST EMAIL action button, remove the test email sent at every start, and enforce stricter settings bounds with a runtime fix-up and region names (second change on `feat/settings-actions`, on top of 2b9faa3).
**Changes:**

- `src/platform/emailActionHandler.ts` — new; handles `advancedFeature.settings.emailNotificationSettings.sendTestEmail` via `onAction`; uses form values with saved config as fallback; error toast on missing field, success/failure toast; password and formData never logged
- `src/platform/EmailNotificationService.ts` — `sendTestEmail` rejects on failure via private `deliver()`; `send()` for real alerts still swallows errors
- `src/platform/ConnectionService.ts`, `src/platform/RoborockService.ts` — start test email and dead `sendTestEmailNotification` removed
- `src/platform/settingsNormalizer.ts` — new; `normalizeSettings` runs once in PlatformConfigManager constructor: refreshInterval below 30 or invalid becomes 30; matterVendorId/matterProductId outside 1-65535 or non-integer fall back to 65521/32768; warnings logged
- `schema` / config type — refreshInterval minimum 30; vendor/product id and smtpPort integers 1-65535; recipient `format: email`; region `oneOf` const/title (United States / Americas, Europe, China, Russia), saved values unchanged
- `README.md` — SEND TEST EMAIL and settings bounds documented
- `src/tests/**` — 3 new test files plus updates to existing ones

**Outcome:** Pass (format, lint, type-check, tests). Plan approved by user. Not yet committed. Region dropdown and email format verified statically only; SMTP send not verified against a real server.

---

## 2026-12-20 — Settings actions: RE-LOGIN and CLEAR STORAGE buttons, legacy switch removal (branch feat/settings-actions)

**Task:** Replace the `authentication.forceAuthentication` and `advancedFeature.settings.clearStorageOnStartup` switches with one-time action buttons, migrate old values, and fix config descriptions and the SMTP pairing warning (stacked on `feat/guided-setup`, PR 204).
**Changes:**

- `src/platform/maintenanceActionHandler.ts` — new; RE-LOGIN (deletes saved userData, toast, restart request) and CLEAR STORAGE (persist.clear, unregister devices, blank stale verificationCode, saveConfig, toast, restart request) via `onAction`
- `src/platform/legacySwitchMigration.ts` — new; one-time migration in onStart after persist.init; deletes both old keys and saves (save failure only warns); applies old effect once, clearStorageOnStartup only when advanced features are on
- `src/platform/BaseAuthStrategy.ts`, `src/platform/DeviceDiscovery.ts`, `src/platform/authActionHandler.ts` — old getters and force-auth branches removed
- `src/platform/PlatformConfigManager.ts` — new `smtpPairingWarning` logs a startup warning for 587 with TLS on, or 465 with TLS off
- `schema` / config type — 2 switches removed, 2 action buttons added, 8 advanced option descriptions added, `smtpSecure` description updated
- `matterProductName` default — typo fixed (Vaccum to Vacuum)
- `README.md` — settings actions and migration documented
- `src/tests/**` — 52 new tests in 3 new files, about 22 added to existing files, 3 rewritten, 10 removed

**Outcome:** Pass (format, lint, type-check, tests). Plan approved by user. Not yet committed. Follow-ups: real-install check of RE-LOGIN and CLEAR STORAGE; migration check on a real config with old keys set to true. Accepted exception: `useVacationModeToSendVacuumToDock` description has 3 sentences; the description test exempts it.

---

## 2026-12-20 — Guided setup: white-list device picker and verification-code SEND CODE / VERIFY

**Task:** Add Matterbridge "Add a device from the list" picker to the white list, and SEND CODE / VERIFY buttons to verification-code login (branch `feat/guided-setup`, uncommitted).
**Changes:**

- `src/platform/authActionHandler.ts` — new; handles SEND CODE (existing 15-minute rate limit) and VERIFY (logs in with typed code, saves token, asks for one restart, warns if Force Authentication is on) via `module.onAction`; never calls `super.onAction`
- `src/platform/sessionIdStore.ts` — new; session-id logic extracted from the platform
- `src/platform/DeviceDiscovery.ts` — registers every supported device by DUID with `setSelectDevice` before the white-list filter
- `src/platform/DeviceConfigurator.ts` — `addDevice` uses DUID (was serial number, which could hide a picked vacuum)
- `schema` / config type — `pluginConfiguration.whiteList` gets `selectFrom: "serial"`; verification-code action buttons added
- `README.md` — guided setup and verification-code login documented
- `src/tests/**` — 53 new tests across 4 new and 3 updated test files

**Outcome:** Pass (format, lint, type-check, tests); reviewer APPROVED. Not yet committed. Follow-ups: real-install check that the add-from-list button appears for the nested `pluginConfiguration.whiteList`; real-device check of SEND CODE / VERIFY; a wrong code may show "code has expired" (AuthenticationService error mapping), consider distinguishing later.

---

## 2026-10-19 — Cleanups, sender log, CLI consumable command, two bug fixes (PR #187)

**Task:** WP1 cleanups, WP2 support tools, WP3 bug fixes from `workspace/cleanups-support-bugs`.

**Changes:**

- `src/**` (WP1) — dead `rvc.mode` branch removed; `KEEPALIVE_INTERVAL_MS` split into `MQTT_FORCE_RECONNECT_INTERVAL_MS` and `AUTH_ERROR_BACKOFF_MS`
- `codecov.yml` — single block; project auto 1%, patch 90%
- `vite.config.*` — coverage thresholds 99/99/97/99; `src/cli` excluded
- `src/**` (WP2) — command sender logged at info level; CLI consumable command added
- `src/**` (WP3) — `getSupportedAreas` nameless room fix; `lz4BlockDecompressor` throws on truncated input
- `src/tests/**` — tests added/updated for WP1–WP3

**Outcome:** Pass (d79e2e7). Wiki updated in a separate commit.

---

## 2026-10-18 — Release-comment workflow (PR #186) and clean check on rc07

**Task:** Comment on merged PRs when a release is published to npm; check rc07 clean behaviour.

**Changes:**

- `.github/workflows/publish.yml` — `announce-release` job; dry-run job; publish jobs now require the release event (reviewer caught that `workflow_dispatch` would run a real publish)
- `scripts/release-comment.mjs` — comments "Released in <version>, published to npm tag dev|latest" on each PR merged since the previous release; release PRs skipped; idempotent marker
- `src/tests/**` — unit tests for release-comment script (public dev-to-main path covered by unit tests only)

**Outcome:** Pass (5ea859c). First real proof is rc08; check #184–#187 for the comment when released.

**Clean check (rc07, 2026-10-18 08:00):** selectAreas, clean mode and run mode accepted in 33 ms; full cycle completed (09:00:20, 3616 s); all four rooms completed and followed robot segments. Map 0: Kitchen / Study / Living room / Bedroom.

**Decisions:**

- Keep repeated identical ServiceArea.progress / operationalError "Update endpoint" writes — from Matterbridge core deepEqual counting undefined keys; harmless. Architect plan kept in `workspace/log-noise-redundant-writes/` (not implemented). "Clearing error state" message is already debug level.
- Matterbridge 3.10.14 release checked: no code impact; minimum raised in PR #185.
- Released 1.2.0-rc07 (07e3a80) with the selectAreas fix (#184).

---

## 2026-10-17 — Filter life for V1, min Matterbridge 3.10.13/3.10.14, rc05/rc06 releases, PR #145 closed, wiki refresh (PRs #173, #183, #185)

**Task:** Batch of changes since 2026-10-12: V1 filter life, minimum Matterbridge bumps, prerelease publishing, PR #145 review, wiki refreshes.

**Changes:**

- `src/**` (V1 filter life) — filter life via HepaFilterMonitoring, behind `enableFilterMonitoring` (default OFF; Q10 excluded) (PR #173, commit 842c5b6)
- `package.json` — minimum Matterbridge 3.10.13 (PR #183, f03153a); 3.10.14 (PR #185, c1737a3). Release notes checked: no code impact; Node 22.13+ requirement is below our Node 24
- Releases 1.2.0-rc05 (edbd0ff) and 1.2.0-rc06 (2c9496d) published as prereleases + Discord announcement
- PR #145 (MQTT health monitor) reviewed; architecture review said do-not-merge-as-is; commented and closed. Branch `worktree-mqtt-reconnect-health-backoff` kept; notes in `workspace/review-pr-145-mqtt/answer.md`
- `wiki` — refreshed for rc06 (wiki 53a2e59, pointer d059d2a); then wiki af8224e for the selectAreas fix; main-repo wiki pointer moved to af8224e in PR #185

**Outcome:** Pass. Releases and PRs as listed above.

---

## 2026-10-16 — INCIDENT: scheduled Apple Home clean did not start (PR #184)

**Task:** Investigate Oct 14–16 incident where a scheduled Apple Home clean did not start, and fix it.

**Changes:**

- `src/behaviors/roborockServiceAreaServer.ts` — selectAreas/skipArea no longer await `device.updateAttribute('progress')` inside the command transaction; state written directly in handler; `finalizeSkipArea` returns values
- `src/**` (7 fire-and-forget handlers) — `.catch` + error log added; `CHANGE_TO_MODE` must not be awaited
- `src/tests/**` — regression tests for the hang (PR #184, b7adbed)

**Outcome:** Pass. Root cause: self-deadlock in selectAreas/skipArea awaiting an attribute update inside the command transaction; stuck tx 0450d8ec blocked every later selectAreas. Exposed since #175 kept finalized progress after docking. Details: `workspace/investigate-selectareas-hang/answer.md`. Workaround before release: restart Matterbridge. NOT in a release (user asked not to release); not tested on a real device.

---

## 2026-10-12 — Whole-project test coverage, B01 UDP client fix, persisted cleaning state flag, 08:00 clean investigation (PRs #180, #181, #182)

**Task:** (1) Investigate unexpected two-room clean at 08:00. (2) Fix issue #179 (B01 UDP client leak). (3) Add opt-in persistence of cleaning run state (PR #181). (4) Raise whole-project test coverage (PR #182). Also closed #161 and #170 (Windows-safe CI scripts, coverage gaps).

**Changes:**

- `src/platform/**` / B01 local-network path — `LocalNetworkUDPClient` stored in `udpClientMap`, closed on re-init and shutdown, created only on the fall-through path (PR #180, issue #179 closed)
- `src/**` (cleaning run state) — persist run state behind `advancedFeature.settings.enablePersistCleaningState` (default OFF); node-persist key `cleaningRun:<duid>`; V1 only; restore is confirmed/discarded by first status; 3 h validity; flag OFF deletes saved data; no shutdown flush; reviewer fix: confirmed restore never clears record (PR #181)
- `src/tests/**/*.gaps.test.ts` — 71 new gap test files (PR #182); Node 25 fix: `engines.node` set to `>=24 <25`, real Node.js row logs an error, test pins `process.versions.node`
- Coverage: without `src/cli` lines 99.8 / branches 98.4; raw with CLI 89.5 lines / 88.4 branches

**Outcome:** Pass. Merged to dev: 73aaa6b (#180), 2fd9fd9 (#181), 43da1ad (#182). Investigation result: the 08:00 two-room clean was started by the 08:00 selectAreas, but at 08:19:43 an external Matter `rvcOperationalState.goHome` command from the same controller session sent the robot home. Plugin behaved correctly; no code change. Sender of the command is unknown.

---

## 2026-10-11 — Apple Home stale progress on Start (PR #176, release 1.2.0-rc04)

**Task:** Fix Apple Home showing previous run's ServiceArea progress for 10–60+ s after tapping Start. Root cause: CleaningModeHandler only cleared the AreaManagementService mirror, never the Matter `ServiceArea.progress` attribute.

**Changes:**

- `src/types/roborockVacuumCleaner.ts` — new `resetProgressForNewRun()` (writes attribute + mirror; no-op while actively cleaning = resume guard); run end clears currentArea/estimatedEndTime and resets session timers
- `src/behaviors/roborock.vacuum/core/modeHandler.ts` — onCleaningStart callback added to mode handler contract
- `src/behaviors/roborock.vacuum/handlers/cleaningModeHandler.ts` — calls onCleaningStart; transition reset seeds Pending instead of `[]`
- `src/platform/deviceConfigurator.ts`, `src/share/behaviorFactory.ts` — thread onCleaningStart through to HandlerContext
- `src/runtimes/handlers/serviceAreaHandler.ts` — `buildPendingProgressSeed` seeds Pending rows from selectedAreas or all rooms of active map
- `src/runtimes/handlers/operationCompletionTracker.ts` — run-end handling aligned with reset
- Tests: `cleaningModeHandler.test.ts`, `behaviorFactory.test.ts`, `deviceConfigurator.test.ts`, `operationCompletionTracker.test.ts`, `roborockVacuumCleaner.test.ts`, `serviceAreaHandler.test.ts`

**Outcome:** Pass (all verification gates). Merged to dev as 239dd35. Fast polling intentionally unchanged. Known limitations: Idle-code status between Start and first active status can clear Pending seed; mid-run recharge resume and plugin restart mid-run reset finished rooms to Pending. Codecov: 1 uncovered changed line.

---

## 2026-10-11 — Finalize ServiceArea progress on run end (PR #175, release 1.2.0-rc03)

**Task:** Fix rooms not showing Completed after a clean. Root causes: no run-end finalization, and `isActivelyCleaningOperationalState` was a blacklist so Docked→Charging(65) wiped progress to `[]`. Also live-device investigation via Grafana/Loki matterbridge logs (state, supportedAreas/selectedAreas/progress, `map_status >> 2` = mapId).

**Changes:**

- `src/behaviors/roborockServiceAreaServer.ts` — cherry-picked native Matterbridge 3.10.12 progress/skipArea API (PR #174) onto branch; 6 failing unit tests fixed (test-only: mocks, optionsFor assertions)
- `src/runtimes/handlers/serviceAreaHandler.ts` — active-state whitelist (SeekingCharger kept active); `finalizeProgressOnRunEnd` (Operating→Completed, never-visited Pending→Skipped); finalized progress kept until next real start; Idle branch no longer wipes it; Docked/Charging guard
- `src/types/roborockVacuumCleaner.ts` — progress option wiring for native ProgressReporting
- `vite.config.ts` — native Vite `resolve.tsconfigPaths` replaces vite-tsconfig-paths
- `src/tests/**` — deprecated `X.Cluster.id` → `X.id`; test updates for finalization
- `.claude/statusline-command.sh` — status line shows Claude Code version + update indicator (cache `~/.claude/cache/claude-code-latest-version`, 6h)
- `package.json`, `package-lock.json`, `README.md`, `docs/onboarding.md`, `wiki` — lockfile and wiki committed

**Outcome:** Pass (all verification gates). Merged to dev as f418e34. Release 1.2.0-rc03 (bump 68ce3f7; GitHub prerelease + Discord).

---
